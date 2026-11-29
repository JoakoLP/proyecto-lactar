import { supabase } from '@/services/supabase';
import { apiError, apiSuccess } from '@/utils/apiResponse';
import { requireAuth } from '@/utils/authServer';
import { addCobranzaBalances } from '@/utils/cobranzaBalances';
import { validateCobranzaValidationPayload } from '@/utils/cobranzaValidation';
import { ROLES } from '@/utils/permissions';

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
    if (error.code === '42703' || error.code === 'PGRST202' || error.code === 'PGRST204' || error.code === 'PGRST200') {
        return apiError(
            'No se pudo acceder a los datos de cobranzas por un problema de configuración. Contactá al equipo técnico.',
            503
        );
    }
    return apiError(message, 500, error.message);
}

export async function GET(_request, context) {
    const auth = await requireAuth(_request, { roles: [ROLES.ADMIN, ROLES.VENDEDOR] });
    if (auth.errorResponse) return auth.errorResponse;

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
    const auth = await requireAuth(request, { roles: [ROLES.ADMIN] });
    if (auth.errorResponse) return auth.errorResponse;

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
        const { error: reconcileError } = await supabase.rpc(
            'conciliar_cobranza_transaccional',
            {
                p_id_cobranza: idCobranza,
                p_monto_validado: validation.data.montoValidado,
            }
        );

        if (reconcileError) {
            const statusByCode = {
                P4001: 404,
                P4002: 409,
                P4003: 500,
            };
            if (statusByCode[reconcileError.code]) {
                return apiError(reconcileError.message, statusByCode[reconcileError.code]);
            }
            return databaseError('No se pudo conciliar la cobranza', reconcileError);
        }

        const { data: saleCollections, error: saleCollectionsError } = await supabase
            .from('cobranza')
            .select(collectionFields)
            .eq('idCobranza', idCobranza);
        if (saleCollectionsError) {
            return databaseError('No se pudo consultar la cobranza conciliada', saleCollectionsError);
        }

        const collection = saleCollections[0];
        if (!collection) return apiError('No se encontró la cobranza solicitada.', 404);

        const { data: allSaleCollections, error: allCollectionsError } = await supabase
            .from('cobranza')
            .select(collectionFields)
            .eq('idVenta', collection.idVenta);
        if (allCollectionsError) {
            return databaseError('Error al consultar las cobranzas actualizadas de la factura', allCollectionsError);
        }

        const updatedWithBalances = addCobranzaBalances(allSaleCollections)
            .find((item) => item.idCobranza === idCobranza);
        return apiSuccess(updatedWithBalances, 'Cobranza conciliada correctamente');
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}
