import type { Destino } from "@dys/ui/pantallas";

/**
 * Where each pending action of `lista.ts` is in the painted screens of `pantallas.json`, by the visible text. An
 * action that is not here completes a screen that the web already has: it keeps its disabled button.
 */
export const DESTINOS: Readonly<Record<string, Destino>> = {
  "usuarios-registrados": {
    pantalla: "usuarios-registrados",
    marca: ["Nombre", "Usuarios registrados"],
  },
  "usuario-alta": { pantalla: "usuarios-registrados", marca: ["Alta de nuevo usuario"] },
};

/** The address of a painted screen: `ver` is the action that it was opened for. */
export function rutaDe(pantalla: string, ver?: string): string {
  const ruta = `/pantallas/${pantalla}`;
  return ver ? `${ruta}?${new URLSearchParams({ ver })}` : ruta;
}

/** Where a pending action is painted, if it is. */
export function rutaDePendiente(clave: string): string | undefined {
  const destino = DESTINOS[clave];
  return destino && rutaDe(destino.pantalla, clave);
}
