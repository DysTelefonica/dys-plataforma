import type { Destino } from "@dys/ui/pantallas";
import type { Me } from "../../shared/me.js";

/** `desde`: the screen it is opened from, when it is not the usual one. */
export type DestinoRiesgos = Destino & { desde?: string };

const en = (pantalla: string, ...marca: string[]): DestinoRiesgos => ({ pantalla, marca });
const enPestana = (pantalla: string, pestana: string, ...marca: string[]): DestinoRiesgos => ({
  pantalla,
  pestana,
  marca,
});

const ACEPTAR = "Aceptar / Quitar aceptar";
const RECHAZAR = "Rechazar / Quitar rechazar";
const enMitigacion = (...marca: string[]) => enPestana("riesgo", "Mitigación", ...marca);
const enRetirado = (...marca: string[]) => enPestana("riesgo", "Retirado", ...marca);
const enMaterializado = (...marca: string[]) => enPestana("riesgo", "Materializado", ...marca);
const enPublicacion = (...marca: string[]) => enPestana("publicacion", "Publicación", ...marca);
const enUte = (...marca: string[]) => enPestana("publicacion", "Acuerdo UTE", ...marca);
const enSuministradores = (...marca: string[]) =>
  enPestana("publicacion", "Suministradores", ...marca);
const enPropuesta = (...marca: string[]) =>
  enPestana("publicacion-tecnico", "Propuesta de publicación", ...marca);

/**
 * Where each pending action of `lista.ts` is in the painted screens of `pantallas.json`, by the visible text.
 * Without texts, it is the whole screen or tab. An action that is not here belongs to a screen that the web already
 * has, or happens alone: it keeps its disabled button.
 */
const DESTINOS: Readonly<Record<string, DestinoRiesgos>> = {
  priorizar: en("prioridades"),
  "nuevo-riesgo": en("riesgo", "Grabar"),
  "alta-plan-mitigacion": en("alta-plan"),
  "alta-plan-contingencia": en("alta-plan"),
  "alta-accion": en("alta-accion"),
  "editar-plan": en("plan", "Grabar"),
  "eliminar-plan": en("plan", "Eliminar"),
  "editar-accion": en("accion", "Grabar"),
  "eliminar-accion": en("accion", "Eliminar"),
  "editar-riesgo": en("riesgo", "Grabar"),
  "definir-biblioteca": enPestana("riesgo", "General"),
  "definir-sin-biblioteca": enPestana("riesgo", "General, sin biblioteca"),
  "no-esta-en-biblioteca": enPestana("riesgo", "General", "Pendiente de retipificar"),
  "asignar-tipo": enPestana("riesgo", "General", "Riesgos tipo de la biblioteca", "Grabar"),
  "valorar-impactos": enPestana("riesgo", "Plazo, coste, calidad"),
  "valorar-vulnerabilidad": enPestana("riesgo", "Vulnerabilidad"),
  "ficha-alta-plan": en("alta-plan"),
  "ficha-alta-accion": en("alta-accion"),
  "ficha-editar-plan": en("plan", "Grabar"),
  "ficha-eliminar-plan": en("plan", "Eliminar"),
  "ficha-editar-accion": en("accion", "Grabar"),
  "ficha-eliminar-accion": en("accion", "Eliminar"),
  "elegir-mitigacion": enMitigacion("Mitigaciones"),
  "proponer-aceptacion": enMitigacion("Registrar aceptación"),
  "quitar-aceptacion": enMitigacion("Mitigaciones"),
  "aprobar-aceptacion": enMitigacion(ACEPTAR),
  "rechazar-aceptacion": enMitigacion(RECHAZAR),
  "deshacer-visado-aceptacion": enMitigacion(ACEPTAR, RECHAZAR),
  "proponer-retirada": enRetirado("F. Retirado", "Registrar retiro"),
  "deshacer-retirada": enRetirado("Eliminar la retirada"),
  "aprobar-retirada": enRetirado(ACEPTAR),
  "rechazar-retirada": enRetirado(RECHAZAR),
  "deshacer-visado-retirada": enRetirado(ACEPTAR, RECHAZAR),
  materializar: enMaterializado("Materializar riesgo"),
  "editar-materializacion": enMaterializado("Histórico de materializaciones"),
  "quitar-materializacion": enMaterializado("Quitar materializado"),
  "abrir-anexo": en("anexos", "Abrir el documento"),
  "anadir-anexo": en("anexos", "Título", "Elegir el fichero", "Aceptar"),
  "renombrar-anexo": en("anexos", "Cambiar nombre"),
  "borrar-anexo": en("anexos", "Borrar"),
  "nuevo-tipo": en("riesgo-tipo"),
  "editar-tipo": en("riesgo-tipo", "Grabar"),
  "detalle-edicion-tecnico": en("tarea-edicion-tecnico"),
  "publicabilidad-tecnico": en("tarea-edicion-tecnico", "Informe publicabilidad"),
  "detalle-riesgo-rechazado": en("tarea-riesgo-tecnico"),
  "detalle-edicion-calidad": en("tarea-edicion"),
  "recalcular-fecha": en("tarea-edicion", "Actualizar la fecha de próxima publicación"),
  "detalle-riesgo-por-visar": en("tarea-por-visar"),
  "visar-tarea": en("visado", ACEPTAR, RECHAZAR),
  "detalle-materializado": en("tarea-materializado"),
  "decidir-nc": en("materializaciones", "No conformidad", "Vincular no conformidad"),
  "no-requiere-nc": en("materializaciones", "No requiere no conformidad"),
  "revocar-nc": en("materializaciones", "Revocar decisión"),
  "planes-contingencia": en("materializaciones", "Ver planes de contingencia"),
  "detalle-retipificar": en("tarea-retipificar"),
  "asignar-tipo-tarea": en("tarea-retipificar", "Ver riesgo"),
  proponer: enPropuesta("Proponer para publicación / Quitar propuesta"),
  "quitar-propuesta": enPropuesta("Proponer para publicación / Quitar propuesta"),
  borrador: enPropuesta("Generar borrador", "Tipo de documento", "Control de cambios"),
  publicabilidad: enPropuesta("Generar información publicabilidad"),
  "evidencias-que-faltan": enPublicacion(),
  "correo-revision": enPublicacion("Enviar correo al técnico para que revise la edición"),
  "informe-publicabilidad": enPublicacion("Generar información publicabilidad"),
  "informe-previo": en("publicar", "Ver informe previo", "Tipo de documento", "Control de cambios"),
  rechazar: enPublicacion("Rechazar"),
  "motivos-rechazo": en("rechazo", "Motivos del rechazo", "Grabar"),
  publicar: en("publicar", "Publicar"),
  "cerrar-gestion": en("publicar", "Es última publicación", "Publicar"),
  "registrar-agedo": en("publicar", "Publicar"),
  "edicion-siguiente": en("publicar", "Publicar"),
  "correo-rac": en("publicar", "Correo RAC"),
  "copia-al-rac": en("publicar", "Correo RAC", "Publicar"),
  "notas-calidad": enPestana("publicacion", "Notas Calidad"),
  "datos-publicacion": enPestana("publicacion", "Datos generales"),
  "evidencia-ute": enUte("Anexar el acuerdo con la UTE"),
  "evidencia-ute-abrir": enUte("Abrir el acuerdo con la UTE"),
  "evidencia-ute-quitar": enUte("Quitar el acuerdo con la UTE"),
  "evidencia-suministradores": enSuministradores("Anexar el acuerdo del suministrador elegido"),
  "evidencia-suministradores-abrir": enSuministradores(
    "Abrir el acuerdo del suministrador elegido",
  ),
  "evidencia-suministradores-quitar": enSuministradores(
    "Quitar el acuerdo del suministrador elegido",
  ),
  "suministradores-al-dia": enSuministradores("Actualizar la lista"),
  historial: enPublicacion("Ver historial de publicaciones"),
  "historial-correos": enPublicacion("Ver historial de correos"),
  "indicador-periodo": en("indicadores", "Semestre", "Año"),
  "indicador-proyectos": en("indicador-proyectos"),
  "indicador-calcular": en("indicadores", "Calcular"),
  "indicador-exportar": en(
    "indicadores",
    "Exportar: riesgos identificados",
    "Exportar: riesgos retirados",
    "Exportar: riesgos en oferta gestionados",
    "Exportar: riesgos materializados",
    "Exportar: riesgos en oferta trasladados",
    "Exportar: n.º de riesgos vigentes totales",
  ),
  versiones: en("versiones", "Versiones"),
  "filtrar-versiones": en("versiones", "Versión principal", "Versión", "Cambio"),
  "informe-version": en("versiones", "Informe"),
};

export const CLAVES_CON_DESTINO: readonly string[] = Object.keys(DESTINOS);

/** The Access has two publication screens, one for the Técnico and another for Calidad, with the same evidences. */
const PESTANAS_DEL_TECNICO: Readonly<Record<string, string>> = {
  Publicación: "Propuesta de publicación",
  Suministradores: "Sol. riesgos suministradores",
};

/** Where a profile finds a pending action painted, if it is. */
export function destinoDe(clave: string, rol: Me["rol"] | undefined): DestinoRiesgos | undefined {
  const destino = Object.hasOwn(DESTINOS, clave) ? DESTINOS[clave] : undefined;
  if (rol !== "tecnico" || destino?.pantalla !== "publicacion") return destino;
  const pestana = destino.pestana && (PESTANAS_DEL_TECNICO[destino.pestana] ?? destino.pestana);
  return { ...destino, pantalla: "publicacion-tecnico", pestana };
}

/** Painted screens that have an address of their own. The others are under `/pantallas/`. */
export const ENTRADAS: Readonly<Record<string, string>> = {
  publicacion: "/gestiones/:id/publicacion",
  "publicacion-tecnico": "/gestiones/:id/publicacion",
  indicadores: "/indicadores",
  versiones: "/versiones",
};

/** The gestión, and the risk record, from which a painted screen is opened: to return there. */
export type Origen = { gestion?: string; riesgo?: string };

/** The number of an address, or nothing if it is not one. */
export const numero = (valor: string | null | undefined): string | undefined =>
  valor && /^\d+$/.test(valor) ? valor : undefined;

/** The address of a painted screen: `ver` is the action that it was opened for. */
export function rutaDe(
  pantalla: string,
  { ver, desde, gestion, riesgo }: { ver?: string; desde?: string } & Origen = {},
): string {
  const entrada = ENTRADAS[pantalla];
  const conGestion = entrada?.includes(":id") ?? false;
  // Without its gestión, a screen of a gestión is only painted.
  const propia = conGestion && !gestion ? undefined : entrada?.replace(":id", gestion ?? "");
  const filtros = new URLSearchParams(
    Object.entries({
      ver,
      desde,
      gestion: propia && conGestion ? undefined : gestion,
      riesgo,
    }).filter((par): par is [string, string] => par[1] !== undefined),
  ).toString();
  const ruta = propia ?? `/pantallas/${pantalla}`;
  return filtros ? `${ruta}?${filtros}` : ruta;
}

/** The address where a profile sees a pending action painted, if it is. */
export function rutaDePendiente(
  clave: string,
  rol: Me["rol"] | undefined,
  origen: Origen = {},
): string | undefined {
  const destino = destinoDe(clave, rol);
  return destino && rutaDe(destino.pantalla, { ver: clave, desde: destino.desde, ...origen });
}
