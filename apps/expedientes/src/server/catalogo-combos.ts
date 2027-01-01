import type { FastifyInstance } from "fastify";
import { type Kysely, type QueryExecutorProvider, sql } from "kysely";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import { type DatosEdicion, MENSAJES_REGISTRAR, type OpcionCombo } from "../shared/registrar.js";
import type { Database } from "./db.js";
import { USUARIOS_ELEGIBLES } from "./entidades-ficha.js";
import { nombreVisible, PERSONAS } from "./nombres-personas.js";

/*
 * Lo que el modo de edición de la ficha necesita para pintar los combos de General y para calcular el
 * tipo y el nemotécnico. Calca `Form_FormExpedienteGeneral.EstablecerCombos`
 * (`forms/Form_FormExpedienteGeneral.cls:435-575`):
 *  - grados, órganos, ejércitos y oficinas son los catálogos enteros (`Entorno`, `constructor.bas:2806`,
 *    `:2863`, `:3226`, `:3558`: `SELECT * FROM Tb…`, sin orden; aquí por nombre, que es solo de
 *    presentación);
 *  - responsables de calidad y de seguridad: las personas con ese rol en `TbResponsablesPorRol` más el
 *    responsable que ya tiene el expediente aunque no tenga el rol (`modResponsablePorRolHelper.bas
 *    :70-150`, regla 4). Quien está de baja no se ofrece, salvo si es el que ya tiene: el Access lo quita también
 *    entonces (`:213-218`). Estas dos listas son de la pestaña Entidades: General no elige responsables.
 * Los ids de las opciones son los de la Lanzadera (`TbUsuariosAplicaciones.ID`), los que el legacy guarda
 * en `IDResponsableCalidad`/`IDResponsableSeguridad` y `TbResponsablesPorRol.IDUsuario`. Los nombres, en
 * `nombres-personas.ts`.
 */

const L = "expedientes_legacy";

const catalogo = async (
  db: QueryExecutorProvider,
  tabla: string,
  id: string,
  nombre: string,
): Promise<OpcionCombo[]> =>
  (
    await sql<OpcionCombo>`SELECT ${sql.id(id)} AS id, coalesce(${sql.id(nombre)}, '') AS nombre
      FROM ${sql.table(`${L}.${tabla}`)} ORDER BY lower(${sql.id(nombre)}), ${sql.id(id)}`.execute(
      db,
    )
  ).rows;

/** Los ids de la Lanzadera con ese rol en `TbResponsablesPorRol`: lo que ofrece el combo y lo que el alta acepta. */
export const IDS_CON_ROL = (rol: "Calidad" | "Seguridad") =>
  sql`(SELECT r.idusuario FROM ${sql.table(`${L}.tbresponsablesporrol`)} r
        WHERE lower(r.rol) = lower(${rol}))`;

const porRol = async (
  db: QueryExecutorProvider,
  rol: "Calidad" | "Seguridad",
  actual: number | null,
  soloActivos = false,
): Promise<OpcionCombo[]> =>
  (
    await (soloActivos
      ? sql<OpcionCombo>`SELECT o.id, ${nombreVisible("o.id", "p")} AS nombre
          FROM (SELECT u.id FROM ${USUARIOS_ELEGIBLES} u
                WHERE u.id IN ${IDS_CON_ROL(rol)}
                   OR (u.id = ${actual}::int AND ${actual}::int <> 0)) o
          LEFT JOIN ${PERSONAS} p ON p.id = o.id
          ORDER BY lower(p.nombre), o.id`
      : sql<OpcionCombo>`SELECT o.id, ${nombreVisible("o.id", "p")} AS nombre
          FROM (SELECT u.id FROM ${USUARIOS_ELEGIBLES} u WHERE u.id IN ${IDS_CON_ROL(rol)}
                UNION SELECT ${actual}::int WHERE ${actual}::int <> 0) o
          LEFT JOIN ${PERSONAS} p ON p.id = o.id
          ORDER BY lower(p.nombre), o.id`
    ).execute(db)
  ).rows;

type Catalogos = Pick<DatosEdicion, "grados" | "organos" | "ejercitos" | "oficinas">;
export type Combos = Catalogos & Pick<DatosEdicion, "calidad" | "seguridad">;

/**
 * Los catálogos de General y las personas con cada rol; `actual` son los responsables que ya tiene el
 * expediente (o el padre en un alta derivada). Con `soloActivos` (alta), `actual` solo se añade si sigue activo
 * (`USUARIOS_ELEGIBLES`); en edición se conserva aunque esté de baja.
 */
export async function cargarCombos(
  db: QueryExecutorProvider,
  actual: { calidad: number | null; seguridad: number | null },
  opciones: { soloActivos?: boolean } = {},
): Promise<Combos> {
  const soloActivos = opciones.soloActivos ?? false;
  return {
    ...(await cargarCatalogos(db)),
    calidad: await porRol(db, "Calidad", actual.calidad, soloActivos),
    seguridad: await porRol(db, "Seguridad", actual.seguridad, soloActivos),
  };
}

/** Los cuatro catálogos enteros que se eligen en General. */
export async function cargarCatalogos(db: QueryExecutorProvider): Promise<Catalogos> {
  return {
    grados: await catalogo(
      db,
      "tbgradosclasificacion",
      "idgradoclasificacion",
      "gradoclasificacion",
    ),
    organos: await catalogo(
      db,
      "tborganoscontratacion",
      "idorganocontratacion",
      "organocontratacion",
    ),
    ejercitos: await catalogo(db, "tbejercitos", "idejercito", "ejercito"),
    oficinas: await catalogo(db, "tboficinasprograma", "idoficinaprograma", "oficinaprograma"),
  };
}

export function registrarCombos(app: FastifyInstance, db: Kysely<Database>): void {
  app.get<{ Params: { id: string } }>(
    "/api/expedientes/:id/edicion",
    async (request, reply): Promise<DatosEdicion | undefined> => {
      // Con una suplantación `identidad` es el sujeto: manda su perfil.
      if (!request.identidad)
        throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      if (!esTramitador(request.identidad.perfil)) {
        return reply.code(403).send({ error: MENSAJES_REGISTRAR.soloPerfil });
      }
      const parsed = idExpedienteSchema.safeParse(request.params.id);
      if (!parsed.success) return reply.code(400).send({ error: MENSAJES_REGISTRAR.idNoValido });
      const id = parsed.data;

      const { rows } = await sql<{
        esam: string | null;
        eslote: string | null;
        esbasado: string | null;
        esexpediente: string | null;
        calidad: number | null;
        seguridad: number | null;
        padre_esam: string | null;
        padre_eslote: string | null;
        padre_nemotecnico: string | null;
        tiene_padre: boolean;
        enlazado: boolean;
        ordinale2e: number | null;
      }>`SELECT e.esam, e.eslote, e.esbasado, e.esexpediente,
                e.idresponsablecalidad AS calidad, e.idresponsableseguridad AS seguridad,
                p.esam AS padre_esam, p.eslote AS padre_eslote, p.nemotecnico AS padre_nemotecnico,
                p.idexpediente IS NOT NULL AS tiene_padre,
                EXISTS (SELECT 1 FROM ${sql.table(`${L}.tbe2eenlaces`)} l
                        WHERE l.idexpediente = e.idexpediente AND l.fechabaja IS NULL) AS enlazado,
                e.ordinale2e
         FROM ${sql.table(`${L}.tbexpedientes`)} e
         LEFT JOIN ${sql.table(`${L}.tbexpedientes`)} p ON p.idexpediente = e.idexpedientepadre
         WHERE e.idexpediente = ${id}`.execute(db);
      const f = rows[0];
      if (!f) return reply.code(404).send({ error: MENSAJES_REGISTRAR.noEncontrado });

      return {
        ...(await cargarCombos(db, { calidad: f.calidad, seguridad: f.seguridad })),
        banderas: {
          esam: f.esam,
          eslote: f.eslote,
          esbasado: f.esbasado,
          esexpediente: f.esexpediente,
        },
        padre: f.tiene_padre
          ? { esam: f.padre_esam, eslote: f.padre_eslote, nemotecnico: f.padre_nemotecnico }
          : null,
        // `OrdinalE2E` solo se ve con el enlace vivo; un valor residual no cuenta (`:250-274`).
        enlazadoE2E: f.enlazado,
        ordinalE2E: f.enlazado ? f.ordinale2e : null,
      };
    },
  );
}
