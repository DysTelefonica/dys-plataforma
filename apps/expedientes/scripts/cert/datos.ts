import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { type Kysely, sql } from "kysely";
import { IDS_CON_ROL } from "../../src/server/catalogo-combos.js";
import type { Database } from "../../src/server/db.js";
import { USUARIOS_ELEGIBLES } from "../../src/server/entidades-ficha.js";
import { type Ctx, Interrumpido, info } from "./comprobaciones.js";

/*
 * Elección de los datos del recorrido, siempre por consulta y de forma determinista (el id más bajo
 * que cumple el criterio): ni un id inventado ni un dato personal en la salida (solo ids).
 * Y la preparación mínima que la API no puede hacer: la persona de la web que escribe, en el esquema
 * `expedientes` (adaptador provisional de identidad).
 */

const DOMINIO = "ejemplo.invalid";
export const CORREO_CERT = `cert-recorrido@${DOMINIO}`;
export const CORREO_TECNICO = `cert-tecnico@${DOMINIO}`;

/** El dominio que llevaban las personas de certificación de las ejecuciones anteriores; se compone para no escribirlo. */
const DOMINIO_ANTERIOR = ["ejemplo", "test"].join(".");

/**
 * Las personas web de certificación que dejó una ejecución anterior (`cert-recorrido`, `cert-tecnico` y
 * `cert-persona-<id>` con el dominio anterior) pasan al dominio actual: es la MISMA fila (mismo id y mapeo a la
 * Lanzadera), así la persona que escribe se reutiliza y no queda una fila huérfana que además excluiría a su
 * persona de la Lanzadera (`elegirPersona`). Solo se tocan esos tres marcadores exactos; nunca la fila de nadie más ni
 * una fila a la que ya le corresponda el correo nuevo. Devuelve cuántas renombró.
 */
export async function adoptarPersonasAnteriores(db: Kysely<Database>): Promise<number> {
  const { rows } = await sql<{ id: number }>`UPDATE expedientes.usuarios u
    SET email = split_part(u.email, '@', 1) || '@' || ${DOMINIO}
    WHERE (lower(u.email) IN (${`cert-recorrido@${DOMINIO_ANTERIOR}`}, ${`cert-tecnico@${DOMINIO_ANTERIOR}`})
        OR lower(u.email) LIKE ${`cert-persona-%@${DOMINIO_ANTERIOR}`})
      AND NOT EXISTS (SELECT 1 FROM expedientes.usuarios o
                      WHERE lower(o.email) = lower(split_part(u.email, '@', 1) || '@' || ${DOMINIO}))
    RETURNING u.id`.execute(db);
  return rows.length;
}

export type Datos = {
  /** `TbUsuariosAplicaciones.ID` de la persona que escribe. */
  u0: number;
  /** Los dos responsables que se asignan en Entidades. */
  responsables: [number, number];
  calidad: number | null;
  seguridad: number | null;
  organo: number;
  ejercito: { id: number; nombre: string };
  grado: number | null;
  oficina: number | null;
  /** Hasta dos del catálogo: el segundo se añade y se quita. */
  comerciales: number[];
  cpvs: number[];
  racs: number[];
  lugares: number[];
  pecal: number[];
  /** `CadenaPECAL` con el primer PECAL y con los dos (orden de la base: `ORDER BY pecal`). */
  cadenaPecal: [string, string | null];
  /** Un suministrador de consorcio propio y dos que no lo son. */
  propio: number;
  ajenos: [number, number];
  /** Id de la Lanzadera → id de su persona en `expedientes.usuarios` (distinto del primero). */
  web: Record<number, number>;
};

const L = "expedientes_legacy";

async function primeros(
  db: Kysely<Database>,
  tabla: string,
  columna: string,
  n: number,
  donde = sql`true`,
): Promise<number[]> {
  const { rows } = await sql<{ id: number }>`SELECT ${sql.ref(columna)} AS id
    FROM ${sql.table(`${L}.${tabla}`)} WHERE ${donde} ORDER BY ${sql.ref(columna)} LIMIT ${n}`.execute(
    db,
  );
  return rows.map((r) => r.id);
}

const exigir = (valores: number[], minimo: number, que: string): number[] => {
  if (valores.length < minimo) throw new Interrumpido(`Catálogo sin datos suficientes: ${que}`);
  return valores;
};

/**
 * Elige la persona que escribe: activa (`fechabaja IS NULL`) y, entre ellas, la ya mapeada a la web o, si no, la de
 * menor id sin fila de TbUltimoCambio.
 */
async function elegirPersona(db: Kysely<Database>): Promise<number> {
  let rows: { id: number }[];
  try {
    rows = (
      await sql<{ id: number }>`SELECT l.id
        FROM lanzadera_legacy.tbusuariosaplicaciones l
        WHERE l.fechabaja IS NULL
          AND NOT EXISTS (SELECT 1 FROM expedientes.usuarios u
                          WHERE u.id_lanzadera = l.id AND u.email <> ${CORREO_CERT})
        ORDER BY EXISTS (SELECT 1 FROM expedientes.usuarios u
                         WHERE u.id_lanzadera = l.id AND u.email = ${CORREO_CERT}) DESC,
                 EXISTS (SELECT 1 FROM ${sql.table(`${L}.tbultimocambio`)} c
                         WHERE c.idusuariocambio = l.id),
                 l.id
        LIMIT 1`.execute(db)
    ).rows;
  } catch {
    throw new Interrumpido("No se puede leer lanzadera_legacy.tbusuariosaplicaciones");
  }
  const id = rows[0]?.id;
  if (id === undefined)
    throw new Interrumpido("Sin personas activas en la Lanzadera para la persona que escribe");
  return id;
}

export async function elegirDatos(ctx: Pick<Ctx, "db" | "salida">): Promise<Datos> {
  const { db } = ctx;
  const adoptadas = await adoptarPersonasAnteriores(db);
  if (adoptadas > 0)
    info(
      ctx,
      `personas de certificación de ejecuciones anteriores: ${adoptadas} pasan al correo actual`,
    );
  const u0 = await elegirPersona(db);

  // Solo las que `altaResponsable` acepta (`USUARIOS_ELEGIBLES`) y que además están en la Lanzadera: la FK de
  // `TbExpedientesResponsables` apunta a ella.
  const personas = (
    await sql<{ id: number }>`SELECT u.id FROM ${USUARIOS_ELEGIBLES} u
      WHERE u.id <> ${u0}
        AND EXISTS (SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones l WHERE l.id = u.id)
      ORDER BY u.id LIMIT 2`.execute(db)
  ).rows.map((r) => r.id);
  const [r1, r2] = exigir(
    personas,
    2,
    "responsables: dos personas elegibles (activas) de la Lanzadera",
  );

  // Con el rol en `TbResponsablesPorRol` (el combo del alta) y activa en la Lanzadera.
  const conRol = async (rol: "Calidad" | "Seguridad"): Promise<number> => {
    const id = (
      await sql<{ id: number | null }>`SELECT min(l.id) AS id
        FROM lanzadera_legacy.tbusuariosaplicaciones l
        WHERE l.fechabaja IS NULL AND l.id IN ${IDS_CON_ROL(rol)}`.execute(db)
    ).rows[0]?.id;
    if (id === null || id === undefined)
      throw new Interrumpido(`Sin persona activa con el rol ${rol} (TbResponsablesPorRol)`);
    return id;
  };

  const [organo] = exigir(
    await primeros(db, "tborganoscontratacion", "idorganocontratacion", 1),
    1,
    "órganos de contratación",
  );
  const ejercitos = await sql<{ id: number; nombre: string }>`
    SELECT idejercito AS id, ejercito AS nombre FROM ${sql.table(`${L}.tbejercitos`)}
    WHERE btrim(coalesce(ejercito, '')) <> '' AND lower(ejercito) <> 'n/a'
    ORDER BY idejercito LIMIT 1`.execute(db);
  const ejercito = ejercitos.rows[0];
  if (!ejercito) throw new Interrumpido("Catálogo sin datos suficientes: ejércitos");

  const pecal = exigir(
    await primeros(
      db,
      "tbpecal",
      "idpecal",
      2,
      sql`btrim(coalesce(pecal, '')) <> '' AND lower(pecal) <> 'n/a'`,
    ),
    1,
    "PECAL",
  );
  const cadena = async (ids: number[]): Promise<string | null> =>
    ids.length === 0
      ? null
      : ((
          await sql<{ c: string }>`SELECT string_agg(p, '|' ORDER BY p) AS c
            FROM (SELECT DISTINCT pecal AS p FROM ${sql.table(`${L}.tbpecal`)}
                  WHERE idpecal = ANY(${ids}::int[])) x`.execute(db)
        ).rows[0]?.c ?? null);

  const propio = exigir(
    await primeros(
      db,
      "tbsuministradores",
      "idsuministrador",
      1,
      sql`lower(coalesce(consorciopropio, 'No')) = 'sí'`,
    ),
    1,
    "suministradores de consorcio propio",
  )[0] as number;
  const ajenos = exigir(
    await primeros(
      db,
      "tbsuministradores",
      "idsuministrador",
      2,
      sql`lower(coalesce(consorciopropio, 'No')) <> 'sí'`,
    ),
    2,
    "dos suministradores que no son de consorcio propio",
  );

  const datos: Datos = {
    u0,
    responsables: [r1 as number, r2 as number],
    calidad: await conRol("Calidad"),
    seguridad: await conRol("Seguridad"),
    organo: organo as number,
    ejercito,
    grado: (await primeros(db, "tbgradosclasificacion", "idgradoclasificacion", 1))[0] ?? null,
    oficina: (await primeros(db, "tboficinasprograma", "idoficinaprograma", 1))[0] ?? null,
    comerciales: exigir(await primeros(db, "tbcomerciales", "idcomercial", 2), 1, "comerciales"),
    cpvs: exigir(await primeros(db, "tbcpv", "idcpv", 2), 1, "CPV"),
    racs: exigir(await primeros(db, "tbracs", "idrac", 2), 1, "RAC"),
    lugares: exigir(await primeros(db, "tblugaresejecucion", "idlugarejecucion", 2), 1, "lugares"),
    pecal,
    cadenaPecal: [(await cadena(pecal.slice(0, 1))) as string, await cadena(pecal)],
    propio,
    ajenos: [ajenos[0] as number, ajenos[1] as number],
    web: {},
  };
  info(
    ctx,
    `selección (solo ids): persona Lanzadera=${u0}, responsables=${datos.responsables.join(",")}, calidad=${datos.calidad ?? "-"}, seguridad=${datos.seguridad ?? "-"}, órgano=${datos.organo}, ejército=${datos.ejercito.id}, grado=${datos.grado ?? "-"}, oficina=${datos.oficina ?? "-"}, comerciales=${datos.comerciales.join(",")}, cpv=${datos.cpvs.join(",")}, rac=${datos.racs.join(",")}, lugares=${datos.lugares.join(",")}, pecal=${datos.pecal.join(",")}, suministrador propio=${datos.propio}, ajenos=${datos.ajenos.join(",")}`,
  );
  return datos;
}

/**
 * Lo mínimo que la API no puede hacer, solo en el esquema `expedientes`, sin ids explícitos:
 *  - la persona de la web que escribe (perfil Tramitación), con la contraseña de esta ejecución (nunca
 *    se muestra) y mapeada a su persona de la Lanzadera (`id_lanzadera`);
 *  - una persona web por cada responsable, de calidad o de seguridad, con su `id_lanzadera` y un id
 *    de identidad PROPIO (se reutiliza la que ya exista para esa persona). Las columnas legacy guardan el
 *    id de la Lanzadera (issue #86); para que ninguna comprobación pase por coincidencia, el id web de
 *    estas personas nunca es el de la Lanzadera: si la identidad lo asigna igual, se descarta esa fila
 *    (la creó esta ejecución) y se crea otra.
 * Rellena `datos.web` (id de la Lanzadera → id web) y devuelve la contraseña de quien escribe.
 */
export async function prepararPersonas(db: Kysely<Database>, datos: Datos): Promise<string> {
  const password = randomBytes(24).toString("hex");
  const hashPassword = await hash(password);
  const hashAjeno = await hash(randomBytes(24).toString("hex"));
  const personas = new Set(
    [...datos.responsables, datos.calidad, datos.seguridad].filter((x): x is number => x !== null),
  );
  for (const lanzadera of personas) {
    const previa = await sql<{ id: number }>`SELECT id FROM expedientes.usuarios
      WHERE id_lanzadera = ${lanzadera}`.execute(db);
    let id = previa.rows[0]?.id;
    for (let intento = 0; id === undefined && intento < 5; intento++) {
      const nueva = (
        await sql<{ id: number }>`INSERT INTO expedientes.usuarios
            (email, nombre, cargo, perfil, es_admin, password_hash, id_lanzadera)
          VALUES (${`cert-persona-${lanzadera}@${DOMINIO}`}, ${`Persona de certificación ${lanzadera}`},
            'Certificación', 'Consulta', false, ${hashAjeno}, ${lanzadera})
          ON CONFLICT (email) DO UPDATE SET id_lanzadera = EXCLUDED.id_lanzadera
          RETURNING id`.execute(db)
      ).rows[0]?.id;
      if (nueva === lanzadera) {
        await sql`DELETE FROM expedientes.usuarios WHERE id = ${nueva}`.execute(db);
      } else id = nueva;
    }
    if (id === undefined)
      throw new Interrumpido("No se pudo crear la persona web de un responsable");
    datos.web[lanzadera] = id;
  }
  await sql`INSERT INTO expedientes.usuarios
      (email, nombre, cargo, perfil, es_admin, password_hash, id_lanzadera, usuario_red)
    VALUES (${CORREO_CERT}, 'Persona de certificación', 'Certificación', 'Tramitación', false,
      ${hashPassword}, ${datos.u0}, 'cert.recorrido')
    ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash,
      perfil = 'Tramitación', es_admin = false, id_lanzadera = EXCLUDED.id_lanzadera,
      fallos_login = 0, bloqueado_hasta = NULL`.execute(db);
  return password;
}

/**
 * La persona web SIN tramitador (perfil Consulta = técnico) con la que se comprueba el permiso del Gestor
 * E2E, en el esquema `expedientes` y sin ids explícitos. Se reutiliza la de una ejecución anterior (mismo
 * correo); si no existe, se mapea a la persona de menor id de la Lanzadera que no tenga ya una persona web
 * (`id_lanzadera` es único). Devuelve su contraseña de esta ejecución (nunca se muestra) o `null` si no hay
 * ninguna persona libre.
 */
export async function prepararTecnico(db: Kysely<Database>, datos: Datos): Promise<string | null> {
  const password = randomBytes(24).toString("hex");
  const hashPassword = await hash(password);
  const previa = await sql`UPDATE expedientes.usuarios
    SET password_hash = ${hashPassword}, perfil = 'Consulta', es_admin = false,
      fallos_login = 0, bloqueado_hasta = NULL
    WHERE email = ${CORREO_TECNICO} RETURNING id`.execute(db);
  if (previa.rows.length > 0) return password;
  const libre = (
    await sql<{ id: number }>`SELECT l.id FROM lanzadera_legacy.tbusuariosaplicaciones l
      WHERE l.id <> ${datos.u0} AND l.fechabaja IS NULL
        AND NOT EXISTS (SELECT 1 FROM expedientes.usuarios u WHERE u.id_lanzadera = l.id)
      ORDER BY l.id LIMIT 1`.execute(db)
  ).rows[0]?.id;
  if (libre === undefined) return null;
  await sql`INSERT INTO expedientes.usuarios
      (email, nombre, cargo, perfil, es_admin, password_hash, id_lanzadera)
    VALUES (${CORREO_TECNICO}, 'Persona técnica de certificación', 'Certificación', 'Consulta',
      false, ${hashPassword}, ${libre})`.execute(db);
  return password;
}
