import type { Fila, TablaSemilla } from "./seed-datos.js";

/*
 * Invented attachments, histories and sub-supplier petitions over `seed-solicitudes.ts`. The coded
 * values (`tipoaccion`, `resultado`, `tipopeticion`, `resultadoevaluacion`) are the only ones the
 * legacy code writes at 26be0a2. No file exists behind the attachment names.
 */

const PERSONA = "Persona Prueba02";
const TECNICO = "Persona Prueba03";

/** Builds rows from a table of values: the first column is the id, numbered from 1. */
const filasDe = (columnas: readonly string[], valores: readonly Fila[string][][]): Fila[] =>
  valores.map((v, i) =>
    Object.fromEntries(columnas.map((c, n) => [c, n === 0 ? i + 1 : (v[n - 1] ?? null)])),
  );

const ADJUNTOS = filasDe(
  ["idadjunto", "idsolicitud", "etapawf", "nombrearchivo", "fechasubida", "tipoaccion"],
  [
    [1001, "REGISTRO", "pc-0142-propuesta.pdf", "2026-11-21 10:00:00", "Adjuntado"],
    [1001, "REGISTRO", "pc-0142-plano.pdf", "2026-11-21 10:05:00", "Adjuntado"],
    [1002, "VALIDACIÓN", "cdca-0089-informe.docx", "2026-12-16 12:00:00", "Generado"],
    [1004, "MODIFICACIÓN", "cdcasub-0019-plano.pdf", "2026-12-24 09:00:00", "Adjuntado"],
    [1005, "VALIDACIÓN", "pc-0118-v1.docx", "2026-11-03 09:00:00", "Generado"],
    [1005, "Cierre", "pc-0118-cierre-firmado.pdf", "2026-12-30 09:00:00", "Adjuntado"],
  ],
).map((f) => ({ ...f, usuariosubida: PERSONA, descripcion: `Adjunto de la etapa ${f.etapawf}` }));

/** 1005 goes through every state and returns once to MODIFICACIÓN, so a state is visited twice. */
const LOG_ESTADOS = filasDe(
  [
    "idlogestado",
    "idsolicitud",
    "idestadoanterior",
    "idestadonuevo",
    "fechatransicion",
    "usuariotransicion",
  ],
  [
    [1001, 1, 2, "2026-12-21 10:00:00", PERSONA],
    [1002, 1, 2, "2026-11-12 09:00:00", PERSONA],
    [1002, 2, 3, "2026-11-14 09:00:00", PERSONA],
    [1002, 3, 4, "2026-12-01 09:00:00", TECNICO],
    [1002, 4, 5, "2026-12-16 12:00:00", PERSONA],
    [1003, 1, 2, "2026-12-22 09:00:00", PERSONA],
    [1003, 2, 3, "2026-12-27 09:00:00", PERSONA],
    [1004, 1, 2, "2026-12-03 09:00:00", PERSONA],
    [1004, 2, 3, "2026-12-05 09:00:00", PERSONA],
    [1004, 3, 4, "2026-12-15 09:00:00", TECNICO],
    [1004, 4, 3, "2026-12-18 09:00:00", PERSONA],
    [1004, 3, 4, "2026-12-24 09:00:00", TECNICO],
    [1005, 1, 2, "2026-10-06 09:00:00", PERSONA],
    [1005, 2, 3, "2026-10-08 09:00:00", PERSONA],
    [1005, 3, 4, "2026-10-28 09:00:00", TECNICO],
    [1005, 4, 5, "2026-11-02 09:00:00", PERSONA],
    [1005, 5, 6, "2026-11-04 09:00:00", PERSONA],
    [1005, 6, 4, "2026-11-20 09:00:00", PERSONA],
    [1005, 4, 5, "2026-11-25 09:00:00", PERSONA],
    [1005, 5, 6, "2026-11-26 09:00:00", PERSONA],
    [1005, 6, 7, "2026-12-15 09:00:00", PERSONA],
    [1005, 7, 8, "2026-12-30 09:00:00", PERSONA],
    [1006, 1, 2, "2026-10-22 09:00:00", PERSONA],
    [1006, 2, 9, "2026-12-28 09:00:00", PERSONA],
  ],
);

/** Samples, not the whole trail. The Access stores '' when nobody impersonates; the column also allows null. */
const LOG_CAMBIOS = filasDe(
  [
    "idlogcambio",
    "fechahora",
    "usuario",
    "suplantadopor",
    "tabla",
    "registro",
    "campo",
    "valoranterior",
    "valornuevo",
    "tipooperacion",
  ],
  [
    [
      "2026-12-21 10:00:00",
      PERSONA,
      "",
      "tbSolicitudes",
      1001,
      "idEstadoInterno",
      "1 (PRE-REGISTRO)",
      "2 (REGISTRO)",
      "TRANSICIÓN_WF",
    ],
    [
      "2026-12-18 09:00:00",
      PERSONA,
      "Persona Prueba01",
      "tbSolicitudes",
      1004,
      "idEstadoInterno",
      "4 (MODIFICACIÓN)",
      "3 (DESARROLLO TÉCNICO)",
      "RECHAZO CALIDAD: Falta actualizar el plano de la placa",
    ],
    [
      "2026-12-20 09:00:00",
      TECNICO,
      "",
      "tbDatosCDCASUB",
      1004,
      "impactoCoste",
      "...",
      "Actualizado",
      "EDICION_TECNICA",
    ],
    [
      "2026-12-28 12:00:00",
      "Persona Prueba09",
      null,
      "tbDatosCDCA",
      1002,
      "observacionesRAC",
      `<b>Falta</b> el ensayo.\r\n${"Observación larga inventada. ".repeat(100)}`,
      "",
      "DESHACER RECHAZO",
    ],
  ],
);

const LOG_ERRORES = filasDe(
  [
    "idlogerror",
    "fechahora",
    "usuario",
    "suplantadopor",
    "modulo",
    "procedimiento",
    "numeroerror",
    "descripcionerror",
    "contexto",
  ],
  [
    [
      "2026-12-21 11:00:00",
      TECNICO,
      "",
      "AdjuntosServicio.GuardarAdjuntoDesdeArchivo",
      "GuardarAdjuntoDesdeArchivo",
      513,
      "El archivo de origen no existe: C:\\Pruebas\\plano-inventado.pdf",
      "\r\n   en AdjuntosServicio.GuardarAdjuntoDesdeArchivo",
    ],
    [
      "2026-12-22 09:00:00",
      PERSONA,
      "Persona Prueba01",
      "WorkflowServicio",
      "GenerarHTML_VisualizadorDeEstado",
      91,
      "Error en línea 0 — Variable de objeto o bloque With no establecido",
      "",
    ],
    [
      "2026-12-23 09:00:00",
      "Persona Prueba09",
      null,
      "SolicitudRepositorio.GuardarSolicitud",
      "cmdGuardar_Click",
      3146,
      `Error #3146: <b>ODBC</b>: error en la llamada.\r\n${"Detalle largo inventado. ".repeat(100)}`,
      "Formulario activo: frmGestionSolicitud",
    ],
  ],
);

const RECHAZOS: readonly Fila[] = [
  {
    idrechazo: 1,
    idsolicitud: 1004,
    fecharechazo: "2026-12-18 09:00:00",
    motivoprincipal: "Falta actualizar el plano de la placa",
    areaafectada: "Diseño",
    comentarios: "Se pide adjuntar el plano actualizado (datos inventados).",
    usuariorechazo: PERSONA,
    esactivo: -1,
  },
];

const CANCELACIONES: readonly Fila[] = [
  {
    idcancelacion: 1,
    idsolicitud: 1006,
    idestadoanterior: 2,
    motivo: "Rechazada por Calidad (datos inventados).",
    fechacancelacion: "2026-12-28 09:00:00",
    usuariocancelacion: PERSONA,
  },
];

/** Two rounds with the RAC: the first one with remarks, the second one approved. */
const VALIDACIONES = filasDe(
  ["id", "fechaenvio", "fecharecepcion", "resultado", "comentarios", "idadjunto"],
  [
    [
      "2026-11-04 09:00:00",
      "2026-11-20 09:00:00",
      "COMENTARIOS",
      "Falta el ensayo (inventado).",
      5,
    ],
    ["2026-11-26 09:00:00", "2026-12-15 09:00:00", "APROBADO", null, null],
  ],
).map((f) => ({ ...f, idsolicitud: 1005, ordinal: f.id ?? null, usuario: PERSONA }));

/** One linked to a solicitud, one approved and still pending to link, and one rejected. */
const PETICIONES_SUB = filasDe(
  [
    "idpeticionsub",
    "idexpediente",
    "idsuministrador",
    "tipopeticion",
    "resultadoevaluacion",
    "idsolicitud",
    "fechacreacion",
  ],
  [
    [412, 3, "PCSUB", "APROBADA", 1003, "2026-12-19 09:00:00"],
    [210, 4, "CDCASUB", "APROBADA", null, "2026-12-22 09:00:00"],
    [412, 3, "CDCASUB", "RECHAZADA", null, "2026-12-26 09:00:00"],
  ],
).map((f) => ({ ...f, usuariocreacion: PERSONA }));

const PETICIONES_SUB_ADJUNTOS: readonly Fila[] = [
  {
    idpeticionsubadjunto: 1,
    idpeticionsub: 1,
    nombrearchivo: "peticion-1-original.pdf",
    fechasubida: "2026-12-19 09:05:00",
    usuariosubida: PERSONA,
  },
];

export const TABLAS_HISTORIAL: readonly TablaSemilla[] = [
  { tabla: "condor_legacy.tbadjuntos", filas: ADJUNTOS, identidad: "idadjunto" },
  { tabla: "condor_legacy.tblogestados", filas: LOG_ESTADOS, identidad: "idlogestado" },
  { tabla: "condor_legacy.tblogcambios", filas: LOG_CAMBIOS, identidad: "idlogcambio" },
  { tabla: "condor_legacy.tblogerrores", filas: LOG_ERRORES, identidad: "idlogerror" },
  { tabla: "condor_legacy.tbrechazos", filas: RECHAZOS, identidad: "idrechazo" },
  { tabla: "condor_legacy.tbcancelaciones", filas: CANCELACIONES, identidad: "idcancelacion" },
  { tabla: "condor_legacy.tbvalidacionrevision", filas: VALIDACIONES, identidad: "id" },
  { tabla: "condor_legacy.tbpeticionessub", filas: PETICIONES_SUB, identidad: "idpeticionsub" },
  {
    tabla: "condor_legacy.tbpeticionessubadjuntos",
    filas: PETICIONES_SUB_ADJUNTOS,
    identidad: "idpeticionsubadjunto",
  },
];
