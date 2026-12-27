import { readFileSync } from "node:fs";

const PERMISOS = new URL("../../config/permisos-rol.sql", import.meta.url);

/** Da a `rol` los permisos de config/permisos-rol.sql, uno a uno: lo que se aplica es lo que se prueba. */
export async function darPermisos(rol: string, ejecutar: (orden: string) => Promise<unknown>) {
  for (const orden of readFileSync(PERMISOS, "utf8").split("\n")) {
    if (orden.startsWith("GRANT ")) await ejecutar(orden.replaceAll("<rol>", rol));
  }
}
