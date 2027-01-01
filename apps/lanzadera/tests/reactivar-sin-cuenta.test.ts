import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { CORREO_REPETIDO } from "../src/server/permisos-personas.js";
import {
  conBd,
  crearApp,
  fijarPermisos,
  injectSinOrigen,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  registroEnMemoria,
  sesionDe,
  vaciarLegacy,
} from "./helpers.js";
import { crearAppConTokens } from "./tokens-ayudas.js";

const AHORA = new Date("2030-03-01T10:00:00Z");
const CORREO = "sin-cuenta@ejemplo.invalid";
const BAJA = "2029-03-15 00:00:00";
const BLOQUEO = "2029-05-03 08:15:00";
const CAMBIADOS =
  "Los datos de esta persona han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.";
const YA_ACTIVA = "Esa persona ya está activa: no hay nada que reactivar.";

let app: FastifyInstance;
let cookie: string;
let id: number;
beforeEach(async () => {
  await limpiarSuplantaciones();
  await vaciarLegacy();
  app = await crearApp(() => AHORA);
  cookie = (await sesionDe(app, MARTA)).cookie;
  id = await conBd(async (db) => {
    const { rows } = await sql<{ id: number }>`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
      (correousuario, nombre, matricula, usuariored, activado, fechabaja, password, passincialplana)
      VALUES (${CORREO}, 'Persona Prueba70', 'M-70', 'uprueba70', 0, ${BAJA}, 'inventada', 'inventada')
      RETURNING id`.execute(db);
    return rows[0]?.id ?? 0;
  });
  await fijarPermisos(CORREO, 19, { esusuariotecnico: "Sí" });
});
afterEach(async () => {
  await app.close();
  await conBd((db) => sql`DELETE FROM lanzadera.usuarios WHERE email = ${CORREO}`.execute(db));
  await vaciarLegacy();
});

type Cambios = Record<string, string | number | null>;
const poner = (cambios: Cambios, trx?: Kysely<Database>) => {
  const orden = sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones
    SET ${sql.join(Object.entries(cambios).map(([c, v]) => sql`${sql.ref(c)} = ${v}`))} WHERE id = ${id}`;
  return trx ? orden.execute(trx) : conBd((db) => orden.execute(db));
};
const ruta = (cual: number | string, que: string) =>
  `/api/admin/personas-sin-cuenta/${cual}/${que}`;
const ficha = async () =>
  (await app.inject({ url: ruta(id, "ficha"), headers: { cookie } })).json();
const enviar = (anterior: unknown, { cual = id as number | string, headers = { cookie } } = {}) =>
  app.inject({
    method: "POST",
    url: ruta(cual, "reactivar"),
    headers,
    payload: { anterior },
  });
/** Todo lo que no debe cambiar tras un rechazo. */
const foto = () =>
  conBd(async (db) => ({
    legacy: (
      await sql<Record<string, unknown>>`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones
        ORDER BY id`.execute(db)
    ).rows,
    permisos: (await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos`.execute(db))
      .rows,
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    administracion: await db.selectFrom("auditoria_administracion").selectAll().execute(),
    auditoria: await db.selectFrom("auditoria_personas_access").selectAll().orderBy("id").execute(),
  }));
/** La petición se rechaza con ese error y nada cambia. */
async function rechazado(
  peticion: () => ReturnType<typeof enviar>,
  estado: number,
  error?: unknown,
) {
  const antes = await foto();
  const res = await peticion();
  expect(res.statusCode, res.body).toBe(estado);
  if (error) expect(res.json().error).toEqual(error);
  expect(await foto()).toEqual(antes);
}

describe("reactivar a quien no tiene cuenta en la web", () => {
  it.each<[string, Cambios]>([
    ["desactivada, con baja", { activado: 0 }],
    ["activada y bloqueada, con baja", { activado: -1, fechabloqueo: BLOQUEO }],
    ["solo bloqueada", { activado: -1, fechabloqueo: BLOQUEO, fechabaja: null }],
    ["solo desactivada", { fechabaja: null }],
    ["administradora global", { esadministrador: "Sí" }],
    ["con la contraseña que nunca caduca", { passwordnuncacaduca: -1 }],
  ])("%s: queda activa en el Access, y nada más cambia", async (_caso, cambios) => {
    await poner(cambios);
    const antes = await foto();
    const previa = antes.legacy.find((f) => f.id === id);
    const res = await enviar(await ficha());
    expect(res.statusCode, res.body).toBe(204);
    const despues = await foto();
    const actor = antes.usuarios.find((u) => u.email === MARTA);
    expect(despues.auditoria.slice(antes.auditoria.length)).toEqual([
      {
        id: expect.anything(),
        momento: AHORA,
        actor_id: actor?.id,
        accion: "persona_activada",
        id_access: id,
        detalle: {
          anterior: {
            activado: previa?.activado,
            fechabaja: cambios.fechabaja === null ? null : BAJA.replace(" ", "T"),
            fechabloqueo: cambios.fechabloqueo ? BLOQUEO.replace(" ", "T") : null,
          },
        },
      },
    ]);
    expect(despues).toEqual({
      ...antes,
      auditoria: despues.auditoria,
      legacy: antes.legacy.map((f) =>
        f.id === id
          ? {
              ...f,
              activado: -1,
              fechabaja: null,
              fechabloqueo: null,
              observaciones: `Usuario actualizado por ${MARTA}`,
            }
          : f,
      ),
    });
    expect(await ficha()).toMatchObject({ activado: true, fechaBaja: null, fechaBloqueo: null });
  });

  it.each<[string, Cambios, number, string]>([
    ["si la fecha de baja es otra", { fechabaja: "2029-04-01" }, 409, CAMBIADOS],
    ["si hay un bloqueo que no se vio", { fechabloqueo: BLOQUEO }, 409, CAMBIADOS],
    ["si ahora es administradora global", { esadministrador: "Sí" }, 409, CAMBIADOS],
    ["si la contraseña ahora nunca caduca", { passwordnuncacaduca: -1 }, 409, CAMBIADOS],
    ["si ya está activa", { activado: -1, fechabaja: null }, 409, YA_ACTIVA],
  ])("%s, no se escribe nada", async (_caso, cambios, estado, error) => {
    const vista = await ficha();
    await poner(cambios);
    await rechazado(() => enviar(vista), estado, error);
  });

  it.each<[Cambios, string]>([
    [{ usuariored: null }, "El usuario de red es obligatorio."],
    [{ matricula: " " }, "La matrícula es obligatoria."],
  ])("con %o se rechaza", async (cambios, error) => {
    await poner(cambios);
    const vista = await ficha();
    await rechazado(() => enviar(vista), 400, error);
  });

  it("si al guardar ya tiene cuenta en la web, se rechaza", async () => {
    const vista = await ficha();
    await conBd((db) =>
      db
        .insertInto("usuarios")
        .values({ email: CORREO, nombre: "Persona Prueba70", cargo: "", password_hash: "x" })
        .execute(),
    );
    await rechazado(() => enviar(vista), 409, expect.stringContaining("ya tiene cuenta en la web"));
  });

  it("con el correo repetido, que no existe o con una petición que no vale, se rechaza", async () => {
    const vista = await ficha();
    await rechazado(() => enviar(vista, { cual: -3 }), 404, "La persona no existe.");
    await rechazado(() => enviar(vista, { cual: "abc" }), 400, "Identificador no válido.");
    await rechazado(() => enviar({ fechaBaja: 1 }), 400, "Los datos no son válidos.");
    // La ficha de una pantalla anterior, sin el último dato añadido.
    const { nuncaCaduca: _sin, ...vieja } = vista;
    await rechazado(() => enviar(vieja), 400, "Los datos no son válidos.");
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, activado)
        VALUES (${CORREO.toUpperCase()}, 0)`.execute(db),
    );
    await rechazado(() => enviar(vista), 409, CORREO_REPETIDO);
  });

  it("si otra conexión cambia la baja mientras se guarda, no se escribe nada", async () => {
    const vista = await ficha();
    let pedida: Promise<Awaited<ReturnType<typeof enviar>>> | undefined;
    await conBd((db) =>
      db.transaction().execute(async (trx) => {
        await poner({ fechabaja: "2029-04-01" }, trx);
        pedida = Promise.resolve(enviar(vista));
        const esperando = () =>
          conBd(async (otra) => {
            const { rows } = await sql`SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(otra);
            return rows.length;
          });
        await expect.poll(esperando, { timeout: 4000 }).toBe(1);
      }),
    );
    const res = await pedida;
    expect(res?.statusCode, res?.body).toBe(409);
    expect(res?.json()).toEqual({ error: CAMBIADOS });
    expect(await ficha()).toEqual({ ...vista, fechaBaja: "2029-04-01" });
  });

  it("si otra conexión retiene la fila, 503 sin escribir", async () => {
    const vista = await ficha();
    await conBd((db) =>
      db.transaction().execute(async (trx) => {
        await poner({ telefono: "900 000 070" }, trx);
        await rechazado(() => enviar(vista), 503, expect.stringContaining("ocupada"));
      }),
    );
  }, 15_000);

  it("si no se puede anotar, no se cambia nada", async () => {
    const vista = await ficha();
    const antes = await foto();
    const renombrar = (de: string, a: string) =>
      conBd((db) => sql`ALTER TABLE lanzadera.${sql.ref(de)} RENAME TO ${sql.ref(a)}`.execute(db));
    await renombrar("auditoria_personas_access", "apartada");
    try {
      expect((await enviar(vista)).statusCode).toBe(500);
    } finally {
      await renombrar("apartada", "auditoria_personas_access");
    }
    expect(await foto()).toEqual(antes);
  });

  it("el registro no lleva su nombre ni su correo", async () => {
    const { lineas, logger } = registroEnMemoria("DEBUG");
    await app.close();
    app = await crearApp(undefined, undefined, undefined, undefined, undefined, logger);
    expect((await enviar(await ficha())).statusCode).toBe(204);
    const texto = lineas.join("\n");
    expect(texto).toContain("/reactivar");
    for (const dato of [CORREO, "Persona Prueba70"]) expect(texto).not.toContain(dato);
  });
});

describe("quién puede", () => {
  it("sin sesión, 401; sin ser administradora global, 403", async () => {
    const vista = await ficha();
    await rechazado(() => enviar(vista, { headers: {} as never }), 401);
    const lucia = await sesionDe(app, LUCIA);
    await rechazado(() => enviar(vista, { headers: lucia }), 403);
  });

  it("nunca en «Ver como» ni en «Actuar como»", async () => {
    const vista = await ficha();
    const { id: sujetoId } = await conBd((db) =>
      db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
    );
    for (const [url, payload, extra, motivo] of [
      ["/api/suplantacion", { sujetoId, motivo: "Comprobar la ficha", minutos: 15 }, {}, ""],
      // Tampoco con la confirmación que se pide al actuar.
      [
        "/api/suplantacion/actuar",
        { motivo: "Reproducir el error con su perfil" },
        { "x-confirmar-actuar": "1" },
        "No se puede reactivar a una persona",
      ],
    ] as const) {
      const res = await app.inject({ method: "POST", url, headers: { cookie }, payload });
      expect(res.statusCode, res.body).toBeLessThan(300);
      const headers = { cookie, ...extra };
      await rechazado(() => enviar(vista, { headers }), 403, expect.stringContaining(motivo));
    }
  });

  it("nunca con un token", async () => {
    const vista = await ficha();
    await app.close();
    app = await crearAppConTokens([MARTA]);
    await rechazado(
      () =>
        injectSinOrigen(app, {
          method: "POST",
          url: ruta(id, "reactivar"),
          headers: { authorization: `Bearer dys_${"x".repeat(43)}` },
          payload: { anterior: vista },
        }),
      403,
    );
  });
});
