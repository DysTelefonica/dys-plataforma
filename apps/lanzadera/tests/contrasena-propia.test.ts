import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { BLOQUEO_MS, MAX_FALLOS, MAX_INTENTOS_IP } from "../src/server/auth.js";
import {
  conBd,
  contrasenaDe,
  contrasenaNueva,
  crearApp,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  login,
  MARTA,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";

type Cabeceras = Record<string, string>;
let app: FastifyInstance;
let ahora: Date;
let headers: Cabeceras;

beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  app = await crearApp(() => ahora);
  await limpiarSuplantaciones();
  headers = await sesionDe(app, LUCIA);
});
afterEach(() => app.close());

const cambiar = (payload: unknown, cabeceras: Cabeceras = headers) =>
  app.inject({
    method: "POST",
    url: "/api/contrasena",
    headers: cabeceras,
    payload: payload as object,
  });
const estadoDe = async (cabeceras: Cabeceras) =>
  (await app.inject({ url: "/api/me", headers: cabeceras })).statusCode;
const entrar = async (password: string) => (await login(app, LUCIA, password)).statusCode;

const cuenta = () =>
  conBd((db) =>
    db.selectFrom("usuarios").selectAll().where("email", "=", LUCIA).executeTakeFirstOrThrow(),
  );
const legacy = () =>
  conBd(
    async (db) =>
      (
        await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`.execute(
          db,
        )
      ).rows,
  );
const auditoria = () =>
  conBd((db) =>
    db
      .selectFrom("auditoria_administracion")
      .selectAll()
      .where("accion", "=", "contrasena_cambiada")
      .orderBy("id")
      .execute(),
  );

it("cambia la contraseña, cierra las demás sesiones de la persona y deja abierta esta", async () => {
  const otra = await sesionDe(app, LUCIA);
  const ajena = await sesionDe(app, MARTA);
  const antes = { legacy: await legacy(), auditadas: (await auditoria()).length };
  const nueva = contrasenaNueva();

  const res = await cambiar({ actual: contrasenaDe(LUCIA), nueva });
  expect(res.statusCode, res.body).toBe(204);

  expect(await estadoDe(headers)).toBe(200);
  expect(await estadoDe(otra)).toBe(401);
  expect(await estadoDe(ajena)).toBe(200);
  expect(await entrar(contrasenaDe(LUCIA))).toBe(401);
  expect(await entrar(nueva)).toBe(204);
  expect(await legacy()).toEqual(antes.legacy);

  const { id, password_hash, contrasena_desde } = await cuenta();
  expect(contrasena_desde).toEqual(ahora);
  const filas = (await auditoria()).slice(antes.auditadas);
  expect(filas).toMatchObject([
    {
      actor_id: id,
      sujeto_id: id,
      momento: ahora,
      detalle: { motivo: "propia", sesionesCerradas: 1, enlacesCancelados: 0 },
    },
  ]);
  const texto = JSON.stringify(filas);
  for (const dato of [nueva, contrasenaDe(LUCIA), password_hash, LUCIA]) {
    expect(texto).not.toContain(dato);
  }
});

/** Un enlace de un solo uso para esa persona, creado por la administradora. */
async function enlacePara(correo: string): Promise<string> {
  const { id } = await conBd((db) =>
    db.selectFrom("usuarios").select("id").where("email", "=", correo).executeTakeFirstOrThrow(),
  );
  const res = await app.inject({
    method: "POST",
    url: `/api/admin/personas/${id}/enlace`,
    headers: await sesionDe(app, MARTA),
  });
  expect(res.statusCode).toBe(201);
  return res.json().token;
}
const usarEnlace = async (token: string) =>
  (
    await app.inject({
      method: "POST",
      url: "/api/acceso",
      payload: { token, password: contrasenaNueva() },
    })
  ).statusCode;

it("cancela el enlace pendiente de la persona, no el de otra, y anota cuántos", async () => {
  const [suyo, ajeno] = [await enlacePara(LUCIA), await enlacePara(JORGE)];
  expect(
    (await cambiar({ actual: contrasenaDe(LUCIA), nueva: contrasenaNueva() })).statusCode,
  ).toBe(204);
  const fila = (await auditoria()).at(-1);
  expect(fila?.detalle).toEqual({
    motivo: "propia",
    sesionesCerradas: 0,
    enlacesCancelados: 1,
  });
  expect(JSON.stringify(fila)).not.toContain(suyo);
  expect(await usarEnlace(suyo)).toBe(400);
  expect(await usarEnlace(ajeno)).toBe(204);
});

it("se puede volver a una contraseña anterior", async () => {
  const [una, otra] = [contrasenaNueva(), contrasenaNueva()];
  expect((await cambiar({ actual: contrasenaDe(LUCIA), nueva: una })).statusCode).toBe(204);
  expect((await cambiar({ actual: una, nueva: otra })).statusCode).toBe(204);
  expect((await cambiar({ actual: otra, nueva: una })).statusCode).toBe(204);
  expect(await entrar(una)).toBe(204);
});

it.each([
  ["corta", () => "Corta-T7#mW", /entre 12 y 200 caracteres/],
  ["fácil", () => "Contraseña2026!", /fácil/],
  ["con su correo", () => `${LUCIA.split("@")[0]}-T7#mWq9!zRb4`, /fácil/],
  ["igual a la actual", () => contrasenaDe(LUCIA), /distinta de la actual/],
  ["que no es un texto", () => 123456789012, /entre 12 y 200 caracteres/],
])(
  "rechaza una contraseña nueva %s, sin cambiar nada ni contar un fallo",
  async (_caso, nueva, mensaje) => {
    const antes = await cuenta();
    for (let i = 0; i <= MAX_FALLOS; i += 1) {
      const res = await cambiar({ actual: contrasenaDe(LUCIA), nueva: nueva() });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatch(mensaje);
    }
    expect(await cuenta()).toEqual(antes);
    expect(await entrar(contrasenaDe(LUCIA))).toBe(204);
  },
);

it("los fallos con la contraseña actual cuentan para el mismo bloqueo que el inicio de sesión", async () => {
  const antes = await cuenta();
  const nueva = contrasenaNueva();
  // Uno al entrar y los demás aquí: es la misma cuenta.
  expect(await entrar("no-es-esta-1")).toBe(401);
  for (let i = 1; i < MAX_FALLOS; i += 1) {
    const res = await cambiar({ actual: "no-es-esta-1", nueva });
    // Nunca 401: la web lo entendería como una sesión caducada.
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "La contraseña actual no es correcta." });
  }
  expect((await cambiar({ actual: contrasenaDe(LUCIA), nueva })).statusCode).toBe(429);
  expect(await entrar(contrasenaDe(LUCIA))).toBe(401);
  expect((await cuenta()).password_hash).toBe(antes.password_hash);
  expect((await cuenta()).contrasena_desde).toEqual(antes.contrasena_desde);
  expect((await cuenta()).fallos_login).toBe(MAX_FALLOS);
  const rechazos = await conBd((db) =>
    db
      .selectFrom("accesos_sesion")
      .select("motivo")
      .where("usuario_id", "=", antes.id)
      .where("evento", "=", "rechazo")
      .where("momento", "=", ahora)
      .orderBy("id")
      .execute(),
  );
  expect(rechazos.slice(-MAX_FALLOS - 2).map((r) => r.motivo)).toEqual([
    ...Array(MAX_FALLOS).fill("contrasena"),
    ...["bloqueo", "bloqueo"],
  ]);

  ahora = new Date(ahora.getTime() + BLOQUEO_MS);
  expect((await cambiar({ actual: contrasenaDe(LUCIA), nueva })).statusCode).toBe(204);
  expect((await cuenta()).fallos_login).toBe(0);
});

it("respeta el límite de intentos por dirección del inicio de sesión", async () => {
  for (let i = 0; i < MAX_INTENTOS_IP; i += 1) {
    await login(app, `nadie-${i}@ejemplo.invalid`, "no-es-esta-1");
  }
  const res = await cambiar({ actual: contrasenaDe(LUCIA), nueva: contrasenaNueva() });
  expect(res.statusCode).toBe(429);
  expect(await entrarDesdeOtraDireccion()).toBe(204);
});
const entrarDesdeOtraDireccion = async () =>
  (
    await app.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: "198.51.100.7",
      payload: { email: LUCIA, password: contrasenaDe(LUCIA) },
    })
  ).statusCode;

it("sin sesión responde 401, y sin las dos contraseñas, 400", async () => {
  const antes = await cuenta();
  const datos = { actual: contrasenaDe(LUCIA), nueva: contrasenaNueva() };
  expect((await cambiar(datos, {})).statusCode).toBe(401);
  for (const incompletos of [{ nueva: datos.nueva }, { actual: datos.actual }, {}]) {
    expect((await cambiar(incompletos)).statusCode).toBe(400);
  }
  expect(await cuenta()).toEqual(antes);
});

it("durante «Ver como» y «Actuar como» se rechaza y no cambia la contraseña de nadie", async () => {
  const admin = await sesionDe(app, MARTA);
  const post = (url: string, payload: object) =>
    app.inject({ method: "POST", url, headers: admin, payload });
  const hashes = () =>
    conBd((db) =>
      db.selectFrom("usuarios").select(["id", "password_hash"]).orderBy("id").execute(),
    );
  const antes = await hashes();
  const motivo = "Comprobar la contraseña";
  const inicio = await post("/api/suplantacion", {
    sujetoId: (await cuenta()).id,
    motivo,
    minutos: 15,
  });
  expect(inicio.statusCode).toBeLessThan(300);
  const confirmada = { ...admin, "x-confirmar-actuar": "1" };
  for (const actual of [contrasenaDe(MARTA), contrasenaDe(LUCIA)]) {
    expect((await cambiar({ actual, nueva: contrasenaNueva() }, admin)).statusCode).toBe(403);
  }
  expect((await post("/api/suplantacion/actuar", { motivo })).statusCode).toBeLessThan(300);
  for (const actual of [contrasenaDe(MARTA), contrasenaDe(LUCIA)]) {
    expect((await cambiar({ actual, nueva: contrasenaNueva() }, confirmada)).statusCode).toBe(403);
  }
  expect(await hashes()).toEqual(antes);
});

it("es una sola transacción: si falla la auditoría no cambia la contraseña ni se cierra nada", async () => {
  const otra = await sesionDe(app, LUCIA);
  const enlace = await enlacePara(LUCIA);
  const antes = await cuenta();
  await conBd((db) =>
    sql`ALTER TABLE lanzadera.auditoria_administracion
      ADD CONSTRAINT prueba_sin_cambio CHECK (accion <> 'contrasena_cambiada') NOT VALID`.execute(
      db,
    ),
  );
  try {
    const res = await cambiar({ actual: contrasenaDe(LUCIA), nueva: contrasenaNueva() });
    expect(res.statusCode).toBe(500);
  } finally {
    await conBd((db) =>
      sql`ALTER TABLE lanzadera.auditoria_administracion DROP CONSTRAINT prueba_sin_cambio`.execute(
        db,
      ),
    );
  }
  expect((await cuenta()).password_hash).toBe(antes.password_hash);
  expect((await cuenta()).contrasena_desde).toEqual(antes.contrasena_desde);
  expect(await estadoDe(otra)).toBe(200);
  expect(await usarEnlace(enlace)).toBe(204);
});

it("ninguna contraseña llega al registro, ni al fallar ni al acertar", async () => {
  await app.close();
  const { logger, lineas } = registroEnMemoria();
  app = await crearApp(() => ahora, undefined, undefined, undefined, undefined, logger);
  headers = await sesionDe(app, LUCIA);
  const [mala, nueva] = [contrasenaNueva(), contrasenaNueva()];
  await cambiar({ actual: mala, nueva });
  await cambiar({ actual: contrasenaDe(LUCIA), nueva });
  const texto = lineas.join("");
  expect(texto).toContain("/api/contrasena");
  for (const dato of [mala, nueva, contrasenaDe(LUCIA)]) expect(texto).not.toContain(dato);
});
