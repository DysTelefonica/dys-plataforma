import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { sql } from "kysely";
import pg from "pg";
import { describe, expect, inject, it } from "vitest";
import {
  CORREO_CERT,
  CORREO_TECNICO,
  elegirDatos,
  prepararPersonas,
  prepararTecnico,
} from "../scripts/cert/datos.js";
import { APPLICATION_NAME } from "../scripts/cert/recorrido.js";
import { crearMigratorWeb } from "../src/server/migrator.js";
import { sembrar } from "../src/server/seed-datos.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Recorrido de certificación de las escrituras (scripts/cert/recorrido-escrituras.ts) contra una base
 * DESECHABLE que imita la del ensayo: réplica + semilla, un esquema `lanzadera_legacy` con sus personas
 * (la FK de los responsables apunta a ellas, como en el PostgreSQL común) y la marca de base común.
 * Nunca se conecta al servidor del ensayo.
 *
 * El recorrido usa dos conexiones (L3 b de odd/tasks/recorrido-otras-aplicaciones.md): la API con `DATABASE_URL` y todo
 * lo demás con `CERT_PROPIETARIO_URL`. Aquí, salvo en las pruebas del rol, las dos son el dueño de la base desechable;
 * en las de `rol web`, la API corre con un rol que tiene EXACTAMENTE la lista de GRANT de scripts/cert/grants-web.sql.
 */

const tsx = new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url).pathname.replace(
  /^\/(\w:)/,
  "$1",
);
const CLI = "scripts/cert/recorrido-escrituras.ts";

/** Las comprobaciones de un recorrido completo en la base desechable (con la matrícula automática T-AUT). */
const COMPROBACIONES = 564;

/** `desechable`: solo la base de las pruebas puede pedir la matrícula automática T-AUT-NNN (EXP-104). */
const ejecutar = (url: string | undefined, propietario?: string, desechable = false) => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.CERT_PROPIETARIO_URL;
  delete env.CERT_BASE_DESECHABLE;
  if (url === undefined) delete env.DATABASE_URL;
  else env.DATABASE_URL = url;
  if (propietario !== undefined) env.CERT_PROPIETARIO_URL = propietario;
  if (desechable) env.CERT_BASE_DESECHABLE = "1";
  const r = spawnSync(process.execPath, [tsx, CLI], {
    encoding: "utf8",
    env,
    timeout: 540_000,
  });
  return { codigo: r.status, salida: r.stdout, errores: r.stderr };
};

const conNombre = (bd: BdTemporal) => `${bd.url}?application_name=${APPLICATION_NAME}`;

/** La base del ensayo en pequeño: réplica + semilla, Lanzadera con sus FK y la marca de base común. */
async function baseEnsayo(): Promise<BdTemporal> {
  const bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, nombre, correousuario, usuariored, esadministrador)
    SELECT n, 'Persona ' || n, 'persona' || n || '@ejemplo.invalid', 'persona' || n, 'No'
    FROM (SELECT generate_series(1, 40) AS n UNION ALL SELECT 900000 + generate_series(1, 16)) x(n)`.execute(
    bd.db,
  );
  // Como en el ensayo: las personas de menor id de la Lanzadera están dadas de baja (el recorrido no las puede usar).
  await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechabaja = '2020-01-01' WHERE id <= 6`.execute(
    bd.db,
  );
  // Como en el PostgreSQL común: los responsables son personas de la Lanzadera.
  // La Lanzadera real asigna sus ids por identidad: la API da de alta a una persona técnica sin id (EXP-104).
  await sql`SELECT setval(pg_get_serial_sequence('lanzadera_legacy.tbusuariosaplicaciones', 'id'),
    (SELECT max(id) FROM lanzadera_legacy.tbusuariosaplicaciones))`.execute(bd.db);
  await sql`ALTER TABLE expedientes_legacy.tbexpedientesresponsables ADD CONSTRAINT fk_lanzadera
    FOREIGN KEY (idusuario) REFERENCES lanzadera_legacy.tbusuariosaplicaciones (id)`.execute(bd.db);
  await sql`ALTER TABLE expedientes_legacy.tbexpedientes ADD CONSTRAINT fk_calidad
    FOREIGN KEY (idresponsablecalidad) REFERENCES lanzadera_legacy.tbusuariosaplicaciones (id)`.execute(
    bd.db,
  );
  await sql`ALTER TABLE expedientes_legacy.tbexpedientes ADD CONSTRAINT fk_seguridad
    FOREIGN KEY (idresponsableseguridad) REFERENCES lanzadera_legacy.tbusuariosaplicaciones (id)`.execute(
    bd.db,
  );
  // Los responsables son ids de la Lanzadera: 1..40 y el rango 900001+ de la semilla.
  // La semilla no tiene responsables de seguridad; se añaden dos activos para el recorrido de múltiples responsables (#24).
  await sql`INSERT INTO expedientes_legacy.tbresponsablesporrol (idresponsableporrol, idusuario, rol)
    VALUES (100, 900012, 'Seguridad'), (101, 900013, 'Seguridad')`.execute(bd.db);
  const { nombre } = (
    await sql<{ nombre: string }>`SELECT current_database() AS nombre`.execute(bd.db)
  ).rows[0] as { nombre: string };
  await sql.raw(`ALTER DATABASE ${nombre} SET expedientes.base_comun = 'on'`).execute(bd.db);
  return bd;
}

/** Cada tabla de `expedientes_legacy` con si lleva `idexpediente` (las hijas del expediente). */
async function tablasLegacy(bd: BdTemporal) {
  const { rows } = await sql<{ tabla: string; hija: boolean }>`
    SELECT c.relname AS tabla,
      EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'idexpediente'
              AND NOT a.attisdropped) AS hija
    FROM pg_class c WHERE c.relnamespace = 'expedientes_legacy'::regnamespace AND c.relkind = 'r'
    ORDER BY 1`.execute(bd.db);
  return rows;
}

const idMaximo = async (bd: BdTemporal) =>
  (
    await sql<{
      m: number;
    }>`SELECT max(idexpediente) AS m FROM expedientes_legacy.tbexpedientes`.execute(bd.db)
  ).rows[0]?.m as number;

/** Filas de cada tabla de las OTRAS aplicaciones (todos los esquemas `*_legacy` salvo `expedientes_legacy`). */
async function cuentasAjenas(bd: BdTemporal) {
  const { rows } = await sql<{ tabla: string }>`SELECT n.nspname || '.' || c.relname AS tabla
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND n.nspname LIKE '%\_legacy' AND n.nspname <> 'expedientes_legacy'
    ORDER BY 1`.execute(bd.db);
  const cuentas: Record<string, number> = {};
  for (const { tabla } of rows) {
    cuentas[tabla] = (
      await sql<{ n: number }>`SELECT count(*)::int AS n FROM ${sql.table(tabla)}`.execute(bd.db)
    ).rows[0]?.n as number;
  }
  return cuentas;
}

/** Las carpetas temporales de anexos del recorrido que hay ahora mismo en la carpeta temporal del sistema. */
const carpetasDeAnexos = () => readdirSync(tmpdir()).filter((n) => n.startsWith("cert-anexos-"));

// ── La lista cerrada de GRANT de scripts/cert/grants-web.sql ─────────────────────────────────────

const LISTA_CERRADA = readFileSync(
  new URL("../scripts/cert/grants-web.sql", import.meta.url),
  "utf8",
);

/** El texto de la lista cerrada. */
function listaCerrada(): string {
  return LISTA_CERRADA;
}

/** Cada GRANT como átomos `privilegio|tipo|objeto`, para comparar sin depender de cómo se agrupan las sentencias. */
function atomos(texto: string): Set<string> {
  const salida = new Set<string>();
  for (const m of texto.matchAll(
    /GRANT\s+(.+?)\s+ON\s+(?:(SCHEMA|SEQUENCE|TABLE)\s+)?(.+?)\s+TO\s+<rol_web>\s*;/g,
  )) {
    const privilegios = (m[1] as string)
      .split(/,(?![^(]*\))/)
      .map((p) => p.trim().replace(/\s+/g, " "));
    for (const privilegio of privilegios) {
      for (const objeto of (m[3] as string).split(",")) {
        salida.add(`${privilegio}|${m[2] ?? "TABLE"}|${objeto.trim()}`);
      }
    }
  }
  return salida;
}

/** Crea un rol con LOGIN y devuelve su nombre, su clave y cómo borrarlo (los roles son del servidor, no de la base). */
async function crearRol(bd: BdTemporal, bloque: string) {
  const rol = `web_cert_${randomBytes(4).toString("hex")}`;
  const clave = randomBytes(16).toString("hex");
  const admin = new pg.Client({ connectionString: inject("pgAdminUrl") });
  await admin.connect();
  await admin.query(`CREATE ROLE ${rol} LOGIN PASSWORD '${clave}'`);
  await admin.end();
  // El dueño de la base aplica el bloque tal cual está en scripts/cert/grants-web.sql, con el rol en su sitio.
  await sql.raw(bloque.replaceAll("<rol_web>", rol)).execute(bd.db);
  const u = new URL(bd.url);
  u.username = rol;
  u.password = clave;
  u.searchParams.set("application_name", APPLICATION_NAME);
  return {
    rol,
    clave,
    url: u.href,
    retirar: async () => {
      const limpieza = new pg.Client({ connectionString: inject("pgAdminUrl") });
      await limpieza.connect();
      await limpieza.query(`DROP ROLE IF EXISTS ${rol}`);
      await limpieza.end();
    },
  };
}

/**
 * Lo que existía antes: el número de filas de cada tabla (las hijas, solo las de los expedientes de
 * antes de la ejecución) y la huella de una muestra de expedientes con todas sus filas hijas.
 */
async function instantanea(bd: BdTemporal, maximo: number) {
  const tablas = await tablasLegacy(bd);
  const cuentas: Record<string, number> = {};
  for (const { tabla, hija } of tablas) {
    if (tabla === "tbultimocambio") continue;
    const donde = hija ? sql`WHERE idexpediente <= ${maximo}` : sql``;
    cuentas[tabla] = (
      await sql<{ n: number }>`SELECT count(*)::int AS n
        FROM ${sql.table(`expedientes_legacy.${tabla}`)} ${donde}`.execute(bd.db)
    ).rows[0]?.n as number;
  }
  const muestra = sql`(SELECT idexpediente FROM expedientes_legacy.tbexpedientes
    ORDER BY idexpediente LIMIT 40)`;
  const huellas: string[] = [];
  for (const { tabla } of tablas.filter((t) => t.hija)) {
    const t = sql.table(`expedientes_legacy.${tabla}`);
    const { rows } = await sql<{
      h: string;
    }>`SELECT md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h
      FROM ${t} x WHERE ${sql.ref("x.idexpediente")} IN ${muestra}`.execute(bd.db);
    huellas.push(`${tabla}:${rows[0]?.h}`);
  }
  return { cuentas, huellas };
}

// El dominio de las personas de certificación de las ejecuciones anteriores; se compone para no escribirlo.
const DOMINIO_ANTERIOR = ["ejemplo", "test"].join(".");
const anterior = (local: string) => `${local}@${DOMINIO_ANTERIOR}`;

describe("recorrido de certificación de las escrituras", () => {
  it("con las personas de certificación de una ejecución anterior (correos de otro dominio) las reutiliza sin tocar a nadie más", async () => {
    const bd = await baseEnsayo();
    try {
      const web = await crearMigratorWeb(bd.db).migrateToLatest();
      if (web.error) throw web.error;
      const salida = () => undefined;
      // Qué persona de la Lanzadera elegiría una base limpia.
      const limpia = await elegirDatos({ db: bd.db, salida });
      const libres = (
        await sql<{ id: number }>`SELECT id FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE fechabaja IS NULL AND id NOT IN (${limpia.u0}, ${limpia.responsables[0]}, ${limpia.responsables[1]})
          ORDER BY id LIMIT 2`.execute(bd.db)
      ).rows.map((r) => r.id);
      const [libreTecnico, libreAjena] = libres as [number, number];
      // Lo que dejó una ejecución anterior (mismo marcador, otro dominio) y la persona de otra gente.
      await sql`INSERT INTO expedientes.usuarios
          (email, nombre, cargo, perfil, es_admin, password_hash, id_lanzadera, usuario_red)
        VALUES (${anterior("cert-recorrido")}, 'Persona de certificación', 'Certificación', 'Tramitación', false, 'x', ${limpia.u0}, 'cert.recorrido'),
               (${anterior("cert-tecnico")}, 'Persona técnica de certificación', 'Certificación', 'Consulta', false, 'x', ${libreTecnico}, NULL),
               (${anterior(`cert-persona-${limpia.responsables[0]}`)}, 'Persona de certificación x', 'Certificación', 'Consulta', false, 'x', ${limpia.responsables[0]}, NULL),
               (${anterior("otra.persona")}, 'Otra persona', 'Cargo', 'Consulta', false, 'hash-ajeno', ${libreAjena}, 'otra.persona')`.execute(
        bd.db,
      );
      const filas = async () =>
        (
          await sql<{
            id: number;
            email: string;
            nombre: string;
            id_lanzadera: number;
            password_hash: string;
          }>`
            SELECT id, email, nombre, id_lanzadera, password_hash FROM expedientes.usuarios
            WHERE email LIKE 'cert-%' OR email LIKE 'otra.persona@%' ORDER BY id`.execute(bd.db)
        ).rows;
      const antes = await filas();
      const idCert = antes.find((f) => f.email === anterior("cert-recorrido"))?.id;
      const idTecnico = antes.find((f) => f.email === anterior("cert-tecnico"))?.id;
      const ajena = antes.find((f) => f.email === anterior("otra.persona"));

      const datos = await elegirDatos({ db: bd.db, salida });
      expect(datos.u0).toBe(limpia.u0);
      await prepararPersonas(bd.db, datos);
      expect(await prepararTecnico(bd.db, datos)).toBe(libreTecnico);

      const despues = await filas();
      // Las filas de certificación son las mismas (mismo id) con el correo nuevo; no queda ninguna con el anterior.
      expect(despues.find((f) => f.id === idCert)?.email).toBe(CORREO_CERT);
      expect(despues.find((f) => f.id === idTecnico)?.email).toBe(CORREO_TECNICO);
      expect(
        despues.filter(
          (f) => f.email.endsWith(`@${DOMINIO_ANTERIOR}`) && f.email.startsWith("cert-"),
        ),
      ).toEqual([]);
      expect(despues.filter((f) => f.email === CORREO_CERT)).toHaveLength(1);
      expect(despues.filter((f) => f.email === CORREO_TECNICO)).toHaveLength(1);
      // La persona web de cada responsable se reutiliza por su id de la Lanzadera: no se crea otra.
      expect(
        despues.filter((f) => f.id_lanzadera === limpia.responsables[0]).map((f) => f.nombre),
      ).toEqual(["Persona de certificación x"]);
      // La fila de otra persona no cambia ni en el correo ni en la contraseña ni en el mapeo.
      expect(despues.find((f) => f.id === ajena?.id)).toEqual(ajena);
    } finally {
      await bd.cerrar();
    }
  }, 120_000);

  it("se niega sin application_name=expedientes-web-cert, antes de conectar y sin imprimir la URL", () => {
    const secreto = "clave-que-no-debe-salir";
    // Un puerto sin servidor: si intentara conectar, el error sería de conexión, no de application_name.
    const base = `postgres://usuario:${secreto}@127.0.0.1:1/ensayo`;
    for (const url of [
      base,
      `${base}?application_name=otra-aplicacion`,
      `${base}?options=application_name%3D${APPLICATION_NAME}`,
    ]) {
      const r = ejecutar(url);
      expect(r.codigo, r.errores).toBe(2);
      expect(r.errores).toContain(`application_name=${APPLICATION_NAME}`);
      expect(r.salida + r.errores).not.toContain(secreto);
      expect(r.salida + r.errores).not.toContain("postgres://");
      expect(r.salida).not.toMatch(/PASA|FALLA/);
    }
    const sin = ejecutar(undefined);
    expect(sin.codigo).toBe(2);
    expect(sin.errores).toContain("DATABASE_URL");
    // Cuatro arranques de tsx: unos 50 s en reposo y más con la suite completa en paralelo.
  }, 240_000);

  it("se niega sin CERT_PROPIETARIO_URL (o sin su application_name): no cae a una sola conexión, no conecta ni imprime las URL", () => {
    const secreto = "clave-que-no-debe-salir";
    // Un puerto sin servidor: si intentara conectar, el error sería de conexión (ECONNREFUSED), no de configuración.
    const web = `postgres://usuario_web:${secreto}@127.0.0.1:1/ensayo?application_name=${APPLICATION_NAME}`;
    const duenio = `postgres://duenio:${secreto}-2@127.0.0.1:1/ensayo`;
    const casos: [string | undefined, string][] = [
      [undefined, "CERT_PROPIETARIO_URL no está definida"],
      [duenio, `CERT_PROPIETARIO_URL debe llevar application_name=${APPLICATION_NAME}`],
    ];
    for (const [propietario, mensaje] of casos) {
      const r = ejecutar(web, propietario);
      expect(r.codigo, r.errores).toBe(2);
      expect(r.errores).toContain(mensaje);
      expect(r.salida + r.errores).not.toContain(secreto);
      expect(r.salida + r.errores).not.toContain("postgres://");
      expect(r.salida + r.errores).not.toMatch(/ECONNREFUSED|PASA|FALLA/);
      expect(r.salida).toBe("");
    }
  }, 240_000);

  it("la lista cerrada de GRANT no concede DDL y cubre los esquemas y las secuencias que usa la web", () => {
    const cerrada = atomos(listaCerrada());
    expect(cerrada.size).toBeGreaterThan(100);
    expect(cerrada).toContain("USAGE|SCHEMA|expedientes_legacy");
    expect(cerrada).toContain("USAGE|SEQUENCE|expedientes_legacy.tbreservaordinale2ecola_id_seq");
    // La web nunca ejecuta DDL: ni CREATE, ni ALL, ni GRANT OPTION, ni DELETE donde el código no borra.
    const texto = listaCerrada()
      .split("\n")
      .filter((l) => !l.startsWith("--"))
      .join("\n");
    expect(texto).not.toMatch(
      /\b(CREATE|ALL|TRUNCATE|REFERENCES|TRIGGER|OWNER)\b|WITH GRANT OPTION/i,
    );
  });

  it("recorre todas las operaciones por la API y comprueba el estado de las tablas legacy", async () => {
    const bd = await baseEnsayo();
    try {
      // Detector de DDL: ninguna sentencia de la ejecución puede tocar `*_legacy` ni `public`.
      await sql`CREATE SCHEMA auditoria_ddl`.execute(bd.db);
      await sql`CREATE TABLE auditoria_ddl.ddl (objeto text, orden text)`.execute(bd.db);
      await sql`CREATE FUNCTION auditoria_ddl.anotar() RETURNS event_trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF tg_event = 'sql_drop' THEN
            INSERT INTO auditoria_ddl.ddl SELECT object_identity, 'DROP' FROM pg_event_trigger_dropped_objects();
          ELSE
            INSERT INTO auditoria_ddl.ddl SELECT object_identity, command_tag FROM pg_event_trigger_ddl_commands();
          END IF;
        END $$`.execute(bd.db);
      await sql`CREATE EVENT TRIGGER anotar_ddl ON ddl_command_end EXECUTE FUNCTION auditoria_ddl.anotar()`.execute(
        bd.db,
      );
      await sql`CREATE EVENT TRIGGER anotar_drop ON sql_drop EXECUTE FUNCTION auditoria_ddl.anotar()`.execute(
        bd.db,
      );
      // El detector funciona: una sonda en un esquema ajeno queda anotada. Luego se vacía el registro.
      await sql`CREATE TABLE auditoria_ddl.sonda (x int)`.execute(bd.db);
      expect(
        (
          await sql`SELECT 1 FROM auditoria_ddl.ddl WHERE objeto = 'auditoria_ddl.sonda'`.execute(
            bd.db,
          )
        ).rows,
      ).toHaveLength(1);
      await sql`DELETE FROM auditoria_ddl.ddl`.execute(bd.db);

      // Filas previas de otro expediente y de otra persona en las tablas compartidas: el recorrido no las toca.
      const otroExpediente = await sql<{ id: number }>`SELECT min(idexpediente) AS id
        FROM expedientes_legacy.tbexpedientes`.execute(bd.db);
      const previo = otroExpediente.rows[0]?.id as number;
      await sql`INSERT INTO expedientes_legacy.tbe2ecola (idexpediente, ordinale2e, fechadeteccion, tipoorigen,
          estado, idusuarioorigen, estadoimportacion)
        VALUES (${previo}, 987654, '2020-01-02 03:04:05', 'Manual', 'Pendiente', 39, 'Pendiente')`.execute(
        bd.db,
      );
      await sql`INSERT INTO expedientes_legacy.tbultimocambio (idexpediente, fechacambio, idusuariocambio)
        VALUES (${previo}, '2020-01-02 03:04:05', 39)`.execute(bd.db);
      const sembradas = async () =>
        (
          await sql<{ h: string }>`SELECT (SELECT string_agg(x::text, '|' ORDER BY x::text)
              FROM expedientes_legacy.tbe2ecola x WHERE idexpediente = ${previo}) || '#' ||
            (SELECT string_agg(x::text, '|' ORDER BY x::text)
              FROM expedientes_legacy.tbultimocambio x WHERE idusuariocambio = 39) AS h`.execute(
            bd.db,
          )
        ).rows[0]?.h;
      const huellaSembradas = await sembradas();
      expect(huellaSembradas).toContain("987654");
      const maximo = await idMaximo(bd);
      const antes = await instantanea(bd, maximo);
      const ajenasAntes = await cuentasAjenas(bd);
      const carpetasAntes = carpetasDeAnexos();
      // Las del recorrido: las de las demás personas (solo la sembrada es de otra persona).
      const roles = async () =>
        (
          await sql<{
            n: number;
          }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbultimocambio
            WHERE idusuariocambio IS DISTINCT FROM 39`.execute(bd.db)
        ).rows[0]?.n;
      expect(await roles()).toBe(0);

      const r = ejecutar(conNombre(bd), conNombre(bd), true);
      const lineas = r.salida.split("\n");
      expect(r.errores).not.toContain(bd.url);
      expect(r.salida).not.toContain(bd.url);
      expect(r.salida).not.toContain("postgres://");
      const fallos = lineas.filter((l) => l.startsWith("FALLA"));
      expect(fallos).toEqual([]);
      const resultado = /^RESULTADO (\d+)\/(\d+) /m.exec(r.salida);
      expect(resultado, `${r.salida}\n${r.errores}`).not.toBeNull();
      expect(resultado?.[1]).toBe(resultado?.[2]);
      expect(Number(resultado?.[2])).toBe(COMPROBACIONES);
      expect(r.salida).toMatch(
        /PASA\s+\[personas\] persona de la Lanzadera \d+: .*es distinto del de la Lanzadera/,
      );
      // Enlazar deja la fila pendiente de Automatización y no toca los hashes de la raíz.
      expect(r.salida).toMatch(
        /^PASA\s+\[e2e\] enlazar: TbE2ECola gana una única fila de la raíz, Auto\/Pendiente\/Pendiente/m,
      );
      expect(r.salida).toMatch(/^PASA\s+\[e2e\] enlazar: HashActual y HashUltimaExportacion/m);
      // Gestor E2E (L13 de odd/tasks/gestor-e2e.md): cada escritura y el permiso, con su comprobación.
      for (const nombre of [
        /Exportar a E2E ahora: TbE2ECola gana una única fila de la raíz, Manual\/Pendiente\/Pendiente/,
        /Exportar a E2E ahora: OrdinalE2E de la cola de tbreservaordinale2ecola_id_seq/,
        /Exportar a E2E ahora: HashActual y HashUltimaExportacion de la raíz no cambian/,
        /Generar JSON: el miembro sin ordinal recibe el suyo de tbexpedientes_ordinale2e_seq/,
        /Generar JSON: descarga sin BOM y sin OrdinalE2E nulo/,
        /Generar JSON: no escribe TbE2ECola ni TbUltimoCambio/,
        /Desvincular \(Gestor\): enlaces vivos con FechaBaja .* «Baja desde form de Gestión»/,
        /Desvincular \(Gestor\): no toca otras familias ni las bajas anteriores/,
        /Permiso: una persona sin tramitador recibe 403 en exportar, json y desvincular/,
        /Permiso: no cambia nada \(huellas de TbE2ECola, TbE2EEnlaces y TbExpedientes\)/,
      ]) {
        expect(r.salida, String(nombre)).toMatch(
          new RegExp(`^PASA\\s+\\[gestor-e2e\\] ${nombre.source}`, "m"),
        );
      }
      expect(lineas.filter((l) => l.startsWith("PASA  [gestor-e2e]")).length).toBe(31);
      expect(r.codigo, r.errores).toBe(0);
      // Una línea PASA por comprobación y una sección por operación de S6.
      expect(lineas.filter((l) => l.startsWith("PASA")).length).toBe(Number(resultado?.[2]));
      for (const seccion of [
        "migracion",
        "personas",
        "alta-am",
        "registrar",
        "entidades",
        "suministradores",
        "hitos",
        "modificados",
        "alta-lote",
        "alta-basado",
        "cambiar-tipo",
        "e2e",
        "gestor-e2e",
        "eliminar",
        "secuencias",
        "intactos",
        "intactos-ajenas",
        "nc-juridicaexp",
        "anexos",
        "usuario-tecnico",
        "eliminar-externo",
      ]) {
        expect(r.salida, seccion).toContain(`[${seccion}]`);
      }
      expect(r.salida).toMatch(/application_name=expedientes-web-cert/);
      expect(r.salida).toMatch(/^INFO\s+rol de la API \(DATABASE_URL\): \w+; rol del propietario/m);
      // Las escrituras en otras aplicaciones, con su comprobación exacta.
      for (const nombre of [
        /\[anexos\] tbexpedientesanexos: una fila con exactamente iddocumento, idexpediente y nombredocumento/,
        /\[anexos\] eliminar: se van la fila y el fichero del primero/,
        /\[nc-juridicaexp\] quitar la última raíz \(cadena vacía\): juridicaexp de las dos del AM/,
        /\[nc-juridicaexp\] las tres No Conformidades propias se retiran por id y código CERT-/,
        /\[usuario-tecnico\] tbusuariosaplicaciones: la fila exacta/,
        /\[usuario-tecnico\] respuesta: matrícula asignada T-AUT-\d{3}/,
        /\[eliminar-externo\] mensaje exacto: resumen y lista de cada aplicación/,
        /\[restos\] guardián: 0 filas con idnoconformidad > 2\.000\.000\.000/,
        /\[restos\] guardián: 0 filas con id > 2\.000\.000\.000 en hpst_legacy\.tbusuarios/,
        /\[restos\] la carpeta temporal de anexos \(cert-anexos-\*\) ya no existe/,
      ]) {
        expect(r.salida, String(nombre)).toMatch(new RegExp(`^PASA\\s+${nombre.source}`, "m"));
      }
      // Lo que otras aplicaciones tenían antes sigue exactamente igual (ni una fila de más) y no queda carpeta de anexos.
      expect(await cuentasAjenas(bd)).toEqual(ajenasAntes);
      expect(carpetasDeAnexos()).toEqual(carpetasAntes);

      // (b) Ni una sentencia DDL sobre `*_legacy` (ni `public`) en toda la ejecución.
      const ddl = (
        await sql<{ objeto: string }>`SELECT objeto FROM auditoria_ddl.ddl`.execute(bd.db)
      ).rows;
      expect(ddl.filter((f) => /_legacy/.test(f.objeto) || /^public\./.test(f.objeto))).toEqual([]);

      // (c) Lo que ya había no cambia: mismas filas y misma huella de una muestra de expedientes.
      const despues = await instantanea(bd, maximo);
      expect(despues.cuentas).toEqual(antes.cuentas);
      expect(despues.huellas).toEqual(antes.huellas);
      // T6 (L14 de odd/tasks/gestor-e2e.md): ningún resto de la ejecución en las tablas compartidas, y lo previo
      // de otro expediente y otra persona sigue igual.
      expect(await roles()).toBe(0);
      expect(await sembradas()).toBe(huellaSembradas);
      const restos: Record<string, number> = {};
      for (const { tabla, hija } of await tablasLegacy(bd)) {
        if (!hija) continue;
        const n = (
          await sql<{ n: number }>`SELECT count(*)::int AS n
            FROM ${sql.table(`expedientes_legacy.${tabla}`)} t
            WHERE t.idexpediente > ${maximo}`.execute(bd.db)
        ).rows[0]?.n as number;
        if (n > 0) restos[tabla] = n;
      }
      expect(restos).toEqual({});
      const finales = lineas.filter((l) => /^(PASA|FALLA|OMITE)/.test(l));
      expect(finales[finales.length - 1]).toMatch(
        /^PASA\s+\[restos\] ninguna fila de los esquemas \*_legacy referencia a los \d+ expedientes creados .* sin excepciones\) y ningún expediente lleva la marca CERT-\w+ en el nemotécnico ni en el título$/,
      );
      // T7 (L15): cada expediente que la ejecución dejaba vivo se elimina, hijas primero, por su id (el basado ya lo
      // eliminó la sección de EXP-130 al retirar las filas de otras aplicaciones).
      expect(
        lineas.filter((l) => /^INFO\s+limpieza: expediente \d+ eliminado$/.test(l)),
      ).toHaveLength(2);
      expect(r.salida).toMatch(/^INFO\s+limpieza: tbe2ecola .*\d+ filas/m);
      expect(r.salida).toMatch(/^INFO\s+limpieza: tbultimocambio .*\d+ filas/m);
      // T7 (L15): la ejecución no deja ningún expediente (ni nuevo ni con su marca); el previo sigue.
      const nuevos = (
        await sql<{ n: number }>`SELECT count(*)::int AS n
          FROM expedientes_legacy.tbexpedientes
          WHERE idexpediente > ${maximo} OR titulo LIKE '%CERT-%' OR nemotecnico LIKE '%CERT-%'`.execute(
          bd.db,
        )
      ).rows[0]?.n;
      expect(nuevos).toBe(0);
      expect(
        (
          await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
            WHERE idexpediente = ${previo}`.execute(bd.db)
        ).rows,
      ).toHaveLength(1);

      // Se puede repetir sobre la misma base: la persona ya mapeada se reutiliza, la limpieza no dejó su fila de
      // TbUltimoCambio y lo que dejó la primera ejecución cuenta ya como previo.
      const otra = ejecutar(conNombre(bd), conNombre(bd), true);
      expect(otra.salida.split("\n").filter((l) => l.startsWith("FALLA"))).toEqual([]);
      expect(otra.salida).toMatch(/^PASA\s+\[secuencias\] tbultimocambio\.id: /m);
      expect(otra.codigo, otra.errores).toBe(0);
    } finally {
      await bd.cerrar();
    }
  }, 900_000);

  it("falla (y sale con 1) si la base deja un Sí/No en NULL: las comprobaciones no son vacías", async () => {
    const bd = await baseEnsayo();
    try {
      await sql`CREATE FUNCTION public.anular_bandera() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.espreventa := NULL; RETURN NEW; END $$`.execute(bd.db);
      await sql`CREATE TRIGGER anular_bandera BEFORE INSERT ON expedientes_legacy.tbexpedientesresponsables
        FOR EACH ROW EXECUTE FUNCTION public.anular_bandera()`.execute(bd.db);
      const r = ejecutar(conNombre(bd), conNombre(bd));
      const fallos = r.salida.split("\n").filter((l) => l.startsWith("FALLA"));
      expect(fallos.some((l) => l.includes("H22 tbexpedientesresponsables"))).toBe(true);
      expect(r.salida).toMatch(/^RESULTADO (\d+)\/(\d+) /m);
      const [, pasan, total] = /^RESULTADO (\d+)\/(\d+) /m.exec(r.salida) ?? [];
      expect(Number(pasan)).toBeLessThan(Number(total));
      expect(r.codigo).toBe(1);
    } finally {
      await bd.cerrar();
    }
  }, 600_000);

  it("falla (y sale con 1) si la base guarda el id WEB de una persona en idusuario: ese defecto no pasa", async () => {
    const bd = await baseEnsayo();
    try {
      // Reproduce el defecto: el responsable se guarda con su id de `expedientes.usuarios`, no con el de la Lanzadera
      // (los ids web 1.. existen también en la Lanzadera de la prueba, así que la FK no lo impide).
      await sql`CREATE FUNCTION public.id_web() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          NEW.idusuario := coalesce((SELECT u.id FROM expedientes.usuarios u WHERE u.id_lanzadera = NEW.idusuario), NEW.idusuario);
          RETURN NEW;
        END $$`.execute(bd.db);
      await sql`CREATE TRIGGER id_web BEFORE INSERT ON expedientes_legacy.tbexpedientesresponsables
        FOR EACH ROW EXECUTE FUNCTION public.id_web()`.execute(bd.db);
      const r = ejecutar(conNombre(bd), conNombre(bd));
      const fallos = r.salida.split("\n").filter((l) => l.startsWith("FALLA"));
      expect(
        fallos.some((l) => l.includes("tbexpedientesresponsables.idusuario = ids de la Lanzadera")),
      ).toBe(true);
      expect(r.codigo).toBe(1);
    } finally {
      await bd.cerrar();
    }
  }, 600_000);

  it("S1: sin responsables elegibles (todas las personas de la Lanzadera de baja) se interrumpe con un mensaje claro y no escribe nada", async () => {
    const bd = await baseEnsayo();
    try {
      // Solo dos personas activas (7 y 8): una escribe y queda un único responsable posible, no los dos que hacen falta.
      await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechabaja = '2020-01-01'
        WHERE id NOT IN (7, 8)`.execute(bd.db);
      const cuenta = async () =>
        (
          await sql<{ n: number }>`SELECT (SELECT count(*) FROM expedientes_legacy.tbexpedientes)
            + (SELECT count(*) FROM expedientes_legacy.tbexpedientesresponsables)
            + (SELECT count(*) FROM expedientes_legacy.tbultimocambio) AS n`.execute(bd.db)
        ).rows[0]?.n;
      const antes = await cuenta();
      const r = ejecutar(conNombre(bd), conNombre(bd));
      expect(r.salida).toMatch(
        /^FALLA \[recorrido\] interrumpido — .*responsables: dos personas elegibles/m,
      );
      expect(r.codigo).toBe(1);
      expect(await cuenta()).toBe(antes);
    } finally {
      await bd.cerrar();
    }
  }, 600_000);

  it("S4: con la API en un rol con EXACTAMENTE los GRANT de grants-web.sql, el recorrido completo pasa (n/n), sin 42501 y sin tocar otras aplicaciones", async () => {
    const bd = await baseEnsayo();
    let rol: Awaited<ReturnType<typeof crearRol>> | undefined;
    try {
      const ajenasAntes = await cuentasAjenas(bd);
      const carpetasAntes = carpetasDeAnexos();
      const maximo = await idMaximo(bd);
      const antes = await instantanea(bd, maximo);
      // Orden de L4: las migraciones con la conexión del dueño (ya aplicadas por la base de la prueba) y, solo después,
      // el rol con la lista de grants-web.sql, tal cual.
      rol = await crearRol(bd, listaCerrada());
      const r = ejecutar(rol.url, conNombre(bd), true);
      const log = `${r.salida}\n${r.errores}`;
      expect(log).not.toMatch(/42501|permission denied|permiso denegado/i);
      expect(log).not.toContain(rol.clave);
      expect(log).not.toContain("postgres://");
      expect(r.salida.split("\n").filter((l) => l.startsWith("FALLA"))).toEqual([]);
      expect(r.salida).toContain(
        `rol de la API (DATABASE_URL): ${rol.rol}; rol del propietario (CERT_PROPIETARIO_URL): postgres`,
      );
      const resultado = /^RESULTADO (\d+)\/(\d+) /m.exec(r.salida);
      expect(resultado, log).not.toBeNull();
      expect(resultado?.[1]).toBe(resultado?.[2]);
      expect(Number(resultado?.[2])).toBe(COMPROBACIONES);
      expect(r.codigo, r.errores).toBe(0);
      // Las otras aplicaciones y el resto de lo que había, como antes; ni carpeta de anexos ni expediente con la marca.
      expect(await cuentasAjenas(bd)).toEqual(ajenasAntes);
      expect(carpetasDeAnexos()).toEqual(carpetasAntes);
      const despues = await instantanea(bd, maximo);
      expect(despues.cuentas).toEqual(antes.cuentas);
      expect(despues.huellas).toEqual(antes.huellas);
      const marcados = await sql<{
        n: number;
      }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente > ${maximo} OR titulo LIKE '%CERT-%' OR nemotecnico LIKE '%CERT-%'`.execute(
        bd.db,
      );
      expect(marcados.rows[0]?.n).toBe(0);
    } finally {
      await bd.cerrar();
      await rol?.retirar();
    }
  }, 900_000);

  it("S4: si al rol le falta un GRANT, el recorrido falla (42501) y sale con 1: la prueba no es vacía", async () => {
    const bd = await baseEnsayo();
    let rol: Awaited<ReturnType<typeof crearRol>> | undefined;
    try {
      const carpetasAntes = carpetasDeAnexos();
      const sinNc = listaCerrada()
        .split("\n")
        .filter((l) => !l.includes("UPDATE (juridicaexp)"))
        .join("\n");
      expect(sinNc).not.toBe(listaCerrada());
      rol = await crearRol(bd, sinNc);
      const r = ejecutar(rol.url, conNombre(bd), true);
      const log = `${r.salida}\n${r.errores}`;
      expect(log).toMatch(/42501|permission denied|permiso denegado/i);
      // La primera escritura de empresas de la API ya no puede escribir juridicaexp: HTTP 500 y FALLA.
      expect(
        r.salida.split("\n").some((l) => l.startsWith("FALLA") && l.includes("HTTP 500")),
      ).toBe(true);
      expect(r.codigo).toBe(1);
      // Aun fallando, no deja nada en otras aplicaciones ni carpeta de anexos.
      expect(carpetasDeAnexos()).toEqual(carpetasAntes);
      const nc = await sql<{
        n: number;
      }>`SELECT count(*)::int AS n FROM noconformidades_legacy.tbnoconformidades
        WHERE codigonoconformidad LIKE 'CERT-%' OR idnoconformidad > 2000000000`.execute(bd.db);
      expect(nc.rows[0]?.n).toBe(0);
    } finally {
      await bd.cerrar();
      await rol?.retirar();
    }
  }, 900_000);
  it("S4: sin USAGE en la secuencia de tbe2ecola.ordinale2e (DEFAULT nextval, L5), el recorrido falla con 42501 en la exportación a E2E y sale con 1", async () => {
    const bd = await baseEnsayo();
    let rol: Awaited<ReturnType<typeof crearRol>> | undefined;
    try {
      const carpetasAntes = carpetasDeAnexos();
      const sinSecuencia = listaCerrada()
        .split("\n")
        .filter(
          (l) =>
            !l.startsWith(
              "GRANT USAGE ON SEQUENCE expedientes_legacy.tbreservaordinale2ecola_id_seq",
            ),
        )
        .join("\n");
      expect(sinSecuencia).not.toBe(listaCerrada());
      rol = await crearRol(bd, sinSecuencia);
      const r = ejecutar(rol.url, conNombre(bd), true);
      const log = `${r.salida}\n${r.errores}`;
      expect(log).toMatch(/42501|permission denied|permiso denegado/i);
      expect(log).toMatch(/tbreservaordinale2ecola_id_seq/);
      // La exportación (y el enlace) toman el ordinal de esa secuencia: HTTP 500 y FALLA.
      expect(
        r.salida
          .split("\n")
          .some((l) => l.startsWith("FALLA") && l.includes("HTTP 500") && /E2E/i.test(l)),
      ).toBe(true);
      expect(r.codigo).toBe(1);
      expect(carpetasDeAnexos()).toEqual(carpetasAntes);
    } finally {
      await bd.cerrar();
      await rol?.retirar();
    }
  }, 900_000);
});
