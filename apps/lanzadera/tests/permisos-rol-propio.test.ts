import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { aplicarPermisosPropios, permisosAjenosDeMas } from "../src/server/permisos-rol-propio.js";
import { sembrar } from "../src/server/seed-datos.js";
import { CREDENCIALES, conBd, urlDelRol } from "./helpers.js";

/*
 * Lista cerrada: cada tabla del esquema `lanzadera` con lo que puede hacer el rol que atiende y en qué columnas.
 * S(ELECT), I(NSERT), U(PDATE), D(ELETE); nunca R(EFERENCES), T(RUNCATE) ni G (TRIGGER). Una tabla o una columna nueva
 * la rompe hasta que se decide su permiso en `config/permisos-rol-propio.sql`.
 */
const LISTA = {
  "accesos -": "aplicacion_id perfil usuario_id",
  "accesos_sesion I": "evento id ip momento motivo sesion_id usuario_id",
  "aplicaciones SI": "clave id",
  "aplicaciones SIU": "descripcion nombre",
  "auditoria SI": "actor_id detalle id ip metodo momento resultado ruta sujeto_id suplantacion_id",
  "auditoria_administracion SI": "accion actor_id detalle id momento sujeto_id",
  "auditoria_aplicaciones I": "accion actor_id detalle id idaplicacion momento",
  "auditoria_personas_access I": "accion actor_id detalle id id_access momento",
  "auditoria_resultados SI": "auditoria_id detalle id momento resultado",
  "avisos_usuario SID": "id momento texto usuario_id",
  "avisos_usuario SIUD": "leido",
  "confirmaciones_pendientes SI":
    "caduca_en creado_en datos id orden sujeto_id texto token_id token_nombre usuario_id",
  "confirmaciones_pendientes SIU": "estado resuelto_en",
  "enlaces_acceso SI": "creado_en creado_por expira_en id token_hash usuario_id",
  "enlaces_acceso SIU": "cancelado_en usado_en",
  "entradas_aplicacion SI":
    "actor_id aplicacion id momento resultado sesion_id sujeto_id suplantacion_id",
  "kysely_migration S": "name timestamp",
  "kysely_migration_lock -": "id is_locked",
  "sesiones SID": "creada_en expira_en id usuario_id",
  "sesiones SIUD": "sujeto_id suplantacion_id ultima_actividad",
  "suplantaciones SI": "actor_id fin_previsto id inicio motivo sujeto_id",
  "suplantaciones SIU": "fin_real finalizada_por modo_actuar_desde motivo_actuar",
  "tokens_personales SI": "ambitos caduca_en creado_en huella id nombre principio usuario_id",
  "tokens_personales SIU": "retirado_en retirado_por ultimo_uso ultimo_uso_ip",
  "usuarios SI": "cargo email es_admin id",
  "usuarios SIU": "bloqueado_hasta contrasena_desde fallos_login nombre password_hash",
};
const SOLO_EL_FICHERO = { tablas: LISTA, secuencias: 0, funciones: 0, usar: true, crear: false };

const LETRAS = { SELECT: "S", INSERT: "I", UPDATE: "U", REFERENCES: "R" };
const DE_TABLA = { DELETE: "D", TRUNCATE: "T", TRIGGER: "G" };
const letra = (funcion: string, columna: string, permisos: Record<string, string>) =>
  Object.entries(permisos)
    .map(([p, l]) => `CASE WHEN ${funcion}(c.oid, ${columna}'${p}') THEN '${l}' END`)
    .join(", ");

/** Los permisos efectivos de quien tiene la conexión sobre el esquema propio. */
async function permisos(url: string) {
  const db = createDb(url);
  try {
    const { rows } = await sql<{ clave: string; columnas: string }>`
      SELECT c.relname || ' ' || coalesce(nullif(concat(${sql.raw(letra("has_column_privilege", "a.attnum, ", LETRAS))},
          ${sql.raw(letra("has_table_privilege", "", DE_TABLA))}), ''), '-') AS clave,
        string_agg(a.attname, ' ' ORDER BY a.attname) AS columnas
      FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE c.relnamespace = 'lanzadera'::regnamespace AND c.relkind NOT IN ('S', 'i')
      GROUP BY 1`.execute(db);
    const otros = await sql<{
      secuencias: number;
      funciones: number;
      usar: boolean;
      crear: boolean;
    }>`
      SELECT (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'lanzadera'::regnamespace
          AND CASE relkind WHEN 'S' THEN has_sequence_privilege(oid, 'USAGE, SELECT, UPDATE') END) AS secuencias,
        (SELECT count(*)::int FROM pg_proc, aclexplode(proacl) x
          WHERE pronamespace = 'lanzadera'::regnamespace
            AND x.grantee = current_user::text::regrole) AS funciones,
        has_schema_privilege('lanzadera', 'USAGE') AS usar,
        has_schema_privilege('lanzadera', 'CREATE') AS crear`.execute(db);
    return {
      tablas: Object.fromEntries(rows.map((r) => [r.clave, r.columnas])),
      ...otros.rows[0],
    };
  } finally {
    await db.destroy();
  }
}

describe("el rol que atiende y la auditoría, que es de solo añadir", () => {
  const PERSONA = "(SELECT min(id) FROM lanzadera.usuarios)";
  let rol: Kysely<Database>;
  beforeAll(async () => {
    rol = createDb(urlDelRol());
    await conBd(async (db) => {
      await sembrar(db, CREDENCIALES);
      await sql`INSERT INTO lanzadera.auditoria (momento, actor_id, metodo, ruta, ip)
        VALUES (now(), ${sql.raw(PERSONA)}, 'GET', '/api/prueba', '127.0.0.1')`.execute(db);
    });
  });
  afterAll(() => rol.destroy());

  it.each(
    Object.entries({
      auditoria: `(momento, actor_id, metodo, ruta, ip) VALUES (now(), ${PERSONA}, 'GET', '/', '::1')`,
      auditoria_resultados:
        "(auditoria_id, momento, detalle) SELECT min(id), now(), '{}' FROM lanzadera.auditoria",
      auditoria_administracion: `(momento, accion, sujeto_id) VALUES (now(), 'x', ${PERSONA})`,
      auditoria_aplicaciones: `(momento, actor_id, accion, idaplicacion, detalle) VALUES (now(), ${PERSONA}, 'x', 1, '{}')`,
      auditoria_personas_access: `(momento, actor_id, accion, id_access, detalle) VALUES (now(), ${PERSONA}, 'x', -1, '{}')`,
      entradas_aplicacion: `(momento, sesion_id, aplicacion, actor_id, resultado) VALUES (now(), 'x', 'nc', ${PERSONA}, 'entrada')`,
      accesos_sesion: "(momento, evento, motivo) VALUES (now(), 'rechazo', 'desconocida')",
    }),
  )("%s: anota, y ni cambia, ni borra, ni vacía, ni quita la protección", async (t, fila) => {
    const tabla = `lanzadera.${t}`;
    const filas = async () =>
      (await conBd((db) => sql.raw(`SELECT * FROM ${tabla} ORDER BY id`).execute(db))).rows;
    const antes = await filas();
    await sql.raw(`INSERT INTO ${tabla} ${fila}`).execute(rol);
    const despues = await filas();
    expect(despues).toHaveLength(antes.length + 1);
    for (const orden of [
      `UPDATE ${tabla} SET momento = now()`,
      `DELETE FROM ${tabla}`,
      `TRUNCATE ${tabla} CASCADE`,
      `DROP TABLE ${tabla} CASCADE`,
      `ALTER TABLE ${tabla} DISABLE TRIGGER USER`,
    ]) {
      await expect(sql.raw(orden).execute(rol), orden).rejects.toMatchObject({ code: "42501" });
    }
    expect(await filas()).toEqual(despues);
  });

  it("auditoria_personas_access: tampoco la cambia, borra ni vacía quien es dueño", async () => {
    const tabla = "lanzadera.auditoria_personas_access";
    const ejecutar = (orden: string) => conBd((db) => sql.raw(orden).execute(db));
    await ejecutar(`INSERT INTO ${tabla} (momento, actor_id, accion, id_access, detalle)
      VALUES (now(), ${PERSONA}, 'x', -1, '{}')`);
    const antes = (await ejecutar(`SELECT * FROM ${tabla} ORDER BY id`)).rows;
    for (const orden of ["UPDATE % SET accion = 'otra'", "DELETE FROM %", "TRUNCATE %"]) {
      await expect(ejecutar(orden.replace("%", tabla))).rejects.toThrow("solo admite inserciones");
    }
    expect((await ejecutar(`SELECT * FROM ${tabla} ORDER BY id`)).rows).toEqual(antes);
  });

  it("fuera de su esquema tiene solo lo que autoriza el fichero de la base común", async () => {
    const atiende = new URL(urlDelRol()).username;
    expect(await conBd((db) => permisosAjenosDeMas(db, atiende))).toEqual([]);
  });

  it("no crea nada en el esquema", async () => {
    const orden = sql`CREATE TABLE lanzadera.otra (id integer)`;
    await expect(orden.execute(rol)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("migrate.js con ROL_SERVICIO", { timeout: 60_000 }, () => {
  const azar = randomBytes(6).toString("hex");
  const [MIGRA, ATIENDE, CLAVE] = [`migra_${azar}`, `atiende2_${azar}`, `clave${azar}`];
  let bd: Awaited<ReturnType<typeof crearBd<Kysely<Database>>>>;
  const url = (rol: string) => {
    const u = new URL(bd.url);
    u.username = rol;
    u.password = CLAVE;
    return u.href;
  };
  const ejecutar = (orden: string) => sql.raw(orden).execute(bd.db);
  const estado = () => permisos(url(ATIENDE));
  /** Como en una instalación: quien migra es dueño del esquema y no es superusuario. */
  const lanzar = (rol?: string) => {
    const { PATH, SystemRoot, TEMP } = process.env;
    return spawnSync(
      process.execPath,
      ["--conditions=development", "--import", "tsx", join("src", "server", "migrate.ts")],
      {
        cwd: join(import.meta.dirname, ".."),
        encoding: "utf8",
        env: { PATH, SystemRoot, TEMP, DATABASE_URL: url(MIGRA), ROL_SERVICIO: rol },
      },
    );
  };
  const migrar = (rol?: string) => {
    const { status, stderr } = lanzar(rol);
    return { status, stderr };
  };
  const darDeMas = () =>
    ejecutar(`GRANT ALL ON SCHEMA lanzadera TO ${ATIENDE};
      GRANT ALL ON ALL TABLES IN SCHEMA lanzadera TO ${ATIENDE};
      GRANT UPDATE (momento) ON lanzadera.auditoria TO ${ATIENDE};
      GRANT ALL ON ALL SEQUENCES IN SCHEMA lanzadera TO ${ATIENDE};
      GRANT ALL ON ALL FUNCTIONS IN SCHEMA lanzadera TO ${ATIENDE}`);

  beforeAll(async () => {
    bd = await crearBd({ conectar: createDb, migrar: async () => {} }, false);
    for (const rol of [MIGRA, ATIENDE])
      await ejecutar(`CREATE ROLE ${rol} LOGIN PASSWORD '${CLAVE}'`);
    await ejecutar(`GRANT CREATE ON DATABASE ${new URL(bd.url).pathname.slice(1)} TO ${MIGRA}`);
  });
  afterAll(() => bd.cerrar());

  it("sin la variable migra como siempre: no da ni quita permisos", async () => {
    expect(migrar()).toEqual({ status: 0, stderr: "" });
    expect(await estado()).toMatchObject({ usar: false, secuencias: 0, funciones: 0 });
    await darDeMas();
    const antes = await estado();
    expect(antes).not.toEqual(SOLO_EL_FICHERO);
    expect(migrar()).toEqual({ status: 0, stderr: "" });
    expect(await estado()).toEqual(antes);
  });

  it("deja exactamente los del fichero, quitando los de más, y repetirlo no cambia nada", async () => {
    await darDeMas();
    for (let vez = 0; vez < 2; vez++) {
      expect(migrar(ATIENDE)).toEqual({ status: 0, stderr: "" });
      expect(await estado()).toEqual(SOLO_EL_FICHERO);
    }
  });

  /** Código 1, un solo mensaje por el registro, sin datos de la conexión, y los permisos como estaban. */
  async function rechazado(rol: string, message: unknown, error?: object) {
    await darDeMas();
    const antes = await estado();
    const { status, stderr } = migrar(rol);
    expect(status).toBe(1);
    const lineas = stderr.split("\n").filter((l) => l.startsWith("{"));
    expect(lineas.map((l) => JSON.parse(l))).toEqual([
      expect.objectContaining({
        log: { level: "FATAL" },
        event: expect.objectContaining({ action: "db.permisos_rol" }),
        message,
        ...(error ? { error: expect.objectContaining(error) } : {}),
      }),
    ]);
    for (const dato of [CLAVE, MIGRA, ATIENDE]) expect(stderr).not.toContain(dato);
    expect(await estado()).toEqual(antes);
  }

  it.each(["", "Atiende", "1atiende", "atiende-web", "a; DROP ROLE x", "a".repeat(64)])(
    "«%s» no vale como nombre de rol",
    (rol) =>
      rechazado(
        rol,
        "ROL_SERVICIO is not a valid role name: it must start with a lowercase letter and have only lowercase letters, digits and underscores, 63 at most",
      ),
  );

  it.each(["a".repeat(63), "public"])("«%s» no existe", (rol) =>
    rechazado(rol, "ROL_SERVICIO does not exist in the database: create the role first"),
  );

  it("no puede ser el rol que migra ni pertenecer a él", async () => {
    const mensaje =
      "ROL_SERVICIO must be a different role from the one that migrates, and not a member of it";
    await rechazado(MIGRA, mensaje);
    await ejecutar(`GRANT ${MIGRA} TO ${ATIENDE}`);
    try {
      await rechazado(ATIENDE, mensaje);
    } finally {
      await ejecutar(`REVOKE ${MIGRA} FROM ${ATIENDE}`);
    }
  });

  it("no puede pertenecer a ningún otro rol, del que heredaría permisos: dice a cuáles", async () => {
    await ejecutar(`GRANT pg_write_all_data, pg_read_all_data TO ${ATIENDE}`);
    try {
      await rechazado(
        ATIENDE,
        "ROL_SERVICIO must not be a member of any other role, because it would inherit its permissions. Member of: pg_read_all_data, pg_write_all_data",
      );
    } finally {
      await ejecutar(`REVOKE pg_write_all_data, pg_read_all_data FROM ${ATIENDE}`);
    }
  });

  it("si PUBLIC tiene permisos, dice cuáles sobran y no se los quita", async () => {
    await ejecutar(`GRANT CREATE ON SCHEMA lanzadera TO PUBLIC;
      GRANT UPDATE, DELETE ON lanzadera.auditoria TO PUBLIC;
      GRANT UPDATE (leido) ON lanzadera.avisos_usuario TO PUBLIC`);
    try {
      await rechazado(
        ATIENDE,
        "PUBLIC has permissions on the schema, and every role gets them. Ask the database administrator to revoke: CREATE on schema lanzadera, DELETE on auditoria, UPDATE on auditoria, UPDATE on avisos_usuario.leido",
      );
    } finally {
      await ejecutar(`REVOKE ALL ON SCHEMA lanzadera FROM PUBLIC;
        REVOKE ALL ON ALL TABLES IN SCHEMA lanzadera FROM PUBLIC`);
    }
  });

  it.each([
    ["una tabla", "TABLE lanzadera.auditoria", "auditoria"],
    ["el esquema", "SCHEMA lanzadera", "schema lanzadera"],
    [
      "una función",
      "FUNCTION lanzadera.auditoria_resultados_solo_inserciones()",
      "function auditoria_resultados_solo_inserciones",
    ],
  ])(
    "con %s de otro dueño, lo dice y no deja los permisos a medias",
    async (_caso, objeto, que) => {
      await ejecutar(`ALTER ${objeto} OWNER TO postgres; GRANT ALL ON ${objeto} TO ${MIGRA}`);
      try {
        await rechazado(
          ATIENDE,
          expect.stringMatching(
            new RegExp(`^The role that migrates does not own .* Owned by another role: .*${que}`),
          ),
        );
      } finally {
        await ejecutar(`ALTER ${objeto} OWNER TO ${MIGRA}`);
      }
    },
  );

  it("fuera de su esquema no concede ni retira nada: dice lo que sobra y actualiza igual", async () => {
    await ejecutar(`CREATE SCHEMA lanzadera_legacy; CREATE SCHEMA otra_legacy;
      CREATE TABLE lanzadera_legacy.tbusuariosaplicaciones (id integer, nombre text, password text);
      CREATE TABLE otra_legacy.tbcosas (id integer); CREATE TABLE otra_legacy.tbsuya (id integer);
      ALTER TABLE otra_legacy.tbsuya OWNER TO ${ATIENDE};
      GRANT USAGE ON SCHEMA lanzadera_legacy, otra_legacy TO ${ATIENDE};
      GRANT SELECT (id, nombre, password), UPDATE (nombre) ON lanzadera_legacy.tbusuariosaplicaciones TO ${ATIENDE};
      GRANT DELETE ON lanzadera_legacy.tbusuariosaplicaciones TO PUBLIC;
      GRANT SELECT ON otra_legacy.tbcosas TO ${ATIENDE}`);
    const ajenos = async () =>
      (
        await sql`SELECT relname, relacl::text, relowner, ARRAY(SELECT attacl::text FROM pg_attribute
          WHERE attrelid = c.oid ORDER BY attnum) AS columnas, nspacl::text
          FROM pg_class c JOIN pg_namespace n ON n.oid = relnamespace
          WHERE nspname LIKE '%_legacy' ORDER BY 1`.execute(bd.db)
      ).rows;
    try {
      const antes = await ajenos();
      await darDeMas();
      const { status, stdout, stderr } = lanzar(ATIENDE);
      expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
      expect(
        stdout
          .split("\n")
          .filter((l) => l.startsWith("{"))
          .map((l) => JSON.parse(l)),
      ).toEqual([
        expect.objectContaining({
          log: { level: "WARN" },
          event: expect.objectContaining({ action: "db.permisos_rol_de_mas" }),
          message:
            "ROL_SERVICIO has permissions outside its schema that config/permisos-rol.sql does not list. Ask the database administrator to revoke: PUBLIC: DELETE on lanzadera_legacy.tbusuariosaplicaciones, SELECT on lanzadera_legacy.tbusuariosaplicaciones.password, SELECT on otra_legacy.tbcosas, USAGE on schema otra_legacy, ownership of otra_legacy.tbsuya",
        }),
      ]);
      expect(await ajenos()).toEqual(antes);
      expect(await estado()).toEqual(SOLO_EL_FICHERO);
    } finally {
      await ejecutar("DROP SCHEMA lanzadera_legacy CASCADE; DROP SCHEMA otra_legacy CASCADE");
    }
  });

  it("si otro rol le concedió algo, dice qué sobra, porque el dueño no puede quitárselo", async () => {
    const TERCERO = `tercero_${azar}`;
    await ejecutar(`CREATE ROLE ${TERCERO}; GRANT USAGE ON SCHEMA lanzadera TO ${TERCERO};
      GRANT DELETE ON lanzadera.accesos_sesion TO ${TERCERO} WITH GRANT OPTION;
      SET ROLE ${TERCERO}; GRANT DELETE ON lanzadera.accesos_sesion TO ${ATIENDE}; RESET ROLE`);
    try {
      await rechazado(
        ATIENDE,
        "ROL_SERVICIO keeps permissions granted by a role that is not the owner. Ask the database administrator to revoke: DELETE on accesos_sesion",
      );
    } finally {
      await ejecutar(`DROP OWNED BY ${TERCERO} CASCADE; DROP ROLE ${TERCERO}`);
    }
  });

  it("si el rol que atiende es dueño de una tabla, no lo da por bueno aunque migre un superusuario", async () => {
    await ejecutar(`ALTER TABLE lanzadera.auditoria OWNER TO ${ATIENDE}`);
    try {
      await expect(aplicarPermisosPropios(bd.db, ATIENDE)).rejects.toThrow(
        /Owned by another role: .*auditoria/,
      );
    } finally {
      await ejecutar(`ALTER TABLE lanzadera.auditoria OWNER TO ${MIGRA}`);
    }
  });

  it("si falla al conceder, deshace también lo que había retirado", async () => {
    await ejecutar("ALTER TABLE lanzadera.usuarios RENAME TO apartada");
    try {
      await rechazado(ATIENDE, "Could not set the permissions of ROL_SERVICIO: nothing changed", {
        code: "42P01",
      });
    } finally {
      await ejecutar("ALTER TABLE lanzadera.apartada RENAME TO usuarios");
    }
  });
});
