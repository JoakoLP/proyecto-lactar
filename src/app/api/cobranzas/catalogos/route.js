import { supabase } from '@/services/supabase';
import { apiError, apiSuccess } from '@/utils/apiResponse';
import { requireAuth } from '@/utils/authServer';
import { ROLES } from '@/utils/permissions';

export const dynamic = 'force-dynamic';

export async function GET(request) {
    const auth = await requireAuth(request, { roles: [ROLES.ADMIN, ROLES.VENDEDOR] });
    if (auth.errorResponse) return auth.errorResponse;

    try {
        const [clientsResult, paymentMethodsResult] = await Promise.all([
            supabase
                .from('cliente')
                .select('idCliente, razonSocial, condicionComercial')
                .eq('activo', 1)
                .order('razonSocial', { ascending: true }),
            supabase
                .from('medio_pago')
                .select('idMedioPago, nombre')
                .order('idMedioPago', { ascending: true }),
        ]);

        const catalogError = clientsResult.error
            || paymentMethodsResult.error;
        if (catalogError) {
            return apiError('No se pudieron consultar los catálogos de cobranzas.', 500, catalogError.message);
        }

        return apiSuccess({
            clientes: clientsResult.data,
            mediosPago: paymentMethodsResult.data,
        }, 'Catálogos de cobranzas obtenidos correctamente');
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}
