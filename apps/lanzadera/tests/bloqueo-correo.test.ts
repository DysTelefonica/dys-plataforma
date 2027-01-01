import { leerAjustesCorreo } from "@dys/correos";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BLOQUEO_MS } from "../src/server/auth.js";
import {
  conBd,
  contrasenaDe,
  crearApp,
  DESCONOCIDA,
  IVAN,
  LUCIA,
  limpiarSuplantaciones,
  login,
  MARTA,
  ponerPersona,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";

/*
 * C1 a C5: el aviso a quienes administran cuando una cuenta se bloquea por fallos (no el límite por dirección), y que
 * pasados los 15 minutos se vuelve a entrar con la contraseña, salvo quien está desactivado o bloqueado en el legacy.
 */
const REALES = leerAjustesCorreo({
  CORREO_DESTINATARIOS: "reales",
  CORREO_COPIA_OCULTA: "oculta@ejemplo.invalid",
});
const PRUEBAS = leerAjustesCorreo({});
const GENERICO = { error: "Correo o contraseña incorrectos." };
const MALA = `mala-${Math.random().toString(36).slice(2)}-contrasena`;
const QUINCE_MINUTOS = BLOQUEO_MS;

type Cola = {
  idcorreo: number;
  aplicacion: string | null;
  originador: string | null;
  destinatarios: string | null;
  destinatariosconcopia: string | null;
  destinatariosconcopiaoculta: string | null;
  asunto: string | null;
  cuerpo: string | null;
  cuerpohtml: number;
};
const cola = () =>
  conBd(
    async (db) =>
      (
        await sql<Cola>`SELECT idcorreo, aplicacion, originador, destinatarios, destinatariosconcopia,
          destinatariosconcopiaoculta, asunto, cuerpo, cuerpohtml
          FROM correos_legacy.tbcorreosenviados ORDER BY idcorreo`.execute(db)
      ).rows,
  );
const vaciarCola = () =>
  conBd((db) => sql`DELETE FROM correos_legacy.tbcorreosenviados`.execute(db));
const cuenta = (email: string) =>
  conBd((db) =>
    db
      .selectFrom("usuarios")
      .select(["fallos_login", "bloqueado_hasta"])
      .where("email", "=", email)
      .executeTakeFirstOrThrow(),
  );
/** Deja la cuenta a un fallo de bloquearse. */
const aUnFallo = (email: string) =>
  conBd((db) =>
    db
      .updateTable("usuarios")
      .set({ fallos_login: 49, bloqueado_hasta: null })
      .where("email", "=", email)
      .execute(),
  );
const legacy = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<{ activado: number; fechabaja: Date | null; fechabloqueo: Date | null }>`
          SELECT activado, fechabaja, fechabloqueo FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE correousuario = ${correo}`.execute(db)
      ).rows[0],
  );

let app: FastifyInstance | undefined;
let ahora: Date;
beforeEach(async () => {
  ahora = new Date("2026-12-14T08:00:00Z");
  await limpiarSuplantaciones();
  await vaciarCola();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** La app con la hora de `ahora`, el correo dado y un registro en memoria. */
async function arrancar(correo = REALES) {
  const memoria = registroEnMemoria();
  app = await crearApp(
    () => ahora,
    undefined,
    undefined,
    undefined,
    undefined,
    memoria.logger,
    correo,
  );
  return {
    app,
    ...memoria,
    acciones: () => memoria.eventos().map((e) => e.event.action as string),
  };
}
const desde = (a: FastifyInstance, ip: string, email: string, password: string) =>
  a.inject({
    method: "POST",
    url: "/api/auth/login",
    remoteAddress: ip,
    payload: { email, password },
  });

describe("C1 y C2: el aviso al bloquearse la cuenta", () => {
  it("al bloquearse se pone un solo correo, para quienes administran y activos, y la respuesta no cambia", async () => {
    const { app: a, lineas } = await arrancar();
    await ponerPersona(LUCIA, { usuariored: "uprueba25" });
    await aUnFallo(LUCIA);
    const r = await desde(a, "10.0.0.1", LUCIA, MALA);
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual(GENERICO);
    expect(await cuenta(LUCIA)).toMatchObject({
      fallos_login: 50,
      bloqueado_hasta: new Date(ahora.getTime() + QUINCE_MINUTOS),
    });

    const filas = await cola();
    expect(filas).toHaveLength(1);
    const [fila] = filas;
    expect(fila).toMatchObject({
      aplicacion: "Lanzadera",
      originador: "uprueba25",
      destinatariosconcopia: null,
      destinatariosconcopiaoculta: "oculta@ejemplo.invalid",
      cuerpohtml: 0,
    });
    expect(new Set(fila?.destinatarios?.split(";"))).toEqual(new Set([MARTA, IVAN]));
    // La persona, el momento y hasta cuándo, en castellano formal y con la hora de Madrid (CET en diciembre).
    expect(fila?.asunto).toBe("Cuenta bloqueada en la Lanzadera: Persona Prueba25");
    expect(fila?.cuerpo).toContain("Estimado equipo de administración:");
    expect(fila?.cuerpo).toContain(`Persona Prueba25 (${LUCIA})`);
    expect(fila?.cuerpo).toContain("14/12/2026 a las 09:00 (hora de Madrid)");
    expect(fila?.cuerpo).toContain("14/12/2026 a las 09:15 (hora de Madrid)");
    // Ni la contraseña probada, ni la dirección, ni nada de la cuenta que no sea quién es.
    const secretos = [MALA, "10.0.0.1", contrasenaDe(LUCIA), "argon2", "password"];
    for (const secreto of secretos) {
      expect(fila?.cuerpo, secreto).not.toContain(secreto);
      expect(fila?.asunto, secreto).not.toContain(secreto);
    }
    const registro = lineas.join("");
    for (const secreto of [MARTA, IVAN, LUCIA, "Persona Prueba25", MALA, "Estimado equipo"]) {
      expect(registro, secreto).not.toContain(secreto);
    }
  });

  it("con la hora de verano, la de Madrid va con su desfase", async () => {
    ahora = new Date("2026-07-15T08:00:00Z");
    const { app: a } = await arrancar();
    await aUnFallo(LUCIA);
    await desde(a, "10.0.0.1", LUCIA, MALA);
    const [fila] = await cola();
    expect(fila?.cuerpo).toContain("15/07/2026 a las 10:00 (hora de Madrid)");
    expect(fila?.cuerpo).toContain("15/07/2026 a las 10:15 (hora de Madrid)");
  });

  it("no avisa a quien está desactivado, bloqueado o de baja en el legacy ni a quien no administra", async () => {
    const { app: a } = await arrancar();
    await ponerPersona(IVAN, { activado: 0 });
    await aUnFallo(LUCIA);
    await desde(a, "10.0.0.1", LUCIA, MALA);
    expect((await cola()).map((f) => f.destinatarios)).toEqual([MARTA]);
    await vaciarCola();
    await ponerPersona(IVAN, { activado: -1, fechabloqueo: new Date("2026-12-01T00:00:00Z") });
    await aUnFallo(LUCIA);
    await desde(a, "10.0.0.1", LUCIA, MALA);
    expect((await cola()).map((f) => f.destinatarios)).toEqual([MARTA]);
  });

  it("fallos concurrentes que cruzan el tope ponen un solo correo, decidido por la base", async () => {
    const { app: a } = await arrancar();
    await aUnFallo(LUCIA);
    const rs = await Promise.all(
      Array.from({ length: 8 }, (_, i) => desde(a, `10.0.1.${i}`, LUCIA, MALA)),
    );
    for (const r of rs) {
      expect(r.statusCode).toBe(401);
      expect(r.json()).toEqual(GENERICO);
    }
    expect(await cola()).toHaveLength(1);
    expect(await cuenta(LUCIA)).toMatchObject({ fallos_login: 50 });
  });

  it("estando bloqueada, más intentos (con la contraseña buena o mala) no ponen más correos", async () => {
    const { app: a } = await arrancar();
    await aUnFallo(LUCIA);
    await desde(a, "10.0.0.1", LUCIA, MALA);
    for (const clave of [MALA, contrasenaDe(LUCIA), MALA]) {
      expect((await desde(a, "10.0.2.1", LUCIA, clave)).statusCode).toBe(401);
    }
    expect(await cola()).toHaveLength(1);
    expect((await cuenta(LUCIA)).fallos_login).toBe(50);
  });

  it("cada bloqueo pone su correo: uno por bloqueo, no uno por cuenta", async () => {
    const { app: a } = await arrancar();
    await aUnFallo(LUCIA);
    await desde(a, "10.0.0.1", LUCIA, MALA);
    ahora = new Date(ahora.getTime() + QUINCE_MINUTOS + 1000);
    // Con el bloqueo vencido, la cuenta de fallos empieza de cero y un fallo no vuelve a avisar.
    await desde(a, "10.0.0.1", LUCIA, MALA);
    expect(await cola()).toHaveLength(1);
    expect((await cuenta(LUCIA)).fallos_login).toBe(1);
    await aUnFallo(LUCIA);
    await desde(a, "10.0.0.2", LUCIA, MALA);
    expect(await cola()).toHaveLength(2);
  });

  it("el límite por dirección no pone ningún correo, ni con ráfagas concurrentes", async () => {
    const { app: a, acciones } = await arrancar();
    for (let i = 0; i < 5; i++) await desde(a, "10.0.3.1", LUCIA, MALA);
    await Promise.all(Array.from({ length: 12 }, () => desde(a, "10.0.3.2", LUCIA, MALA)));
    expect((await desde(a, "10.0.3.1", LUCIA, contrasenaDe(LUCIA))).statusCode).toBe(401);
    expect(await cuenta(LUCIA)).toMatchObject({ fallos_login: 10, bloqueado_hasta: null });
    expect(await cola()).toEqual([]);
    expect(acciones().filter((x) => x.startsWith("correo."))).toEqual([]);
  });

  it("un correo desconocido nunca pone ninguno", async () => {
    const { app: a } = await arrancar();
    for (let i = 0; i < 3; i++) await desde(a, `10.0.4.${i}`, DESCONOCIDA, MALA);
    expect(await cola()).toEqual([]);
  });

  it("al cambiar la contraseña, 50 fallos con la actual equivocada también bloquean y avisan una vez", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, LUCIA);
    await aUnFallo(LUCIA);
    const cambiar = (actual: string) =>
      a.inject({
        method: "POST",
        url: "/api/contrasena",
        headers: { cookie },
        payload: { actual, nueva: `nueva-${MALA}-distinta` },
      });
    expect((await cambiar(MALA)).statusCode).toBe(400);
    expect((await cambiar(MALA)).statusCode).toBe(429);
    const filas = await cola();
    expect(filas).toHaveLength(1);
    expect(filas[0]?.cuerpo).toContain(`Persona Prueba25 (${LUCIA})`);
    expect((await cuenta(LUCIA)).fallos_login).toBe(50);
  });
});

describe("C3: en pruebas no hay destinatario seguro", () => {
  it("no encola nada, lo dice una vez en el registro por el nombre del suceso, y la cuenta se bloquea igual", async () => {
    const { app: a, acciones, lineas } = await arrancar(PRUEBAS);
    await aUnFallo(LUCIA);
    const r = await desde(a, "10.0.0.1", LUCIA, MALA);
    expect(r.statusCode).toBe(401);
    expect(r.json()).toEqual(GENERICO);
    expect(await cola()).toEqual([]);
    expect(acciones().filter((x) => x === "correo.no_encolado_pruebas")).toHaveLength(1);
    expect(await cuenta(LUCIA)).toMatchObject({
      fallos_login: 50,
      bloqueado_hasta: new Date(ahora.getTime() + QUINCE_MINUTOS),
    });
    for (const secreto of [MARTA, LUCIA, MALA])
      expect(lineas.join(""), secreto).not.toContain(secreto);
  });

  it("sin configurar nada, en pruebas", async () => {
    const memoria = registroEnMemoria();
    app = await crearApp(() => ahora, undefined, undefined, undefined, undefined, memoria.logger);
    await aUnFallo(LUCIA);
    await desde(app, "10.0.0.1", LUCIA, MALA);
    expect(await cola()).toEqual([]);
    expect(memoria.eventos().map((e) => e.event.action)).toContain("correo.no_encolado_pruebas");
  });
});

describe("C4: un fallo al encolar no cambia nada de lo que ve la persona ni el bloqueo", () => {
  const COLA = "correos_legacy.tbcorreosenviados";
  /** Estropea la cola a mano, como la dejaría una base sin ella, y la devuelve a su sitio. */
  async function sinCola<T>(hacer: () => Promise<T>): Promise<T> {
    await conBd((db) => sql.raw(`ALTER TABLE ${COLA} RENAME TO tbcorreos_apartada`).execute(db));
    try {
      return await hacer();
    } finally {
      await conBd((db) =>
        sql
          .raw(`ALTER TABLE correos_legacy.tbcorreos_apartada RENAME TO tbcorreosenviados`)
          .execute(db),
      );
    }
  }

  it("si no se puede encolar, la respuesta es la de siempre y la cuenta queda bloqueada", async () => {
    const { app: a, acciones, lineas } = await arrancar();
    await aUnFallo(LUCIA);
    const desconocida = await desde(a, "10.0.0.9", DESCONOCIDA, MALA);
    const r = await sinCola(() => desde(a, "10.0.0.1", LUCIA, MALA));
    expect(r.statusCode).toBe(desconocida.statusCode);
    expect(r.body).toBe(desconocida.body);
    expect(r.headers["retry-after"]).toBeUndefined();
    expect(r.cookies).toHaveLength(0);
    expect(await cuenta(LUCIA)).toMatchObject({
      fallos_login: 50,
      bloqueado_hasta: new Date(ahora.getTime() + QUINCE_MINUTOS),
    });
    expect(acciones()).toContain("correo.bloqueo_no_encolado");
    // Estando bloqueada, la contraseña buena tampoco entra.
    expect((await desde(a, "10.0.0.1", LUCIA, contrasenaDe(LUCIA))).statusCode).toBe(401);
    expect(await cola()).toEqual([]);
    const registro = lineas.join("");
    for (const secreto of [MARTA, IVAN, LUCIA, MALA, "Persona Prueba25"]) {
      expect(registro, secreto).not.toContain(secreto);
    }
  });

  it("sin nadie a quien avisar, no encola, lo dice y la cuenta queda bloqueada", async () => {
    const { app: a, acciones } = await arrancar();
    await ponerPersona(MARTA, { activado: 0 });
    await ponerPersona(IVAN, { activado: 0 });
    await aUnFallo(LUCIA);
    expect((await desde(a, "10.0.0.1", LUCIA, MALA)).statusCode).toBe(401);
    expect(await cola()).toEqual([]);
    expect(acciones()).toContain("correo.sin_destinatario");
    expect((await cuenta(LUCIA)).bloqueado_hasta).not.toBeNull();
  });

  it("al cambiar la contraseña, tampoco: sigue la respuesta y el bloqueo", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, LUCIA);
    await aUnFallo(LUCIA);
    const r = await sinCola(() =>
      a.inject({
        method: "POST",
        url: "/api/contrasena",
        headers: { cookie },
        payload: { actual: MALA, nueva: `nueva-${MALA}-distinta` },
      }),
    );
    expect(r.statusCode).toBe(400);
    expect((await cuenta(LUCIA)).fallos_login).toBe(50);
    expect((await cuenta(LUCIA)).bloqueado_hasta).not.toBeNull();
  });
});

describe("C5: el final de los 15 minutos", () => {
  /** Bloquea la cuenta y deja pasar el bloqueo. */
  async function bloquearYEsperar(a: FastifyInstance) {
    await aUnFallo(LUCIA);
    expect((await desde(a, "10.0.0.1", LUCIA, MALA)).statusCode).toBe(401);
    expect((await desde(a, "10.0.0.2", LUCIA, contrasenaDe(LUCIA))).statusCode).toBe(401);
    ahora = new Date(ahora.getTime() + QUINCE_MINUTOS + 1000);
  }

  it("pasado bloqueado_hasta, entra con su contraseña, y la cuenta queda limpia", async () => {
    const { app: a } = await arrancar();
    const antes = await legacy(LUCIA);
    await bloquearYEsperar(a);
    expect((await login(a, LUCIA)).statusCode).toBe(204);
    expect(await cuenta(LUCIA)).toMatchObject({ fallos_login: 0, bloqueado_hasta: null });
    // Nada de este camino escribe en el legacy.
    expect(await legacy(LUCIA)).toEqual(antes);
    expect(antes?.fechabloqueo).toBeNull();
  });

  it("justo antes de que pase, no entra", async () => {
    const { app: a } = await arrancar();
    await aUnFallo(LUCIA);
    await desde(a, "10.0.0.1", LUCIA, MALA);
    ahora = new Date(ahora.getTime() + QUINCE_MINUTOS - 1000);
    expect((await desde(a, "10.0.0.2", LUCIA, contrasenaDe(LUCIA))).statusCode).toBe(401);
  });

  it.each([
    ["desactivada (activado = 0)", { activado: 0 }],
    ["con fecha de bloqueo", { fechabloqueo: new Date("2026-12-10T00:00:00Z") }],
    ["con fecha de baja", { fechabaja: new Date("2026-12-10T00:00:00Z") }],
  ])(
    "quien está %s en el legacy no entra pasados los 15 minutos, y no se le escribe nada",
    async (_c, cambio) => {
      const { app: a } = await arrancar();
      await aUnFallo(LUCIA);
      await desde(a, "10.0.0.1", LUCIA, MALA);
      await ponerPersona(LUCIA, cambio);
      const antes = await legacy(LUCIA);
      ahora = new Date(ahora.getTime() + QUINCE_MINUTOS + 1000);
      const desconocida = await login(a, DESCONOCIDA, MALA);
      const r = await login(a, LUCIA);
      expect(r.statusCode).toBe(401);
      expect(r.body).toBe(desconocida.body);
      expect(r.cookies).toHaveLength(0);
      expect(await legacy(LUCIA)).toEqual(antes);
      const sesiones = await conBd((db) => db.selectFrom("sesiones").select("id").execute());
      expect(sesiones).toEqual([]);
      // El bloqueo de la web sigue sin ser lo que decide: aquí manda el legacy.
      expect((await cuenta(LUCIA)).fallos_login).toBe(50);
    },
  );

  it("el bloqueo, su aviso y su final no escriben fechabloqueo ni nada del legacy", async () => {
    const { app: a } = await arrancar();
    const filas = async () =>
      conBd(
        async (db) =>
          (
            await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`.execute(
              db,
            )
          ).rows,
      );
    const antes = await filas();
    await bloquearYEsperar(a);
    await login(a, LUCIA);
    expect(await filas()).toEqual(antes);
  });
});
