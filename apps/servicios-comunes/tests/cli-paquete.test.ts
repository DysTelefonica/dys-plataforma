import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { abrirBancoCli, type BancoCli, sembrarMundo } from "./cli-ayudas.js";
import { crearBaseDeDatos } from "./tablero-ayudas.js";

const aplicacion = fileURLToPath(new URL("..", import.meta.url));
const ejecutarArchivo = promisify(execFile);

let bd: BdTemporal<Kysely<Database>>;
let a: BancoCli;
let todo: { id: string; secreto: string };
let carpeta: string;
let fichero: string;
let dys: string;

beforeAll(async () => {
  // El script documentado del proyecto: un solo fichero con esbuild.
  execFileSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["run", "cli:build"], {
    cwd: aplicacion,
    stdio: "pipe",
    shell: process.platform === "win32",
    timeout: 90_000,
  });
  // Se copia a una carpeta vacía: si el CLI necesitara algo más que Node, aquí no lo encontraría.
  carpeta = mkdtempSync(join(tmpdir(), "cli-paquete-"));
  fichero = join(carpeta, "desarrollo.cjs");
  copyFileSync(join(aplicacion, "dist", "cli", "desarrollo.cjs"), fichero);
  dys = join(carpeta, "dys.cjs");
  copyFileSync(join(aplicacion, "dist", "cli", "dys.cjs"), dys);
  bd = await crearBaseDeDatos();
  a = await abrirBancoCli(bd);
  todo = await a.cliente("ia-todo", ["leer", "actualizar", "administrar"]);
  await sembrarMundo(a);
}, 120_000);
afterAll(async () => {
  await a.cerrarCli();
  await bd.cerrar();
  rmSync(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const correr = async (args: string[], env: Record<string, string> = {}, programa?: string) => {
  try {
    const r = await ejecutarArchivo(process.execPath, [programa ?? fichero, ...args], {
      cwd: carpeta,
      env: { PATH: process.env.PATH ?? "", ...env },
      encoding: "utf8",
      timeout: 60_000,
    });
    return { codigo: 0, out: r.stdout, err: r.stderr };
  } catch (e) {
    const x = e as { code: number; stdout: string; stderr: string };
    return { codigo: x.code, out: x.stdout, err: x.stderr };
  }
};

describe("el CLI es un solo fichero que solo necesita Node", () => {
  it("no carga nada que no sea de Node y arranca desde una carpeta vacía", async () => {
    const texto = readFileSync(fichero, "utf8");
    expect(texto.startsWith("#!/usr/bin/env node")).toBe(true);
    const externos = [...texto.matchAll(/\brequire\("([^"]+)"\)/g)]
      .map((m) => m[1] as string)
      .filter((m) => !builtinModules.includes(m.replace(/^node:/, "")));
    expect(externos).toEqual([]);
    expect(texto).not.toMatch(/import\.meta/);
    const r = await correr(["guia", "--corta"]);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("GUÍA CORTA DEL CLI «desarrollo»");
    expect(r.out.length).toBeLessThanOrEqual(6000);
    // Los acentos salen bien en UTF-8, que es lo que escribe Node.
    expect(Buffer.from(r.out, "utf8").toString("utf8")).toBe(r.out);
    expect(r.out).toContain("órdenes");
  }, 120_000);

  it("no arrastra librerías del servidor ni los idiomas de zod, y se mantiene pequeño", () => {
    const texto = readFileSync(fichero, "utf8");
    // Ninguna librería del servidor (web, base de datos, contraseñas) entra en el CLI.
    expect(texto).not.toMatch(/fastify|kysely|argon2|pg-pool|@dys\//);
    // zod trae 40 idiomas de mensajes que el CLI no usa: solo se queda el inglés por defecto.
    expect(texto).not.toMatch(/\b(ru|zh|fr|de|ja|ko)_default\b/);
    expect(texto.length).toBeLessThan(700_000);
  });

  it("habla con la aplicación real por HTTP, genera el panel con los estilos incrustados y sale con los códigos 0, 1 y 2", async () => {
    const env = {
      DESARROLLO_URL: a.url,
      DESARROLLO_CLIENT_ID: todo.id,
      DESARROLLO_CLIENT_SECRET: todo.secreto,
    };
    const resumen = await correr(["resumen"], env);
    expect(resumen.codigo).toBe(0);
    expect(resumen.out).toContain("12 en total");
    const panel = await correr(["panel", "--salida", "reunion.html"], env);
    expect(panel.codigo).toBe(0);
    const html = readFileSync(join(carpeta, "reunion.html"), "utf8");
    expect(html).toContain("--pri:");
    expect(html).toContain("Foto de los datos");
    expect((await correr(["ver", "999"], env)).codigo).toBe(1);
    expect((await correr(["ver", "abc"], env)).codigo).toBe(2);
    expect((await correr(["resumen", "--json"], env)).out.trim().startsWith("{")).toBe(true);
    const sinEntorno = await correr(["resumen"]);
    expect(sinEntorno.codigo).toBe(2);
    expect(sinEntorno.err).toContain("Falta DESARROLLO_URL");
  }, 240_000);
});

describe("`dys` es otro fichero, también solo de Node", () => {
  it("no carga nada que no sea de Node, no arrastra el servidor y se mantiene pequeño", () => {
    const texto = readFileSync(dys, "utf8");
    expect(texto.startsWith("#!/usr/bin/env node")).toBe(true);
    const externos = [...texto.matchAll(/\brequire\("([^"]+)"\)/g)]
      .map((m) => m[1] as string)
      .filter((m) => !builtinModules.includes(m.replace(/^node:/, "")));
    expect(externos).toEqual([]);
    expect(texto).not.toMatch(/import\.meta/);
    expect(texto).not.toMatch(/fastify|kysely|argon2|pg-pool|@dys\//);
    expect(texto.length).toBeLessThan(700_000);
  });

  it("dice su versión y su ayuda sin red, y sin una terminal de verdad `entrar` no se queda esperando", async () => {
    const version = await correr(["--version"], {}, dys);
    expect([version.codigo, version.out]).toEqual([0, "dys 0.1.0\n"]);
    const ayuda = await correr(["--ayuda"], {}, dys);
    expect(ayuda.codigo).toBe(0);
    expect(ayuda.out).toContain("dys entrar <dirección>");
    const entrar = await correr(["entrar", "https://lanzadera.example"], {}, dys);
    expect(entrar.codigo).toBe(1);
    expect(entrar.err).toContain("necesita una terminal de verdad");
    expect(entrar.out).toBe("");
  });

  it("la compilación escribe version.json con la versión del programa y la huella del fichero que acaba de generar", async () => {
    const generado = join(aplicacion, "dist", "cli", "dys.cjs");
    const texto = readFileSync(join(aplicacion, "dist", "cli", "version.json"), "utf8");
    const version = JSON.parse(texto);
    expect(Object.keys(version).sort()).toEqual(["fichero", "sha256", "version"]);
    expect(version.fichero).toBe("dys.cjs");
    expect(version.sha256).toBe(createHash("sha256").update(readFileSync(generado)).digest("hex"));
    // La versión sale del propio programa, no de una segunda copia.
    expect((await correr(["--version"], {}, dys)).out).toBe(`dys ${version.version}\n`);
    expect(texto.endsWith("\n")).toBe(true);
  });

  it("un token puesto en la orden se rechaza sin repetirlo", async () => {
    const token = `dys_${"Pr0b4Inv3nt4d0".padEnd(42, "z")}Q`;
    const r = await correr(["entrar", "https://lanzadera.example", token], {}, dys);
    expect(r.codigo).toBe(2);
    expect(r.err).toContain("No ponga el token en la orden");
    expect(r.out + r.err).not.toContain(token.slice(4, 20));
  });
});
