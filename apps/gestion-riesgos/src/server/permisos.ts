import type { Kysely } from "kysely";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";

/**
 * Everyone admitted to the application reads every project, as in the legacy search
 * (`Form_FormProyectosGestion.cls:745-748`). `app.ts` applies it once, before any route.
 */
export function puedeConsultarGestiones(identidad: Identidad): boolean {
  return identidad.tieneAcceso;
}

/**
 * Whether the person may write in a project (`Proyecto.cls:3769`): Calidad, Administrador or a
 * responsible of its expediente. The names in `cadenanombreautorizados` authorize nobody.
 */
export async function puedeModificarGestion(
  db: Kysely<Database>,
  identidad: Identidad,
  idExpediente: number | null,
): Promise<boolean> {
  if (identidad.suplantacion?.modo === "ver") return false;
  if (esDeCalidad(identidad)) return true;
  const idUsuario = Number(identidad.usuarioId);
  if (idExpediente == null || !Number.isInteger(idUsuario)) return false;
  const responsable = await db
    .selectFrom("expedientes_legacy.tbexpedientesresponsables")
    .select("idusuario")
    .where("idexpediente", "=", idExpediente)
    .where("idusuario", "=", idUsuario)
    .limit(1)
    .executeTakeFirst();
  return responsable !== undefined;
}
