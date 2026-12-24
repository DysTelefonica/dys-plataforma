const PREFIJO = "?volver=";
const BASE = "https://lanzadera.invalid";

/**
 * Ruta a la que volver tras iniciar sesión, o `null`. La puerta la añade como `/?volver=<ruta y consulta>`, sin
 * codificar y hasta el final. Solo vale una ruta de este mismo sitio: si no, un enlace preparado llevaría a otro.
 */
export function rutaDeVuelta(busqueda: string): string | null {
  if (!busqueda.startsWith(PREFIJO)) return null;
  const ruta = busqueda.slice(PREFIJO.length);
  if (!/^\/(?![/\\])/.test(ruta) || !URL.canParse(ruta, BASE)) return null;
  const url = new URL(ruta, BASE);
  // El navegador ignora tabuladores y saltos y convierte las barras inversas: se compara lo que entenderá él.
  if (url.origin !== BASE || url.pathname.startsWith("//")) return null;
  return url.pathname + url.search;
}
