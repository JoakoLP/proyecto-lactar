async function requestCobranzas(path, options) {
    const response = await fetch(path, options);
    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error('El servidor devolvió una respuesta inválida.');
    }

    if (!response.ok || !result.success) {
        const error = new Error(result.error || 'No se pudo completar la operación.');
        error.status = response.status;
        error.details = result.details;
        throw error;
    }

    return result.data;
}

function mapCobranza(cobranza) {
    const user = (row) => row ? `${row.nombre} ${row.apellido}`.trim() : '';
    return {
        id: cobranza.idCobranza,
        codigo: `C-${String(cobranza.idCobranza).padStart(6, '0')}`,
        idCliente: cobranza.idCliente,
        idVenta: cobranza.idVenta,
        idUsuario: cobranza.idUsuario,
        numeroFactura: cobranza.venta?.numeroFactura || '',
        cliente: cobranza.cliente?.razonSocial || 'Cliente sin identificar',
        condicionComercial: cobranza.cliente?.condicionComercial || '',
        medioPago: cobranza.medioPago?.nombre || 'Sin medio de pago',
        montoInformado: Number(cobranza.montoInformado ?? cobranza.monto),
        montoValidado: cobranza.montoValidado === null ? null : Number(cobranza.montoValidado),
        totalFactura: Number(cobranza.venta?.total || 0),
        saldoPendiente: Number(cobranza.saldoPendiente || 0),
        saldoAFavor: Number(cobranza.saldoAFavor || 0),
        estado: cobranza.estado?.nombre || 'Sin estado',
        registrante: user(cobranza.registrante),
        tieneComprobante: Boolean(cobranza.comprobantePath),
        observaciones: cobranza.observaciones || '',
        motivoGestion: cobranza.motivoGestion || '',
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

export async function getFacturasPendientes(idCliente, { signal } = {}) {
    return requestCobranzas(`/api/cobranzas/facturas?clienteId=${idCliente}`, { signal });
}

export async function createCobranza(cobranza) {
    const payload = new FormData();
    for (const [field, value] of Object.entries({
        fecha: cobranza.fecha,
        montoInformado: String(Number(cobranza.montoInformado)),
        observaciones: cobranza.observaciones,
        idCliente: String(Number(cobranza.idCliente)),
        idMedioPago: String(Number(cobranza.idMedioPago)),
        idVenta: cobranza.idVenta ? String(Number(cobranza.idVenta)) : '',
        numeroFactura: cobranza.numeroFactura?.trim() || '',
    })) {
        if (value !== '') payload.append(field, value);
    }
    if (cobranza.comprobante) payload.append('comprobante', cobranza.comprobante);

    const created = await requestCobranzas('/api/cobranzas', {
        method: 'POST',
        body: payload,
    });

    return mapCobranza(created);
}

export async function validateCobranza(idCobranza, values) {
    const updated = await requestCobranzas(`/api/cobranzas/${idCobranza}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ...values,
            montoValidado: Number(values.montoValidado),
        }),
    });

    return mapCobranza(updated);
}

export async function manageCobranza(idCobranza, action) {
    const updated = await requestCobranzas(`/api/cobranzas/${idCobranza}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
    });
    return mapCobranza(updated);
}

export async function uploadCobranzaReceipt(idCobranza, file) {
    const formData = new FormData();
    formData.append('comprobante', file);
    return requestCobranzas(`/api/cobranzas/${idCobranza}/comprobante`, {
        method: 'POST',
        body: formData,
    });
}

export async function getCobranzaReceiptUrl(idCobranza) {
    return requestCobranzas(`/api/cobranzas/${idCobranza}/comprobante`).then((result) => result.url);
}
