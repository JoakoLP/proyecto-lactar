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
        'idUsuario',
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
    if (!positiveInteger(payload.idUsuario)) {
        return { error: 'El usuario que registra la cobranza es obligatorio.' };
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
            idUsuario: payload.idUsuario,
        },
    };
}

export function validateCobranzaValidationPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { error: 'El cuerpo de la solicitud debe ser un objeto JSON.' };
    }

    const unknownFields = Object.keys(payload).filter((field) => field !== 'montoValidado');
    if (unknownFields.length > 0) {
        return {
            error: 'La solicitud contiene campos no permitidos.',
            details: unknownFields,
        };
    }

    if (!validAmount(payload.montoValidado)) {
        return { error: 'El monto validado debe ser mayor a cero y tener hasta dos decimales.' };
    }

    return { data: { montoValidado: payload.montoValidado } };
}
