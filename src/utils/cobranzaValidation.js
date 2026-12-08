const MAX_AMOUNT = 99999999.99;

function positiveInteger(value) {
    return Number.isSafeInteger(value) && value > 0;
}

function validAmount(value) {
    const cents = value * 100;
    return typeof value === 'number'
        && Number.isFinite(value)
        && value > 0
        && value <= MAX_AMOUNT
        && Math.abs(cents - Math.round(cents)) < 1e-8;
}

function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateCobranzaPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { error: 'El cuerpo de la solicitud debe ser un objeto JSON.' };
    }

    const allowedFields = new Set([
        'fecha',
        'montoInformado',
        'observaciones',
        'idCliente',
        'idVenta',
        'numeroFactura',
        'idMedioPago',
    ]);
    const unknownFields = Object.keys(payload).filter((field) => !allowedFields.has(field));
    if (unknownFields.length > 0) {
        return {
            error: 'La solicitud contiene campos no permitidos.',
            details: unknownFields,
        };
    }

    if (!validAmount(payload.montoInformado)) {
        return { error: 'El monto informado debe ser mayor a cero y tener hasta dos decimales.' };
    }
    if (payload.fecha !== undefined && !validDate(payload.fecha)) {
        return { error: 'La fecha debe tener el formato YYYY-MM-DD y ser válida.' };
    }
    if (!positiveInteger(payload.idMedioPago)) {
        return { error: 'El medio de pago no es válido.' };
    }
    if (payload.idCliente !== undefined && !positiveInteger(payload.idCliente)) {
        return { error: 'El cliente no es válido.' };
    }
    if (payload.idVenta !== undefined && !positiveInteger(payload.idVenta)) {
        return { error: 'La venta asociada no es válida.' };
    }
    if (payload.numeroFactura !== undefined) {
        if (typeof payload.numeroFactura !== 'string' || !payload.numeroFactura.trim()) {
            return { error: 'El número de factura no es válido.' };
        }
        if (payload.numeroFactura.trim().length > 20) {
            return { error: 'El número de factura no puede superar los 20 caracteres.' };
        }
    }
    if (payload.idVenta !== undefined && payload.numeroFactura !== undefined) {
        return { error: 'Enviá idVenta o numeroFactura, no ambos.' };
    }
    if (payload.observaciones !== undefined && payload.observaciones !== null) {
        if (typeof payload.observaciones !== 'string' || payload.observaciones.length > 200) {
            return { error: 'Las observaciones deben ser texto de hasta 200 caracteres.' };
        }
    }
    return {
        data: {
            fecha: payload.fecha,
            montoInformado: payload.montoInformado,
            observaciones: payload.observaciones?.trim() || null,
            idCliente: payload.idCliente,
            idVenta: payload.idVenta,
            numeroFactura: payload.numeroFactura?.trim(),
            idMedioPago: payload.idMedioPago,
        },
    };
}

export function validateCobranzaValidationPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { error: 'El cuerpo de la solicitud debe ser un objeto JSON.' };
    }

    const allowedFields = new Set(['montoValidado']);
    const unknownFields = Object.keys(payload).filter((field) => !allowedFields.has(field));
    if (unknownFields.length > 0) {
        return {
            error: 'La solicitud contiene campos no permitidos.',
            details: unknownFields,
        };
    }

    if (!validAmount(payload.montoValidado)) {
        return { error: 'El monto validado debe ser mayor a cero y tener hasta dos decimales.' };
    }

    const data = { montoValidado: payload.montoValidado };
    return { data };
}

export function validateCobranzaActionPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { error: 'El cuerpo de la solicitud debe ser un objeto JSON.' };
    }

    if (payload.accion === 'identificar') {
        const unknownFields = Object.keys(payload).filter((field) => !['accion', 'idVenta'].includes(field));
        if (unknownFields.length > 0) {
            return { error: 'La solicitud contiene campos no permitidos.', details: unknownFields };
        }
        if (!positiveInteger(payload.idVenta)) {
            return { error: 'Seleccioná una factura válida para identificar la cobranza.' };
        }
        return { data: { accion: 'identificar', idVenta: payload.idVenta } };
    }

    if (payload.accion === 'rechazar' || payload.accion === 'anular') {
        const unknownFields = Object.keys(payload).filter((field) => !['accion', 'motivo'].includes(field));
        if (unknownFields.length > 0) {
            return { error: 'La solicitud contiene campos no permitidos.', details: unknownFields };
        }
        if (typeof payload.motivo !== 'string' || !payload.motivo.trim() || payload.motivo.trim().length > 200) {
            return { error: 'El motivo es obligatorio y no puede superar los 200 caracteres.' };
        }
        return { data: { accion: payload.accion, motivo: payload.motivo.trim() } };
    }

    return { error: 'La acción solicitada no es válida.' };
}
