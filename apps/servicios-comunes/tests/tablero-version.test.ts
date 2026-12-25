import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { leerVersionHealthz, MAX_BYTES_HEALTHZ } from "../src/server/version.js";
import { APLICACIONES } from "./ayudas.js";
import { atajos, type Banco, crearBanco, crearBaseDeDatos, vaciar } from "./tablero-ayudas.js";

type Manejador = RequestListener;

/** Una aplicación evaluada simulada, en un puerto libre de loopback. */
async function servidor(
  manejador: Manejador,
): Promise<{ url: string; cerrar: () => Promise<void> }> {
  const s: Server = createServer(manejador);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/api/healthz`,
    cerrar: () =>
      new Promise((r) => {
        s.closeAllConnections();
        s.close(() => r());
      }),
  };
}

const responder =
  (estado: number, cuerpo: string, cabeceras: Record<string, string> = {}): Manejador =>
  (_req, res) => {
    res.writeHead(estado, { "content-type": "application/json", ...cabeceras });
    res.end(cuerpo);
  };

describe("lectura del healthz", () => {
  const abiertos: (() => Promise<void>)[] = [];
  afterEach(async () => {
    await Promise.all(abiertos.splice(0).map((c) => c()));
  });
  const con = async (m: Manejador) => {
    const s = await servidor(m);
    abiertos.push(s.cerrar);
    return s.url;
  };

  it("devuelve el commit que declara", async () => {
    expect(
      await leerVersionHealthz(await con(responder(200, '{"status":"ok","commit":"abc1234"}'))),
    ).toBe("abc1234");
  });

  it.each([
    ["sin commit", 200, '{"status":"ok"}'],
    ["commit vacío", 200, '{"commit":"  "}'],
    ["commit que no es texto", 200, '{"commit":12}'],
    ["cuerpo que no es JSON", 200, "no soy json"],
    ["estado de error", 500, '{"commit":"abc"}'],
    ["no encontrado", 404, '{"commit":"abc"}'],
  ])("%s: null", async (_caso, estado, cuerpo) => {
    expect(await leerVersionHealthz(await con(responder(estado, cuerpo)))).toBeNull();
  });

  it("no sigue redirecciones", async () => {
    let visitado = false;
    const destino = await con((_req, res) => {
      visitado = true;
      res.end('{"commit":"abc"}');
    });
    const url = await con(responder(302, "", { location: destino }));
    expect(await leerVersionHealthz(url)).toBeNull();
    expect(visitado).toBe(false);
  });

  it("limita el tamaño del cuerpo", async () => {
    const relleno = "x".repeat(MAX_BYTES_HEALTHZ + 1);
    expect(
      await leerVersionHealthz(
        await con(responder(200, `{"commit":"abc","relleno":"${relleno}"}`)),
      ),
    ).toBeNull();
  });

  it("sin respuesta (conexión rechazada): null", async () => {
    const { url, cerrar } = await servidor(responder(200, '{"commit":"abc"}'));
    await cerrar();
    expect(await leerVersionHealthz(url)).toBeNull();
  });

  it("si no responde en 3 s: null, sin esperar más", async () => {
    const url = await con(() => {
      // No responde nunca.
    });
    const inicio = Date.now();
    expect(await leerVersionHealthz(url)).toBeNull();
    const ms = Date.now() - inicio;
    expect(ms).toBeGreaterThanOrEqual(2900);
    expect(ms).toBeLessThan(5000);
  });

  it("si se queda a medias del cuerpo: null en 3 s", async () => {
    const url = await con((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"commit":"ab');
    });
    expect(await leerVersionHealthz(url)).toBeNull();
  });
});

describe("paso a prueba con el healthz real configurado", () => {
  let bd: BdTemporal<Kysely<Database>>;
  let b: Banco;
  let cerrar: () => Promise<void>;
  let a: ReturnType<typeof atajos>;
  let evaluada: { url: string; cerrar: () => Promise<void> };
  let manejador: Manejador;

  beforeAll(async () => {
    bd = await crearBaseDeDatos();
  });
  afterAll(async () => {
    await bd.cerrar();
  });
  beforeEach(async () => {
    await vaciar(bd.db);
    manejador = responder(200, '{"status":"ok","commit":"v1"}');
    evaluada = await servidor((req, res) => manejador(req, res));
    ({ banco: b, cerrar } = await crearBanco(bd, {
      versionReal: true,
      aplicaciones: APLICACIONES.map((x) =>
        x.clave === "alfa" ? { ...x, healthz: evaluada.url } : x,
      ),
    }));
    a = atajos(b);
  });
  afterEach(async () => {
    await cerrar();
    await evaluada.cerrar();
  });

  const intentar = async () => {
    const id = await a.en("planificada");
    await a.issue(id, 1);
    await a.pr(id, 2);
    const antes = JSON.stringify((await sql`SELECT * FROM desarrollo.rondas`.execute(bd.db)).rows);
    return { id, antes };
  };
  const rondas = async () =>
    JSON.stringify((await sql`SELECT * FROM desarrollo.rondas`.execute(bd.db)).rows);

  it("lee la versión de la aplicación evaluada y la guarda en la ronda", async () => {
    const { id } = await intentar();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    expect(res.statusCode).toBe(200);
    expect(res.json().rondas[0].version).toBe("v1");
  });

  it("la aplicación cae (sin respuesta): 422 sin cambios", async () => {
    const { id, antes } = await intentar();
    await evaluada.cerrar();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    expect(res.statusCode).toBe(422);
    expect(await rondas()).toBe(antes);
    expect((await a.detalle(id)).columna).toBe("desarrollo");
  });

  it("responde sin commit: 422 sin cambios", async () => {
    const { id, antes } = await intentar();
    manejador = responder(200, '{"status":"ok"}');
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    expect(res.statusCode).toBe(422);
    expect(await rondas()).toBe(antes);
    expect((await a.detalle(id)).columna).toBe("desarrollo");
  });

  it("responde con una redirección: 422 sin cambios", async () => {
    const { id } = await intentar();
    manejador = responder(302, "", { location: "http://127.0.0.1:9/" });
    expect(
      (await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" })).statusCode,
    ).toBe(422);
  });

  it("responde tarde (más de 3 s): 422 sin cambios", async () => {
    const { id, antes } = await intentar();
    manejador = () => {
      // No responde nunca.
    };
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    expect(res.statusCode).toBe(422);
    expect(await rondas()).toBe(antes);
    expect((await a.detalle(id)).columna).toBe("desarrollo");
  });

  it("aplicación sin dirección configurada: 422 sin cambios", async () => {
    const idBeta = (
      await b.pedir("beta", "POST", "/api/tareas", {
        aplicacion: "beta",
        titulo: "De beta",
        descripcion: "x",
      })
    ).json().id as number;
    await a.planificar(idBeta);
    await a.issue(idBeta, 1);
    await a.pr(idBeta, 2);
    const res = await b.pedir("admin", "POST", `/api/tareas/${idBeta}/mover`, { a: "prueba" });
    expect(res.statusCode).toBe(422);
    expect((await a.detalle(idBeta)).columna).toBe("desarrollo");
  });

  it("si la versión cambia antes de enviar la ficha, se guardan las dos y se avisa", async () => {
    const { id } = await intentar();
    await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    manejador = responder(200, '{"status":"ok","commit":"v2"}');
    const res = await b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
      ronda: 1,
      resultado: "aprobada",
      probado: "Probado.",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().rondas[0]).toMatchObject({
      version: "v1",
      ficha: { version: "v2", versionCambiada: true },
    });
  });
});
