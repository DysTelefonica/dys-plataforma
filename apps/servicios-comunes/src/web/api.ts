/**
 * Dirección de una llamada a la API. Cuelga de la base de la web (`/desarrollo/` detrás de la
 * puerta, que quita el prefijo antes de llegar al servidor; `/` sin prefijo), así que vale igual
 * en desarrollo y detrás de ella.
 */
export function urlApi(ruta: string, base: string = import.meta.env.BASE_URL): string {
  return `${base.replace(/\/$/, "")}${ruta}`;
}
