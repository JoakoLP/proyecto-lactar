-- Agregar condición comercial a clientes y habilitar la gestión de cobranzas: 
-- comprobantes, identificación, rechazo y anulación.
-- Configura el bucket privado y restringe las funciones transaccionales al servidor.
-- Ejecutar en Supabase SQL Editor después del esquema base y de
-- conciliar_cobranza_transaccional.sql, si todavía no se había aplicado.

BEGIN;

ALTER TABLE public.cliente
    ADD COLUMN IF NOT EXISTS "condicionComercial" VARCHAR(120);

ALTER TABLE public.cobranza
    ADD COLUMN IF NOT EXISTS "comprobantePath" TEXT,
    ADD COLUMN IF NOT EXISTS "motivoGestion" VARCHAR(200);

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'cobranza-comprobantes',
    'cobranza-comprobantes',
    FALSE,
    5242880,
    ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.gestionar_cobranza_transaccional(
    p_id_cobranza INT,
    p_accion TEXT,
    p_motivo TEXT,
    p_id_venta INT
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cobranza public.cobranza%ROWTYPE;
    v_id_cliente_venta INT;
    v_total_factura NUMERIC(10, 2);
    v_pagos_conciliados NUMERIC(10, 2);
    v_id_pendiente INT;
    v_id_no_identificada INT;
    v_id_rechazada INT;
    v_id_anulada INT;
    v_id_parcial INT;
    v_id_validada INT;
    v_id_favor INT;
BEGIN
    IF p_id_cobranza IS NULL OR p_id_cobranza <= 0
       OR p_accion IS NULL OR p_accion NOT IN ('identificar', 'rechazar', 'anular')
       OR (p_accion IN ('rechazar', 'anular') AND (p_motivo IS NULL OR LENGTH(BTRIM(p_motivo)) = 0 OR LENGTH(p_motivo) > 200))
       OR (p_accion = 'identificar' AND (p_id_venta IS NULL OR p_id_venta <= 0)) THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4002',
            MESSAGE = 'Los datos de gestión no son válidos.';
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

    SELECT
        MAX(estado."idEstadoCobranza") FILTER (WHERE estado."nombre" = 'Pendiente de validación'),
        MAX(estado."idEstadoCobranza") FILTER (WHERE estado."nombre" = 'No identificada'),
        MAX(estado."idEstadoCobranza") FILTER (WHERE estado."nombre" = 'Rechazada'),
        MAX(estado."idEstadoCobranza") FILTER (WHERE estado."nombre" = 'Anulada'),
        MAX(estado."idEstadoCobranza") FILTER (WHERE estado."nombre" = 'Parcial'),
        MAX(estado."idEstadoCobranza") FILTER (WHERE estado."nombre" = 'Validada'),
        MAX(estado."idEstadoCobranza") FILTER (WHERE estado."nombre" = 'Con saldo a favor')
    INTO
        v_id_pendiente,
        v_id_no_identificada,
        v_id_rechazada,
        v_id_anulada,
        v_id_parcial,
        v_id_validada,
        v_id_favor
    FROM public.estado_cobranza AS estado
    WHERE estado."nombre" IN (
        'Pendiente de validación',
        'No identificada',
        'Rechazada',
        'Anulada',
        'Parcial',
        'Validada',
        'Con saldo a favor'
    );

    IF v_id_pendiente IS NULL OR v_id_no_identificada IS NULL
       OR v_id_rechazada IS NULL OR v_id_anulada IS NULL
       OR v_id_parcial IS NULL OR v_id_validada IS NULL OR v_id_favor IS NULL THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P4003',
            MESSAGE = 'Faltan estados requeridos para gestionar cobranzas.';
    END IF;

    IF p_accion = 'identificar' THEN
        IF v_cobranza."idEstadoCobranza" <> v_id_no_identificada
           OR v_cobranza."idVenta" IS NOT NULL THEN
            RAISE EXCEPTION USING
                ERRCODE = 'P4002',
                MESSAGE = 'Solo se pueden identificar cobranzas que aún no tienen factura asociada.';
        END IF;

        SELECT venta."total", pedido."idCliente"
        INTO v_total_factura, v_id_cliente_venta
        FROM public.venta AS venta
        JOIN public.pedido AS pedido
          ON pedido."idPedido" = venta."idPedido"
        WHERE venta."idVenta" = p_id_venta
        FOR UPDATE OF venta;
        IF NOT FOUND THEN
            RAISE EXCEPTION USING
                ERRCODE = 'P4001',
                MESSAGE = 'No se encontró una factura asociada a un pedido.';
        END IF;
        IF v_id_cliente_venta IS DISTINCT FROM v_cobranza."idCliente" THEN
            RAISE EXCEPTION USING
                ERRCODE = 'P4002',
                MESSAGE = 'La factura seleccionada pertenece a otro cliente.';
        END IF;

        SELECT COALESCE(SUM(cobranza."montoValidado"), 0)
        INTO v_pagos_conciliados
        FROM public.cobranza AS cobranza
        WHERE cobranza."idVenta" = p_id_venta
          AND cobranza."idEstadoCobranza" IN (v_id_parcial, v_id_validada, v_id_favor);
        IF v_pagos_conciliados >= v_total_factura THEN
            RAISE EXCEPTION USING
                ERRCODE = 'P4002',
                MESSAGE = 'La factura seleccionada ya no tiene saldo pendiente.';
        END IF;

        UPDATE public.cobranza
        SET "idVenta" = p_id_venta,
            "idEstadoCobranza" = v_id_pendiente
        WHERE "idCobranza" = p_id_cobranza;
    ELSIF p_accion = 'rechazar' THEN
        IF v_cobranza."idEstadoCobranza" NOT IN (v_id_pendiente, v_id_no_identificada) THEN
            RAISE EXCEPTION USING
                ERRCODE = 'P4002',
                MESSAGE = 'Solo se pueden rechazar cobranzas no conciliadas.';
        END IF;

        UPDATE public.cobranza
        SET "idEstadoCobranza" = v_id_rechazada,
            "motivoGestion" = BTRIM(p_motivo)
        WHERE "idCobranza" = p_id_cobranza;
    ELSE
        IF v_cobranza."idEstadoCobranza" IN (v_id_anulada, v_id_rechazada) THEN
            RAISE EXCEPTION USING
                ERRCODE = 'P4002',
                MESSAGE = 'La cobranza ya fue anulada o rechazada.';
        END IF;

        IF v_cobranza."montoValidado" IS NOT NULL AND v_cobranza."idCliente" IS NULL THEN
            RAISE EXCEPTION USING
                ERRCODE = 'P4003',
                MESSAGE = 'No se pudo identificar el cliente cuyo saldo debe revertirse.';
        END IF;
        IF v_cobranza."montoValidado" IS NOT NULL THEN
            UPDATE public.cliente
            SET "saldo" = COALESCE("saldo", 0) - v_cobranza."montoValidado"
            WHERE "idCliente" = v_cobranza."idCliente";
            IF NOT FOUND THEN
                RAISE EXCEPTION USING
                    ERRCODE = 'P4003',
                    MESSAGE = 'No se pudo revertir el saldo del cliente.';
            END IF;
        END IF;

        UPDATE public.cobranza
        SET "idEstadoCobranza" = v_id_anulada,
            "motivoGestion" = BTRIM(p_motivo)
        WHERE "idCobranza" = p_id_cobranza;
    END IF;

    RETURN jsonb_build_object('idCobranza', p_id_cobranza, 'accion', p_accion);
END;
$$;

REVOKE ALL ON FUNCTION public.conciliar_cobranza_transaccional(INT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.conciliar_cobranza_transaccional(INT, NUMERIC) TO service_role;
REVOKE ALL ON FUNCTION public.gestionar_cobranza_transaccional(INT, TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gestionar_cobranza_transaccional(INT, TEXT, TEXT, INT) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
