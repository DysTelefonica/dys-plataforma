import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  conBd,
  contrasenaDe,
  crearApp,
  DESCONOCIDA,
  LUCIA,
  limpiarSuplantaciones,
  login,
  MARTA,
  ponerPersona,
  sesionDe,
} from "./helpers.js";

const INICIO = new Date("2030-03-01T08:00:00Z").getTime();
const enMinuto = (m: number) => new Date(INICIO + m * 60_000);

let app: FastifyInstance;
let ahora: Date;
let desde: number;
let ids: { lucia: number; marta: number };

const filas = () =>
  conBd((db) =>
    db
      .selectFrom("accesos_sesion")
      .select(["momento", "evento", "motivo", "usuario_id", "sesion_id", "ip"])
      .where("id", ">", desde)
      .orderBy("id")
      .execute(),
  );
/** La clave con la que se guarda la sesión de esa cookie. */
const claveDe = (cookie: string) => {
  const valor = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1));
  return createHash("sha256")
    .update(valor.slice(0, valor.lastIndexOf(".")))
    .digest("hex");
};
const salir = (cookie: string) =>
  app.inject({ method: "POST", url: "/api/auth/logout", headers: { cookie } });

beforeEach(async () => {
  ahora = enMinuto(0);
  await limpiarSuplantaciones();
  app = await crearApp(() => ahora);
  // La tabla no se puede vaciar: cada prueba mira solo lo suyo.
  desde = await conBd(async (db) => {
    const { m } = await db
      .selectFrom("accesos_sesion")
      .select((eb) => eb.fn.max("id").as("m"))
      .executeTakeFirstOrThrow();
    return Number(m ?? 0);
  });
  const personas = await conBd((db) =>
    db
      .selectFrom("usuarios")
      .select(["id", "email"])
      .where("email", "in", [LUCIA, MARTA])
      .execute(),
  );
  const idDe = (email: string) => personas.find((p) => p.email === email)?.id ?? 0;
  ids = { lucia: idDe(LUCIA), marta: idDe(MARTA) };
});
afterEach(async () => {
  await ponerPersona(LUCIA, { fechabaja: null });
  await app.close();
});

const rechazo = (motivo: string, usuario_id: number | null) => ({
  momento: ahora,
  evento: "rechazo",
  motivo,
  usuario_id,
  sesion_id: null,
  ip: "127.0.0.1",
});

describe("auditoría del inicio de sesión y la salida", () => {
  it("anota la entrada y la salida con la misma sesión y la dirección", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    ahora = enMinuto(10);
    expect((await salir(cookie)).statusCode).toBe(204);
    // Una segunda salida ya no cierra nada.
    expect((await salir(cookie)).statusCode).toBe(204);
    const comun = {
      motivo: null,
      usuario_id: ids.lucia,
      sesion_id: claveDe(cookie),
      ip: "127.0.0.1",
    };
    expect(await filas()).toEqual([
      { momento: enMinuto(0), evento: "entrada", ...comun },
      { momento: enMinuto(10), evento: "salida", ...comun },
    ]);
  });

  it("anota cada rechazo con su motivo, y todos responden igual", async () => {
    const respuestas = [await login(app, LUCIA, "no-es-esta-1")];
    await ponerPersona(LUCIA, { fechabaja: new Date("2020-01-01T00:00:00Z") });
    respuestas.push(await login(app, LUCIA));
    await ponerPersona(LUCIA, { fechabaja: null });
    for (let i = 0; i < 4; i += 1) respuestas.push(await login(app, LUCIA, `no-es-esta-${i}`));
    respuestas.push(await login(app, LUCIA));
    respuestas.push(await login(app, DESCONOCIDA, "no-es-esta"));
    expect(new Set(respuestas.map((r) => `${r.statusCode} ${r.body}`)).size).toBe(1);
    expect(await filas()).toEqual([
      rechazo("contrasena", ids.lucia),
      rechazo("no_activa", ids.lucia),
      ...Array.from({ length: 4 }, () => rechazo("contrasena", ids.lucia)),
      rechazo("bloqueo", ids.lucia),
      rechazo("desconocida", null),
    ]);
  });

  it("no guarda nada de lo escrito", async () => {
    const escrito = `escrito-${contrasenaDe(LUCIA)}@ejemplo.invalid`;
    await login(app, escrito, "clave-escrita-aqui");
    await login(app, LUCIA, "clave-escrita-aqui");
    await sesionDe(app, LUCIA);
    const texto = await conBd(
      async (db) =>
        (
          await sql<{ t: string }>`SELECT string_agg(a::text, ' ') AS t
            FROM lanzadera.accesos_sesion a WHERE id > ${desde}`.execute(db)
        ).rows[0]?.t,
    );
    for (const dato of [escrito, contrasenaDe(LUCIA), "clave-escrita-aqui", LUCIA]) {
      expect(texto).not.toContain(dato);
    }
  });

  it("lo que frena el límite por dirección no añade filas", async () => {
    for (let i = 0; i < 50; i += 1) await login(app, DESCONOCIDA, "no-es-esta");
    expect(await filas()).toHaveLength(50);
    expect((await login(app, DESCONOCIDA, "no-es-esta")).statusCode).toBe(429);
    expect(await filas()).toHaveLength(50);
  });

  it("anota la caducidad con el momento en que ocurrió, al entrar la siguiente persona", async () => {
    const { cookie: inactiva } = await sesionDe(app, LUCIA);
    ahora = enMinuto(90);
    await sesionDe(app, MARTA);
    ahora = enMinuto(100);
    await sesionDe(app, MARTA);
    const caducadas = (await filas()).filter((f) => f.evento === "caducidad");
    expect(caducadas).toEqual([
      {
        momento: enMinuto(60),
        evento: "caducidad",
        motivo: null,
        usuario_id: ids.lucia,
        sesion_id: claveDe(inactiva),
        ip: null,
      },
    ]);
  });

  it("si no se puede anotar, no se entra ni queda sesión", async () => {
    const renombrar = (de: string, a: string) =>
      conBd((db) => sql`ALTER TABLE lanzadera.${sql.ref(de)} RENAME TO ${sql.ref(a)}`.execute(db));
    await renombrar("accesos_sesion", "accesos_apartada");
    try {
      const r = await login(app, LUCIA);
      expect(r.statusCode).toBe(500);
      expect(r.cookies).toEqual([]);
    } finally {
      await renombrar("accesos_apartada", "accesos_sesion");
    }
    expect(await conBd((db) => db.selectFrom("sesiones").select("id").execute())).toEqual([]);
  });

  it("lo anotado no se puede modificar, borrar ni vaciar", async () => {
    await sesionDe(app, LUCIA);
    const antes = await filas();
    for (const orden of [
      sql`UPDATE lanzadera.accesos_sesion SET ip = null`,
      sql`DELETE FROM lanzadera.accesos_sesion`,
      sql`TRUNCATE lanzadera.accesos_sesion`,
    ]) {
      await expect(conBd((db) => orden.execute(db))).rejects.toThrow("solo admite inserciones");
    }
    expect(await filas()).toEqual(antes);
  });
});
