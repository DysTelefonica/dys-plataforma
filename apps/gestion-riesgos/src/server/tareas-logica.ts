import type {
  AlcanceTareas,
  CategoriaTarea,
  ClaveCategoriaCalidad,
  ClaveCategoriaTarea,
  ClaveCategoriaTecnico,
  ElementoTarea,
  TareasRespuesta,
  TareasResumen,
} from "../shared/tareas.js";

/** Default lead days for technician upcoming publication reminders (legacy rc1). */
export const DIAS_AVISO_DEFECTO = 15;

export type FilaEdicionTarea = {
  idProyecto: number;
  proyecto: string;
  nombreProyecto: string;
  responsableCalidad: string | null;
  fechaCierreProyecto: string | null;
  fechaMaxProximaPublicacionProyecto: string | null;
  idEdicion: number;
  edicion: number;
  fechaPublicacion: string | null;
  fechaMaxProximaPublicacionEdicion: string | null;
  fechaPreparadaParaPublicar: string | null;
  usuarioProponePublicar: string | null;
  propuestaRechazadaFecha: string | null;
  propuestaRechazadaMotivo: string | null;
};

export type FilaRiesgoTarea = {
  idProyecto: number;
  proyecto: string;
  nombreProyecto: string;
  responsableCalidad: string | null;
  fechaCierreProyecto: string | null;
  idEdicion: number;
  edicion: number;
  fechaPublicacion: string | null;
  idRiesgo: number;
  codigoRiesgo: string;
  descripcion: string | null;
  mitigacion: string | null;
  codRiesgoBiblioteca: string | null;
  fechaJustificacionAceptacion: string | null;
  fechaAprobacionAceptacion: string | null;
  fechaRechazoAceptacion: string | null;
  fechaJustificacionRetiro: string | null;
  fechaAprobacionRetiro: string | null;
  fechaRechazoRetiro: string | null;
};

export type FilaMaterializacionTarea = {
  idMaterializacion: number;
  idProyecto: number;
  proyecto: string;
  nombreProyecto: string;
  responsableCalidad: string | null;
  fechaCierreProyecto: string | null;
  idEdicion: number;
  edicion: number;
  fechaPublicacion: string | null;
  idRiesgo: number;
  codigoRiesgo: string;
  fechaMaterializacion: string | null;
  esMaterializacion?: boolean;
  estado: string | null;
  idNc: number | null;
  paraNc: string | null;
  fechaAprobacionAceptacion: string | null;
  fechaRetirado: string | null;
};

const TITULOS: Record<ClaveCategoriaTarea, string> = {
  EDICIONESAPUNTODECADUCARSINPROPUESTA: "Ediciones que requieren propuesta de publicación",
  EDICIONESPROPUESTASRECHAZADAS: "Ediciones propuestas rechazadas por Calidad",
  RIESGOSACEPTADOSRECHAZADOS: "Riesgos aceptados rechazados",
  RIESGOSRETIRADOSRECHAZADOS: "Riesgos retirados rechazados",
  EDICIONESPREPARADASPARAPUBLICAR: "Ediciones preparadas para publicar",
  EDICIONESCADUCADAS: "Ediciones caducadas",
  EDICIONESAPUNTODECADUCAR: "Ediciones próximas a caducar",
  RIESGOSPENDIENTESRETIPIFICAR: "Riesgos por retipificar",
  RIESGOSACEPTADOSPORVISAR: "Riesgos aceptados por visar",
  RIESGOSRETIRADOSPORVISAR: "Riesgos retirados por visar",
  RIESGOSMATERIALIZADOSPORDECIDIR: "Riesgos materializados por decidir",
};

const EXPLICACIONES_DEFECTO: Record<ClaveCategoriaTarea, string> = {
  EDICIONESAPUNTODECADUCARSINPROPUESTA:
    "Ediciones activas cuya fecha máxima de próxima publicación vence en los próximos 15 días o ya está superada y aún no han sido propuestas para publicación.",
  EDICIONESPROPUESTASRECHAZADAS:
    "Ediciones cuya propuesta de publicación fue rechazada por Calidad y requieren corrección antes de volver a proponerse.",
  RIESGOSACEPTADOSRECHAZADOS:
    "Riesgos con estrategia de aceptación cuya justificación fue rechazada por Calidad y requieren revisión.",
  RIESGOSRETIRADOSRECHAZADOS:
    "Riesgos con solicitud de retirada rechazada por Calidad que requieren revisión o actualización.",
  EDICIONESPREPARADASPARAPUBLICAR:
    "Ediciones propuestas por el equipo técnico que están listas para revisión y publicación por Calidad.",
  EDICIONESCADUCADAS:
    "Ediciones activas cuya fecha máxima de próxima publicación ya ha vencido y no están pendientes de publicación.",
  EDICIONESAPUNTODECADUCAR:
    "Ediciones activas cuya fecha máxima de próxima publicación vence entre mañana y los próximos 15 días.",
  RIESGOSPENDIENTESRETIPIFICAR:
    "Riesgos clasificados provisionalmente con el código de biblioteca R-PR-30 pendientes de asignación definitiva.",
  RIESGOSACEPTADOSPORVISAR:
    "Riesgos con estrategia de aceptación y justificación registrada pendientes de visado por Calidad.",
  RIESGOSRETIRADOSPORVISAR:
    "Riesgos con justificación de retirada registrada pendientes de visado por Calidad.",
  RIESGOSMATERIALIZADOSPORDECIDIR:
    "Materializaciones registradas en ediciones activas sobre las que aún no se ha decidido si generan no conformidad.",
};

const ORDEN_TECNICO: readonly ClaveCategoriaTecnico[] = [
  "EDICIONESAPUNTODECADUCARSINPROPUESTA",
  "EDICIONESPROPUESTASRECHAZADAS",
  "RIESGOSACEPTADOSRECHAZADOS",
  "RIESGOSRETIRADOSRECHAZADOS",
];

const ORDEN_CALIDAD: readonly ClaveCategoriaCalidad[] = [
  "EDICIONESPREPARADASPARAPUBLICAR",
  "EDICIONESCADUCADAS",
  "EDICIONESAPUNTODECADUCAR",
  "RIESGOSPENDIENTESRETIPIFICAR",
  "RIESGOSACEPTADOSPORVISAR",
  "RIESGOSRETIRADOSPORVISAR",
  "RIESGOSMATERIALIZADOSPORDECIDIR",
];

const FORMATEADOR_MADRID = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Madrid",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Current calendar date (`YYYY-MM-DD`) in Europe/Madrid timezone. */
export function hoyEnMadrid(ahora: Date = new Date()): string {
  return FORMATEADOR_MADRID.format(ahora);
}

function aUtcDia(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Integer day difference `fechaObjetivo - hoyIso` on UTC calendar day boundaries. */
export function diferenciaDias(
  fechaObjetivo: string | null | undefined,
  hoyIso: string,
): number | null {
  if (!fechaObjetivo) return null;
  const obj = aUtcDia(fechaObjetivo);
  const hoy = aUtcDia(hoyIso);
  if (obj == null || hoy == null) return null;
  return Math.round((obj - hoy) / 86_400_000);
}

function textoNormalizado(valor: string | null | undefined): string {
  return (valor ?? "").trim().toLowerCase();
}

function esMitigacionAceptar(valor: string | null | undefined): boolean {
  return textoNormalizado(valor) === "aceptar";
}

function esCodigoRetipificar(valor: string | null | undefined): boolean {
  return (valor ?? "").trim().toUpperCase() === "R-PR-30";
}

function explicacionDe(
  clave: ClaveCategoriaTarea,
  mapa?: Readonly<Record<string, string>>,
): string {
  const personalizada = mapa?.[clave]?.trim();
  return personalizada ? personalizada : EXPLICACIONES_DEFECTO[clave];
}

function elementoEdicion(
  clave: ClaveCategoriaTarea,
  e: FilaEdicionTarea,
  fechaReferencia: string | null,
  diasHastaLimite: number | null,
  detalle: string | null,
): ElementoTarea {
  return {
    id: `${clave}:${e.idProyecto}:${e.idEdicion}`,
    idProyecto: e.idProyecto,
    proyecto: e.proyecto,
    nombreProyecto: e.nombreProyecto,
    responsableCalidad: e.responsableCalidad,
    idEdicion: e.idEdicion,
    edicion: e.edicion,
    idRiesgo: null,
    codigoRiesgo: null,
    idMaterializacion: null,
    fechaReferencia,
    diasHastaLimite,
    detalle,
    tipoDestino: "arbol",
    rutaDestino: `/gestiones/${e.idProyecto}/arbol?edicionId=${e.idEdicion}`,
  };
}

function elementoRiesgo(
  clave: ClaveCategoriaTarea,
  r: FilaRiesgoTarea,
  fechaReferencia: string | null,
  detalle: string | null,
): ElementoTarea {
  return {
    id: `${clave}:${r.idProyecto}:${r.idEdicion}:${r.idRiesgo}`,
    idProyecto: r.idProyecto,
    proyecto: r.proyecto,
    nombreProyecto: r.nombreProyecto,
    responsableCalidad: r.responsableCalidad,
    idEdicion: r.idEdicion,
    edicion: r.edicion,
    idRiesgo: r.idRiesgo,
    codigoRiesgo: r.codigoRiesgo,
    idMaterializacion: null,
    fechaReferencia,
    diasHastaLimite: null,
    detalle,
    tipoDestino: "ficha",
    rutaDestino: `/gestiones/${r.idProyecto}/riesgos/${r.idRiesgo}`,
  };
}

function ordenarPorFechaYProyecto(elementos: ElementoTarea[]): ElementoTarea[] {
  return [...elementos].sort((a, b) => {
    const fa = a.fechaReferencia ?? "9999-12-31";
    const fb = b.fechaReferencia ?? "9999-12-31";
    if (fa !== fb) return fa.localeCompare(fb);
    const cp = a.proyecto.localeCompare(b.proyecto, "es", { numeric: true });
    if (cp !== 0) return cp;
    return a.idEdicion - b.idEdicion;
  });
}

/** Computes the 4 exact legacy rc1 task categories for Technician users (GR-118..GR-121). */
export function construirBandejaTecnico(entrada: {
  ediciones: readonly FilaEdicionTarea[];
  riesgos: readonly FilaRiesgoTarea[];
  hoyIso: string;
  diasAviso?: number;
  explicaciones?: Readonly<Record<string, string>>;
}): TareasRespuesta {
  const diasAviso = entrada.diasAviso ?? DIAS_AVISO_DEFECTO;
  const sinPropuesta: ElementoTarea[] = [];
  const rechazadas: ElementoTarea[] = [];

  for (const e of entrada.ediciones) {
    if (e.fechaCierreProyecto != null || e.fechaPublicacion != null) continue;
    if (e.fechaPreparadaParaPublicar != null) continue;

    if (e.propuestaRechazadaFecha != null) {
      rechazadas.push(
        elementoEdicion(
          "EDICIONESPROPUESTASRECHAZADAS",
          e,
          e.propuestaRechazadaFecha,
          null,
          e.propuestaRechazadaMotivo?.trim() || "Propuesta rechazada por Calidad",
        ),
      );
      continue;
    }

    const dias = diferenciaDias(e.fechaMaxProximaPublicacionEdicion, entrada.hoyIso);
    if (dias != null && dias <= diasAviso) {
      sinPropuesta.push(
        elementoEdicion(
          "EDICIONESAPUNTODECADUCARSINPROPUESTA",
          e,
          e.fechaMaxProximaPublicacionEdicion,
          dias,
          dias < 0
            ? `Plazo vencido hace ${Math.abs(dias)} ${Math.abs(dias) === 1 ? "día" : "días"}`
            : dias === 0
              ? "Vence hoy"
              : `Vence en ${dias} ${dias === 1 ? "día" : "días"}`,
        ),
      );
    }
  }

  const aceptadosRechazados: ElementoTarea[] = [];
  const retiradosRechazados: ElementoTarea[] = [];

  for (const r of entrada.riesgos) {
    if (r.fechaCierreProyecto != null || r.fechaPublicacion != null) continue;

    if (
      r.fechaJustificacionAceptacion != null &&
      esMitigacionAceptar(r.mitigacion) &&
      r.fechaRechazoAceptacion != null
    ) {
      aceptadosRechazados.push(
        elementoRiesgo(
          "RIESGOSACEPTADOSRECHAZADOS",
          r,
          r.fechaRechazoAceptacion,
          r.descripcion?.trim() || "Aceptación rechazada por Calidad",
        ),
      );
    }

    if (r.fechaJustificacionRetiro != null && r.fechaRechazoRetiro != null) {
      retiradosRechazados.push(
        elementoRiesgo(
          "RIESGOSRETIRADOSRECHAZADOS",
          r,
          r.fechaRechazoRetiro,
          r.descripcion?.trim() || "Retirada rechazada por Calidad",
        ),
      );
    }
  }

  const porClave: Record<ClaveCategoriaTecnico, ElementoTarea[]> = {
    EDICIONESAPUNTODECADUCARSINPROPUESTA: ordenarPorFechaYProyecto(sinPropuesta),
    EDICIONESPROPUESTASRECHAZADAS: ordenarPorFechaYProyecto(rechazadas),
    RIESGOSACEPTADOSRECHAZADOS: ordenarPorFechaYProyecto(aceptadosRechazados),
    RIESGOSRETIRADOSRECHAZADOS: ordenarPorFechaYProyecto(retiradosRechazados),
  };

  const categorias: CategoriaTarea[] = ORDEN_TECNICO.map((clave) => {
    const elementos = porClave[clave];
    const urgente =
      clave !== "EDICIONESAPUNTODECADUCARSINPROPUESTA" ||
      elementos.some((el) => el.diasHastaLimite != null && el.diasHastaLimite <= 0);
    return {
      clave,
      titulo: TITULOS[clave],
      explicacion: explicacionDe(clave, entrada.explicaciones),
      urgente,
      total: elementos.length,
      elementos,
    };
  });

  const total = categorias.reduce((acc, c) => acc + c.total, 0);
  const urgentes =
    porClave.EDICIONESAPUNTODECADUCARSINPROPUESTA.filter(
      (el) => el.diasHastaLimite != null && el.diasHastaLimite <= 0,
    ).length +
    porClave.EDICIONESPROPUESTASRECHAZADAS.length +
    porClave.RIESGOSACEPTADOSRECHAZADOS.length +
    porClave.RIESGOSRETIRADOSRECHAZADOS.length;

  return {
    perfil: "tecnico",
    alcance: "mias",
    fechaReferencia: entrada.hoyIso,
    total,
    urgentes,
    categorias,
  };
}

/** Computes the 7 exact legacy rc1 task categories for Quality/Admin users (GR-122..GR-127). */
export function construirBandejaCalidad(entrada: {
  perfil: "calidad" | "administrador";
  alcance: AlcanceTareas;
  ediciones: readonly FilaEdicionTarea[];
  riesgos: readonly FilaRiesgoTarea[];
  materializaciones: readonly FilaMaterializacionTarea[];
  hoyIso: string;
  explicaciones?: Readonly<Record<string, string>>;
}): TareasRespuesta {
  const preparadas: ElementoTarea[] = [];
  const idsPreparadas = new Set<number>();

  // Category 1: EDICIONESPREPARADASPARAPUBLICAR
  for (const e of entrada.ediciones) {
    if (
      e.fechaCierreProyecto == null &&
      e.fechaPublicacion == null &&
      e.fechaPreparadaParaPublicar != null &&
      e.propuestaRechazadaFecha == null
    ) {
      idsPreparadas.add(e.idEdicion);
      preparadas.push(
        elementoEdicion(
          "EDICIONESPREPARADASPARAPUBLICAR",
          e,
          e.fechaPreparadaParaPublicar,
          diferenciaDias(e.fechaMaxProximaPublicacionProyecto, entrada.hoyIso),
          e.usuarioProponePublicar?.trim()
            ? `Propuesta por ${e.usuarioProponePublicar.trim()}`
            : "Lista para revisar y publicar",
        ),
      );
    }
  }

  // Categories 2 & 3: EDICIONESCADUCADAS and EDICIONESAPUNTODECADUCAR (deduplicating category 1)
  const caducadas: ElementoTarea[] = [];
  const aPuntoCaducar: ElementoTarea[] = [];

  for (const e of entrada.ediciones) {
    if (e.fechaCierreProyecto != null || e.fechaPublicacion != null) continue;
    if (e.propuestaRechazadaFecha != null) continue;
    if (idsPreparadas.has(e.idEdicion)) continue;

    const dias = diferenciaDias(e.fechaMaxProximaPublicacionProyecto, entrada.hoyIso);
    if (dias == null) continue;

    if (dias < 0) {
      caducadas.push(
        elementoEdicion(
          "EDICIONESCADUCADAS",
          e,
          e.fechaMaxProximaPublicacionProyecto,
          dias,
          `Caducada hace ${Math.abs(dias)} ${Math.abs(dias) === 1 ? "día" : "días"}`,
        ),
      );
    } else if (dias >= 1 && dias <= 15) {
      aPuntoCaducar.push(
        elementoEdicion(
          "EDICIONESAPUNTODECADUCAR",
          e,
          e.fechaMaxProximaPublicacionProyecto,
          dias,
          `Vence en ${dias} ${dias === 1 ? "día" : "días"}`,
        ),
      );
    }
  }

  // Categories 4, 5, 6: Risks
  const porRetipificar: ElementoTarea[] = [];
  const aceptadosPorVisar: ElementoTarea[] = [];
  const retiradosPorVisar: ElementoTarea[] = [];

  for (const r of entrada.riesgos) {
    if (r.fechaPublicacion != null) continue;

    // Category 4: intentionally does NOT filter fechaCierreProyecto IS NULL (matching rc1)
    if (esCodigoRetipificar(r.codRiesgoBiblioteca)) {
      porRetipificar.push(
        elementoRiesgo(
          "RIESGOSPENDIENTESRETIPIFICAR",
          r,
          null,
          r.descripcion?.trim() || "Pendiente de asignar código definitivo de biblioteca",
        ),
      );
    }

    if (r.fechaCierreProyecto != null) continue;

    if (
      esMitigacionAceptar(r.mitigacion) &&
      r.fechaJustificacionAceptacion != null &&
      r.fechaRechazoAceptacion == null &&
      r.fechaAprobacionAceptacion == null
    ) {
      aceptadosPorVisar.push(
        elementoRiesgo(
          "RIESGOSACEPTADOSPORVISAR",
          r,
          r.fechaJustificacionAceptacion,
          r.descripcion?.trim() || "Aceptación pendiente de visado",
        ),
      );
    }

    if (
      r.fechaJustificacionRetiro != null &&
      r.fechaRechazoRetiro == null &&
      r.fechaAprobacionRetiro == null
    ) {
      retiradosPorVisar.push(
        elementoRiesgo(
          "RIESGOSRETIRADOSPORVISAR",
          r,
          r.fechaJustificacionRetiro,
          r.descripcion?.trim() || "Retirada pendiente de visado",
        ),
      );
    }
  }

  // Category 7: RIESGOSMATERIALIZADOSPORDECIDIR ordered by tbriesgosmaterializaciones.id
  const materializacionesPorDecidir: ElementoTarea[] = [...entrada.materializaciones]
    .filter(
      (m) =>
        m.esMaterializacion !== false &&
        m.fechaCierreProyecto == null &&
        m.fechaPublicacion == null &&
        m.idNc == null &&
        m.paraNc == null &&
        m.fechaAprobacionAceptacion == null &&
        m.fechaRetirado == null,
    )
    .sort((a, b) => a.idMaterializacion - b.idMaterializacion)
    .map((m) => ({
      id: `RIESGOSMATERIALIZADOSPORDECIDIR:${m.idProyecto}:${m.idEdicion}:${m.idMaterializacion}`,
      idProyecto: m.idProyecto,
      proyecto: m.proyecto,
      nombreProyecto: m.nombreProyecto,
      responsableCalidad: m.responsableCalidad,
      idEdicion: m.idEdicion,
      edicion: m.edicion,
      idRiesgo: m.idRiesgo,
      codigoRiesgo: m.codigoRiesgo,
      idMaterializacion: m.idMaterializacion,
      fechaReferencia: m.fechaMaterializacion,
      diasHastaLimite: null,
      detalle: m.estado?.trim() || "Pendiente de decisión de no conformidad",
      tipoDestino: "ficha",
      rutaDestino: `/gestiones/${m.idProyecto}/riesgos/${m.idRiesgo}`,
    }));

  const porClave: Record<ClaveCategoriaCalidad, ElementoTarea[]> = {
    EDICIONESPREPARADASPARAPUBLICAR: ordenarPorFechaYProyecto(preparadas),
    EDICIONESCADUCADAS: ordenarPorFechaYProyecto(caducadas),
    EDICIONESAPUNTODECADUCAR: ordenarPorFechaYProyecto(aPuntoCaducar),
    RIESGOSPENDIENTESRETIPIFICAR: ordenarPorFechaYProyecto(porRetipificar),
    RIESGOSACEPTADOSPORVISAR: ordenarPorFechaYProyecto(aceptadosPorVisar),
    RIESGOSRETIRADOSPORVISAR: ordenarPorFechaYProyecto(retiradosPorVisar),
    RIESGOSMATERIALIZADOSPORDECIDIR: materializacionesPorDecidir,
  };

  const categorias: CategoriaTarea[] = ORDEN_CALIDAD.map((clave) => {
    const elementos = porClave[clave];
    return {
      clave,
      titulo: TITULOS[clave],
      explicacion: explicacionDe(clave, entrada.explicaciones),
      urgente: clave === "EDICIONESCADUCADAS",
      total: elementos.length,
      elementos,
    };
  });

  const total = categorias.reduce((acc, c) => acc + c.total, 0);
  const urgentes = porClave.EDICIONESCADUCADAS.length;

  return {
    perfil: entrada.perfil,
    alcance: entrada.alcance,
    fechaReferencia: entrada.hoyIso,
    total,
    urgentes,
    categorias,
  };
}

/** Extracts the lightweight `{ total, urgentes }` badge summary from a full tray response. */
export function resumirTareas(respuesta: TareasRespuesta): TareasResumen {
  return { total: respuesta.total, urgentes: respuesta.urgentes };
}
