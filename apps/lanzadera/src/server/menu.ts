import { tieneAcceso } from "@dys/identidad/permisos";
import type { Kysely } from "kysely";
import { NINGUN_PERMISO, type PermisosAplicacion } from "../shared/permisos.js";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import type { Database } from "./db.js";
import { permisosLegacyDe, personaLegacyDe } from "./permisos-legacy.js";

export type AplicacionBase = { clave: string; nombre: string; descripcion: string };
export type Menu = {
  esAdmin: boolean;
  aplicaciones: (AplicacionBase & { permisos: PermisosAplicacion })[];
  otrasAplicaciones: AplicacionBase[];
};

/**
 * Qué aplicaciones del fichero `config/aplicaciones.json` puede abrir una persona, según sus permisos reales
 * en el legacy. La administradora general ve todas; las demás, solo las que cumplen `tieneAcceso`. Los ids
 * del legacy que no estén en el fichero no se muestran ni se cuentan, y una del fichero sin fila en `tbaplicaciones` no
 * se ofrece a nadie.
 */
export async function menuDe(db: Kysely<Database>, correo: string): Promise<Menu> {
  const [persona, filas, catalogo, sinFila] = await Promise.all([
    personaLegacyDe(db, correo),
    permisosLegacyDe(db, correo),
    db
      .selectFrom("aplicaciones")
      .select(["clave", "nombre", "descripcion"])
      .orderBy("id")
      .execute(),
    aplicacionesSinFila(db),
  ]);
  const esAdmin = persona?.esAdministrador ?? false;
  const permisosDe = new Map(filas.map((f) => [f.idAplicacion, f.permisos]));
  const idDe = new Map(APLICACIONES_LEGACY.map((a) => [a.clave, a.idaplicacion]));
  const menu: Menu = { esAdmin, aplicaciones: [], otrasAplicaciones: [] };
  for (const app of catalogo) {
    const id = idDe.get(app.clave);
    if (id === undefined || sinFila.some((a) => a.idaplicacion === id)) continue;
    const permisos = permisosDe.get(id);
    if (esAdmin) menu.aplicaciones.push({ ...app, permisos: permisos ?? { ...NINGUN_PERMISO } });
    else if (permisos && tieneAcceso(permisos)) menu.aplicaciones.push({ ...app, permisos });
    else menu.otrasAplicaciones.push(app);
  }
  return menu;
}
