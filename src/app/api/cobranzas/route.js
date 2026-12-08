import { getServiceSupabase, supabase } from '@/services/supabase';
import { randomUUID } from 'node:crypto';
import { apiError, apiSuccess } from '@/utils/apiResponse';
import { requireAuth } from '@/utils/authServer';
import { addCobranzaBalances } from '@/utils/cobranzaBalances';
import { COBRANZA_SELECT } from '@/utils/cobranzaSelect';
import { RECEIPT_BUCKET, validateCobranzaReceipt } from '@/utils/cobranzaReceipt';
import { validateCobranzaPayload } from '@/utils/cobranzaValidation';
import { ROLES } from '@/utils/permissions';

export const dynamic = 'force-dynamic';

const COBRANZAS_ROLES = [ROLES.ADMIN, ROLES.VENDEDOR];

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
        .select('idVenta, numeroFactura, total, idPedido');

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

function parseMultipartPayload(formData) {
    const payload = {};
    for (const [key, value] of formData.entries()) {
        if (key !== 'comprobante') payload[key] = value;
    }

    for (const field of ['montoInformado', 'idCliente', 'idVenta', 'idMedioPago']) {
        if (payload[field] !== undefined && payload[field] !== '') {
            payload[field] = Number(payload[field]);
        }
    }

    return payload;
}

async function removeReceipt(serviceSupabase, path) {
    const { error } = await serviceSupabase.storage.from(RECEIPT_BUCKET).remove([path]);
    return error;
}

export async function GET(request) {
    const auth = await requireAuth(request, { roles: COBRANZAS_ROLES });
    if (auth.errorResponse) return auth.errorResponse;

    try {
        const { data, error } = await supabase
            .from('cobranza')
            .select(COBRANZA_SELECT)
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
    let receiptFile = null;
    try {
        if (request.headers.get('content-type')?.includes('multipart/form-data')) {
            const formData = await request.formData();
            payload = parseMultipartPayload(formData);
            const uploadedFile = formData.get('comprobante');
            if (uploadedFile && typeof uploadedFile !== 'string') receiptFile = uploadedFile;
        } else {
            payload = await request.json();
        }
    } catch {
        return apiError('No se pudo leer el formulario de la cobranza.', 400);
    }

    const validation = validateCobranzaPayload(payload);
    if (validation.error) {
        return apiError(validation.error, 400, validation.details ?? null);
    }
    let receiptExtension;
    if (receiptFile) {
        const receiptValidation = await validateCobranzaReceipt(receiptFile);
        if (receiptValidation.error) return apiError(receiptValidation.error, 400);
        receiptExtension = receiptValidation.extension;
    }

    const input = validation.data;
    if (input.idVenta === undefined && input.numeroFactura === undefined && input.idCliente === undefined) {
        return apiError('Indicá un cliente o una factura asociada a una venta.', 400);
    }

    try {
        let idVenta = input.idVenta ?? null;
        let idCliente = input.idCliente ?? null;
        let saleRecord = null;
        let estadoNombre = 'No identificada';

        if (idVenta !== null || input.numeroFactura !== undefined) {
            const { data: sale, error: saleError } = await getSale(input);
            if (saleError) {
                return apiError('Error al consultar la venta asociada', 500, saleError.message);
            }
            if (!sale) {
                return apiError('No se encontró la venta o factura indicada.', 404);
            }
            saleRecord = sale;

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

        const { data: client, error: clientError } = await supabase
            .from('cliente')
            .select('idCliente, activo')
            .eq('idCliente', idCliente)
            .maybeSingle();
        if (clientError) return databaseError('Error al consultar el cliente de la cobranza', clientError);
        if (!client) return apiError('No se encontró el cliente indicado.', 404);
        if (Number(client.activo) !== 1) {
            return apiError('No se pueden registrar cobranzas para un cliente inactivo.', 409);
        }

        if (idVenta !== null) {
            const { data: existingCollections, error: collectionsError } = await supabase
                .from('cobranza')
                .select('montoValidado, estado:estado_cobranza(nombre)')
                .eq('idVenta', idVenta);
            if (collectionsError) return databaseError('Error al consultar los pagos de la factura', collectionsError);

            const paidAmount = (existingCollections ?? [])
                .filter((item) => ['Validada', 'Parcial', 'Con saldo a favor'].includes(item.estado?.nombre))
                .reduce((total, item) => total + Number(item.montoValidado || 0), 0);
            if (paidAmount >= Number(saleRecord.total)) {
                return apiError('La factura seleccionada ya no tiene saldo pendiente.', 409);
            }
        }

        const { data: collectionStatus, error: statusError } = await supabase
            .from('estado_cobranza')
            .select('idEstadoCobranza')
            .eq('nombre', estadoNombre)
            .single();
        if (statusError) {
            return apiError('No se encontró el estado de cobranza requerido en el catálogo.', 500, statusError.message);
        }

        let serviceSupabase = null;
        let comprobantePath = null;
        if (receiptFile) {
            if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
                return apiError('La carga segura de comprobantes no está configurada en el servidor.', 503);
            }
            try {
                serviceSupabase = getServiceSupabase();
            } catch (error) {
                return apiError('No se pudo inicializar el almacenamiento seguro de comprobantes.', 503, error.message);
            }

            comprobantePath = `cobranzas/${randomUUID()}.${receiptExtension}`;
            const { error: uploadError } = await serviceSupabase.storage
                .from(RECEIPT_BUCKET)
                .upload(comprobantePath, receiptFile, {
                    contentType: receiptFile.type,
                    upsert: false,
                });
            if (uploadError) {
                return apiError('No se pudo guardar el comprobante.', 503, uploadError.message);
            }
        }

        const insertPayload = {
            ...(input.fecha ? { fecha: input.fecha } : {}),
            monto: input.montoInformado,
            montoInformado: input.montoInformado,
            montoValidado: null,
            observaciones: input.observaciones,
            comprobantePath,
            idCliente,
            idVenta,
            idMedioPago: input.idMedioPago,
            idEstadoCobranza: collectionStatus.idEstadoCobranza,
            idUsuario: auth.user.idUsuario,
        };

        const { data, error } = await supabase
            .from('cobranza')
            .insert(insertPayload)
            .select(COBRANZA_SELECT)
            .single();

        if (error?.code === '23503') {
            const cleanupError = comprobantePath ? await removeReceipt(serviceSupabase, comprobantePath) : null;
            return apiError(
                'El cliente, medio de pago, estado, venta o usuario indicado no existe.',
                400,
                cleanupError ? { cleanupError: cleanupError.message } : null
            );
        }
        if (error) {
            const cleanupError = comprobantePath ? await removeReceipt(serviceSupabase, comprobantePath) : null;
            const details = cleanupError
                ? `${error.message}; tampoco se pudo eliminar el comprobante temporal: ${cleanupError.message}`
                : error.message;
            return databaseError('No se pudo registrar la cobranza', { ...error, message: details });
        }

        if (data.idVenta === null) {
            return apiSuccess(addCobranzaBalances([data])[0], 'Cobranza registrada exitosamente', 201);
        }

        const { data: saleCollections, error: saleCollectionsError } = await supabase
            .from('cobranza')
            .select(COBRANZA_SELECT)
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
