import type { Destino } from "@dys/ui/pantallas";

const en = (pantalla: string, ...marca: string[]): Destino => ({ pantalla, marca });

/**
 * Where each pending action of `lista.ts` is in the painted screens of `pantallas.json`, by the visible text. Without
 * texts, it is the whole screen. An action that is not here completes a screen that the web already has, or happens
 * alone: it keeps its disabled button.
 */
export const DESTINOS: Readonly<Record<string, Destino>> = {
  "nueva-solicitud": en("solicitud-nueva"),
  "buscar-expediente": en("elegir-expediente"),
  "asociar-no-conformidad": en("solicitud-nueva", "No Conformidad asociada"),
  "cambiar-ordinal": en("solicitud-nueva", "Forzar Ordinal (opcional)"),
  "editar-pre-registro": en("solicitud-nueva"),
  "alta-desde-peticion": en("solicitud-nueva"),
  rechazar: en("rechazar-condor"),
  "anadir-adjunto": en("clasificar-adjunto"),
  "devolver-tecnica": en("rechazo-tecnica"),
  "enviar-rac": en("envio-rac"),
  "comentarios-rac": en("comentarios-rac"),
  "nueva-peticion": en("peticion"),
  "editar-peticion": en("peticion", "Guardar"),
  "eliminar-peticion": en("peticion", "Eliminar"),
  "sustituir-documento": en("peticion", "Cambiar el documento"),
  "vincular-solicitud": en("peticion", "ID Solicitud"),
  "quitar-solicitud": en("peticion", "ID Solicitud"),
};

/** The address of a painted screen: `ver` is the action that it was opened for, and `desde`, another painted screen. */
export function rutaDe(pantalla: string, extra: { ver?: string; desde?: string } = {}): string {
  const filtros = new URLSearchParams(
    Object.entries(extra).filter((par): par is [string, string] => par[1] !== undefined),
  ).toString();
  return `/pantallas/${pantalla}${filtros ? `?${filtros}` : ""}`;
}

/** Where a pending action is painted, if it is. */
export function rutaDePendiente(clave: string): string | undefined {
  const destino = DESTINOS[clave];
  return destino && rutaDe(destino.pantalla, { ver: clave });
}

const SALIDAS: readonly [patron: RegExp, nombre: string][] = [
  [/^\/$/, "Inicio"],
  [/^\/solicitudes(\?|$)/, "Solicitudes"],
  [/^\/solicitudes\/\d+(\?|$)/, "la solicitud"],
  [/^\/peticiones(\?|$)/, "Peticiones"],
  [/^\/peticiones\/\d+(\?|$)/, "la petición"],
];

/** The screen of the web to go back to, with its name; nothing if a painted screen does not open from it. */
export function salidaDe(ruta: unknown): { destino: string; nombre: string } | undefined {
  if (typeof ruta !== "string") return undefined;
  const nombre = SALIDAS.find(([patron]) => patron.test(ruta))?.[1];
  return nombre === undefined ? undefined : { destino: ruta, nombre };
}
