import type { RutaCatalogo } from "./catalogo-ruta";

/**
 * Las pantallas de la web, con su dirección bajo la base (`/desarrollo/`); `:clave` es la de una aplicación. Cada una
 * la lee su función (`leerRuta`, `aplicacionDeLaDireccion`, `esRutaAyuda`) y cada una tiene su artículo de ayuda
 * (`ayuda/catalogo.ts`): una prueba compara esta lista con los artículos.
 */
export const RUTAS = [
  "/",
  "/tareas/:clave",
  "/catalogo",
  "/catalogo/:clave",
  "/catalogo/:clave/resultados",
  "/ayuda",
] as const;

/** Si la dirección pide la ayuda completa, colgada de la base de la web. */
export function esRutaAyuda(camino: string, base: string = import.meta.env.BASE_URL): boolean {
  return camino.startsWith(base) && /^ayuda\/?$/.test(camino.slice(base.length));
}

/**
 * La ruta de la pantalla que piden esos datos, como la escriben los artículos de ayuda (sin la base): `/tareas/nc`,
 * `/catalogo/nc/resultados`. Sale de lo que ya leyeron las funciones de dirección, no vuelve a leer la dirección.
 */
export function rutaDePantalla({
  ayuda,
  catalogo,
  aplicacion,
}: {
  ayuda: boolean;
  catalogo: RutaCatalogo | null;
  aplicacion: string | null;
}): string {
  if (ayuda) return "/ayuda";
  if (catalogo) {
    return `/catalogo${catalogo.clave ? `/${catalogo.clave}` : ""}${catalogo.resultados ? "/resultados" : ""}`;
  }
  return aplicacion ? `/tareas/${aplicacion}` : "/";
}
