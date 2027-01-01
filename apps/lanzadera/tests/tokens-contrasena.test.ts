import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retirarTokensDe } from "../src/server/tokens.js";
import {
  completarObligatorios,
  conBd,
  contrasenaNueva,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  sesionDe,
} from "./helpers.js";
import { type Cabeceras, CONTRASENA, crearAppConTokens } from "./tokens-ayudas.js";

/** S9: los tokens de una persona se retiran solos al cambiar su contraseña, de las dos formas. */
let app: FastifyInstance;
let ahora: Date;
let lucia: Cabeceras;
let marta: Cabeceras;

beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await limpiarSuplantaciones();
  app = await crearAppConTokens([LUCIA, MARTA, JORGE], { ahora: () => ahora });
  [lucia, marta] = [await sesionDe(app, LUCIA), await sesionDe(app, MARTA)];
});
afterEach(() => app.close());

const crear = async (headers: Cabeceras, correo: string) => {
  const res = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers,
    payload: {
      nombre: "Asistente",
      dias: 90,
      ambitos: ["tablero.tareas:leer"],
      contrasena: CONTRASENA(correo),
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as number;
};
const filas = () =>
  conBd((db) =>
    db
      .selectFrom("tokens_personales")
      .select(["id", "usuario_id", "retirado_en", "retirado_por"])
      .orderBy("id")
      .execute(),
  );
const auditoria = () =>
  conBd((db) =>
    db
      .selectFrom("auditoria_administracion")
      .selectAll()
      .where("accion", "=", "token_retirado")
      .orderBy("id")
      .execute(),
  );
const cuenta = (correo: string) =>
  conBd((db) =>
    db.selectFrom("usuarios").selectAll().where("email", "=", correo).executeTakeFirstOrThrow(),
  );

it("al cambiar su contraseña se retiran los suyos, no los de otra persona, y consta el motivo", async () => {
  const [a, b] = [await crear(lucia, LUCIA), await crear(lucia, LUCIA)];
  const ajeno = await crear(marta, MARTA);
  const res = await app.inject({
    method: "POST",
    url: "/api/contrasena",
    headers: lucia,
    payload: { actual: CONTRASENA(LUCIA), nueva: contrasenaNueva() },
  });
  expect(res.statusCode).toBe(204);

  const luciaId = (await cuenta(LUCIA)).id;
  const retirados = (await filas()).map((f) => [f.id, f.retirado_en, f.retirado_por]);
  expect(retirados).toEqual([
    [a, ahora, luciaId],
    [b, ahora, luciaId],
    [ajeno, null, null],
  ]);
  const filasAuditoria = await auditoria();
  expect(filasAuditoria.map((f) => [f.actor_id, f.sujeto_id, f.detalle.tokenId])).toEqual([
    [luciaId, luciaId, a],
    [luciaId, luciaId, b],
  ]);
  for (const f of filasAuditoria) expect(f.detalle).toMatchObject({ motivo: "contrasena" });
  // Ya no salen en su lista.
  const lista = await app.inject({ url: "/api/tokens", headers: lucia });
  expect(lista.json().tokens).toEqual([]);
});

it("una contraseña rechazada no retira nada", async () => {
  await crear(lucia, LUCIA);
  const antes = await filas();
  for (const nueva of ["Corta-T7#mW", CONTRASENA(LUCIA)]) {
    const res = await app.inject({
      method: "POST",
      url: "/api/contrasena",
      headers: lucia,
      payload: { actual: CONTRASENA(LUCIA), nueva },
    });
    expect(res.statusCode).toBe(400);
  }
  const mala = await app.inject({
    method: "POST",
    url: "/api/contrasena",
    headers: lucia,
    payload: { actual: "no-es-esta-1", nueva: contrasenaNueva() },
  });
  expect(mala.statusCode).toBe(400);
  expect(await filas()).toEqual(antes);
  expect(await auditoria()).toEqual([]);
});

it("es la misma transacción: si falla la auditoría, ni cambia la contraseña ni se retiran", async () => {
  await crear(lucia, LUCIA);
  const antes = { filas: await filas(), cuenta: await cuenta(LUCIA) };
  await conBd((db) =>
    sql`ALTER TABLE lanzadera.auditoria_administracion
      ADD CONSTRAINT prueba_sin_retiro CHECK (accion <> 'token_retirado') NOT VALID`.execute(db),
  );
  try {
    const res = await app.inject({
      method: "POST",
      url: "/api/contrasena",
      headers: lucia,
      payload: { actual: CONTRASENA(LUCIA), nueva: contrasenaNueva() },
    });
    expect(res.statusCode).toBe(500);
  } finally {
    await conBd((db) =>
      sql`ALTER TABLE lanzadera.auditoria_administracion DROP CONSTRAINT prueba_sin_retiro`.execute(
        db,
      ),
    );
  }
  expect(await filas()).toEqual(antes.filas);
  expect((await cuenta(LUCIA)).password_hash).toBe(antes.cuenta.password_hash);
});

it("también al fijar la contraseña con un enlace de acceso", async () => {
  const [a, b] = [await crear(lucia, LUCIA), await crear(lucia, LUCIA)];
  const ajeno = await crear(marta, MARTA);
  const luciaId = (await cuenta(LUCIA)).id;
  const enlace = await app.inject({
    method: "POST",
    url: `/api/admin/personas/${luciaId}/enlace`,
    headers: marta,
  });
  expect(enlace.statusCode).toBe(201);
  const uso = await app.inject({
    method: "POST",
    url: "/api/acceso",
    payload: { token: enlace.json().token, password: contrasenaNueva() },
  });
  expect(uso.statusCode).toBe(204);

  expect((await filas()).map((f) => [f.id, f.retirado_en, f.retirado_por])).toEqual([
    [a, ahora, null],
    [b, ahora, null],
    [ajeno, null, null],
  ]);
  const filasAuditoria = await auditoria();
  expect(filasAuditoria.map((f) => [f.actor_id, f.sujeto_id, f.detalle.tokenId])).toEqual([
    [null, luciaId, a],
    [null, luciaId, b],
  ]);
  for (const f of filasAuditoria) expect(f.detalle).toMatchObject({ motivo: "contrasena" });
});

it("un enlace que no vale no retira nada", async () => {
  await crear(lucia, LUCIA);
  const antes = await filas();
  const uso = await app.inject({
    method: "POST",
    url: "/api/acceso",
    payload: { token: "no-existe-este-enlace", password: contrasenaNueva() },
  });
  expect(uso.statusCode).toBe(400);
  expect(await filas()).toEqual(antes);
});

describe("al desactivarla desde la web", () => {
  beforeEach(completarObligatorios);
  const luciaId = () => cuenta(LUCIA).then((u) => u.id);
  const guardarActivacion = async (headers: Cabeceras, id: number, activado: boolean) => {
    const url = `/api/admin/personas/${id}/datos`;
    const { datos } = (await app.inject({ url, headers })).json();
    return app.inject({
      method: "PUT",
      url,
      headers,
      payload: { anterior: datos, nuevo: { ...datos, activado } },
    });
  };

  it("se retiran los suyos, no los de otra persona; reactivarla no los devuelve", async () => {
    const [a, b] = [await crear(lucia, LUCIA), await crear(lucia, LUCIA)];
    const ajeno = await crear(marta, MARTA);
    const id = await luciaId();
    const martaId = (await cuenta(MARTA)).id;

    const res = await guardarActivacion(marta, id, false);
    expect(res.statusCode, res.body).toBe(200);
    expect((await filas()).map((f) => [f.id, f.retirado_en, f.retirado_por])).toEqual([
      [a, ahora, martaId],
      [b, ahora, martaId],
      [ajeno, null, null],
    ]);
    const filasAuditoria = await auditoria();
    expect(filasAuditoria.map((f) => [f.actor_id, f.sujeto_id, f.detalle.tokenId])).toEqual([
      [martaId, id, a],
      [martaId, id, b],
    ]);
    for (const f of filasAuditoria) expect(f.detalle).toMatchObject({ motivo: "desactivacion" });

    const antes = { filas: await filas(), auditoria: filasAuditoria };
    expect((await guardarActivacion(marta, id, true)).statusCode).toBe(200);
    expect(await filas()).toEqual(antes.filas);
    expect(await auditoria()).toEqual(antes.auditoria);
    lucia = await sesionDe(app, LUCIA);
    expect((await app.inject({ url: "/api/tokens", headers: lucia })).json().tokens).toEqual([]);
  });

  it("si a la vez cambia su contraseña, las dos cosas acaban: bloquean en el mismo orden", async () => {
    const id = await luciaId();
    let desactivando: ReturnType<typeof guardarActivacion> | undefined;
    await conBd((db) =>
      db.transaction().execute(async (trx) => {
        // Lo que hace quien cambia su contraseña: su fila y, después, sus sesiones.
        await trx.selectFrom("usuarios").select("id").where("id", "=", id).forUpdate().execute();
        desactivando = guardarActivacion(marta, id, false);
        await vi.waitFor(
          async () => {
            await sql`SELECT pg_stat_clear_snapshot()`.execute(trx);
            const { rows } = await sql`SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
                AND query ILIKE '%usuarios%for update%'`.execute(trx);
            expect(rows).toHaveLength(1);
          },
          { timeout: 4000, interval: 50 },
        );
        await trx.deleteFrom("sesiones").where("usuario_id", "=", id).execute();
      }),
    );
    expect((await desactivando)?.statusCode).toBe(200);
  });

  it("si la desactivan justo mientras crea uno, no se crea", async () => {
    let creando: Promise<Awaited<ReturnType<FastifyInstance["inject"]>>> | undefined;
    await conBd((db) =>
      db.transaction().execute(async (trx) => {
        await trx
          .selectFrom("usuarios")
          .select("id")
          .where("email", "=", LUCIA)
          .forUpdate()
          .execute();
        await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = 0
          WHERE lower(correousuario) = lower(${LUCIA})`.execute(trx);
        creando = app
          .inject({
            method: "POST",
            url: "/api/tokens",
            headers: lucia,
            payload: {
              nombre: "Asistente",
              dias: 90,
              ambitos: ["tablero.tareas:leer"],
              contrasena: CONTRASENA(LUCIA),
            },
          })
          .then((r) => r);
        // Hasta que el alta, que aún la ve activa, espera por su fila.
        await vi.waitFor(
          async () => {
            // Dentro de una transacción, la actividad es una foto fija: hay que pedir otra.
            await sql`SELECT pg_stat_clear_snapshot()`.execute(trx);
            const { rows } = await sql`SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
                AND query ILIKE '%usuarios%for update%'`.execute(trx);
            expect(rows).toHaveLength(1);
          },
          { timeout: 4000, interval: 50 },
        );
      }),
    );
    const res = await creando;
    expect(res?.statusCode, res?.body).toBe(400);
    expect(res?.json().campo).toBe("ambitos");
    expect(await filas()).toEqual([]);
  });

  it("un cambio que se rechaza no retira nada", async () => {
    await crear(marta, MARTA);
    const antes = await filas();
    // Nadie desactiva su propia cuenta.
    const res = await guardarActivacion(marta, (await cuenta(MARTA)).id, false);
    expect(res.statusCode).toBe(409);
    expect(await filas()).toEqual(antes);
    expect(await auditoria()).toEqual([]);
  });

  it("es la misma transacción: si falla la auditoría, la persona sigue activa y con sus tokens", async () => {
    await crear(lucia, LUCIA);
    const antes = await filas();
    await conBd((db) =>
      sql`ALTER TABLE lanzadera.auditoria_administracion
        ADD CONSTRAINT prueba_sin_retiro CHECK (accion <> 'token_retirado') NOT VALID`.execute(db),
    );
    try {
      expect((await guardarActivacion(marta, await luciaId(), false)).statusCode).toBe(500);
    } finally {
      await conBd((db) =>
        sql`ALTER TABLE lanzadera.auditoria_administracion DROP CONSTRAINT prueba_sin_retiro`.execute(
          db,
        ),
      );
    }
    expect(await filas()).toEqual(antes);
    expect((await app.inject({ url: "/api/me", headers: lucia })).statusCode).toBe(200);
  });
});

describe("al retirar uno a mano", () => {
  /** Mantiene la fila de la persona bloqueada y, mientras `retirar` espera, hace lo que haría quien cambia su contraseña. */
  async function conLaFilaDeLuciaBloqueada(retirar: () => Promise<unknown>, luciaId: number) {
    let retirando: Promise<unknown> | undefined;
    await conBd((db) =>
      db.transaction().execute(async (trx) => {
        await trx
          .selectFrom("usuarios")
          .select("id")
          .where("id", "=", luciaId)
          .forUpdate()
          .execute();
        retirando = retirar();
        await vi.waitFor(
          async () => {
            await sql`SELECT pg_stat_clear_snapshot()`.execute(trx);
            const { rows } = await sql`SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(trx);
            expect(rows).toHaveLength(1);
          },
          { timeout: 4000, interval: 50 },
        );
        // Sus tokens, después de su fila: si `retirar` ya tuviera el del token, cada uno esperaría al otro.
        await retirarTokensDe(trx, luciaId, { ahora, actorId: luciaId, motivo: "contrasena" });
      }),
    );
    return retirando;
  }

  it("bloquea primero la fila de la persona, como quien cambia su contraseña: si coinciden, las dos acaban", async () => {
    const id = await crear(lucia, LUCIA);
    const luciaId = (await cuenta(LUCIA)).id;
    const res = (await conLaFilaDeLuciaBloqueada(
      () => app.inject({ method: "POST", url: `/api/tokens/${id}/retirar`, headers: lucia }),
      luciaId,
    )) as Awaited<ReturnType<typeof app.inject>>;
    expect(res.statusCode, res.body).toBe(204);
    expect((await filas()).map((f) => [f.id, f.retirado_en, f.retirado_por])).toEqual([
      [id, ahora, luciaId],
    ]);
    // La retirada la anotó quien llegó primero; retirar uno ya retirado no es un error ni anota nada más.
    expect((await auditoria()).map((f) => f.detalle.motivo)).toEqual(["contrasena"]);
  });

  it("también cuando lo retira quien administra, con las dos filas bloqueadas por orden de id", async () => {
    const id = await crear(lucia, LUCIA);
    const luciaId = (await cuenta(LUCIA)).id;
    const martaId = (await cuenta(MARTA)).id;
    const res = (await conLaFilaDeLuciaBloqueada(
      () => app.inject({ method: "POST", url: `/api/tokens/${id}/retirar`, headers: marta }),
      luciaId,
    )) as Awaited<ReturnType<typeof app.inject>>;
    expect(res.statusCode, res.body).toBe(204);
    expect((await filas())[0]).toMatchObject({ retirado_en: ahora, retirado_por: luciaId });
    expect(martaId).not.toBe(luciaId);
    expect(await auditoria()).toHaveLength(1);
  });

  it("sin coincidencias, lo de siempre: lo retira, lo anota con quien lo retiró, y repetirlo no es un error", async () => {
    const id = await crear(lucia, LUCIA);
    const martaId = (await cuenta(MARTA)).id;
    for (let i = 0; i < 2; i++) {
      const res = await app.inject({
        method: "POST",
        url: `/api/tokens/${id}/retirar`,
        headers: marta,
      });
      expect(res.statusCode).toBe(204);
    }
    expect((await filas())[0]).toMatchObject({ retirado_en: ahora, retirado_por: martaId });
    expect((await auditoria()).map((f) => [f.actor_id, f.detalle.motivo])).toEqual([
      [martaId, "administrador"],
    ]);
  });
});
