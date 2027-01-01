import type { Kysely } from "kysely";
import type { Database } from "./db.js";
import { esDeCalidad, type Identidad } from "./identidad.js";
import { tecnicoAutorizadoEnProyecto } from "./publicabilidad.js";

type ProyectoConsultable = { idexpediente: number | null; cadenanombreautorizados: string | null };

/**
 * Whether the person may read a project: Calidad and Administrador, any of them; a Técnico, the
 * ones where they are a responsible of the expediente or named in `cadenanombreautorizados`.
 */
export async function puedeConsultarGestion(
  db: Kysely<Database>,
  identidad: Identidad,
  proyecto: ProyectoConsultable,
): Promise<boolean> {
  if (esDeCalidad(identidad)) return true;
  const responsables =
    proyecto.idexpediente != null
      ? await db
          .selectFrom("expedientes_legacy.tbexpedientesresponsables")
          .select("idusuario")
          .where("idexpediente", "=", proyecto.idexpediente)
          .execute()
      : [];
  return tecnicoAutorizadoEnProyecto(identidad, {
    responsablesExpedienteIds: responsables.map((r) => r.idusuario),
    cadenaNombreAutorizados: proyecto.cadenanombreautorizados,
  });
}

/** The rule of `puedeConsultarGestion` for a list, with a single query; it keeps the order. */
export async function soloVisibles<T extends ProyectoConsultable>(
  db: Kysely<Database>,
  identidad: Identidad,
  consulta: T[] | Promise<T[]>,
): Promise<T[]> {
  if (esDeCalidad(identidad)) return consulta;
  const idUsuario = Number(identidad.usuarioId);
  const [responsabilidades, proyectos] = await Promise.all([
    Number.isInteger(idUsuario)
      ? db
          .selectFrom("expedientes_legacy.tbexpedientesresponsables")
          .select("idexpediente")
          .where("idusuario", "=", idUsuario)
          .execute()
      : [],
    consulta,
  ]);
  const expedientes = new Set(responsabilidades.map((r) => r.idexpediente));
  return proyectos.filter((p) =>
    tecnicoAutorizadoEnProyecto(identidad, {
      responsablesExpedienteIds:
        p.idexpediente != null && expedientes.has(p.idexpediente) ? [idUsuario] : [],
      cadenaNombreAutorizados: p.cadenanombreautorizados,
    }),
  );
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
