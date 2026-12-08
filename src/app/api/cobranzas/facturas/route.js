import { supabase } from '@/services/supabase';
import { apiError, apiSuccess } from '@/utils/apiResponse';
import { requireAuth } from '@/utils/authServer';
import { ROLES } from '@/utils/permissions';

export const dynamic = 'force-dynamic';

function parseClientId(value) {
    if (!/^\d+$/.test(value || '')) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function GET(request) {
    const auth = await requireAuth(request, { roles: [ROLES.ADMIN, ROLES.VENDEDOR] });
    if (auth.errorResponse) return auth.errorResponse;

    const idCliente = parseClientId(new URL(request.url).searchParams.get('clienteId'));
    if (!idCliente) return apiError('El identificador del cliente no es válido.', 400);

    try {
        const { data: client, error: clientError } = await supabase
            .from('cliente')
            .select('idCliente, activo')
            .eq('idCliente', idCliente)
            .maybeSingle();
        if (clientError) return apiError('No se pudo consultar el cliente.', 500, clientError.message);
        if (!client) return apiError('No se encontró el cliente solicitado.', 404);
        const { data: orders, error: ordersError } = await supabase
            .from('pedido')
            .select('idPedido')
            .eq('idCliente', idCliente);
        if (ordersError) return apiError('No se pudieron consultar las facturas del cliente.', 500, ordersError.message);
        const orderIds = (orders ?? []).map((order) => order.idPedido);
        if (orderIds.length === 0) return apiSuccess([], 'No hay facturas pendientes para el cliente.');

        const { data: sales, error: salesError } = await supabase
            .from('venta')
            .select('idVenta, numeroFactura, fechaVenta, total')
            .in('idPedido', orderIds)
            .order('fechaVenta', { ascending: false });
        if (salesError) return apiError('No se pudieron consultar las facturas del cliente.', 500, salesError.message);
        const saleIds = (sales ?? []).map((sale) => sale.idVenta);
        if (saleIds.length === 0) return apiSuccess([], 'No hay facturas pendientes para el cliente.');

        const { data: collections, error: collectionsError } = await supabase
            .from('cobranza')
            .select('idVenta, montoValidado, estado:estado_cobranza(nombre)')
            .in('idVenta', saleIds);
        if (collectionsError) return apiError('No se pudieron calcular los saldos de las facturas.', 500, collectionsError.message);

        const paidBySale = new Map();
        for (const collection of collections ?? []) {
            if (!['Validada', 'Parcial', 'Con saldo a favor'].includes(collection.estado?.nombre)) continue;
            const paid = paidBySale.get(collection.idVenta) || 0;
            paidBySale.set(collection.idVenta, paid + Number(collection.montoValidado || 0));
        }

        const pendingSales = (sales ?? [])
            .map((sale) => ({
                idVenta: sale.idVenta,
                numeroFactura: sale.numeroFactura,
                fecha: sale.fechaVenta,
                total: Number(sale.total),
                saldoPendiente: Math.max(0, Number(sale.total) - (paidBySale.get(sale.idVenta) || 0)),
            }))
            .filter((sale) => sale.saldoPendiente > 0);

        return apiSuccess(pendingSales, 'Facturas pendientes obtenidas correctamente.');
    } catch (error) {
        return apiError('Error interno al consultar las facturas pendientes.', 500, error.message);
    }
}
