import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import { insertarPersonaLegacy } from "../src/server/seed-datos.js";
import {
  conBd,
  correoNuevo,
  crearApp,
  fijarPermisos,
  LUCIA,
  MARTA,
  ponerPersona,
  sesionDe,
  urlDelRol,
} from "./helpers.js";

/** Cada prueba arranca un proceso `tsx`, lento con la máquina cargada. */
const LIMITE = { timeout: 30_000 };
const EXPEDIENTES = 19;

let carpeta: string;
let claves: ClavesPase;
beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "identificadores-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));

let contador = 0;
const rutaNueva = () => join(carpeta, `personas-${++contador}.json`);

function ejecutar(args: string[], env: Record<string, string> = {}) {
  return spawnSync(
    process.execPath,
    ["--import", "tsx", "src/server/identificadores-cli.ts", ...args],
    { env: { ...process.env, DATABASE_URL: urlDelRol(), ...env }, encoding: "utf8" },
  );
}

type Fichero = { formato: number; personas: { id: string; email: string }[] };
const leer = (ruta: string) => JSON.parse(readFileSync(ruta, "utf8")) as Fichero;

/** Lo que cuenta la pantalla: personas en el fichero, inactivas y cuentas sin registro. */
function recuentos(salida: string) {
  const m =
    /(\d+) persona\(s\) en el fichero, de ellas (\d+) inactiva\(s\).*; (\d+) con cuenta/.exec(
      salida,
    );
  if (!m) throw new Error("salida sin recuentos");
  return { personas: Number(m[1]), inactivas: Number(m[2]), sinRegistro: Number(m[3]) };
}

/** Las personas que añade una prueba, para retirarlas al acabar. */
const creadas: string[] = [];
async function persona(opciones: { cuenta?: boolean; legacy?: boolean } = {}) {
  const { cuenta = true, legacy = true } = opciones;
  const email = correoNuevo();
  creadas.push(email);
  await conBd(async (db) => {
    if (cuenta) {
      await db
        .insertInto("usuarios")
        .values({
          email,
          nombre: "Persona Prueba90",
          cargo: "Prueba",
          password_hash: "hash-de-prueba-no-valido",
          fallos_login: 0,
          bloqueado_hasta: null,
        })
        .execute();
    }
    if (legacy) {
      await insertarPersonaLegacy(db, {
        correo: email,
        nombre: "Persona Prueba91",
        esAdministrador: false,
        permisosAsignados: 0,
        fechaAlta: null,
      });
    }
  });
  return email;
}

const idLegacyDe = (email: string) =>
  conBd(async (db) =>
    String(
      (
        await sql<{ id: number }>`SELECT id FROM lanzadera_legacy.tbusuariosaplicaciones
            WHERE correousuario = ${email}`.execute(db)
      ).rows[0]?.id,
    ),
  );

/** Todo lo que hay en la web y en la réplica: la orden no lo cambia. */
const estado = () =>
  conBd(async (db) => ({
    usuarios: (await sql`SELECT * FROM lanzadera.usuarios ORDER BY id`.execute(db)).rows,
    personas: (
      await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY id`.execute(db)
    ).rows,
    permisos: (
      await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos ORDER BY correousuario, idaplicacion`.execute(
        db,
      )
    ).rows,
  }));

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
  if (creadas.length === 0) return;
  await conBd(async (db) => {
    await sql`DELETE FROM lanzadera.usuarios WHERE email IN (${sql.join(creadas)})`.execute(db);
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
      WHERE lower(btrim(correousuario)) IN (${sql.join(creadas)})`.execute(db);
  });
  creadas.length = 0;
});

/** La orden sobre el estado actual, sin cambiar nada: el punto de partida de cada prueba. */
async function base() {
  app = await crearApp(undefined, undefined, undefined, claves);
  const ruta = rutaNueva();
  const r = ejecutar([ruta]);
  expect(r.status).toBe(0);
  return recuentos(r.stdout);
}

describe("identificadores de las personas", () => {
  it(
    "el identificador es el del pase (`sub`) y no el de la cuenta, aunque estén cruzados",
    LIMITE,
    async () => {
      app = await crearApp(undefined, undefined, undefined, claves);
      await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí" });
      // Cada persona recibe como identificador de registro el de la cuenta de la otra.
      await conBd(async (db) => {
        const cuentas = await db
          .selectFrom("usuarios")
          .select(["id", "email"])
          .where("email", "in", [LUCIA, MARTA])
          .execute();
        const de = (email: string) => cuentas.find((c) => c.email === email)?.id ?? 0;
        await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET id = id + 1000000`.execute(db);
        await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET id = ${de(MARTA)}
          WHERE correousuario = ${LUCIA}`.execute(db);
        await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET id = ${de(LUCIA)}
          WHERE correousuario = ${MARTA}`.execute(db);
      });

      const ruta = rutaNueva();
      const r = ejecutar([ruta]);
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      const fichero = leer(ruta);

      for (const email of [LUCIA, MARTA]) {
        const { cookie } = await sesionDe(app, email);
        const res = await app.inject({
          url: "/api/interno/pase",
          headers: { cookie, "x-puerta-aplicacion": "expedientes", "x-puerta-metodo": "GET" },
        });
        expect(res.statusCode).toBe(204);
        const jwt = String(res.headers["x-lanzadera-pase"]).split(".")[1] ?? "";
        const { sub } = JSON.parse(Buffer.from(jwt, "base64url").toString());
        const cuenta = await conBd((db) =>
          db
            .selectFrom("usuarios")
            .select("id")
            .where("email", "=", email)
            .executeTakeFirstOrThrow(),
        );
        expect(sub).not.toBe(String(cuenta.id));
        expect(fichero.personas.find((p) => p.email === email)?.id).toBe(sub);
      }
    },
  );

  it("incluye a las personas inactivas, las cuenta y no cambia el formato", LIMITE, async () => {
    const antes = await base();
    const dadaDeBaja = await persona();
    const bloqueada = await persona();
    const sinActivar = await persona();
    await ponerPersona(dadaDeBaja, { fechabaja: new Date("2026-01-01T00:00:00Z") });
    await ponerPersona(bloqueada, { fechabloqueo: new Date("2026-01-02T00:00:00Z") });
    await ponerPersona(sinActivar, { activado: 0 });

    const ruta = rutaNueva();
    const r = ejecutar([ruta]);
    expect(r.status).toBe(0);
    expect(recuentos(r.stdout)).toEqual({
      personas: antes.personas + 3,
      inactivas: antes.inactivas + 3,
      sinRegistro: antes.sinRegistro,
    });
    const fichero = leer(ruta);
    for (const email of [dadaDeBaja, bloqueada, sinActivar]) {
      expect(fichero.personas).toContainEqual({ id: await idLegacyDe(email), email });
    }
  });

  it(
    "con un correo repetido en el legacy (otra grafía) no escribe fichero y sale con 1",
    LIMITE,
    async () => {
      await base();
      const repetida = await persona();
      await conBd((db) =>
        insertarPersonaLegacy(db, {
          correo: `  ${repetida.toUpperCase()} `,
          nombre: "Persona Prueba92",
          esAdministrador: false,
          permisosAsignados: 0,
          fechaAlta: null,
        }),
      );
      const antes = await estado();
      const ruta = rutaNueva();
      const r = ejecutar([ruta]);
      expect(r.status).toBe(1);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("1 persona(s)");
      expect(r.stderr.toLowerCase()).not.toContain(repetida);
      expect(() => statSync(ruta)).toThrow();
      expect(await estado()).toEqual(antes);
    },
  );

  it(
    "una cuenta sin registro no consta y se cuenta; un registro sin cuenta no aparece",
    LIMITE,
    async () => {
      const antes = await base();
      const sinRegistro = await persona({ legacy: false });
      const sinCuenta = await persona({ cuenta: false });

      const ruta = rutaNueva();
      const r = ejecutar([ruta]);
      expect(r.status).toBe(0);
      expect(recuentos(r.stdout)).toEqual({
        personas: antes.personas,
        inactivas: antes.inactivas,
        sinRegistro: antes.sinRegistro + 1,
      });
      const emails = leer(ruta).personas.map((p) => p.email);
      expect(emails).not.toContain(sinRegistro);
      expect(emails).not.toContain(sinCuenta);
      expect(r.stdout).not.toContain(sinRegistro);
      expect(r.stdout).not.toContain(sinCuenta);
    },
  );

  it("no sobrescribe un fichero que ya existe", LIMITE, async () => {
    await base();
    const ruta = rutaNueva();
    writeFileSync(ruta, "contenido previo");
    const r = ejecutar([ruta]);
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("ya existe");
    expect(readFileSync(ruta, "utf8")).toBe("contenido previo");
  });

  it("no saca datos personales ni añade datos al fichero, y no cambia la BD", LIMITE, async () => {
    await base();
    await persona();
    const antes = await estado();
    const ruta = rutaNueva();
    const r = ejecutar([ruta]);
    expect(r.status).toBe(0);
    expect(await estado()).toEqual(antes);

    const salida = r.stdout + r.stderr;
    for (const f of antes.usuarios as Record<string, string>[]) {
      for (const dato of [f.email, f.nombre, f.password_hash]) expect(salida).not.toContain(dato);
    }
    for (const f of antes.personas as Record<string, string | null>[]) {
      for (const dato of [f.correousuario, f.nombre, f.password]) {
        if (dato) expect(salida).not.toContain(dato);
      }
    }
    const fichero = leer(ruta);
    expect(Object.keys(fichero).sort()).toEqual(["formato", "personas"]);
    expect(fichero.formato).toBe(1);
    for (const p of fichero.personas) expect(Object.keys(p).sort()).toEqual(["email", "id"]);
    const texto = readFileSync(ruta, "utf8");
    for (const f of antes.usuarios as Record<string, string>[]) {
      expect(texto).not.toContain(f.password_hash);
      expect(texto).not.toContain(f.nombre);
    }
    if (process.platform !== "win32") expect(statSync(ruta).mode & 0o777).toBe(0o600);
  });

  it.each([
    ["sin fichero", []],
    ["con dos ficheros", ["uno.json", "dos.json"]],
    ["con el fichero vacío", [""]],
  ] as [string, string[]][])(
    "con el uso incorrecto %s sale con 2 sin abrir la BD",
    LIMITE,
    (_caso, args) => {
      // Con una BD inalcanzable, solo el uso incorrecto puede explicar el 2.
      const r = ejecutar(args, { DATABASE_URL: "postgres://nadie:nada@127.0.0.1:1/nada" });
      expect(r.status).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("uso incorrecto");
    },
  );

  it("ante un fallo de la BD dice solo la clase y el código, sin la dirección", LIMITE, () => {
    const r = ejecutar([rutaNueva()], {
      DATABASE_URL: "postgres://nadie:clave-secreta@127.0.0.1:1/nada",
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("identificadores: error (");
    expect(r.stderr).not.toContain("clave-secreta");
    expect(r.stderr).not.toContain("127.0.0.1");
  });
});
