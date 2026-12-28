import type { BdTemporal } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  vaciar,
} from "./tablero-ayudas.js";

/*
 * Aprobar exige al menos una PR vigente en la ronda que se prueba, también a la administración general.
 * Rechazar no la exige y el movimiento libre de la administración no cambia. Todo por la API.
 */

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  ({ banco: b, cerrar } = await crearBanco(bd));
  a = atajos(b);
});
afterEach(async () => {
  await cerrar();
});

const SIN_PR =
  "No se puede aprobar: la ronda que se prueba no tiene ninguna PR registrada. La administración tiene que registrarla, en el detalle de la tarea, con «Añadir issue o PR…». Hasta entonces usted puede rechazarla si algo no funciona.";
const APROBAR = { resultado: "aprobada", probado: "Probado." };
const RECHAZAR = { resultado: "rechazada", probado: "Probado.", mal: "No funciona." };

const foto = async () =>
  JSON.stringify([
    ...(await Promise.all(
      ["tareas", "rondas", "vinculos", "movimientos", "pantallazos"].map(
        async (t) =>
          (
            await sql.raw(`SELECT * FROM desarrollo.${t} ORDER BY 1, 2`).execute(bd.db)
          ).rows,
      ),
    )),
    await b.ficheros(),
  ]);

const ficha = (id: number, quien: keyof typeof PERSONAS, cuerpo: object, ronda = 1) =>
  b.pedir(quien, "POST", `/api/tareas/${id}/ficha`, { ronda, ...cuerpo });

const recolocar = (id: number, de: string, destino: string) =>
  b.pedir("admin", "POST", `/api/tareas/${id}/recolocar`, { de, a: destino });

/** Una tarea de alfa en «Para prueba» con su ronda 1 sin ninguna PR, por el movimiento libre. */
async function enPruebaSinPr(): Promise<number> {
  const id = await a.alta("alfa");
  expect((await recolocar(id, "backlog", "prueba")).statusCode).toBe(200);
  return id;
}

describe("aprobar sin PR en la ronda", () => {
  it.each(["alfa", "admin"] as const)(
    "%s no aprueba: 422 con la frase y no cambia nada",
    async (quien) => {
      const id = await enPruebaSinPr();
      const antes = await foto();
      const res = await ficha(id, quien, APROBAR);
      expect([res.statusCode, res.json().error]).toEqual([422, SIN_PR]);
      expect(await foto()).toBe(antes);
      expect((await a.detalle(id)).columna).toBe("prueba");
    },
  );

  it("con la PR registrada, se aprueba", async () => {
    const id = await enPruebaSinPr();
    expect((await ficha(id, "alfa", APROBAR)).statusCode).toBe(422);
    await a.pr(id, 200);
    const res = await ficha(id, "alfa", APROBAR);
    expect([res.statusCode, res.json().columna]).toEqual([200, "aprobada"]);
  });

  it("con la PR retirada antes de enviar, se rechaza", async () => {
    const id = await a.en("desarrollo");
    const pr = (await a.detalle(id)).rondas[0].prs[0];
    await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos/${pr.id}/quitar`, {
      motivo: "Era otra.",
    });
    expect((await recolocar(id, "desarrollo", "prueba")).statusCode).toBe(200);
    const antes = await foto();
    const res = await ficha(id, "alfa", APROBAR);
    expect([res.statusCode, res.json().error]).toEqual([422, SIN_PR]);
    expect(await foto()).toBe(antes);
  });

  it("una PR de una ronda anterior no cuenta", async () => {
    const id = await a.en("rechazada");
    expect((await recolocar(id, "rechazada", "prueba")).statusCode).toBe(200);
    const detalle = await a.detalle(id);
    expect([
      detalle.ronda,
      detalle.rondas.find((r: { numero: number }) => r.numero === 1).prs.length,
    ]).toEqual([2, 1]);
    const antes = await foto();
    const res = await ficha(id, "alfa", APROBAR, 2);
    expect([res.statusCode, res.json().error]).toEqual([422, SIN_PR]);
    expect(await foto()).toBe(antes);
  });

  it("rechazar no exige PR", async () => {
    const id = await enPruebaSinPr();
    const res = await ficha(id, "alfa", RECHAZAR);
    expect([res.statusCode, res.json().columna]).toEqual([200, "rechazada"]);
  });

  it("una tarea que ya estaba en «Para prueba» sin PR (filas puestas a mano): no se aprueba, con la PR sí, y rechazar funciona", async () => {
    const insertar = async () => {
      const { rows } = await sql<{ id: number }>`
        INSERT INTO desarrollo.tareas (aplicacion, titulo, descripcion, autor, autor_id, solicitantes, columna, creada_en, actualizada_en)
        VALUES ('alfa', 'Un título', 'Una descripción', ${PERSONAS.alfa.nombre}, ${PERSONAS.alfa.sub}, ARRAY[${PERSONAS.alfa.nombre}]::text[], 'prueba', now(), now())
        RETURNING id`.execute(bd.db);
      const id = rows[0]?.id as number;
      await sql`INSERT INTO desarrollo.rondas (tarea_id, numero, version_desplegada) VALUES (${id}, 1, 'v1')`.execute(
        bd.db,
      );
      await sql`INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en)
        VALUES (${id}, 1, 'issue', 'org-ejemplo/repo-alfa', 7, ${PERSONAS.admin.nombre}, now())`.execute(
        bd.db,
      );
      return id;
    };
    const aprobable = await insertar();
    const rechazable = await insertar();
    const antes = await foto();
    const res = await ficha(aprobable, "alfa", APROBAR);
    expect([res.statusCode, res.json().error]).toEqual([422, SIN_PR]);
    expect(await foto()).toBe(antes);
    await a.pr(aprobable, 200);
    expect((await ficha(aprobable, "alfa", APROBAR)).json().columna).toBe("aprobada");
    expect((await ficha(rechazable, "alfa", RECHAZAR)).json().columna).toBe("rechazada");
  });
});

describe("lo que no cambia", () => {
  it("el camino normal, con PR, aprueba", async () => {
    const id = await a.en("prueba");
    const res = await ficha(id, "alfa", APROBAR);
    expect([res.statusCode, res.json().columna]).toEqual([200, "aprobada"]);
  });

  it("el movimiento libre a «Aprobadas» sigue sin exigir ni ficha ni PR", async () => {
    const id = await enPruebaSinPr();
    expect((await recolocar(id, "prueba", "aprobada")).statusCode).toBe(200);
    expect((await a.detalle(id)).aprobadaSinFicha).toBe(true);
  });
});
