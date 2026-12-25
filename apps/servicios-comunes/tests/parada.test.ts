import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { entorno } from "./ayudas.js";
import { crearBaseDeDatos } from "./tablero-ayudas.js";

/** Lo que espera Docker antes de matar el proceso. */
const PLAZO_DOCKER_MS = 10_000;

let bd: BdTemporal<Kysely<Database>>;
let servidor: ChildProcess;
let origen: string;
let salida = "";

async function puertoLibre(): Promise<number> {
  const s = createServer().listen(0, "127.0.0.1");
  await once(s, "listening");
  const { port } = s.address() as AddressInfo;
  s.close();
  await once(s, "close");
  return port;
}

/** Las acciones de las líneas completas del registro (la última puede haber llegado a medias). */
const acciones = () =>
  salida
    .split("\n")
    .slice(0, -1)
    .filter((l) => l.startsWith("{"))
    .map((l) => (JSON.parse(l) as { event?: { action?: string } }).event?.action);

const estado = (ruta: string) =>
  fetch(`${origen}${ruta}`).then(
    (r) => r.status,
    () => "cerrada",
  );

/** Deja una petición a medias: la lista de tareas espera a su tabla, bloqueada hasta que se llama a `soltar`. */
async function peticionEnCurso() {
  let abrir = () => {};
  const suelta = new Promise<void>((r) => {
    abrir = r;
  });
  let bloqueada = () => {};
  const lista = new Promise<void>((r) => {
    bloqueada = r;
  });
  const bloqueo = bd.db.transaction().execute(async (trx) => {
    await sql`LOCK TABLE desarrollo.tareas IN ACCESS EXCLUSIVE MODE`.execute(trx);
    bloqueada();
    await suelta;
  });
  await lista;
  const respuesta = fetch(`${origen}/api/tareas`).then(
    async (r) => ({ estado: r.status, cuerpo: await r.json() }),
    () => "cortada",
  );
  // Ha llegado cuando PostgreSQL la tiene esperando.
  await expect
    .poll(
      async () =>
        (
          await sql`SELECT 1 FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(bd.db)
        ).rows.length,
      { timeout: 10_000 },
    )
    .toBe(1);
  return {
    respuesta,
    soltar: async () => {
      abrir();
      await bloqueo;
    },
  };
}

// Windows no tiene señales: allí `kill` corta el proceso sin avisarle.
describe.skipIf(process.platform === "win32")("parada del servidor", () => {
  beforeAll(async () => {
    bd = await crearBaseDeDatos();
  });
  afterAll(() => bd.cerrar());
  beforeEach(async () => {
    const puerto = await puertoLibre();
    origen = `http://127.0.0.1:${puerto}`;
    salida = "";
    servidor = spawn(
      process.execPath,
      ["--conditions=development", "--import", "tsx", join("src", "server", "index.ts")],
      {
        cwd: join(import.meta.dirname, ".."),
        env: {
          ...process.env,
          ...entorno({ DATABASE_URL: bd.url, PORT: String(puerto) }),
        },
      },
    );
    servidor.stdout?.on("data", (d) => {
      salida += d;
    });
    servidor.stderr?.on("data", (d) => {
      salida += d;
    });
    await expect.poll(() => estado("/api/healthz"), { timeout: 25_000 }).toBe(200);
  });
  afterEach(() => {
    servidor.kill("SIGKILL");
  });

  it.each(["SIGTERM", "SIGINT"] as const)(
    "con %s termina la petición en curso, no acepta más, para una sola vez y sale con 0",
    async (senal) => {
      const fin = once(servidor, "exit");
      const enCurso = await peticionEnCurso();
      servidor.kill(senal);
      await expect.poll(() => estado("/api/healthz")).toBe("cerrada");
      servidor.kill(senal); // una segunda señal no la corta ni repite el cierre
      expect(servidor.exitCode).toBeNull();
      await enCurso.soltar();
      expect(await enCurso.respuesta).toEqual({ estado: 200, cuerpo: expect.anything() });
      expect(await fin).toEqual([0, null]);
      expect(acciones().filter((a) => a === "service.stop")).toHaveLength(1);
    },
    40_000,
  );

  it("si una petición no termina, sale con 1 antes de que Docker lo mate", async () => {
    const fin = once(servidor, "exit");
    const enCurso = await peticionEnCurso();
    const inicio = performance.now();
    servidor.kill("SIGTERM");
    expect(await fin).toEqual([1, null]);
    expect(performance.now() - inicio).toBeLessThan(PLAZO_DOCKER_MS);
    expect(acciones()).toContain("service.stop_timeout");
    expect(await enCurso.respuesta).toBe("cortada");
    await enCurso.soltar();
  }, 40_000);
});
