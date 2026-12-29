import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { join } from "node:path";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * El proceso real del servidor ante la señal con la que Docker lo para. Windows no entrega SIGTERM (mata el
 * proceso), así que solo se comprueba en Linux, donde corre la imagen.
 */
const APLICACION = "parada-ordenada";
/** Lo que espera Docker antes de matar el proceso. */
const PLAZO_DOCKER_MS = 10_000;

let bd: BdTemporal;
/** Mira la actividad. No puede ser la que bloquea: en una transacción, `pg_stat_activity` no se refresca. */
let admin: pg.Client;
let bloqueo: pg.Client;
let servidor: ChildProcess;
let origen: string;
let salida = "";

async function puertoLibre(): Promise<number> {
  const s = createServer().listen(0, "127.0.0.1");
  await once(s, "listening");
  const { port } = s.address() as { port: number };
  s.close();
  await once(s, "close");
  return port;
}

async function esperar(condicion: () => Promise<boolean>, que: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await condicion()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No se cumplió en 10 s: ${que}\n${salida}`);
}

const conexiones = async (filtro = "") =>
  (
    await admin.query(`SELECT 1 FROM pg_stat_activity WHERE application_name = $1 ${filtro}`, [
      APLICACION,
    ])
  ).rowCount ?? 0;

/** Las acciones de las líneas completas del registro (la última puede haber llegado a medias). */
const acciones = () =>
  salida
    .split("\n")
    .slice(0, -1)
    .filter((l) => l.startsWith("{"))
    .map((l) => (JSON.parse(l) as { event?: { action?: string } }).event?.action);

/** Deja una petición a medias: un inicio de sesión que espera a la tabla de usuarios, bloqueada por la prueba. */
async function peticionEnCurso(): Promise<{ respuesta: Promise<Response> }> {
  await bloqueo.query("BEGIN");
  await bloqueo.query("LOCK TABLE expedientes.usuarios IN ACCESS EXCLUSIVE MODE");
  const respuesta = fetch(`${origen}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: origen },
    body: JSON.stringify({ email: "nadie@ejemplo.invalid", password: "da-igual" }),
  });
  respuesta.catch(() => {}); // si el proceso muere antes de responder, lo comprueba cada prueba
  await esperar(
    async () => (await conexiones("AND wait_event_type = 'Lock'")) === 1,
    "la petición espera al bloqueo",
  );
  return { respuesta };
}

describe.skipIf(process.platform === "win32")("parada ordenada del servidor", () => {
  beforeAll(async () => {
    bd = await crearBd();
  });
  afterAll(async () => {
    await bd.cerrar();
  });
  beforeEach(async () => {
    admin = new pg.Client({ connectionString: bd.url });
    await admin.connect();
    bloqueo = new pg.Client({ connectionString: bd.url });
    await bloqueo.connect();
    const puerto = await puertoLibre();
    origen = `http://127.0.0.1:${puerto}`;
    const url = new URL(bd.url);
    url.searchParams.set("application_name", APLICACION);
    salida = "";
    servidor = spawn(
      process.execPath,
      ["--conditions=development", "--import", "tsx", "src/server/index.ts"],
      {
        cwd: join(import.meta.dirname, ".."),
        env: {
          ...process.env,
          NODE_ENV: "test",
          DATABASE_URL: url.href,
          SESSION_SECRET: "solo-para-la-prueba-de-parada-ordenada",
          PORT: String(puerto),
        },
      },
    );
    servidor.stdout?.on("data", (d) => {
      salida += d;
    });
    servidor.stderr?.on("data", (d) => {
      salida += d;
    });
    await esperar(async () => acciones().includes("service.start"), "el servidor arranca");
  });
  afterEach(async () => {
    servidor.kill("SIGKILL");
    await bloqueo.end();
    await admin.end();
  });

  it.each(["SIGTERM", "SIGINT"] as const)(
    "con %s termina la petición en curso, cierra la base una sola vez y sale con 0",
    async (senal) => {
      const { respuesta } = await peticionEnCurso();
      const fin = once(servidor, "exit");
      servidor.kill(senal);
      servidor.kill(senal); // una segunda señal no repite el cierre
      await esperar(
        async () =>
          fetch(`${origen}/api/healthz`).then(
            (r) => r.status === 503,
            () => true,
          ),
        "deja de aceptar peticiones",
      );
      expect(servidor.exitCode).toBeNull();

      await bloqueo.query("COMMIT");
      expect((await respuesta).status).toBe(401);
      expect(await fin).toEqual([0, null]);
      expect(acciones().filter((a) => a === "service.stop")).toHaveLength(1);
      await esperar(async () => (await conexiones()) === 0, "no queda ninguna conexión en la base");
    },
    30_000,
  );

  it("si la petición no termina, sale con 1 antes de que Docker lo mate", async () => {
    const { respuesta } = await peticionEnCurso();
    const cortada = expect(respuesta).rejects.toThrow();
    const inicio = performance.now();
    const fin = once(servidor, "exit");
    servidor.kill("SIGTERM");
    expect(await fin).toEqual([1, null]);
    expect(performance.now() - inicio).toBeLessThan(PLAZO_DOCKER_MS);
    expect(acciones()).toContain("service.stop_timeout");
    await cortada;
  }, 30_000);
});
