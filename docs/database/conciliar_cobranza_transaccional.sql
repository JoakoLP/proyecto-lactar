-- Actualiza una tabla cobranza existente y crea la función de conciliación.
-- Ejecutar en Supabase SQL Editor después del esquema base.

BEGIN;

ALTER TABLE public.cobranza
    ADD COLUMN IF NOT EXISTS "montoInformado" NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS "montoValidado" NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS "idCliente" INT;

UPDATE public.cobranza
SET "montoInformado" = "monto"
WHERE "montoInformado" IS NULL;

UPDATE public.cobranza AS cobranza
SET "idCliente" = pedido."idCliente"
FROM public.venta AS venta
JOIN public.pedido AS pedido
  ON pedido."idPedido" = venta."idPedido"
WHERE cobranza."idVenta" = venta."idVenta"
  AND cobranza."idCliente" IS NULL;

UPDATE public.cobranza AS cobranza
SET "montoValidado" = cobranza."monto"
WHERE cobranza."montoValidado" IS NULL
  AND cobranza."idEstadoCobranza" IN (
      SELECT estado."idEstadoCobranza"
      FROM public.estado_cobranza AS estado
      WHERE estado."nombre" IN ('Validada', 'Parcial', 'Con saldo a favor')
  );

ALTER TABLE public.cobranza
    ALTER COLUMN "montoInformado" SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname IN ('cobranza_idcliente_fkey', 'cobranza_idCliente_fkey')
          AND conrelid = 'public.cobranza'::regclass
    ) THEN
        ALTER TABLE public.cobranza
            ADD CONSTRAINT cobranza_idcliente_fkey
            FOREIGN KEY ("idCliente")
            REFERENCES public.cliente ("idCliente")
            ON UPDATE CASCADE;
    END IF;
END;
$$;

-- Un saldo negativo representa deuda. Conciliar suma el pago para reducirla.

CREATE OR REPLACE FUNCTION public.conciliar_cobranza_transaccional(
    p_id_cobranza INT,
    p_monto_validado NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cobranza public.cobranza%ROWTYPE;
    v_total_venta NUMERIC(10, 2);
    v_id_pedido INT;
    v_id_cliente INT;
    v_id_estado_pendiente INT;
    v_id_estado_parcial INT;
    v_id_estado_validada INT;
    v_id_estado_favor INT;
    v_suma_otros_pagos NUMERIC;
    v_saldo_pendiente NUMERIC(10, 2);
    v_estado_final INT;
    v_nombre_estado TEXT;
    v_saldo_favor NUMERIC(10, 2);
BEGIN
    IF p_id_cobranza IS NULL OR p_id_cobranza <= 0
       OR p_monto_validado IS NULL
       OR p_monto_validado <= 0
       OR p_monto_validado > 99999999.99
       OR p_monto_validado <> ROUND(p_monto_validado, 2) THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4002',
            MESSAGE = 'Los datos de conciliación no son válidos.';
    END IF;

    SELECT cobranza.*
    INTO v_cobranza
    FROM public.cobranza AS cobranza
    WHERE cobranza."idCobranza" = p_id_cobranza
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4001',
            MESSAGE = 'No se encontró la cobranza solicitada.';
    END IF;

    SELECT estado."idEstadoCobranza"
    INTO v_id_estado_pendiente
    FROM public.estado_cobranza AS estado
    WHERE estado."nombre" = 'Pendiente de validación';

    SELECT estado."idEstadoCobranza"
    INTO v_id_estado_parcial
    FROM public.estado_cobranza AS estado
    WHERE estado."nombre" = 'Parcial';

    SELECT estado."idEstadoCobranza"
    INTO v_id_estado_validada
    FROM public.estado_cobranza AS estado
    WHERE estado."nombre" = 'Validada';

    SELECT estado."idEstadoCobranza"
    INTO v_id_estado_favor
    FROM public.estado_cobranza AS estado
    WHERE estado."nombre" = 'Con saldo a favor';

    IF v_id_estado_pendiente IS NULL
       OR v_id_estado_parcial IS NULL
       OR v_id_estado_validada IS NULL
       OR v_id_estado_favor IS NULL THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4003',
            MESSAGE = 'Faltan estados requeridos para conciliar cobranzas.';
    END IF;

    IF v_cobranza."idEstadoCobranza" <> v_id_estado_pendiente THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4002',
            MESSAGE = 'La cobranza no está pendiente de conciliación.';
    END IF;

    IF v_cobranza."idVenta" IS NULL THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4002',
            MESSAGE = 'No se puede conciliar una cobranza sin una venta asociada.';
    END IF;

    SELECT venta."total", venta."idPedido"
    INTO v_total_venta, v_id_pedido
    FROM public.venta AS venta
    WHERE venta."idVenta" = v_cobranza."idVenta"
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4001',
            MESSAGE = 'No se encontró la venta asociada a la cobranza.';
    END IF;

    IF v_id_pedido IS NOT NULL THEN
        SELECT pedido."idCliente"
        INTO v_id_cliente
        FROM public.pedido AS pedido
        WHERE pedido."idPedido" = v_id_pedido;
    END IF;

    IF v_id_cliente IS NOT NULL
       AND v_cobranza."idCliente" IS NOT NULL
       AND v_id_cliente <> v_cobranza."idCliente" THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4002',
            MESSAGE = 'El cliente de la cobranza no coincide con el de la venta.';
    END IF;

    v_id_cliente := COALESCE(v_id_cliente, v_cobranza."idCliente");
    IF v_id_cliente IS NULL THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4002',
            MESSAGE = 'La cobranza no tiene un cliente asociado.';
    END IF;

    SELECT COALESCE(SUM(cobranza."montoValidado"), 0)
    INTO v_suma_otros_pagos
    FROM public.cobranza AS cobranza
    WHERE cobranza."idVenta" = v_cobranza."idVenta"
      AND cobranza."idCobranza" <> p_id_cobranza
      AND cobranza."idEstadoCobranza" IN (
          v_id_estado_validada,
          v_id_estado_parcial,
          v_id_estado_favor
      );

    v_saldo_pendiente := GREATEST(0, v_total_venta - v_suma_otros_pagos);

    IF p_monto_validado < v_saldo_pendiente THEN
        v_estado_final := v_id_estado_parcial;
        v_nombre_estado := 'Parcial';
        v_saldo_favor := 0;
    ELSIF p_monto_validado > v_saldo_pendiente THEN
        v_estado_final := v_id_estado_favor;
        v_nombre_estado := 'Con saldo a favor';
        v_saldo_favor := p_monto_validado - v_saldo_pendiente;
    ELSE
        v_estado_final := v_id_estado_validada;
        v_nombre_estado := 'Validada';
        v_saldo_favor := 0;
    END IF;

    UPDATE public.cliente
    SET "saldo" = COALESCE("saldo", 0)
        + (p_monto_validado - COALESCE(v_cobranza."montoValidado", 0))
    WHERE "idCliente" = v_id_cliente;

    UPDATE public.cobranza
    SET "idCliente" = v_id_cliente,
        "monto" = p_monto_validado,
        "montoValidado" = p_monto_validado,
        "idEstadoCobranza" = v_estado_final
    WHERE "idCobranza" = p_id_cobranza;

    RETURN jsonb_build_object(
        'idCobranza', p_id_cobranza,
        'idVenta', v_cobranza."idVenta",
        'idCliente', v_id_cliente,
        'montoValidado', p_monto_validado,
        'estado', v_nombre_estado,
        'saldoPendiente', GREATEST(0, v_total_venta - v_suma_otros_pagos - p_monto_validado),
        'saldoAFavor', v_saldo_favor
    );
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
