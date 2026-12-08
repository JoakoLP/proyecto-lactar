import { randomUUID } from 'node:crypto';
import { getServiceSupabase, supabase } from '@/services/supabase';
import { apiError, apiSuccess } from '@/utils/apiResponse';
import { requireAuth } from '@/utils/authServer';
import { RECEIPT_BUCKET, validateCobranzaReceipt } from '@/utils/cobranzaReceipt';
import { ROLES } from '@/utils/permissions';

export const dynamic = 'force-dynamic';

async function getCobranzaId(context) {
    const { idCobranza: value } = await context.params;
    if (!/^\d+$/.test(value)) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function GET(request, context) {
    const auth = await requireAuth(request, { roles: [ROLES.ADMIN, ROLES.VENDEDOR] });
    if (auth.errorResponse) return auth.errorResponse;

    const idCobranza = await getCobranzaId(context);
    if (!idCobranza) return apiError('El identificador de la cobranza no es válido.', 400);

    const { data: collection, error: collectionError } = await supabase
        .from('cobranza')
        .select('comprobantePath')
        .eq('idCobranza', idCobranza)
        .maybeSingle();
    if (collectionError) return apiError('No se pudo consultar el comprobante.', 500, collectionError.message);
    if (!collection) return apiError('No se encontró la cobranza solicitada.', 404);
    if (!collection.comprobantePath) return apiError('La cobranza no tiene un comprobante adjunto.', 404);
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return apiError('La consulta segura de comprobantes no está configurada en el servidor.', 503);
    }

    try {
        const { data, error } = await getServiceSupabase()
            .storage
            .from(RECEIPT_BUCKET)
            .createSignedUrl(collection.comprobantePath, 300);
        if (error) return apiError('No se pudo generar el acceso temporal al comprobante.', 503, error.message);
        return apiSuccess({ url: data.signedUrl }, 'Acceso temporal al comprobante generado correctamente.');
    } catch (error) {
        return apiError('No se pudo generar el acceso temporal al comprobante.', 503, error.message);
    }
}

export async function POST(request, context) {
    const auth = await requireAuth(request, { roles: [ROLES.ADMIN] });
    if (auth.errorResponse) return auth.errorResponse;

    const idCobranza = await getCobranzaId(context);
    if (!idCobranza) return apiError('El identificador de la cobranza no es válido.', 400);

    let file;
    try {
        const formData = await request.formData();
        const formValue = formData.get('comprobante');
        if (formValue && typeof formValue !== 'string') file = formValue;
    } catch {
        return apiError('No se pudo leer el archivo adjunto.', 400);
    }
    if (!file) return apiError('Seleccioná un comprobante para adjuntar.', 400);

    const validation = await validateCobranzaReceipt(file);
    if (validation.error) return apiError(validation.error, 400);

    const { data: current, error: currentError } = await supabase
        .from('cobranza')
        .select('comprobantePath')
        .eq('idCobranza', idCobranza)
        .maybeSingle();
    if (currentError) return apiError('No se pudo consultar la cobranza.', 500, currentError.message);
    if (!current) return apiError('No se encontró la cobranza solicitada.', 404);
    if (current.comprobantePath) return apiError('La cobranza ya tiene un comprobante adjunto.', 409);
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return apiError('La carga segura de comprobantes no está configurada en el servidor.', 503);
    }

    try {
        const serviceSupabase = getServiceSupabase();
        const path = `cobranzas/${randomUUID()}.${validation.extension}`;
        const { error: uploadError } = await serviceSupabase.storage
            .from(RECEIPT_BUCKET)
            .upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) return apiError('No se pudo guardar el comprobante.', 503, uploadError.message);

        const { data, error } = await supabase
            .from('cobranza')
            .update({ comprobantePath: path })
            .eq('idCobranza', idCobranza)
            .is('comprobantePath', null)
            .select('idCobranza')
            .maybeSingle();

        if (error || !data) {
            const { error: cleanupError } = await serviceSupabase.storage.from(RECEIPT_BUCKET).remove([path]);
            if (error) {
                const details = cleanupError
                    ? `${error.message}; tampoco se pudo eliminar el archivo temporal: ${cleanupError.message}`
                    : error.message;
                return apiError('No se pudo asociar el comprobante a la cobranza.', 500, details);
            }
            return apiError(
                'La cobranza ya tiene un comprobante adjunto.',
                409,
                cleanupError ? { cleanupError: cleanupError.message } : null
            );
        }

        return apiSuccess(data, 'Comprobante adjuntado correctamente.');
    } catch (error) {
        return apiError('No se pudo completar la carga del comprobante.', 503, error.message);
    }
}
