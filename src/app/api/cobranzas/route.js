import { supabase } from '@/services/supabase';
import { apiError, apiSuccess } from '@/utils/apiResponse';
import { requireAuth } from '@/utils/authServer';
import { addCobranzaBalances } from '@/utils/cobranzaBalances';
import { validateCobranzaPayload } from '@/utils/cobranzaValidation';
import { ROLES } from '@/utils/permissions';

export const dynamic = 'force-dynamic';

const COBRANZAS_ROLES = [ROLES.ADMIN, ROLES.VENDEDOR];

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

function databaseError(message, error) {
    if (error.code === '42703' || error.code === 'PGRST204' || error.code === 'PGRST200') {
        return apiError(
            'No se pudo acceder a los datos de cobranzas por un problema de configuración. Contactá al equipo técnico.',
            503
        );
    }
    return apiError(message, 500, error.message);
}

async function getSale({ idVenta, numeroFactura }) {
    let query = supabase
        .from('venta')
        .select('idVenta, numeroFactura, idPedido');

    query = idVenta !== undefined
        ? query.eq('idVenta', idVenta)
        : query.eq('numeroFactura', numeroFactura);

    return query.maybeSingle();
}

async function getSaleClient(idPedido) {
    if (idPedido === null) return { data: null, error: null };
    return supabase
        .from('pedido')
        .select('idCliente')
        .eq('idPedido', idPedido)
        .maybeSingle();
}

export async function GET(request) {
    const auth = await requireAuth(request, { roles: COBRANZAS_ROLES });
    if (auth.errorResponse) return auth.errorResponse;

    try {
        const { data, error } = await supabase
            .from('cobranza')
            .select(collectionFields)
            .order('fecha', { ascending: false })
            .order('idCobranza', { ascending: false });

        if (error) return databaseError('Error al consultar cobranzas', error);

        return apiSuccess(addCobranzaBalances(data), 'Cobranzas obtenidas correctamente');
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}

export async function POST(request) {
    const auth = await requireAuth(request, { roles: COBRANZAS_ROLES });
    if (auth.errorResponse) return auth.errorResponse;

    let payload;
    try {
        payload = await request.json();
    } catch {
        return apiError('El cuerpo de la solicitud debe ser JSON válido.', 400);
    }

    const validation = validateCobranzaPayload(payload);
    if (validation.error) {
        return apiError(validation.error, 400, validation.details ?? null);
    }

    const input = validation.data;
    if (input.idVenta === undefined && input.numeroFactura === undefined && input.idCliente === undefined) {
        return apiError('Indicá un cliente o una factura asociada a una venta.', 400);
    }

    try {
        let idVenta = input.idVenta ?? null;
        let idCliente = input.idCliente ?? null;
        let estadoNombre = 'No identificada';

        if (idVenta !== null || input.numeroFactura !== undefined) {
            const { data: sale, error: saleError } = await getSale(input);
            if (saleError) {
                return apiError('Error al consultar la venta asociada', 500, saleError.message);
            }
            if (!sale) {
                return apiError('No se encontró la venta o factura indicada.', 404);
            }

            const { data: saleClient, error: clientError } = await getSaleClient(sale.idPedido);
            if (clientError) {
                return apiError('Error al consultar el cliente de la venta', 500, clientError.message);
            }
            if (saleClient && idCliente !== null && idCliente !== saleClient.idCliente) {
                return apiError('El cliente indicado no coincide con el cliente de la factura.', 400);
            }

            idVenta = sale.idVenta;
            idCliente = saleClient?.idCliente ?? idCliente;
            estadoNombre = 'Pendiente de validación';
        }

        if (idCliente === null) {
            return apiError('La cobranza debe estar asociada a un cliente.', 400);
        }

        const { data: collectionStatus, error: statusError } = await supabase
            .from('estado_cobranza')
            .select('idEstadoCobranza')
            .eq('nombre', estadoNombre)
            .single();
        if (statusError) {
            return apiError('No se encontró el estado de cobranza requerido en el catálogo.', 500, statusError.message);
        }

        const insertPayload = {
            ...(input.fecha ? { fecha: input.fecha } : {}),
            monto: input.montoInformado,
            montoInformado: input.montoInformado,
            montoValidado: null,
            observaciones: input.observaciones,
            idCliente,
            idVenta,
            idMedioPago: input.idMedioPago,
            idEstadoCobranza: collectionStatus.idEstadoCobranza,
            idUsuario: auth.user.idUsuario,
        };

        const { data, error } = await supabase
            .from('cobranza')
            .insert(insertPayload)
            .select(collectionFields)
            .single();

        if (error?.code === '23503') {
            return apiError('El cliente, medio de pago, estado, venta o usuario indicado no existe.', 400);
        }
        if (error) return databaseError('No se pudo registrar la cobranza', error);

        if (data.idVenta === null) {
            return apiSuccess(addCobranzaBalances([data])[0], 'Cobranza registrada exitosamente', 201);
        }

        const { data: saleCollections, error: saleCollectionsError } = await supabase
            .from('cobranza')
            .select(collectionFields)
            .eq('idVenta', data.idVenta);
        if (saleCollectionsError) {
            return databaseError('Error al calcular los saldos de la factura', saleCollectionsError);
        }

        const createdWithBalances = addCobranzaBalances(saleCollections)
            .find((collection) => collection.idCobranza === data.idCobranza);
        return apiSuccess(createdWithBalances, 'Cobranza registrada exitosamente', 201);
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}
