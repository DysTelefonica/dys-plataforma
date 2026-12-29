import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { APLICACIONES } from "./ayudas.js";
import { abrirBanco } from "./maquinas-ayudas.js";
import { atajos, type Banco, crearBanco, crearBaseDeDatos, vaciar } from "./tablero-ayudas.js";

/*
 * Commit y fecha de unión en vínculos de PR (`POST /api/tareas/:id/vinculos`, `PATCH /api/tareas/:id/vinculos/:vid`)
 * y consulta de solo lectura de la versión desplegada (`GET /api/aplicaciones/:clave/version`).
 */

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;

const COMMIT_1 = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const COMMIT_2 = "1234567890abcdef";
const FECHA_1 = "2026-12-28T10:00:00.000Z";
const FECHA_2 = "2026-12-28T11:30:00.000Z";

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

describe("`POST /api/tareas/:id/vinculos` con `commit` y `fechaUnion`", () => {
  it("guarda `commit` (normalizado a minúsculas) y `fechaUnion` en una PR y mantiene 409 en duplicado", async () => {
    const id = await a.en("planificada");
    await a.issue(id, 10);

    const creada = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "pr",
      numero: 45,
      commit: COMMIT_1.toUpperCase(),
      fechaUnion: FECHA_1,
    });
    expect(creada.statusCode, creada.body).toBe(201);
    expect(creada.json().rondas[0].prs).toMatchObject([
      { numero: 45, commit: COMMIT_1, fechaUnion: FECHA_1 },
    ]);

    const duplicada = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "pr",
      numero: 45,
      commit: COMMIT_1,
      fechaUnion: FECHA_1,
    });
    expect(duplicada.statusCode).toBe(409);
    expect(duplicada.json().error).toBe("Ya está vinculado en esta ronda.");
  });

  it('rechaza con 400 `commit` o `fechaUnion` en `tipo: "issue"` y formatos inválidos', async () => {
    const id = await a.en("desarrollo");
    for (const cuerpo of [
      { tipo: "issue", numero: 101, commit: COMMIT_2 },
      { tipo: "issue", numero: 101, fechaUnion: FECHA_1 },
      { tipo: "pr", numero: 201, commit: "abc123" },
      { tipo: "pr", numero: 201, commit: "zzzzzzz" },
      { tipo: "pr", numero: 201, fechaUnion: "2026-12-28" },
    ]) {
      const res = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, cuerpo);
      expect(res.statusCode, JSON.stringify(cuerpo)).toBe(400);
    }
  });
});

describe("`PATCH /api/tareas/:id/vinculos/:vid`", () => {
  it("completa `commit` y `fechaUnion` en una PR ya vinculada y es idempotente al repetirse", async () => {
    const id = await a.en("desarrollo");
    const vid = (await a.detalle(id)).rondas[0].prs[0].id as number;
    expect((await a.detalle(id)).rondas[0].prs[0]).toMatchObject({
      commit: null,
      fechaUnion: null,
    });

    const p1 = await b.pedir("admin", "PATCH", `/api/tareas/${id}/vinculos/${vid}`, {
      commit: COMMIT_1.toUpperCase(),
      fechaUnion: FECHA_1,
    });
    expect(p1.statusCode, p1.body).toBe(200);
    expect(p1.json().rondas[0].prs[0]).toMatchObject({
      id: vid,
      commit: COMMIT_1,
      fechaUnion: FECHA_1,
    });
    const actualizadaTrasP1 = p1.json().actualizadaEn;

    // Repetir con los mismos valores devuelve 200 sin error y conserva los mismos datos.
    const p2 = await b.pedir("admin", "PATCH", `/api/tareas/${id}/vinculos/${vid}`, {
      commit: COMMIT_1,
      fechaUnion: FECHA_1,
    });
    expect(p2.statusCode, p2.body).toBe(200);
    expect(p2.json().rondas[0].prs[0]).toMatchObject({
      id: vid,
      commit: COMMIT_1,
      fechaUnion: FECHA_1,
    });
    expect(p2.json().actualizadaEn).toBe(actualizadaTrasP1);

    // Actualizar solo `fechaUnion` conserva `commit`.
    const p3 = await b.pedir("admin", "PATCH", `/api/tareas/${id}/vinculos/${vid}`, {
      fechaUnion: FECHA_2,
    });
    expect(p3.statusCode, p3.body).toBe(200);
    expect(p3.json().rondas[0].prs[0]).toMatchObject({
      id: vid,
      commit: COMMIT_1,
      fechaUnion: FECHA_2,
    });
  });

  it("valida 400 (vacío/inválido), 404 (inexistente o ajeno), 422 (issue), 409 (ronda cerrada) y 403 (sin permiso)", async () => {
    const id = await a.en("desarrollo");
    const otro = await a.en("desarrollo");
    const detalle = await a.detalle(id);
    const issueId = detalle.rondas[0].issues[0].id as number;
    const prId = detalle.rondas[0].prs[0].id as number;
    const ajenoId = (await a.detalle(otro)).rondas[0].prs[0].id as number;

    expect(
      (await b.pedir("admin", "PATCH", `/api/tareas/${id}/vinculos/${prId}`, {})).statusCode,
    ).toBe(400);
    expect(
      (await b.pedir("admin", "PATCH", `/api/tareas/${id}/vinculos/${prId}`, { commit: "malo" }))
        .statusCode,
    ).toBe(400);
    expect(
      (await b.pedir("admin", "PATCH", `/api/tareas/${id}/vinculos/999999`, { commit: COMMIT_2 }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await b.pedir("admin", "PATCH", `/api/tareas/${id}/vinculos/${ajenoId}`, {
          commit: COMMIT_2,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await b.pedir("admin", "PATCH", `/api/tareas/${id}/vinculos/${issueId}`, {
          commit: COMMIT_2,
        })
      ).statusCode,
    ).toBe(422);
    expect(
      (await b.pedir("alfa", "PATCH", `/api/tareas/${id}/vinculos/${prId}`, { commit: COMMIT_2 }))
        .statusCode,
    ).toBe(403);

    // Ronda cerrada -> 409.
    const aprobada = await a.en("aprobada");
    const prCerrada = (await a.detalle(aprobada)).rondas[0].prs[0].id as number;
    expect(
      (
        await b.pedir("admin", "PATCH", `/api/tareas/${aprobada}/vinculos/${prCerrada}`, {
          commit: COMMIT_2,
        })
      ).statusCode,
    ).toBe(409);
  });

  it("admite clientes máquina con alcance `actualizar` y tokens con `tablero.vinculos:cambiar`", async () => {
    const id = await a.en("desarrollo");
    const vid = (await a.detalle(id)).rondas[0].prs[0].id as number;

    const conToken = await b.pedirConToken(
      "admin",
      { id: 7, nombre: "Asistente", ambitos: ["tablero.vinculos:cambiar"] },
      "PATCH",
      `/api/tareas/${id}/vinculos/${vid}`,
      { commit: COMMIT_2 },
    );
    expect(conToken.statusCode, conToken.body).toBe(200);
    expect(conToken.json().rondas[0].prs[0].commit).toBe(COMMIT_2);

    const sinAmbito = await b.pedirConToken(
      "admin",
      { id: 7, nombre: "Asistente", ambitos: ["tablero.vinculos:leer"] },
      "PATCH",
      `/api/tareas/${id}/vinculos/${vid}`,
      { commit: COMMIT_1 },
    );
    expect(sinAmbito.statusCode).toBe(403);

    const m = await abrirBanco(bd);
    try {
      const { token } = await m.darDeAlta("ia-sincro", ["actualizar"]);
      const res = await m.api(token, "PATCH", `/api/tareas/${id}/vinculos/${vid}`, {
        fechaUnion: FECHA_1,
      });
      expect(res.statusCode, res.body).toBe(200);
    } finally {
      await m.cerrar();
    }
  });
});

describe("`GET /api/aplicaciones/:clave/version`", () => {
  it("devuelve solo `{ aplicacion, commit }` con `Cache-Control: no-store` y nunca expone la URL de `healthz`", async () => {
    const urlHealthz = "http://healthz-secreto.example/interno/api/healthz";
    const { banco: otro, cerrar: cerrarOtro } = await crearBanco(bd, {
      aplicaciones: APLICACIONES.map((x) =>
        x.clave === "alfa"
          ? { ...x, healthz: urlHealthz }
          : {
              clave: x.clave,
              nombre: x.nombre,
              permisoTramitador: x.permisoTramitador,
              repositorio: x.repositorio,
            },
      ),
      leerVersion: async (url) => (url === urlHealthz ? COMMIT_1 : null),
    });
    try {
      const res = await otro.pedir("alfa", "GET", "/api/aplicaciones/alfa/version");
      expect(res.statusCode, res.body).toBe(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(res.json()).toEqual({ aplicacion: "alfa", commit: COMMIT_1 });
      expect(res.body).not.toContain("healthz");
      expect(res.body).not.toContain(urlHealthz);

      // Aplicación sin healthz -> commit: null.
      const sinHealthz = await otro.pedir("admin", "GET", "/api/aplicaciones/beta/version");
      expect(sinHealthz.statusCode, sinHealthz.body).toBe(200);
      expect(sinHealthz.headers["cache-control"]).toBe("no-store");
      expect(sinHealthz.json()).toEqual({ aplicacion: "beta", commit: null });

      // Aislamiento: tramitador de alfa no consulta beta (404), ni una clave inexistente (404).
      expect((await otro.pedir("alfa", "GET", "/api/aplicaciones/beta/version")).statusCode).toBe(
        404,
      );
      expect(
        (await otro.pedir("admin", "GET", "/api/aplicaciones/desconocida/version")).statusCode,
      ).toBe(404);

      // Sin papel -> 403; sin identidad -> 401.
      expect(
        (await otro.pedir("sinPapel", "GET", "/api/aplicaciones/alfa/version")).statusCode,
      ).toBe(403);
      expect(
        (await otro.app.inject({ method: "GET", url: "/api/aplicaciones/alfa/version" }))
          .statusCode,
      ).toBe(401);
    } finally {
      await cerrarOtro();
    }
  });
});
