import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { crearBd } from "@dys/pruebas-pg";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/server/db.js";
import { conBd, SESSION_SECRET } from "./helpers.js";

const LIMITE = { timeout: 40_000 };
const RAIZ = join(import.meta.dirname, "..");
const CONTROL = "lanzadera.kysely_migration";
const ULTIMA = "0011_confirmaciones_pendientes";
const PENULTIMA = "0010_tokens_ultimo_uso_ip";
const orden = (fichero: string) => [
  ...["--conditions=development", "--import", "tsx"],
  join("src", "server", fichero),
];

const puertoLibre = () =>
  new Promise<number>((bien) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const direccion = s.address();
      s.close(() => bien(typeof direccion === "object" && direccion ? direccion.port : 0));
    });
  });

/** Arranca el servidor real y espera a que conteste o termine, lo que pase antes. */
async function arrancar(databaseUrl: string, extra: Record<string, string> = {}) {
  const puerto = await puertoLibre();
  const proceso = spawn(process.execPath, orden("index.ts"), {
    cwd: RAIZ,
    env: {
      ...process.env,
      ...{ DATABASE_URL: databaseUrl, PORT: String(puerto), SESSION_SECRET, PASE_CLAVES: "" },
      ...extra,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let salida = "";
  proceso.stdout.on("data", (trozo) => {
    salida += trozo;
  });
  proceso.stderr.on("data", (trozo) => {
    salida += trozo;
  });
  // `close` y no `exit`: llega cuando ya se ha leído toda la salida.
  const fin = new Promise<void>((bien) => proceso.once("close", () => bien()));
  let terminado = false;
  fin.then(() => {
    terminado = true;
  });
  let escucha = false;
  while (!terminado && !escucha) {
    escucha = await fetch(`http://127.0.0.1:${puerto}/api/healthz`).then(
      (r) => r.ok,
      () => false,
    );
    if (!escucha) await new Promise((r) => setTimeout(r, 50));
  }
  const codigo = proceso.exitCode;
  proceso.kill("SIGKILL");
  await fin;
  const lineas = salida
    .split("\n")
    .filter((l) => l.startsWith("{"))
    .map((l) => JSON.parse(l))
    .filter((l) => l.event.action.startsWith("migraciones."));
  return { escucha, codigo, salida, lineas };
}

/** Todo lo que un arranque podría crear o cambiar: relaciones y esquemas, y el contenido de la tabla de control. */
const estado = (tabla = CONTROL) =>
  conBd(async (db) => ({
    relaciones: (
      await sql`SELECT oid::int, relname, relnamespace::int FROM pg_class ORDER BY oid`.execute(db)
    ).rows,
    esquemas: (await sql`SELECT nspname FROM pg_namespace ORDER BY 1`.execute(db)).rows,
    control: (await sql`SELECT * FROM ${sql.table(tabla)} ORDER BY name`.execute(db)).rows,
  }));

const ejecutar = (texto: string) => conBd((db) => sql.raw(texto).execute(db));

describe("comprobación de las migraciones antes de escuchar", () => {
  // El rol que atenderá: solo CONNECT, USAGE sobre el esquema y SELECT sobre la tabla de control.
  const ROL = `atiende_${randomBytes(6).toString("hex")}`;
  const CLAVE = randomBytes(12).toString("hex");
  const url = new URL(process.env.DATABASE_URL ?? "");
  const base = url.pathname.slice(1);
  url.username = ROL;
  url.password = CLAVE;

  beforeAll(async () => {
    await ejecutar(`CREATE ROLE ${ROL} LOGIN PASSWORD '${CLAVE}'`);
    await ejecutar(`REVOKE ALL ON DATABASE ${base} FROM PUBLIC`);
    await ejecutar(`GRANT CONNECT ON DATABASE ${base} TO ${ROL}`);
    await ejecutar(`GRANT USAGE ON SCHEMA lanzadera TO ${ROL}`);
    await ejecutar(`GRANT SELECT ON ${CONTROL} TO ${ROL}`);
  });
  afterAll(async () => {
    await ejecutar(`DROP OWNED BY ${ROL}`);
    await ejecutar(`DROP ROLE ${ROL}`);
  });

  /** Ningún dato de la conexión en lo que escribe el proceso. */
  const sinConexion = (salida: string) => {
    for (const dato of [ROL, CLAVE, base, url.host]) expect(salida).not.toContain(dato);
  };

  it("con la base al día arranca con ese rol y no dice nada", LIMITE, async () => {
    const antes = await estado();
    const r = await arrancar(url.href);
    expect(r.escucha, r.salida).toBe(true);
    expect(r.lineas).toEqual([]);
    expect(await estado()).toEqual(antes);
  });

  it.each([
    ["90", "Web password lifetime: 90 days"],
    ["", "Web password lifetime: no limit"],
  ])("con CONTRASENA_CADUCA_DIAS=«%s» el registro dice el plazo", LIMITE, async (dias, message) => {
    const { salida } = await arrancar(url.href, { CONTRASENA_CADUCA_DIAS: dias });
    const lineas = salida.split("\n").filter((l) => l.includes("contrasena.plazo"));
    expect(lineas.map((l) => JSON.parse(l))).toMatchObject([{ log: { level: "INFO" }, message }]);
  });

  it("si faltan, no escucha, las nombra, sale con 1 y no cambia la base", LIMITE, async () => {
    await ejecutar(`CREATE TABLE lanzadera.apartadas AS SELECT * FROM ${CONTROL}
      WHERE name IN ('${ULTIMA}', '${PENULTIMA}')`);
    await ejecutar(`DELETE FROM ${CONTROL} WHERE name IN ('${ULTIMA}', '${PENULTIMA}')`);
    try {
      const antes = await estado();
      const r = await arrancar(url.href);
      expect(r.escucha).toBe(false);
      expect(r.codigo).toBe(1);
      expect(r.lineas).toEqual([
        expect.objectContaining({
          log: { level: "FATAL" },
          event: expect.objectContaining({ action: "migraciones.pendientes" }),
          message: `The database is not up to date: run the migration (migrate.js) before starting the server. Missing: ${PENULTIMA}, ${ULTIMA}`,
        }),
      ]);
      sinConexion(r.salida);
      expect(await estado()).toEqual(antes);
    } finally {
      await ejecutar(`INSERT INTO ${CONTROL} SELECT * FROM lanzadera.apartadas`);
      await ejecutar("DROP TABLE lanzadera.apartadas");
    }
  });

  it("si la base tiene otras que la imagen no conoce, arranca y las nombra", LIMITE, async () => {
    await ejecutar(`INSERT INTO ${CONTROL} VALUES ('9998_posterior', now()), ('9999_otra', now())`);
    try {
      const antes = await estado();
      const r = await arrancar(url.href);
      expect(r.escucha, r.salida).toBe(true);
      expect(r.lineas).toEqual([
        expect.objectContaining({
          log: { level: "WARN" },
          event: expect.objectContaining({ action: "migraciones.desconocidas" }),
          message:
            "The database has migrations that this version does not know: 9998_posterior, 9999_otra",
        }),
      ]);
      expect(await estado()).toEqual(antes);
    } finally {
      await ejecutar(`DELETE FROM ${CONTROL} WHERE name LIKE '999%'`);
    }
  });

  const SIN_COMPROBAR = {
    log: { level: "FATAL" },
    event: { action: "migraciones.sin_comprobar" },
    message: "Could not check the database migrations: the server does not start",
  };

  it("si la tabla de control no existe, no arranca ni la crea", LIMITE, async () => {
    await ejecutar(`ALTER TABLE ${CONTROL} RENAME TO apartada`);
    try {
      const antes = await estado("lanzadera.apartada");
      const r = await arrancar(url.href);
      expect(r).toMatchObject({ escucha: false, codigo: 1 });
      expect(r.lineas).toMatchObject([{ ...SIN_COMPROBAR, details: { codigo_postgres: "42P01" } }]);
      sinConexion(r.salida);
      expect(await estado("lanzadera.apartada")).toEqual(antes);
    } finally {
      await ejecutar("ALTER TABLE lanzadera.apartada RENAME TO kysely_migration");
    }
  });

  it("sin permiso sobre la tabla de control, no arranca", LIMITE, async () => {
    await ejecutar(`REVOKE SELECT ON ${CONTROL} FROM ${ROL}`);
    try {
      const antes = await estado();
      const r = await arrancar(url.href);
      expect(r).toMatchObject({ escucha: false, codigo: 1 });
      expect(r.lineas).toMatchObject([{ ...SIN_COMPROBAR, details: { codigo_postgres: "42501" } }]);
      sinConexion(r.salida);
      expect(await estado()).toEqual(antes);
    } finally {
      await ejecutar(`GRANT SELECT ON ${CONTROL} TO ${ROL}`);
    }
  });

  it("con la base caída, no arranca", LIMITE, async () => {
    // El puerto 1 no lo escucha nadie.
    const r = await arrancar("postgres://persona_prueba@127.0.0.1:1/base_prueba");
    expect(r).toMatchObject({ escucha: false, codigo: 1 });
    expect(r.lineas).toMatchObject([SIN_COMPROBAR]);
    for (const dato of ["persona_prueba", "127.0.0.1", "base_prueba"])
      expect(r.salida).not.toContain(dato);
  });
});

it("migrate.js migra como paso aparte, solo con su DATABASE_URL", LIMITE, async () => {
  const bd = await crearBd({ conectar: createDb, migrar: async () => {} }, false);
  try {
    const { PATH, SystemRoot, TEMP } = process.env;
    const r = spawnSync(process.execPath, orden("migrate.ts"), {
      cwd: RAIZ,
      encoding: "utf8",
      env: { PATH, SystemRoot, TEMP, DATABASE_URL: bd.url },
    });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`Success: ${ULTIMA}`);
    const { rows } = await sql`SELECT name FROM ${sql.table(CONTROL)}
      WHERE name = ${ULTIMA}`.execute(bd.db);
    expect(rows).toHaveLength(1);
  } finally {
    await bd.cerrar();
  }
});

describe("docker-entrypoint.sh", () => {
  let carpeta: string;
  // Un `node` de mentira: escribe lo que se le pide y falla con lo que diga FALLA.
  beforeAll(() => {
    carpeta = mkdtempSync(join(tmpdir(), "arranque-"));
    const falso = join(carpeta, "node");
    writeFileSync(falso, '#!/bin/sh\necho "$1"\n[ "$1" != "$FALLA" ]\n');
    chmodSync(falso, 0o755);
  });
  afterAll(() => rmSync(carpeta, { recursive: true, force: true }));

  const guion = (extra: Record<string, string>) => {
    const { MIGRAR_AL_ARRANCAR: _, ...env } = process.env;
    const { status, stdout, stderr } = spawnSync("sh", ["docker-entrypoint.sh"], {
      cwd: RAIZ,
      encoding: "utf8",
      env: { ...env, PATH: `${carpeta}${delimiter}${process.env.PATH}`, ...extra },
    });
    return { status, stdout, stderr };
  };
  const MIGRAR = "dist/server/migrate.js";
  const SERVIR = "dist/server/index.js";

  it.each([
    ["sin definir", {}, `${MIGRAR}\n${SERVIR}\n`],
    ["con 1", { MIGRAR_AL_ARRANCAR: "1" }, `${MIGRAR}\n${SERVIR}\n`],
    ["con 0", { MIGRAR_AL_ARRANCAR: "0" }, `${SERVIR}\n`],
  ])("MIGRAR_AL_ARRANCAR %s", (_caso, extra, stdout) => {
    expect(guion(extra)).toEqual({ status: 0, stdout, stderr: "" });
  });

  it.each(["", "si", "00", "false"])("MIGRAR_AL_ARRANCAR «%s» impide arrancar", (valor) => {
    expect(guion({ MIGRAR_AL_ARRANCAR: valor })).toEqual({
      status: 1,
      stdout: "",
      stderr: "MIGRAR_AL_ARRANCAR must be 0 or 1 (unset means 1): the server does not start\n",
    });
  });

  it("si la migración falla, no arranca el servidor", () => {
    expect(guion({ FALLA: MIGRAR })).toEqual({ status: 1, stdout: `${MIGRAR}\n`, stderr: "" });
  });
});
