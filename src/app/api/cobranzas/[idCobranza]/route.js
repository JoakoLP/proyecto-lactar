import { getServiceSupabase, supabase } from '@/services/supabase';
import { apiError, apiSuccess } from '@/utils/apiResponse';
import { requireAuth } from '@/utils/authServer';
import { addCobranzaBalances } from '@/utils/cobranzaBalances';
import { COBRANZA_SELECT } from '@/utils/cobranzaSelect';
import {
    validateCobranzaActionPayload,
    validateCobranzaValidationPayload,
} from '@/utils/cobranzaValidation';
import { ROLES } from '@/utils/permissions';

export const dynamic = 'force-dynamic';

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

function getPrivilegedSupabase() {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        throw new Error('Falta configurar SUPABASE_SERVICE_ROLE_KEY en el servidor.');
    }
    return getServiceSupabase();
}

function rpcErrorResponse(error) {
    const statusByCode = { P4001: 404, P4002: 409, P4003: 500 };
    if (statusByCode[error.code]) return apiError(error.message, statusByCode[error.code]);
    return databaseError('No se pudo actualizar la cobranza', error);
}

async function fetchCollectionWithBalances(idCobranza) {
    const { data: rows, error } = await supabase
        .from('cobranza')
        .select(COBRANZA_SELECT)
        .eq('idCobranza', idCobranza);
    if (error) return { error };
    if (!rows?.length) return { data: null };

    const collection = rows[0];
    if (collection.idVenta === null) {
        return { data: addCobranzaBalances([collection])[0] };
    }

    const { data: saleRows, error: saleError } = await supabase
        .from('cobranza')
        .select(COBRANZA_SELECT)
        .eq('idVenta', collection.idVenta);
    if (saleError) return { error: saleError };
    return {
        data: addCobranzaBalances(saleRows)
            .find((item) => item.idCobranza === idCobranza),
    };
}

export async function GET(request, context) {
    const auth = await requireAuth(request, { roles: [ROLES.ADMIN, ROLES.VENDEDOR] });
    if (auth.errorResponse) return auth.errorResponse;

    const idCobranza = await getCobranzaId(context);
    if (!idCobranza) return apiError('El identificador de la cobranza no es válido.', 400);

    try {
        const { data, error } = await fetchCollectionWithBalances(idCobranza);
        if (error) return databaseError('Error al consultar la cobranza', error);
        if (!data) return apiError('No se encontró la cobranza solicitada.', 404);
        return apiSuccess(data, 'Cobranza obtenida correctamente');
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}

export async function PUT(request, context) {
    const auth = await requireAuth(request, { roles: [ROLES.ADMIN] });
    if (auth.errorResponse) return auth.errorResponse;

    const idCobranza = await getCobranzaId(context);
    if (!idCobranza) return apiError('El identificador de la cobranza no es válido.', 400);

    let payload;
    try {
        payload = await request.json();
    } catch {
        return apiError('El cuerpo de la solicitud debe ser JSON válido.', 400);
    }

    const isAction = Object.prototype.hasOwnProperty.call(payload || {}, 'accion');
    const validation = isAction
        ? validateCobranzaActionPayload(payload)
        : validateCobranzaValidationPayload(payload);
    if (validation.error) {
        return apiError(validation.error, 400, validation.details ?? null);
    }

    let serviceSupabase;
    try {
        serviceSupabase = getPrivilegedSupabase();
    } catch (error) {
        return apiError('Las operaciones de conciliación requieren configuración segura del servidor.', 503, error.message);
    }

    try {
        const rpcResult = isAction
            ? await serviceSupabase.rpc('gestionar_cobranza_transaccional', {
                p_id_cobranza: idCobranza,
                p_accion: validation.data.accion,
                p_motivo: validation.data.motivo ?? null,
                p_id_venta: validation.data.idVenta ?? null,
            })
            : await serviceSupabase.rpc('conciliar_cobranza_transaccional', {
                p_id_cobranza: idCobranza,
                p_monto_validado: validation.data.montoValidado,
            });

        if (rpcResult.error) return rpcErrorResponse(rpcResult.error);

        const { data, error } = await fetchCollectionWithBalances(idCobranza);
        if (error) return databaseError('No se pudo consultar la cobranza actualizada', error);
        if (!data) return apiError('No se encontró la cobranza solicitada.', 404);
        return apiSuccess(data, isAction ? 'La gestión de la cobranza se guardó correctamente.' : 'Cobranza conciliada correctamente');
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}
