import { tieneAcceso } from "@dys/identidad/permisos";
import type { Kysely } from "kysely";
import { NINGUN_PERMISO, type PermisosAplicacion } from "../shared/permisos.js";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import {
  APLICACIONES_LEGACY,
  APLICACIONES_UNIFICADAS,
  clavesQueAbren,
} from "./aplicaciones-legacy.js";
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
 * se ofrece a nadie. Las parejas de `APLICACIONES_UNIFICADAS` salen una sola vez.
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
  for (const { clave, nombre, descripcion } of catalogo) {
    if (APLICACIONES_UNIFICADAS.some((u) => u.otra === clave)) continue;
    const ids = clavesQueAbren(clave).flatMap((c) => {
      const id = idDe.get(c);
      return id === undefined || sinFila.some((a) => a.idaplicacion === id) ? [] : [id];
    });
    if (ids.length === 0) continue;
    const unificada = APLICACIONES_UNIFICADAS.find((u) => u.clave === clave);
    const app = {
      clave,
      nombre: unificada?.nombre ?? nombre,
      descripcion: unificada?.descripcion ?? descripcion,
    };
    const suyos = ids.flatMap((id) => permisosDe.get(id) ?? []);
    const permisos = suyos.find((p) => tieneAcceso(p)) ?? suyos[0];
    if (esAdmin) menu.aplicaciones.push({ ...app, permisos: permisos ?? { ...NINGUN_PERMISO } });
    else if (permisos && tieneAcceso(permisos)) menu.aplicaciones.push({ ...app, permisos });
    else menu.otrasAplicaciones.push(app);
  }
  return menu;
}
