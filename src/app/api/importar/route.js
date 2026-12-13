import crypto from "node:crypto";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { supabase } from "@/services/supabase";
import { apiError, apiSuccess } from "@/utils/apiResponse";
import { requireAuth } from "@/utils/authServer";
import { hashPassword } from "@/utils/password";
import { ROLES } from "@/utils/permissions";
import {
  ENTIDADES_IMPORTACION,
  validateImportRows,
} from "@/utils/importacionValidation";

export const dynamic = "force-dynamic";

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

async function parseUploadedFile(file) {
  const fileName = (file.name || "").toLowerCase();
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (fileName.endsWith(".csv")) {
    const text = buffer.toString("utf-8").replace(/^\uFEFF/, "");
    const parsed = Papa.parse(text, {
      header: true,
      skipEmptyLines: "greedy",
    });

    if (parsed.errors?.length > 0) {
      return {
        error: `Error al parsear el CSV en fila ${parsed.errors[0].row ?? "?"}: ${parsed.errors[0].message}`,
      };
    }

    return { rows: parsed.data ?? [] };
  }

  if (fileName.endsWith(".xlsx") || fileName.endsWith(".xls")) {
    try {
      const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        return { error: "El archivo Excel no contiene hojas." };
      }
      const worksheet = workbook.Sheets[firstSheetName];
      const rows = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
      return { rows };
    } catch {
      return {
        error:
          "No se pudo leer el archivo Excel. Verificá que el formato sea válido (.xlsx o .xls).",
      };
    }
  }

  return {
    error: "Formato de archivo no soportado. Solo se admiten archivos .csv, .xls o .xlsx.",
  };
}

async function importClientes(validRows) {
  const cuits = validRows.map((r) => r.record.cuit);
  const { data: existentes, error: queryError } = await supabase
    .from("cliente")
    .select("cuit")
    .in("cuit", cuits);

  if (queryError) {
    return {
      error: "Error al verificar clientes existentes en la base de datos.",
      status: 500,
      details: queryError.message,
    };
  }

  const existingCuits = new Set((existentes ?? []).map((c) => c.cuit));
  const toInsert = [];
  const omitidos = [];

  for (const row of validRows) {
    if (existingCuits.has(row.record.cuit)) {
      omitidos.push({
        fila: row.fila,
        identificador: row.record.cuit,
        motivo: "Ya existe un cliente registrado con ese CUIT.",
      });
    } else {
      toInsert.push(row.record);
    }
  }

  let insertados = [];
  if (toInsert.length > 0) {
    const { data, error: insertError } = await supabase
      .from("cliente")
      .insert(toInsert)
      .select("idCliente, razonSocial, cuit, condicionComercial, activo");

    if (insertError) {
      return {
        error: "Error al insertar los clientes en la base de datos.",
        status: insertError.code === "23505" ? 409 : 500,
        details: insertError.message,
      };
    }
    insertados = data ?? [];
  }

  return { insertados, omitidos };
}

async function importProductos(validRows) {
  const { data: existentes, error: queryError } = await supabase
    .from("producto")
    .select("nombre");

  if (queryError) {
    return {
      error: "Error al verificar productos existentes en la base de datos.",
      status: 500,
      details: queryError.message,
    };
  }

  const existingNames = new Set(
    (existentes ?? []).map((p) => p.nombre.toLowerCase())
  );
  const toInsert = [];
  const omitidos = [];

  for (const row of validRows) {
    if (existingNames.has(row.record.nombre.toLowerCase())) {
      omitidos.push({
        fila: row.fila,
        identificador: row.record.nombre,
        motivo: "Ya existe un producto registrado con ese nombre.",
      });
    } else {
      toInsert.push(row.record);
    }
  }

  let insertados = [];
  if (toInsert.length > 0) {
    const { data, error: insertError } = await supabase
      .from("producto")
      .insert(toInsert)
      .select("idProducto, nombre, precioBase, tiempoMaduracion, rendimientoEsperado");

    if (insertError) {
      return {
        error: "Error al insertar los productos en la base de datos.",
        status: insertError.code === "23505" ? 409 : 500,
        details: insertError.message,
      };
    }
    insertados = data ?? [];
  }

  return { insertados, omitidos };
}

async function importUsuarios(validRows) {
  const { data: existentes, error: queryError } = await supabase
    .from("usuario")
    .select("nombreUsuario, email");

  if (queryError) {
    return {
      error: "Error al verificar usuarios existentes en la base de datos.",
      status: 500,
      details: queryError.message,
    };
  }

  const existingUsernames = new Set(
    (existentes ?? []).map((u) => u.nombreUsuario.toLowerCase())
  );
  const existingEmails = new Set(
    (existentes ?? []).map((u) => u.email.toLowerCase())
  );

  const toInsert = [];
  const omitidos = [];
  let usuariosConPasswordProvisoria = 0;

  for (const row of validRows) {
    const usernameExists = existingUsernames.has(
      row.record.nombreUsuario.toLowerCase()
    );
    const emailExists = existingEmails.has(row.record.email.toLowerCase());

    if (usernameExists || emailExists) {
      omitidos.push({
        fila: row.fila,
        identificador: row.record.nombreUsuario,
        motivo: usernameExists
          ? "Ya existe un usuario con ese nombre de usuario."
          : "Ya existe un usuario con ese correo electrónico.",
      });
      continue;
    }

    const plainPassword =
      row.plainPassword || crypto.randomBytes(12).toString("base64url");
    if (row.usedDefaultPassword) {
      usuariosConPasswordProvisoria += 1;
    }

    const passwordHash = await hashPassword(plainPassword);
    toInsert.push({
      ...row.record,
      password: passwordHash,
    });
  }

  let insertados = [];
  if (toInsert.length > 0) {
    const { data, error: insertError } = await supabase
      .from("usuario")
      .insert(toInsert)
      .select("idUsuario, nombreUsuario, nombre, apellido, email, activo, rol(idRol, nombre)");

    if (insertError) {
      return {
        error: "Error al insertar los usuarios en la base de datos.",
        status: insertError.code === "23505" ? 409 : 500,
        details: insertError.message,
      };
    }
    insertados = data ?? [];
  }

  return { insertados, omitidos, usuariosConPasswordProvisoria };
}

async function importCobranzas(validRows, idUsuario) {
  const cuitValues = [...new Set(validRows.map((row) => row.record.cuit))];
  const invoiceValues = [
    ...new Set(validRows.map((row) => row.record.numeroFactura).filter(Boolean)),
  ];

  const [clientesResult, ventasResult, estadosResult] = await Promise.all([
    supabase.from("cliente").select("idCliente, cuit, activo").in("cuit", cuitValues),
    invoiceValues.length > 0
      ? supabase
          .from("venta")
          .select("idVenta, numeroFactura, total, idPedido")
          .in("numeroFactura", invoiceValues)
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("estado_cobranza")
      .select("idEstadoCobranza, nombre")
      .in("nombre", ["Pendiente de validación", "No identificada"]),
  ]);

  if (clientesResult.error) {
    return {
      error: "Error al verificar los clientes de las cobranzas.",
      status: 500,
      details: clientesResult.error.message,
    };
  }
  if (ventasResult.error) {
    return {
      error: "Error al verificar las facturas de las cobranzas.",
      status: 500,
      details: ventasResult.error.message,
    };
  }
  if (estadosResult.error) {
    return {
      error: "No se pudieron consultar los estados de cobranza.",
      status: 500,
      details: estadosResult.error.message,
    };
  }

  const estadosByNombre = new Map(
    (estadosResult.data ?? []).map((estado) => [estado.nombre, estado.idEstadoCobranza])
  );
  const idEstadoPendiente = estadosByNombre.get("Pendiente de validación");
  const idEstadoNoIdentificada = estadosByNombre.get("No identificada");
  if (!idEstadoPendiente || !idEstadoNoIdentificada) {
    return {
      error: "Faltan estados requeridos para importar cobranzas en el catálogo.",
      status: 500,
    };
  }

  const clientesByCuit = new Map(
    (clientesResult.data ?? []).map((cliente) => [String(cliente.cuit).trim(), cliente])
  );
  const ventasByNumeroFactura = new Map(
    (ventasResult.data ?? []).map((venta) => [venta.numeroFactura, venta])
  );
  const pedidoIds = [
    ...new Set((ventasResult.data ?? []).map((venta) => venta.idPedido).filter(Boolean)),
  ];
  const ventaIds = [...new Set((ventasResult.data ?? []).map((venta) => venta.idVenta))];

  let pedidosById = new Map();
  if (pedidoIds.length > 0) {
    const { data: pedidos, error: pedidosError } = await supabase
      .from("pedido")
      .select("idPedido, idCliente")
      .in("idPedido", pedidoIds);
    if (pedidosError) {
      return {
        error: "Error al verificar los clientes asociados a las facturas.",
        status: 500,
        details: pedidosError.message,
      };
    }
    pedidosById = new Map((pedidos ?? []).map((pedido) => [pedido.idPedido, pedido]));
  }

  let cobranzasPorVenta = [];
  if (ventaIds.length > 0) {
    const { data: cobranzas, error: cobranzasError } = await supabase
      .from("cobranza")
      .select("idVenta, montoValidado, estado:estado_cobranza(nombre)")
      .in("idVenta", ventaIds);
    if (cobranzasError) {
      return {
        error: "Error al verificar los pagos existentes de las facturas.",
        status: 500,
        details: cobranzasError.message,
      };
    }
    cobranzasPorVenta = cobranzas ?? [];
  }

  const estadosConSaldo = new Set(["Validada", "Parcial", "Con saldo a favor"]);
  const pagosValidadosByVenta = new Map();
  for (const cobranza of cobranzasPorVenta) {
    if (!estadosConSaldo.has(cobranza.estado?.nombre)) continue;
    const total = pagosValidadosByVenta.get(cobranza.idVenta) ?? 0;
    pagosValidadosByVenta.set(
      cobranza.idVenta,
      total + Number(cobranza.montoValidado || 0)
    );
  }

  const errors = [];
  const toInsert = [];
  for (const row of validRows) {
    const cliente = clientesByCuit.get(row.record.cuit);
    if (!cliente) {
      errors.push({
        fila: row.fila,
        campo: "cuit",
        mensaje: "No existe un cliente registrado con ese CUIT.",
      });
      continue;
    }
    if (Number(cliente.activo) !== 1) {
      errors.push({
        fila: row.fila,
        campo: "cuit",
        mensaje: "El CUIT corresponde a un cliente inactivo.",
      });
      continue;
    }

    const venta = row.record.numeroFactura
      ? ventasByNumeroFactura.get(row.record.numeroFactura)
      : null;
    if (row.record.numeroFactura && !venta) {
      errors.push({
        fila: row.fila,
        campo: "numeroFactura",
        mensaje: "No existe una venta con ese número de factura.",
      });
      continue;
    }
    if (
      venta &&
      (pagosValidadosByVenta.get(venta.idVenta) ?? 0) >= Number(venta.total)
    ) {
      errors.push({
        fila: row.fila,
        campo: "numeroFactura",
        mensaje: "La factura seleccionada ya no tiene saldo pendiente.",
      });
      continue;
    }

    const pedido = venta?.idPedido ? pedidosById.get(venta.idPedido) : null;
    if (pedido && pedido.idCliente !== cliente.idCliente) {
      errors.push({
        fila: row.fila,
        campo: "cuit",
        mensaje: "El CUIT no coincide con el cliente asociado a la factura.",
      });
      continue;
    }

    toInsert.push({
      fecha: row.record.fecha,
      monto: row.record.montoInformado,
      montoInformado: row.record.montoInformado,
      montoValidado: null,
      observaciones: row.record.observaciones,
      idCliente: cliente.idCliente,
      idVenta: venta?.idVenta ?? null,
      idMedioPago: row.record.idMedioPago,
      idEstadoCobranza: venta ? idEstadoPendiente : idEstadoNoIdentificada,
      idUsuario,
    });
  }

  if (errors.length > 0) return { validationErrors: errors };

  const { data, error } = await supabase
    .from("cobranza")
    .insert(toInsert)
    .select("idCobranza, fecha, montoInformado");

  if (error) {
    return {
      error: "No se pudieron importar las cobranzas.",
      status: error.code === "23503" ? 400 : 500,
      details: error.message,
    };
  }

  return { insertados: data ?? [], omitidos: [] };
}

export async function POST(request) {
  const auth = await requireAuth(request, { roles: [ROLES.ADMIN] });
  if (auth.errorResponse) return auth.errorResponse;

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return apiError(
      "La solicitud debe enviarse como multipart/form-data con los campos 'entidad' y 'file'.",
      400
    );
  }

  const entidad = String(formData.get("entidad") || "")
    .trim()
    .toLowerCase();
  const file = formData.get("file");

  if (!ENTIDADES_IMPORTACION.includes(entidad)) {
    return apiError(
      `Entidad inválida. Valores permitidos: ${ENTIDADES_IMPORTACION.join(", ")}.`,
      400
    );
  }

  if (!file || typeof file.arrayBuffer !== "function") {
    return apiError("Debe adjuntar un archivo .csv o .xlsx para importar.", 400);
  }

  if (file.size === 0) {
    return apiError("El archivo adjunto está vacío.", 400);
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return apiError("El archivo supera el tamaño máximo permitido de 5 MB.", 400);
  }

  const parsed = await parseUploadedFile(file);
  if (parsed.error) {
    return apiError(parsed.error, 400);
  }

  try {
    const context = {};
    if (entidad === "usuarios") {
      const { data: roles, error: rolesError } = await supabase
        .from("rol")
        .select("idRol, nombre");
      if (rolesError) {
        return apiError(
          "No se pudieron consultar los roles configurados en Supabase.",
          500,
          rolesError.message
        );
      }
      context.rolesByName = new Map(
        (roles ?? []).map((r) => [r.nombre.toLowerCase(), r.idRol])
      );
      context.rolesById = new Map((roles ?? []).map((r) => [r.idRol, r.nombre]));
    } else if (entidad === "cobranzas") {
      const { data: mediosPago, error: mediosPagoError } = await supabase
        .from("medio_pago")
        .select("idMedioPago, nombre");
      if (mediosPagoError) {
        return apiError(
          "No se pudieron consultar los medios de pago configurados.",
          500,
          mediosPagoError.message
        );
      }
      context.mediosPagoByNombre = new Map(
        (mediosPago ?? []).map((medio) => [
          medio.nombre.toLowerCase(),
          medio.idMedioPago,
        ])
      );
    }

    const { validRows, errors, structureError } = validateImportRows(
      entidad,
      parsed.rows,
      context
    );
    if (structureError) {
      return apiError(structureError.error, 400, {
        tipo: "estructura_invalida",
        entidadSeleccionada: entidad,
        entidadDetectada: structureError.entidadDetectada,
        faltantes: structureError.faltantes,
        noReconocidas: structureError.noReconocidas,
        errores: errors,
      });
    }
    if (errors.length > 0) {
      return apiError(
        `Se encontraron ${errors.length} error(es) de validación contra el esquema de '${entidad}'. No se importó ningún registro.`,
        400,
        {
          totalFilas: parsed.rows.length,
          totalErrores: errors.length,
          errores: errors.slice(0, 50),
        }
      );
    }

    let result;
    if (entidad === "clientes") {
      result = await importClientes(validRows);
    } else if (entidad === "productos") {
      result = await importProductos(validRows);
    } else if (entidad === "usuarios") {
      result = await importUsuarios(validRows);
    } else {
      result = await importCobranzas(validRows, auth.user.idUsuario);
    }

    if (result.validationErrors?.length > 0) {
      return apiError(
        `Se encontraron ${result.validationErrors.length} error(es) al verificar los clientes o facturas. No se importó ninguna cobranza.`,
        400,
        {
          totalFilas: parsed.rows.length,
          totalErrores: result.validationErrors.length,
          errores: result.validationErrors.slice(0, 50),
        }
      );
    }

    if (result.error) {
      return apiError(result.error, result.status, result.details ?? null);
    }

    const insertadosCount = result.insertados.length;
    const omitidosCount = result.omitidos.length;

    const mensaje =
      entidad === "cobranzas"
        ? `Se importaron ${insertadosCount} cobranza(s) para revisión. No se modificaron los saldos de los clientes.`
        : insertadosCount > 0
          ? `Importación de ${entidad} completada: ${insertadosCount} registro(s) insertado(s)${
              omitidosCount > 0 ? ` y ${omitidosCount} omitido(s) por existir previamente` : ""
            }.`
          : `No se insertaron registros nuevos: los ${omitidosCount} registro(s) del archivo ya existían en la base de datos.`;

    return apiSuccess(
      {
        entidad,
        totalFilas: parsed.rows.length,
        insertados: insertadosCount,
        omitidos: omitidosCount,
        detallesOmitidos: result.omitidos,
        usuariosConPasswordProvisoria: result.usuariosConPasswordProvisoria ?? 0,
      },
      mensaje,
      insertadosCount > 0 ? 201 : 200
    );
  } catch (error) {
    return apiError(
      "Error interno al procesar la importación.",
      500,
      error.message
    );
  }
}
