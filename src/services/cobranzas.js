async function requestCobranzas(path, options) {
    const response = await fetch(path, options);
    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error('El servidor devolvió una respuesta inválida.');
    }

    if (!response.ok || !result.success) {
        throw new Error(result.error || 'No se pudo completar la operación.');
    }

    return result.data;
}

function mapCobranza(cobranza) {
    return {
        id: cobranza.idCobranza,
        idCliente: cobranza.idCliente,
        idVenta: cobranza.idVenta,
        idUsuario: cobranza.idUsuario,
        numeroFactura: cobranza.venta?.numeroFactura || '',
        cliente: cobranza.cliente?.razonSocial || 'Cliente sin identificar',
        medioPago: cobranza.medioPago?.nombre || 'Sin medio de pago',
        montoInformado: Number(cobranza.montoInformado ?? cobranza.monto),
        montoValidado: cobranza.montoValidado === null ? null : Number(cobranza.montoValidado),
        totalFactura: Number(cobranza.venta?.total || 0),
        saldoPendiente: Number(cobranza.saldoPendiente || 0),
        saldoAFavor: Number(cobranza.saldoAFavor || 0),
        estado: cobranza.estado?.nombre || 'Sin estado',
        observaciones: cobranza.observaciones || '',
        fecha: cobranza.fecha,
    };
}

export async function getCobranzas({ signal } = {}) {
    const data = await requestCobranzas('/api/cobranzas', { signal });
    return data.map(mapCobranza);
}

export async function getCatalogosCobranza({ signal } = {}) {
    return requestCobranzas('/api/cobranzas/catalogos', { signal });
}

export async function createCobranza(cobranza) {
    const payload = {
        fecha: cobranza.fecha,
        montoInformado: Number(cobranza.montoInformado),
        observaciones: cobranza.observaciones,
        idCliente: Number(cobranza.idCliente),
        idMedioPago: Number(cobranza.idMedioPago),
        idUsuario: Number(cobranza.idUsuario),
    };

    if (cobranza.numeroFactura.trim()) {
        payload.numeroFactura = cobranza.numeroFactura.trim();
    }

    const created = await requestCobranzas('/api/cobranzas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });

    return mapCobranza(created);
}

export async function validateCobranza(idCobranza, montoValidado) {
    const updated = await requestCobranzas(`/api/cobranzas/${idCobranza}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ montoValidado: Number(montoValidado) }),
    });

    return mapCobranza(updated);
}
