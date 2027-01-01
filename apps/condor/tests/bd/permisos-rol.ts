import { readFileSync } from "node:fs";

const PERMISOS = new URL("../../config/permisos-rol.sql", import.meta.url);

/** Applies GRANT lines from `config/permisos-rol.sql` to `rol` one by one. */
export async function darPermisos(rol: string, ejecutar: (orden: string) => Promise<unknown>) {
  for (const orden of readFileSync(PERMISOS, "utf8").split("\n")) {
    if (orden.startsWith("GRANT ")) await ejecutar(orden.replaceAll("<rol>", rol));
  }
}
