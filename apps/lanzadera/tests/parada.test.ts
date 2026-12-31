import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as esperar } from "node:timers/promises";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import { CREDENCIALES, conBd, contrasenaDe, LUCIA, SESSION_SECRET } from "./helpers.js";

const LIMITE = { timeout: 40_000 };

let proceso: ChildProcess;
let base: string;
let registro: string;

const puertoLibre = () =>
  new Promise<number>((bien) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const direccion = s.address();
      s.close(() => bien(typeof direccion === "object" && direccion ? direccion.port : 0));
    });
  });

/** Arranca el servidor y espera a que conteste. */
async function arrancar() {
  const puerto = await puertoLibre();
  base = `http://127.0.0.1:${puerto}`;
  proceso = spawn(process.execPath, ["--import", "tsx", "src/server/index.ts"], {
    env: { ...process.env, PORT: String(puerto), SESSION_SECRET, PASE_CLAVES: "" },
    stdio: ["ignore", "pipe", "ignore"],
  });
  registro = "";
  proceso.stdout?.on("data", (trozo) => {
    registro += trozo;
  });
  await expect
    .poll(
      () =>
        fetch(`${base}/api/healthz`).then(
          (r) => r.status,
          () => 0,
        ),
      { timeout: 25_000 },
    )
    .toBe(200);
}

beforeEach(async () => {
  await conBd((db) => sembrar(db, CREDENCIALES));
  await arrancar();
}, 30_000);
afterEach(() => {
  proceso.kill("SIGKILL");
});

/** Deja una petición a medias: el login espera a la fila de la persona, bloqueada hasta que se llama a `soltar`. */
async function peticionEnCurso() {
  const db = createDb(process.env.DATABASE_URL ?? "");
  let soltar = () => {};
  const suelta = new Promise<void>((r) => {
    soltar = r;
  });
  let bloqueada = () => {};
  const lista = new Promise<void>((r) => {
    bloqueada = r;
  });
  const bloqueo = db.transaction().execute(async (trx) => {
    await trx.selectFrom("usuarios").select("id").where("email", "=", LUCIA).forUpdate().execute();
    bloqueada();
    await suelta;
  });
  await lista;
  const respuesta = fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" },
    body: JSON.stringify({ email: LUCIA, password: contrasenaDe(LUCIA) }),
  }).then(
    (r) => r.status,
    () => 0,
  );
  // Ha llegado cuando PostgreSQL la tiene esperando.
  await expect
    .poll(() =>
      conBd(
        async (otra) =>
          (
            await sql<{ n: string }>`SELECT count(*) AS n FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(otra)
          ).rows[0]?.n,
      ),
    )
    .toBe("1");
  return {
    respuesta,
    soltar: async () => {
      soltar();
      await bloqueo;
      await db.destroy();
    },
  };
}

const linea = (codigo: string) => registro.split("\n").find((l) => l.includes(codigo));

it("al arrancar sin DOMINIO_CORREO se avisa en el registro", LIMITE, async () => {
  await expect.poll(() => linea("dominio_correo.sin_definir")).toContain('"level":"WARN"');
});

describe("aplicaciones sin fila en tbaplicaciones, al arrancar", () => {
  it("si no falta ninguna, no se avisa", LIMITE, async () => {
    await esperar(1000);
    expect(registro).not.toContain("aplicaciones.");
  });

  it("si faltan, se avisa con sus identificadores", LIMITE, async () => {
    proceso.kill("SIGKILL");
    await conBd((db) =>
      sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion IN (5, 6)`.execute(db),
    );
    await arrancar();
    await expect.poll(() => linea("aplicaciones.sin_fila")).toContain('"level":"WARN"');
    expect(linea("aplicaciones.sin_fila")).toContain("5, 6");
  });

  it("arranca sin esperar a la consulta y aunque falle, y queda registrado", LIMITE, async () => {
    proceso.kill("SIGKILL");
    const renombrar = (de: string, a: string) =>
      sql`ALTER TABLE ${sql.table(`lanzadera_legacy.${de}`)} RENAME TO ${sql.ref(a)}`;
    try {
      await conBd((db) =>
        db.transaction().execute(async (trx) => {
          // Con la tabla bloqueada la consulta no termina: el servidor ya contesta. Al soltarla, no existe.
          await renombrar("tbaplicaciones", "apartada").execute(trx);
          await arrancar();
        }),
      );
      await expect
        .poll(() => linea("aplicaciones.sin_comprobar"), { timeout: 5_000 })
        .toContain('"level":"WARN"');
      expect((await fetch(`${base}/api/healthz`)).status).toBe(200);
    } finally {
      await conBd((db) => renombrar("apartada", "tbaplicaciones").execute(db));
    }
  });
});

// Windows no tiene señales: allí `kill` corta el proceso sin avisarle.
describe.skipIf(process.platform === "win32")("parada del servidor", () => {
  it.each(["SIGTERM", "SIGINT"] as const)(
    "con %s termina la petición en curso, no acepta más y sale con 0",
    LIMITE,
    async (senal) => {
      const salida = once(proceso, "exit");
      const enCurso = await peticionEnCurso();
      proceso.kill(senal);
      await expect
        .poll(() =>
          fetch(`${base}/api/healthz`).then(
            (r) => r.status,
            () => "cerrada",
          ),
        )
        .toBe("cerrada");
      // Una segunda señal no la corta.
      proceso.kill(senal);
      await esperar(300);
      expect(proceso.exitCode).toBeNull();
      await enCurso.soltar();
      expect(await enCurso.respuesta).toBe(204);
      expect(await salida).toEqual([0, null]);
    },
  );

  it(
    "si una petición no termina, sale con 1 antes de los 10 segundos de Docker",
    LIMITE,
    async () => {
      const salida = once(proceso, "exit");
      const enCurso = await peticionEnCurso();
      const inicio = Date.now();
      proceso.kill("SIGTERM");
      expect(await salida).toEqual([1, null]);
      expect(Date.now() - inicio).toBeLessThan(10_000);
      await enCurso.soltar();
    },
  );
});
