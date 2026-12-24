import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    /** Conexión de administración al PostgreSQL desechable de esta ejecución. */
    pgAdminUrl: string;
  }
}

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" });

async function esperarConexion(url: string): Promise<void> {
  for (let intento = 0; intento < 120; intento++) {
    const cliente = new pg.Client({ connectionString: url });
    try {
      await cliente.connect();
      await cliente.end();
      return;
    } catch {
      await cliente.end().catch(() => {});
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("PostgreSQL de pruebas no respondió en 60 s");
}

/**
 * Devuelve el `globalSetup` de Vitest que levanta un postgres:16 desechable en un puerto aleatorio de
 * loopback y lo elimina al terminar. `prefijo` da nombre al contenedor (`<prefijo>-<hex>`) para que
 * cada aplicación reconozca y retire solo los suyos.
 */
export function crearGlobalSetup(opciones: { prefijo: string }) {
  return async function setup(project: TestProject): Promise<() => void> {
    const nombre = `${opciones.prefijo}-${randomBytes(4).toString("hex")}`;
    try {
      docker(
        ...["run", "-d", "--rm", "--name", nombre],
        ...["-e", "POSTGRES_PASSWORD=test", "-p", "127.0.0.1::5432"],
        // Mismo locale que el ensayo (ICU es-ES): fijado en initdb, así template1 y toda base creada lo heredan.
        ...["-e", "POSTGRES_INITDB_ARGS=--locale-provider=icu --icu-locale=es-ES", "postgres:16"],
        ...["-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off"],
        ...["-c", "max_connections=300"],
      );
    } catch (e) {
      throw new Error(`Las pruebas necesitan Docker para levantar postgres:16: ${e}`);
    }
    const retirar = () => {
      // `-v`: sin él, `rm -f` deja huérfano el volumen anónimo de postgres:16, aunque el contenedor lleve `--rm`.
      docker("rm", "-f", "-v", nombre);
    };
    try {
      const puerto = docker("port", nombre, "5432/tcp").trim().split("\n")[0]?.split(":").pop();
      const url = `postgres://postgres:test@127.0.0.1:${puerto}/postgres`;
      await esperarConexion(url);
      project.provide("pgAdminUrl", url);
    } catch (e) {
      retirar();
      throw e;
    }
    return retirar;
  };
}
