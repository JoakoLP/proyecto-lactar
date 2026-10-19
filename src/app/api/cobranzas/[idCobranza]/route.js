import { supabase } from '@/services/supabase';
import { apiError, apiSuccess } from '@/utils/apiResponse';
import { addCobranzaBalances, settledCobranzaStatuses } from '@/utils/cobranzaBalances';
import { validateCobranzaValidationPayload } from '@/utils/cobranzaValidation';

export const dynamic = 'force-dynamic';

const collectionFields = `
    idCobranza,
    fecha,
    monto,
    montoInformado,
    montoValidado,
    observaciones,
    idCliente,
    idVenta,
    idMedioPago,
    idEstadoCobranza,
    idUsuario,
    cliente:cliente(idCliente, razonSocial),
    venta:venta(idVenta, numeroFactura, total),
    medioPago:medio_pago(idMedioPago, nombre),
    estado:estado_cobranza(idEstadoCobranza, nombre)
`;

function parseCobranzaId(value) {
    if (!/^\d+$/.test(value)) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function getCobranzaId(context) {
    const { idCobranza } = await context.params;
    return parseCobranzaId(idCobranza);
}

function databaseError(message, error) {
    if (error.code === '42703' || error.code === 'PGRST204' || error.code === 'PGRST200') {
        return apiError(
            'El esquema de cobranzas está desactualizado. Verificá que la tabla incluya las columnas definidas en docs/database/schema.sql.',
            503
        );
    }
    return apiError(message, 500, error.message);
}

export async function GET(_request, context) {
    const idCobranza = await getCobranzaId(context);
    if (!idCobranza) {
        return apiError('El identificador de la cobranza no es válido.', 400);
    }

    try {
        const { data, error } = await supabase
            .from('cobranza')
            .select(collectionFields)
            .eq('idCobranza', idCobranza)
            .maybeSingle();

        if (error) return databaseError('Error al consultar la cobranza', error);
        if (!data) return apiError('No se encontró la cobranza solicitada.', 404);

        if (data.idVenta === null) {
            return apiSuccess(addCobranzaBalances([data])[0], 'Cobranza obtenida correctamente');
        }

        const { data: saleCollections, error: saleCollectionsError } = await supabase
            .from('cobranza')
            .select(collectionFields)
            .eq('idVenta', data.idVenta);
        if (saleCollectionsError) {
            return databaseError('Error al consultar las cobranzas de la factura', saleCollectionsError);
        }

        const withBalances = addCobranzaBalances(saleCollections);
        return apiSuccess(withBalances.find((collection) => collection.idCobranza === idCobranza), 'Cobranza obtenida correctamente');
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}

export async function PUT(request, context) {
    const idCobranza = await getCobranzaId(context);
    if (!idCobranza) {
        return apiError('El identificador de la cobranza no es válido.', 400);
    }

    let payload;
    try {
        payload = await request.json();
    } catch {
        return apiError('El cuerpo de la solicitud debe ser JSON válido.', 400);
    }

    const validation = validateCobranzaValidationPayload(payload);
    if (validation.error) {
        return apiError(validation.error, 400, validation.details ?? null);
    }

    try {
        const { data: collection, error: collectionError } = await supabase
            .from('cobranza')
            .select('idCobranza, idVenta, idEstadoCobranza')
            .eq('idCobranza', idCobranza)
            .maybeSingle();

        if (collectionError) return databaseError('Error al consultar la cobranza', collectionError);
        if (!collection) return apiError('No se encontró la cobranza solicitada.', 404);
        if (collection.idVenta === null) {
            return apiError('No se puede validar una cobranza sin una venta asociada.', 409);
        }

        const { data: sale, error: saleError } = await supabase
            .from('venta')
            .select('total')
            .eq('idVenta', collection.idVenta)
            .maybeSingle();
        if (saleError) return apiError('Error al consultar el saldo de la factura', 500, saleError.message);
        if (!sale) return apiError('No se encontró la factura asociada.', 404);

        const { data: statuses, error: statusError } = await supabase
            .from('estado_cobranza')
            .select('idEstadoCobranza, nombre')
            .in('nombre', settledCobranzaStatuses);
        if (statusError) return apiError('Error al consultar los estados de cobranza', 500, statusError.message);

        const statusIds = Object.fromEntries(statuses.map((status) => [status.nombre, status.idEstadoCobranza]));
        const missingStatuses = settledCobranzaStatuses.filter((status) => !statusIds[status]);
        if (missingStatuses.length > 0) {
            return apiError('Faltan estados de conciliación en el catálogo de cobranzas.', 500, missingStatuses);
        }

        const { data: otherSettlements, error: settlementsError } = await supabase
            .from('cobranza')
            .select('montoValidado, idEstadoCobranza')
            .eq('idVenta', collection.idVenta)
            .neq('idCobranza', idCobranza)
            .in('idEstadoCobranza', settledCobranzaStatuses.map((status) => statusIds[status]));
        if (settlementsError) {
            return databaseError('Error al calcular el saldo pendiente de la factura', settlementsError);
        }

        const alreadyValidated = otherSettlements.reduce(
            (total, settlement) => total + Number(settlement.montoValidado || 0),
            0
        );
        const outstandingBalance = Math.max(0, Number(sale.total) - alreadyValidated);
        const difference = validation.data.montoValidado - outstandingBalance;
        const statusName = difference < 0
            ? 'Parcial'
            : difference > 0
                ? 'Con saldo a favor'
                : 'Validada';

        const { data, error } = await supabase
            .from('cobranza')
            .update({
                montoValidado: validation.data.montoValidado,
                idEstadoCobranza: statusIds[statusName],
            })
            .eq('idCobranza', idCobranza)
            .select(collectionFields)
            .maybeSingle();

        if (error) return databaseError('No se pudo validar la cobranza', error);
        if (!data) return apiError('No se encontró la cobranza solicitada.', 404);

        const { data: saleCollections, error: saleCollectionsError } = await supabase
            .from('cobranza')
            .select(collectionFields)
            .eq('idVenta', collection.idVenta);
        if (saleCollectionsError) {
            return databaseError('Error al calcular los saldos actualizados de la factura', saleCollectionsError);
        }

        const updatedWithBalances = addCobranzaBalances(saleCollections)
            .find((item) => item.idCobranza === idCobranza);
        return apiSuccess(updatedWithBalances, 'Cobranza conciliada correctamente');
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}
