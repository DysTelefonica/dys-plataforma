import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { atajos, type Banco, crearBanco, crearBaseDeDatos, vaciar } from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;

/** La lectura de versión espera a que lleguen `n` peticiones (o a que se abra la puerta) antes de responder. */
function puerta(n: number) {
  let llegadas = 0;
  let abierta = false;
  const esperando: (() => void)[] = [];
  const abrir = () => {
    abierta = true;
    for (const r of esperando.splice(0)) r();
  };
  return {
    abrir,
    llegadas: () => llegadas,
    leer: async (): Promise<string> => {
      llegadas += 1;
      if (llegadas >= n) abrir();
      if (!abierta) await new Promise<void>((r) => esperando.push(r));
      return "v1";
    },
  };
}

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
});
afterEach(async () => {
  await cerrar();
});

/** La puerta activa de cada momento: sin ella, la versión se lee sin esperar. */
let activa: ReturnType<typeof puerta> | null = null;

beforeEach(async () => {
  activa = null;
  ({ banco: b, cerrar } = await crearBanco(bd, {
    leerVersion: async () => (activa ? activa.leer() : "v1"),
  }));
  a = atajos(b);
});

const contar = async (tabla: string, donde = "true") =>
  Number(
    (
      await sql
        .raw<{ n: number }>(`SELECT count(*)::int AS n FROM desarrollo.${tabla} WHERE ${donde}`)
        .execute(bd.db)
    ).rows[0]?.n,
  );

describe("escrituras a la vez", () => {
  it("dos fichas a la vez: una vale (200) y la otra recibe 409; solo queda una ficha", async () => {
    const id = await a.en("prueba");
    // Las dos peticiones llegan a leer la versión antes de que ninguna tome el bloqueo.
    const p2 = puerta(2);
    activa = p2;

    const [uno, dos] = await Promise.all([
      b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
        ronda: 1,
        resultado: "aprobada",
        probado: "Probado por uno.",
      }),
      // La administración, que también puede: alfa2 no propuso la tarea y recibiría 403.
      b.pedir("admin", "POST", `/api/tareas/${id}/ficha`, {
        ronda: 1,
        resultado: "rechazada",
        probado: "Probado por dos.",
        mal: "Falla.",
      }),
    ]);
    expect([uno.statusCode, dos.statusCode].sort()).toEqual([200, 409]);
    expect(p2.llegadas()).toBe(2);
    expect(await contar("rondas", "ficha_resultado IS NOT NULL")).toBe(1);
    expect(await contar("movimientos", "tipo = 'ficha'")).toBe(1);
    const ganadora = uno.statusCode === 200 ? uno : dos;
    const detalle = await a.detalle(id);
    expect(detalle.columna).toBe(ganadora.json().columna);
    expect(detalle.rondas[0].ficha.resultado).toBe(detalle.columna);
  });

  it("dos pasos a prueba a la vez: uno vale y el otro es 409; la versión y el historial se guardan una vez", async () => {
    const id = await a.en("planificada");
    await a.issue(id, 1);
    await a.pr(id, 2);
    activa = puerta(2);
    const [uno, dos] = await Promise.all([
      b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" }),
      b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" }),
    ]);
    expect([uno.statusCode, dos.statusCode].sort()).toEqual([200, 409]);
    expect(await contar("movimientos", "tipo = 'paso'")).toBe(1);
    expect((await a.detalle(id)).columna).toBe("prueba");
  });

  it("la columna y las PR se comprueban de nuevo con el bloqueo: si se quita la única PR mientras se lee la versión, 422", async () => {
    const id = await a.en("planificada");
    await a.issue(id, 1);
    await a.pr(id, 2);
    const [pr] = (await a.detalle(id)).rondas[0].prs;
    const p = puerta(99);
    activa = p;

    const mover = b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    // Espera a que la petición esté leyendo la versión (fuera de la transacción) y, entonces, quita la PR.
    for (let i = 0; i < 200 && p.llegadas() === 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(p.llegadas()).toBe(1);
    const quitar = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos/${pr.id}/quitar`, {
      motivo: "Se rehace.",
    });
    expect(quitar.statusCode).toBe(200);
    p.abrir();
    activa = null;

    const res = await mover;
    expect(res.statusCode).toBe(422);
    expect((await a.detalle(id)).columna).toBe("desarrollo");
    expect((await a.detalle(id)).rondas[0].version).toBeNull();
  });

  it("quitar la única PR a la vez que se pasa a prueba, repetido: nunca queda una tarea en prueba sin PR", async () => {
    const resultados = { pruebaConPr: 0, desarrolloSinPr: 0 };
    for (let vuelta = 0; vuelta < 12; vuelta++) {
      const id = await a.en("planificada");
      await a.issue(id, 1);
      await a.pr(id, 2);
      const [pr] = (await a.detalle(id)).rondas[0].prs;
      // El quitar sale unos milisegundos antes o después del paso a prueba, para cubrir los dos órdenes.
      const retraso = (vuelta % 4) * 15;
      const [mover, quitar] = await Promise.all([
        b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" }),
        new Promise((r) => setTimeout(r, retraso)).then(() =>
          b.pedir("admin", "POST", `/api/tareas/${id}/vinculos/${pr.id}/quitar`, {
            motivo: "Se rehace.",
          }),
        ),
      ]);
      const d = await a.detalle(id);
      const prs = d.rondas[0].prs.length;
      // O gana el paso (y entonces la PR no se puede quitar), o gana el quitar (y entonces no se pasa a prueba).
      if (mover.statusCode === 200) {
        expect(quitar.statusCode, `vuelta ${vuelta}`).toBe(422);
        expect(d.columna).toBe("prueba");
        expect(prs).toBe(1);
        resultados.pruebaConPr += 1;
      } else {
        expect(mover.statusCode, `vuelta ${vuelta}`).toBe(422);
        expect(quitar.statusCode).toBe(200);
        expect(d.columna).toBe("desarrollo");
        expect(prs).toBe(0);
        expect(d.rondas[0].version).toBeNull();
        resultados.desarrolloSinPr += 1;
      }
      expect(await contar("movimientos", `tarea_id = ${id} AND tipo = 'paso'`)).toBe(
        mover.statusCode === 200 ? 1 : 0,
      );
    }
    expect(resultados.pruebaConPr + resultados.desarrolloSinPr).toBe(12);
  }, 60_000);
});
