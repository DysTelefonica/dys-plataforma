import { z } from "zod";

/*
 * Gestor E2E (legacy `Form_FormE2EGestionEnlaces`, `FormE2EGestionEnlacesLogic.bas` y
 * `E2EColaHtmlSnapshot.bas`): lista de enlaces, «Exportar a E2E ahora», «Generar JSON», «Desvincular» y
 * panel de la cola. Solo para personas tramitadoras (el `EsAdministrador` del legacy, `.cls:203`).
 */

/** El combo «Modo» del legacy (`ConstruirSqlFiltrar`, `:461-468`): Activos (por defecto), Histórico y Todos. */
export const MODOS_ENLACES = ["activos", "historico", "todos"] as const;
export type ModoEnlaces = (typeof MODOS_ENLACES)[number];

/** `GET /api/e2e/enlaces`: modo y texto de «Palabra de búsqueda». */
export const consultaEnlacesSchema = z.strictObject({
  modo: z.enum(MODOS_ENLACES).default("activos"),
  q: z.string().trim().max(200).optional(),
});
export type ConsultaEnlaces = z.infer<typeof consultaEnlacesSchema>;

/** Una fila de la lista de enlaces: un enlace de una raíz (`TbE2EEnlaces` ⨝ `TbExpedientes`). */
export const filaEnlaceSchema = z.object({
  idEnlace: z.number().int(),
  idExpediente: z.number().int(),
  codExp: z.string().nullable(),
  nemotecnico: z.string().nullable(),
  titulo: z.string().nullable(),
  /** `TbE2EEnlaces.OrdinalE2E`. */
  ordinal: z.number().int().nullable(),
  /** `YYYY-MM-DD HH:MM:SS`, hora de Madrid. */
  fechaAlta: z.string(),
  fechaBaja: z.string().nullable(),
  /** El `MotivoBaja` real (el legacy dejaba la columna «Motivo» siempre vacía). */
  motivoBaja: z.string().nullable(),
  /** Hijos directos (`ContarDescendientes`, `FormE2EGestionEnlacesLogic.bas:644-669`: «Familia: N hijos»). */
  hijos: z.number().int().nonnegative(),
});
export type FilaEnlace = z.infer<typeof filaEnlaceSchema>;

export const listaEnlacesSchema = z.object({
  modo: z.enum(MODOS_ENLACES),
  filas: z.array(filaEnlaceSchema),
});
export type ListaEnlaces = z.infer<typeof listaEnlacesSchema>;

/** Un miembro de la familia de un enlace, en el orden del legacy (raíz, hijos por ordinal e id, en anchura). */
export const miembroFamiliaSchema = z.object({
  idExpediente: z.number().int(),
  idPadre: z.number().int().nullable(),
  /** 0 = la raíz. */
  nivel: z.number().int().nonnegative(),
  tipo: z.enum(["acuerdo_marco", "lote", "basado", "expediente"]).nullable(),
  nemotecnico: z.string().nullable(),
  titulo: z.string().nullable(),
  /** `TbExpedientes.OrdinalE2E`: nulo si no está enlazado. */
  ordinal: z.number().int().nullable(),
  /** Tiene un enlace vivo. */
  enlazado: z.boolean(),
});
export type MiembroFamilia = z.infer<typeof miembroFamiliaSchema>;

/** `GET /api/e2e/enlaces/:id/familia`. */
export const familiaE2eSchema = z.object({
  raiz: z.number().int(),
  miembros: z.array(miembroFamiliaSchema),
  /** Cuántos miembros desvincularía «Desvincular» (los de enlace vivo): el número de la confirmación. */
  enlazados: z.number().int().nonnegative(),
});
export type FamiliaE2e = z.infer<typeof familiaE2eSchema>;

/** `POST /api/expedientes/:id/e2e/exportar`. */
export const respuestaExportarSchema = z.object({
  idCola: z.number().int(),
  /** La raíz de la familia, a la que se asocia la fila. */
  idExpediente: z.number().int(),
  ordinal: z.number().int(),
  /** Miembros de la familia que lleva el JSON. */
  miembros: z.number().int().positive(),
  mensaje: z.string(),
});
export type RespuestaExportar = z.infer<typeof respuestaExportarSchema>;

/** `POST /api/expedientes/:id/e2e/desvincular`. */
export const respuestaDesvincularGestorSchema = z.object({
  accion: z.literal("desvincular"),
  /** Enlaces vivos de la familia dados de baja. */
  cantidad: z.number().int().positive(),
  enlazado: z.literal(false),
  mensaje: z.string(),
});
export type RespuestaDesvincularGestor = z.infer<typeof respuestaDesvincularGestorSchema>;

/** Una fila de la sección AYER (`E2EColaHtmlSnapshot_QueryAyer`, `:217-265`). */
export const filaColaAyerSchema = z.object({
  idCola: z.number().int(),
  idExpediente: z.number().int(),
  ordinal: z.number().int(),
  estado: z.string(),
  estadoImportacion: z.string(),
  fechaProcesado: z.string().nullable(),
  fechaVerificacion: z.string().nullable(),
  motivoFallo: z.string().nullable(),
});
export type FilaColaAyer = z.infer<typeof filaColaAyerSchema>;

/** Una fila de la sección AHORA (`E2EColaHtmlSnapshot_QueryAhora`, `:273-310`). */
export const filaColaAhoraSchema = z.object({
  idCola: z.number().int(),
  idExpediente: z.number().int(),
  /** El de la fila de la cola (el legacy mostraba `TbExpedientes.OrdinalE2E`: defecto anotado). */
  ordinal: z.number().int(),
  nemotecnico: z.string().nullable(),
  estado: z.string(),
  tipoOrigen: z.string(),
  fechaDeteccion: z.string(),
  fechaProcesado: z.string().nullable(),
});
export type FilaColaAhora = z.infer<typeof filaColaAhoraSchema>;

/** `GET /api/e2e/cola`: el panel de cola, con los contadores del legacy (`CalcularTotalesAyer/Ahora`, `:425-477`). */
export const panelColaSchema = z.object({
  /** `YYYY-MM-DD HH:MM:SS`, hora de Madrid. */
  generadoEl: z.string(),
  ayer: z.object({
    /** El día natural anterior en Madrid, `YYYY-MM-DD`. */
    dia: z.string(),
    totales: z.object({
      total: z.number().int().nonnegative(),
      /** `Estado = 'Pendiente'`. */
      pendientes: z.number().int().nonnegative(),
      /** `EstadoImportacion = 'Procesado'`. */
      procesadas: z.number().int().nonnegative(),
      /** `EstadoImportacion = 'Fallido'`. */
      fallidas: z.number().int().nonnegative(),
    }),
    filas: z.array(filaColaAyerSchema),
  }),
  ahora: z.object({
    totales: z.object({
      total: z.number().int().nonnegative(),
      pendiente: z.number().int().nonnegative(),
      enviado: z.number().int().nonnegative(),
      error: z.number().int().nonnegative(),
      auto: z.number().int().nonnegative(),
      manual: z.number().int().nonnegative(),
    }),
    /** Minutos que lleva esperando la fila «Pendiente» más antigua de toda la cola; nulo si no hay ninguna. */
    esperaMinutos: z.number().int().nonnegative().nullable(),
    filas: z.array(filaColaAhoraSchema),
  }),
});
export type PanelCola = z.infer<typeof panelColaSchema>;

/** Las filas que muestra la sección AHORA (`DEFAULT_TOP_N`, `E2EColaHtmlSnapshot.bas:27`). */
export const FILAS_COLA_AHORA = 50;

export const MENSAJES_GESTOR_E2E = {
  soloPerfil: "Solo las personas tramitadoras pueden usar el Gestor E2E.",
  noVinculado: "Expediente no vinculado a E2E",
  sinLanzadera:
    "No se puede completar la operación: su cuenta no tiene identificador de la Lanzadera y la cola de E2E lo registra. No se ha cambiado nada.",
  /** Adaptación de `ManualE2EExport`/`EncolarExportacionE2E` (`FormE2EGestionEnlacesLogic.bas:202`): «encolado», no «enviado». */
  exportado:
    "JSON generado y encolado para su exportación: lo entregará el siguiente ciclo del proceso de E2E.",
} as const;

/** El MsgBox de Desvincular del Gestor (`Form_FormE2EGestionEnlaces.cls:101`). */
export const mensajeDesvincularGestor = (id: number): string =>
  `Expediente ${id} y toda su familia desvinculados de E2E`;

/** `Form_FormE2EGestionEnlaces.cls:98`: el motivo de baja del Gestor (el de la búsqueda es «Manual desde Gestión»). */
export const MOTIVO_BAJA_GESTOR = "Baja desde form de Gestión";

/**
 * Los valores terminales de `TbE2ECola.EstadoImportacion` (Text(20), NOT NULL, `'Pendiente'` por defecto): exactamente
 * `'Procesado'` y `'Fallido'`, los que escribe el verificador de Automatización (`E2E_VerificarResultadoImportacion.ps1:139`).
 * Es la lista de la constante `E2E_ESTADOS_IMPORTACION_TERMINALES` de `ManualE2EExport` del Access (L5 de
 * `odd/tasks/eliminar-dependencias.md`, SANEAMIENTO y Expedientes): si cambia allí, cambia aquí. Un valor nulo o
 * cualquier otro es una importación pendiente.
 *
 * Fuente única de la definición de L4 (decisión del propietario, 2026-12-22, misma para el Access y la web): Eliminar
 * solo se bloquea por una fila de la cola pendiente (`EstadoImportacion` nulo o fuera de esta lista, comparación exacta)
 * o por un enlace activo (`FechaBaja` nula); lo ya exportado se elimina y su histórico queda en `TbE2ECola` y
 * `TbE2EEnlaces`. La usan `src/server/dependencias-externas/real.ts` (el bloqueo) y el panel de la cola del Gestor
 * (`src/server/e2e-gestor.ts`, las filas que ya tienen resultado). La columna `Estado` no interviene.
 */
export const ESTADOS_IMPORTACION_TERMINALES = ["Procesado", "Fallido"] as const;
