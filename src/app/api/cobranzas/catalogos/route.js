import { supabase } from '@/services/supabase';
import { apiError, apiSuccess } from '@/utils/apiResponse';

export const dynamic = 'force-dynamic';

export async function GET() {
    try {
        const [clientsResult, paymentMethodsResult, usersResult] = await Promise.all([
            supabase
                .from('cliente')
                .select('idCliente, razonSocial')
                .eq('activo', 1)
                .order('razonSocial', { ascending: true }),
            supabase
                .from('medio_pago')
                .select('idMedioPago, nombre')
                .order('idMedioPago', { ascending: true }),
            supabase
                .from('usuario')
                .select('idUsuario, nombre, apellido')
                .eq('activo', 1)
                .order('apellido', { ascending: true })
                .order('nombre', { ascending: true }),
        ]);

        const catalogError = clientsResult.error
            || paymentMethodsResult.error
            || usersResult.error;
        if (catalogError) {
            return apiError('No se pudieron consultar los catálogos de cobranzas.', 500, catalogError.message);
        }

        return apiSuccess({
            clientes: clientsResult.data,
            mediosPago: paymentMethodsResult.data,
            usuarios: usersResult.data,
        }, 'Catálogos de cobranzas obtenidos correctamente');
    } catch (error) {
        return apiError('Error interno en el servidor', 500, error.message);
    }
}
