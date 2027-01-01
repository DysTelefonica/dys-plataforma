/**
 * Static allowlist for all 21 certified Seguridad record types (IDs 1..13, 15..22 — ID 14 does not exist).
 * Every SQL table and column identifier used by the server MUST come strictly from this frozen catalog.
 */

export type TipoCampoExtra = "texto" | "lista" | "fecha";

export type CampoExtra = Readonly<{
  columna: string;
  etiqueta: string;
  tipo: TipoCampoExtra;
  opcionesEstaticas?: readonly string[];
  /** Maximum character length when it differs from the default legacy `varchar(255)`. */
  maxLongitud?: number;
  /** True for legacy `text` columns that accept multi-line input. */
  multilinea?: boolean;
  /** True for free-text columns that suggest the values already used. */
  sugerencias?: boolean;
}>;

export type DefinicionTipo = Readonly<{
  id: number;
  nombre: string;
  alias: string;
  descripcion: string;
  nombreFormulario: string;
  etiquetaFecha: string;
  tabla: string;
  pk: string;
  asunto: string;
  notas: string;
  /** Maximum character length for `notas` when it differs from legacy `text` (e.g. `tbbuzonte.notasbuzonte` is `varchar(255)`). */
  notasMax?: number;
  fecha: string;
  subtipo: string | null;
  campos: readonly CampoExtra[];
}>;

export const MAX_LONGITUD_TEXTO_DEFECTO = 255;
export const MAX_LONGITUD_TEXTO_LARGO = 10_000;
export const MAX_LONGITUD_NOTAS_DEFECTO = 20_000;

/** Static correspondence delivery modes for ID 13 entry and exit ComboBoxes. */
export const OPCIONES_MODO_CORRESPONDENCIA: readonly string[] = Object.freeze([
  "Correo Postal",
  "Mano",
  "Buzón",
]);

function campo(
  columna: string,
  etiqueta: string,
  tipo: TipoCampoExtra,
  opciones?:
    | readonly string[]
    | {
        opcionesEstaticas?: readonly string[];
        maxLongitud?: number;
        multilinea?: boolean;
        sugerencias?: boolean;
      },
): CampoExtra {
  if (!opciones) return Object.freeze({ columna, etiqueta, tipo });
  if (Array.isArray(opciones)) {
    return Object.freeze({
      columna,
      etiqueta,
      tipo,
      opcionesEstaticas: Object.freeze([...opciones]),
    });
  }
  const opts = opciones as {
    opcionesEstaticas?: readonly string[];
    maxLongitud?: number;
    multilinea?: boolean;
    sugerencias?: boolean;
  };
  return Object.freeze({
    columna,
    etiqueta,
    tipo,
    ...(opts.opcionesEstaticas
      ? { opcionesEstaticas: Object.freeze([...opts.opcionesEstaticas]) }
      : {}),
    ...(opts.maxLongitud !== undefined ? { maxLongitud: opts.maxLongitud } : {}),
    ...(opts.multilinea !== undefined ? { multilinea: opts.multilinea } : {}),
    ...(opts.sugerencias !== undefined ? { sugerencias: opts.sugerencias } : {}),
  });
}

const CON_SUGERENCIAS = { sugerencias: true };

function definirTipo(def: DefinicionTipo): DefinicionTipo {
  return Object.freeze({
    ...def,
    campos: Object.freeze([...def.campos]),
  });
}

/** Frozen static allowlist of the 21 certified record types in `seguridad_legacy`. */
export const TIPOS_CERTIFICADOS: readonly DefinicionTipo[] = Object.freeze([
  definirTipo({
    id: 1,
    nombre: "Solicitud de integración",
    alias: "Integración",
    descripcion: "Solicitudes de integración de material clasificado.",
    nombreFormulario: "FormMatClasificadoSIntegracion",
    etiquetaFecha: "Fecha de envío",
    tabla: "tbmatclasificadosintegracion",
    pk: "idsmatclasificadosintegracion",
    asunto: "asuntomatclasificadosintegracion",
    notas: "notasmatclasificadosintegracion",
    fecha: "fechaenviomatclasificadosintegracion",
    subtipo: null,
    campos: [
      campo("numerorecibomatclasificadosintegracion", "N.º de recibo", "texto"),
      campo("fecharecibidomatclasificadosintegracion", "Fecha de recibo", "fecha"),
      campo(
        "refdelcontratomatclasificadosintegracion",
        "Referencia del contrato",
        "texto",
        CON_SUGERENCIAS,
      ),
      campo("clasificacion", "Clasificación", "lista"),
    ],
  }),
  definirTipo({
    id: 2,
    nombre: "Recibo de entrega y recepción (MP)",
    alias: "Recibo entrega",
    descripcion: "Recibos de entrega y recepción de material clasificado.",
    nombreFormulario: "FormMatClasificadoReciboEntrega",
    etiquetaFecha: "Fecha",
    tabla: "tbmatclasificadoreciboentrega",
    pk: "idmatclasificadoreciboentrega",
    asunto: "asuntomatclasificadoreciboentrega",
    notas: "notasmatclasificadoreciboentrega",
    fecha: "fechamatclasificadoreciboentrega",
    subtipo: null,
    campos: [
      campo("numeromatclasificadoreciboentrega", "N.º de recibo", "texto"),
      campo("destinatariomatclasificadoreciboentrega", "Destinatario", "texto", CON_SUGERENCIAS),
      campo("expedientematclasificadoreciboentrega", "Expediente", "texto", {
        maxLongitud: MAX_LONGITUD_TEXTO_LARGO,
        multilinea: true,
      }),
      campo("clasificacion", "Clasificación", "lista"),
    ],
  }),
  definirTipo({
    id: 3,
    nombre: "Recibo de transporte de material clasificado",
    alias: "Recibo transporte",
    descripcion: "Recibos de transporte de material clasificado.",
    nombreFormulario: "FormMatClasificadoReciboTransporte",
    etiquetaFecha: "Fecha",
    tabla: "tbmatclasificadorecibotransporte",
    pk: "idmatclasificadorecibotransporte",
    asunto: "asuntomatclasificadorecibotransporte",
    notas: "notasmatclasificadorecibotransporte",
    fecha: "fechamatclasificadorecibotransporte",
    subtipo: null,
    campos: [
      campo("numeromatclasificadorecibotransporte", "N.º de recibo", "texto"),
      campo("remitentematclasificadorecibotransporte", "Remitente", "texto"),
      campo("destinatariomatclasificadorecibotransporte", "Destinatario", "texto", CON_SUGERENCIAS),
      campo("expedientematclasificadorecibotransporte", "Expediente", "texto", {
        maxLongitud: MAX_LONGITUD_TEXTO_LARGO,
        multilinea: true,
      }),
      campo("clasificacion", "Clasificación", "lista"),
    ],
  }),
  definirTipo({
    id: 4,
    nombre: "Solicitud documentación clasificada",
    alias: "Sol. doc. clas.",
    descripcion: "Solicitudes de documentación clasificada.",
    nombreFormulario: "FormSolDocClas",
    etiquetaFecha: "Fecha de solicitud",
    tabla: "tbsoldocclas",
    pk: "idsoldocclas",
    asunto: "asuntosoldocclas",
    notas: "notassoldocclas",
    fecha: "fechasolicitudsoldocclas",
    subtipo: null,
    campos: [
      campo("empresasolicitasoldocclas", "Empresa solicitante", "texto", CON_SUGERENCIAS),
      campo("solicitantesoldocclas", "Solicitante", "texto", CON_SUGERENCIAS),
    ],
  }),
  definirTipo({
    id: 5,
    nombre: "BUZÓN TE_Seguridad_Industrial",
    alias: "Buzón TE",
    descripcion: "Registros del buzón TE_Seguridad_Industrial.",
    nombreFormulario: "FormBuzonTE",
    etiquetaFecha: "Fecha",
    tabla: "tbbuzonte",
    pk: "idbuzonte",
    asunto: "asuntobuzonte",
    notas: "notasbuzonte",
    notasMax: 255,
    fecha: "fechabuzonte",
    subtipo: null,
    campos: [
      campo("remitentebuzonte", "Remitente", "texto", CON_SUGERENCIAS),
      campo("destinatariobuzonte", "Destinatario", "texto", CON_SUGERENCIAS),
    ],
  }),
  definirTipo({
    id: 6,
    nombre: "Comunicación nombramiento Jefe de Seguridad",
    alias: "Nombramiento JS",
    descripcion: "Comunicaciones de nombramiento de Jefe de Seguridad.",
    nombreFormulario: "FormNombramientoJS",
    etiquetaFecha: "Fecha",
    tabla: "tbnombramientojs",
    pk: "idnombramientojs",
    asunto: "asuntonombramientojs",
    notas: "notasnombramientojs",
    fecha: "fechanombramientojs",
    subtipo: null,
    campos: [
      campo("numeroreferencianombramientojs", "N.º de referencia", "texto"),
      campo("remitentenombramientojs", "Remitente", "texto", CON_SUGERENCIAS),
      campo("destinatarionombramientojs", "Destinatario", "texto", CON_SUGERENCIAS),
    ],
  }),
  definirTipo({
    id: 7,
    nombre: "HSEM / HSES",
    alias: "HSEM / HSES",
    descripcion: "Habilitaciones de seguridad de empresa y de establecimiento.",
    nombreFormulario: "FormHSEMHSES",
    etiquetaFecha: "Fecha",
    tabla: "tbhsemhses",
    pk: "idhsemhses",
    asunto: "asuntohsemhses",
    notas: "notaselevaciongradohsem",
    fecha: "fechaelevaciongradohsem",
    subtipo: "subtipoelevaciongradohsem",
    campos: [
      campo("subtipoelevaciongradohsem", "Subtipo", "lista"),
      campo("gradoelevaciongradohsem", "Grado", "lista"),
      campo("remitenteelevaciongradohsem", "Remitente", "texto", CON_SUGERENCIAS),
      campo("destinatarioelevaciongradohsem", "Destinatario", "texto", CON_SUGERENCIAS),
      campo("ubicacionelevaciongradohsem", "Ubicación", "texto", CON_SUGERENCIAS),
      campo("soporteelevaciongradohsem", "Soporte", "lista"),
    ],
  }),
  definirTipo({
    id: 8,
    nombre: "Seguridad de edificios",
    alias: "Edificios",
    descripcion: "Documentación de seguridad física de edificios.",
    nombreFormulario: "FormSeguridadEdificio",
    etiquetaFecha: "Fecha",
    tabla: "tbseguridadedificio",
    pk: "idseguridadedificio",
    asunto: "asuntoseguridadedificio",
    notas: "notasseguridadedificio",
    fecha: "fechaseguridadedificio",
    subtipo: null,
    campos: [
      campo("referenciaseguridadedificio", "Referencia", "texto"),
      campo("numeroasiseguridadedificio", "N.º ASI", "texto"),
      campo("ubicacionseguridadedificio", "Ubicación", "texto", CON_SUGERENCIAS),
      campo("soporteseguridadedificio", "Soporte", "lista"),
    ],
  }),
  definirTipo({
    id: 9,
    nombre: "Informes de seguimiento",
    alias: "Informes",
    descripcion: "Informes periódicos de seguimiento de seguridad.",
    nombreFormulario: "FormInforme",
    etiquetaFecha: "Fecha",
    tabla: "tbinformes",
    pk: "idinforme",
    asunto: "asuntoinforme",
    notas: "notasinformeseguimiento",
    fecha: "fechainformeseguimiento",
    subtipo: null,
    campos: [
      campo("referenciainformeseguimiento", "Referencia", "texto"),
      campo("remitenteinformeseguimiento", "Remitente", "texto", CON_SUGERENCIAS),
      campo("destinatarioinformeseguimiento", "Destinatario", "texto", CON_SUGERENCIAS),
      campo("numeroasiinformeseguimiento", "N.º ASI", "texto"),
      campo("ubicacioninformeseguimiento", "Ubicación", "texto", CON_SUGERENCIAS),
      campo("soporteinformeseguimiento", "Soporte", "lista"),
    ],
  }),
  definirTipo({
    id: 10,
    nombre: "Acreditación del Sistema",
    alias: "Acreditación",
    descripcion: "Expedientes de acreditación de sistemas de información.",
    nombreFormulario: "FormAcreditacionSistema",
    etiquetaFecha: "Fecha",
    tabla: "tbacreditacionsistema",
    pk: "idacreditacionsistema",
    asunto: "asuntoacreditacionsistema",
    notas: "notasacreditacionsistema",
    fecha: "fechaacreditacionsistema",
    subtipo: null,
    campos: [
      campo("numeroreferenciaacreditacionsistema", "N.º de referencia", "texto"),
      campo("remitenteacreditacionsistema", "Remitente", "texto", CON_SUGERENCIAS),
      campo("destinatarioacreditacionsistema", "Destinatario", "texto", CON_SUGERENCIAS),
      campo("fechaentradaacreditacionsistema", "Fecha de entrada", "fecha"),
      campo("fechasalidaacreditacionsistema", "Fecha de salida", "fecha"),
    ],
  }),
  definirTipo({
    id: 11,
    nombre: "Ficha del contratista",
    alias: "Contratista",
    descripcion: "Fichas de seguridad del contratista.",
    nombreFormulario: "FormFichaContratista",
    etiquetaFecha: "Fecha",
    tabla: "tbfichacontratista",
    pk: "idfichacontratista",
    asunto: "asuntofichacontratista",
    notas: "notasfichacontratista",
    fecha: "fechafichacontratista",
    subtipo: null,
    campos: [],
  }),
  definirTipo({
    id: 12,
    nombre: "Inventario de documentación clasificada",
    alias: "Inventario",
    descripcion: "Inventarios periódicos de documentación clasificada.",
    nombreFormulario: "FormInventarioDocumentacionClasificada",
    etiquetaFecha: "Fecha",
    tabla: "tbinventariodocumentacionclasificada",
    pk: "idinventariodocumentacionclasificada",
    asunto: "asuntoinventariodocumentacionclasificada",
    notas: "notaslistadodocumentacionclasificada",
    fecha: "fechalistadodocumentacionclasificada",
    subtipo: null,
    campos: [
      campo("remitentelistadodocumentacionclasificada", "Remitente", "texto", CON_SUGERENCIAS),
      campo(
        "destinatariolistadodocumentacionclasificada",
        "Destinatario",
        "texto",
        CON_SUGERENCIAS,
      ),
    ],
  }),
  definirTipo({
    id: 13,
    nombre: "Correspondencia",
    alias: "Correspondencia",
    descripcion: "Correspondencia oficial de seguridad.",
    nombreFormulario: "FormCorrespondencia",
    etiquetaFecha: "Fecha",
    tabla: "tbcorrespondencia",
    pk: "idcorrespondencia",
    asunto: "asuntocorrespondencia",
    notas: "notascorrespondencia",
    fecha: "fechacorrespondencia",
    subtipo: "tipocorrespondenciaacreditacionsistema",
    campos: [
      campo("tipocorrespondenciaacreditacionsistema", "Tipo de correspondencia", "lista"),
      campo("referenciacorrespondencia", "Referencia", "texto"),
      campo("remitentecorrespondencia", "Remitente", "texto", CON_SUGERENCIAS),
      campo("destinatariocorrespondencia", "Destinatario", "texto", CON_SUGERENCIAS),
      campo("numeroasicorrespondencia", "N.º ASI", "texto"),
      campo(
        "modoentradacorrespondencia",
        "Modo de entrada",
        "lista",
        OPCIONES_MODO_CORRESPONDENCIA,
      ),
      campo("modosalidacorrespondencia", "Modo de salida", "lista", OPCIONES_MODO_CORRESPONDENCIA),
      campo("ubicacioncorrespondencia", "Ubicación", "texto", CON_SUGERENCIAS),
      campo("soportecorrespondencia", "Soporte", "lista"),
    ],
  }),
  definirTipo({
    id: 15,
    nombre: "Formación",
    alias: "Formación",
    descripcion: "Registros de formación en materia de seguridad.",
    nombreFormulario: "FormFormacion",
    etiquetaFecha: "Fecha",
    tabla: "tbformacion",
    pk: "idformacion",
    asunto: "asuntoformacion",
    notas: "notasformacion",
    fecha: "fechaformacion",
    subtipo: null,
    campos: [],
  }),
  definirTipo({
    id: 16,
    nombre: "Cripto/Cifra",
    alias: "Cripto/Cifra",
    descripcion: "Registros de material criptográfico y cifra.",
    nombreFormulario: "FormCripto",
    etiquetaFecha: "Fecha",
    tabla: "tbcripto",
    pk: "idcripto",
    asunto: "asuntocripto",
    notas: "notascripto",
    fecha: "fechacripto",
    subtipo: null,
    campos: [campo("nreferenciacripto", "N.º de referencia", "texto")],
  }),
  definirTipo({
    id: 17,
    nombre: "Inspecciones / Auditorías de seguridad",
    alias: "Inspecciones",
    descripcion: "Inspecciones y auditorías de seguridad.",
    nombreFormulario: "FormInspeccionesAuditoriasSeguridad",
    etiquetaFecha: "Fecha de inspección",
    tabla: "tbinspeccionesauditoriasseguridad",
    pk: "idinspeccionesauditoriasseguridad",
    asunto: "asuntoinspeccionesauditoriasseguridad",
    notas: "notasinspecciones",
    fecha: "fechainspeccion",
    subtipo: null,
    campos: [campo("nreferenciainspeccion", "N.º de referencia", "texto")],
  }),
  definirTipo({
    id: 18,
    nombre: "Certificados",
    alias: "Certificados",
    descripcion: "Certificados de seguridad emitidos o recibidos.",
    nombreFormulario: "FormCertificados",
    etiquetaFecha: "Fecha",
    tabla: "tbcertificados",
    pk: "idcertificado",
    asunto: "asuntocertificado",
    notas: "notascertificado",
    fecha: "fechacertificado",
    subtipo: null,
    campos: [
      campo("referenciacertificado", "Referencia", "texto"),
      campo("emisorautorcertificado", "Emisor / Autor", "texto", CON_SUGERENCIAS),
      campo("destinatariocertificado", "Destinatario", "texto", CON_SUGERENCIAS),
      campo("numeroasicertificado", "N.º ASI", "texto"),
      campo("ubicacioncertificado", "Ubicación", "texto", CON_SUGERENCIAS),
      campo("soportecertificado", "Soporte", "lista"),
    ],
  }),
  definirTipo({
    id: 19,
    nombre: "Poderes seguridad",
    alias: "Poderes",
    descripcion: "Poderes y autorizaciones de seguridad.",
    nombreFormulario: "FormPoderesSeguridad",
    etiquetaFecha: "Fecha",
    tabla: "tbpoderesseguridad",
    pk: "idpoderesseguridad",
    asunto: "asuntopoderesseguridad",
    notas: "notaspoderesseguridad",
    fecha: "fechapoderesseguridad",
    subtipo: null,
    campos: [
      campo("referenciapoderesseguridad", "Referencia", "texto"),
      campo("ubicacionpoderesseguridad", "Ubicación", "texto", CON_SUGERENCIAS),
      campo("soportepoderesseguridad", "Soporte", "lista"),
    ],
  }),
  definirTipo({
    id: 20,
    nombre: "Planes y Procedimientos de Seguridad",
    alias: "Planes",
    descripcion: "Planes y procedimientos internos de seguridad.",
    nombreFormulario: "FormPlanesSeguridad",
    etiquetaFecha: "Fecha",
    tabla: "tbplanesseguridad",
    pk: "idplanseguridad",
    asunto: "asuntoplanseguridad",
    notas: "notasplanseguridad",
    fecha: "fechaplanseguridad",
    subtipo: null,
    campos: [
      campo("referenciaplanseguridad", "Referencia", "texto"),
      campo("ubicacionplanseguridad", "Ubicación", "texto", CON_SUGERENCIAS),
      campo("soporteplanseguridad", "Soporte", "lista"),
    ],
  }),
  definirTipo({
    id: 21,
    nombre: "ENS Servicios de Telefónica",
    alias: "ENS",
    descripcion: "Registros de cumplimiento del Esquema Nacional de Seguridad.",
    nombreFormulario: "FormENS",
    etiquetaFecha: "Fecha",
    tabla: "tbensserviciostelefonica",
    pk: "idens",
    asunto: "asuntoens",
    notas: "notasens",
    fecha: "fechaens",
    subtipo: null,
    campos: [campo("responsableproyecto", "Responsable del proyecto", "texto", CON_SUGERENCIAS)],
  }),
  definirTipo({
    id: 22,
    nombre: "Normativas",
    alias: "Normativas",
    descripcion: "Normativas aplicables en materia de seguridad.",
    nombreFormulario: "FormNormativa",
    etiquetaFecha: "Fecha",
    tabla: "tbnormativas",
    pk: "idnormativa",
    asunto: "asuntonormativa",
    notas: "notasnormativa",
    fecha: "fechanormativa",
    subtipo: "clasificacionauditoria",
    campos: [
      campo("clasificacionauditoria", "Clasificación", "lista"),
      campo("soportenormativa", "Soporte", "lista", { maxLongitud: 50 }),
      campo("nrefnormativa", "N.º de referencia", "texto"),
    ],
  }),
]);

export const IDS_TIPOS_CERTIFICADOS: readonly number[] = Object.freeze(
  TIPOS_CERTIFICADOS.map((t) => t.id),
);

export const TIPOS_POR_ID: ReadonlyMap<number, DefinicionTipo> = new Map(
  TIPOS_CERTIFICADOS.map((t) => [t.id, t]),
);

export function obtenerTipo(id: number): DefinicionTipo | undefined {
  return TIPOS_POR_ID.get(id);
}

export function esIdTipoValido(id: number): boolean {
  return Number.isInteger(id) && TIPOS_POR_ID.has(id);
}

export function obtenerCampoDeTipo(tipo: DefinicionTipo, columna: string): CampoExtra | undefined {
  return tipo.campos.find((c) => c.columna === columna);
}

/** Whether the values already used in the column are offered. */
export function ofreceValoresUsados(campoExtra: CampoExtra): boolean {
  return campoExtra.tipo === "lista" || campoExtra.sugerencias === true;
}

export function maxLongitudCampo(campoExtra: CampoExtra): number {
  return campoExtra.maxLongitud ?? MAX_LONGITUD_TEXTO_DEFECTO;
}

export function maxLongitudNotas(tipo: DefinicionTipo): number {
  return tipo.notasMax ?? MAX_LONGITUD_NOTAS_DEFECTO;
}
