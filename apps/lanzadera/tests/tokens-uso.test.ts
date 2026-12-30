import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearVerificadorPase } from "@dys/identidad";
import { isSensitiveKey, REDACTED, redactValue, sanitizeString } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  APLICACIONES_CON_TOKEN,
  validarAplicacionesConToken,
} from "../src/server/aplicaciones-con-token.js";
import { loadConfig, loadDatabaseUrl } from "../src/server/config.js";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import { RENOVACION_MS } from "../src/server/sesiones.js";
import { retirarTokensDe } from "../src/server/tokens.js";
import {
  CABECERA_ATENDIDO,
  CABECERA_ERROR,
  CABECERA_ESPERA,
  ERRORES_TOKEN,
  MAX_DESCONOCIDOS,
} from "../src/server/uso-tokens.js";
import {
  conBd,
  injectSinOrigen,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  quitarPermisos,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";
import {
  type Cabeceras,
  CONTRASENA,
  crearAppConTokens,
  idLegacyDe,
  todoElEsquema,
} from "./tokens-ayudas.js";

/** La aplicación que, en estas pruebas, ha declarado que admite tokens. Es la misma línea que la del código: una prueba lo comprueba. */
const TABLERO = {
  clave: "tablero",
  aud: "servicios-comunes",
  nombre: "Desarrollo",
  base: "/desarrollo/",
};
const EXPEDIENTES = {
  clave: "expedientes",
  aud: "expedientes",
  nombre: "Expedientes",
  base: "/expedientes/",
};
const PERSONAS = { clave: "personas", aud: null, nombre: "Personas", base: "/" };
const PERMISOS = { clave: "permisos", aud: null, nombre: "Permisos", base: "/" };
const TAREAS_LEER = "tablero.tareas:leer";
const VINCULOS_CAMBIAR = "tablero.vinculos:cambiar";
const INFORMES_LEER = "tablero.informes:leer";

let carpeta: string;
let claves: ClavesPase;
let app: FastifyInstance;
let ahora: Date;
let lucia: Cabeceras;
let marta: Cabeceras;

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "tokens-uso-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));

/** Lucía, Marta y Jorge están en la lista de personas con tokens. */
async function abrir(opciones = {}, vaciar = true, correos: string[] = [LUCIA, MARTA, JORGE]) {
  app = await crearAppConTokens(
    correos,
    { ahora: () => ahora, clavesPase: claves, aplicacionesConToken: [TABLERO], ...opciones },
    vaciar,
  );
  [lucia, marta] = [await sesionDe(app, LUCIA), await sesionDe(app, MARTA)];
}

beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await limpiarSuplantaciones();
  await abrir();
});
afterEach(() => app.close());

const crear = async (
  headers: Cabeceras,
  correo: string,
  ambitos = [TAREAS_LEER],
  nombre = "Asistente de prueba",
) => {
  const res = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers,
    payload: { nombre, dias: 90, ambitos, contrasena: CONTRASENA(correo) },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: number; valor: string; ambitos: string[]; caducaEn: string };
};
const deLucia = (ambitos?: string[], nombre?: string) => crear(lucia, LUCIA, ambitos, nombre);

const conToken = (valor: string, extra: Cabeceras = {}): Cabeceras => ({
  authorization: `Bearer ${valor}`,
  ...extra,
});
const yo = (valor: string, extra: Cabeceras = {}) =>
  app.inject({ url: "/api/token/yo", headers: conToken(valor, extra) });
/** Lo que hace la puerta por una petición con token a una aplicación. */
const pase = (valor: string, aud = "servicios-comunes", extra: Cabeceras = {}) =>
  app.inject({
    url: "/api/interno/pase",
    headers: conToken(valor, { "x-puerta-aplicacion": aud, "x-puerta-metodo": "GET", ...extra }),
  });
/** Un valor con la forma de un token que no existe. */
const inventado = (n = 0) => `dys_${String(n).padStart(43, "x")}`;

const filas = () =>
  conBd((db) => db.selectFrom("tokens_personales").selectAll().orderBy("id").execute());
const auditoriaRetiradas = () =>
  conBd((db) =>
    db
      .selectFrom("auditoria_administracion")
      .selectAll()
      .where("accion", "=", "token_retirado")
      .orderBy("id")
      .execute(),
  );
const entradas = () => conBd((db) => db.selectFrom("entradas_aplicacion").selectAll().execute());

/** Lo que entiende una aplicación que ha optado por los tokens (o no), con el verificador de verdad. */
const verificar = async (pase: unknown, admiteTokens: boolean, aud = "servicios-comunes") => {
  const jwks = JSON.parse(readFileSync(join(carpeta, "jwks.json"), "utf8"));
  return crearVerificadorPase({ jwks, aud, ahora: () => ahora, admiteTokens }).verificar(
    String(pase),
  );
};

describe("TOKENS_VERSION_MINIMA", () => {
  const configurar = (valor?: string) =>
    loadConfig({
      DATABASE_URL: loadDatabaseUrl(),
      SESSION_SECRET: "NO-USAR-e3327-xxxxxxxxxxxxxxxxxxxxxxxxxx",
      ...(valor === undefined ? {} : { TOKENS_VERSION_MINIMA: valor }),
    }).tokensVersionMinima;

  it("es una versión como 1.2.3; ausente o vacía, 0.0.0", () => {
    expect(configurar(" 1.4.12 ")).toBe("1.4.12");
    expect(configurar("")).toBe("0.0.0");
    expect(configurar()).toBe("0.0.0");
  });

  it.each(["7.8", "v7.8.9", "7.8.9-beta", "a.b.c", "7.8.9.1", "99999.0.0"])(
    "un valor no válido (%s) impide arrancar y el error no lo repite",
    (valor) => {
      expect(() => configurar(valor)).toThrow(/TOKENS_VERSION_MINIMA/);
      try {
        configurar(valor);
      } catch (error) {
        expect(String(error)).not.toContain(valor);
      }
    },
  );
});

describe("la lista de aplicaciones que admiten tokens", () => {
  it("la del código incluye tablero, Expedientes, Personas y Permisos, y es una lista válida", () => {
    expect(APLICACIONES_CON_TOKEN).toEqual([TABLERO, EXPEDIENTES, PERSONAS, PERMISOS]);
    expect(validarAplicacionesConToken(APLICACIONES_CON_TOKEN)).toBe(APLICACIONES_CON_TOKEN);
  });

  it("una lista mal escrita impide arrancar", async () => {
    const mala: Record<string, Partial<typeof TABLERO>> = {
      "una clave que no está en el catálogo": { clave: "nada" },
      "una clave no disponible todavía": { clave: "nc", aud: "nc" },
      "un pase de una aplicación desconocida": { aud: "inventada" },
      "una base que no es un camino": { base: "https://ejemplo.invalid/desarrollo/" },
      "una base sin barra final": { base: "/desarrollo" },
      "sin nombre": { nombre: " " },
    };
    for (const [caso, cambio] of Object.entries(mala)) {
      await expect(
        abrir({ aplicacionesConToken: [{ ...TABLERO, ...cambio }] }),
        caso,
      ).rejects.toThrow(/Aplicación con token/);
    }
    await expect(
      abrir({ aplicacionesConToken: [{ ...PERSONAS, base: "/personas/" }] }),
      "una aplicación nativa con base distinta de /",
    ).rejects.toThrow(/Aplicación con token/);
    await expect(abrir({ aplicacionesConToken: [TABLERO, TABLERO] })).rejects.toThrow(/repetida/);
    await expect(abrir({ aplicacionesConToken: [PERSONAS, PERSONAS] })).rejects.toThrow(/repetida/);
  });
});

describe("GET /api/token/yo", () => {
  it("dice quién es, qué token y qué hay, con el contrato cerrado", async () => {
    const { valor, caducaEn } = await deLucia([TAREAS_LEER, VINCULOS_CAMBIAR]);
    const res = await yo(valor);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json()).toEqual({
      version: 1,
      persona: { nombre: expect.any(String) },
      token: {
        nombre: "Asistente de prueba",
        caduca: caducaEn,
        ambitos: [TAREAS_LEER, VINCULOS_CAMBIAR],
      },
      aplicaciones: [{ clave: "tablero", nombre: "Desarrollo", base: "/desarrollo/" }],
      versionMinima: "0.0.0",
    });
    expect(res.json().persona.nombre).not.toBe("");
    expect(res.body).not.toContain(valor);
  });

  it("la versión mínima es la que dice la configuración", async () => {
    const { valor } = await deLucia();
    await app.close();
    await abrir({ tokensVersionMinima: "1.4.2" }, false);
    expect((await yo(valor)).json().versionMinima).toBe("1.4.2");
  });

  it("sin aplicaciones declaradas, que es como está el código hoy, no sale ninguna", async () => {
    const { valor } = await deLucia();
    await app.close();
    await abrir({ aplicacionesConToken: [] }, false);
    expect((await yo(valor)).json()).toMatchObject({
      token: { ambitos: [TAREAS_LEER] },
      aplicaciones: [],
    });
  });

  it("TOKENS_AMBITOS_APAGADOS se mira al usarlo: los ámbitos de un token ya creado salen sin los apagados", async () => {
    const { valor } = await deLucia([TAREAS_LEER, INFORMES_LEER]);
    await app.close();
    await abrir({ tokensAmbitosApagados: ["tablero.tareas"] }, false);
    const cuerpo = (await yo(valor)).json();
    expect(cuerpo.token.ambitos).toEqual([INFORMES_LEER]);
    expect(cuerpo.aplicaciones).toHaveLength(1);

    await app.close();
    await abrir({ tokensAmbitosApagados: ["tablero.tareas", "tablero.informes"] }, false);
    expect((await yo(valor)).json()).toMatchObject({ token: { ambitos: [] }, aplicaciones: [] });
  });

  it("ni los que la persona ya no puede usar: sin permiso en la aplicación, nada", async () => {
    const { valor } = await deLucia();
    await quitarPermisos(LUCIA);
    expect((await yo(valor)).json()).toMatchObject({ token: { ambitos: [] }, aplicaciones: [] });
  });

  it("con una sesión de la web y sin token, 401", async () => {
    const res = await app.inject({ url: "/api/token/yo", headers: lucia });
    expect(res.statusCode).toBe(401);
    expect(res.json().codigo).toBe("token_necesario");
    expect((await app.inject({ url: "/api/token/yo" })).statusCode).toBe(401);
  });

  it("no alarga nada: ni la caducidad del token ni la sesión de nadie", async () => {
    const { valor, id } = await deLucia();
    const antes = {
      token: (await filas())[0]?.caduca_en,
      sesiones: await conBd((db) => db.selectFrom("sesiones").selectAll().execute()),
    };
    ahora = new Date(ahora.getTime() + 10 * 60_000);
    expect((await yo(valor)).statusCode).toBe(200);
    expect((await filas()).find((f) => f.id === id)?.caduca_en).toEqual(antes.token);
    expect(await conBd((db) => db.selectFrom("sesiones").selectAll().execute())).toEqual(
      antes.sesiones,
    );
  });
});

describe("U2: se comprueba en cada petición", () => {
  /** El mismo rechazo, por la pregunta de la puerta (siempre 401, con el código en una cabecera) y por `yo`. */
  async function rechazado(valor: string, estado: number, codigo: string) {
    const directo = await yo(valor);
    expect(directo.statusCode, directo.body).toBe(estado);
    expect(directo.json()).toEqual({ codigo, error: expect.any(String) });
    expect(directo.headers["cache-control"]).toBe("no-store");
    const delaPuerta = await pase(valor);
    expect(delaPuerta.statusCode, delaPuerta.body).toBe(401);
    expect(delaPuerta.headers["x-puerta-token-codigo"]).toBe(codigo);
    expect(delaPuerta.headers["x-lanzadera-pase"]).toBeUndefined();
    expect(delaPuerta.headers["x-puerta-token"]).toBeUndefined();
    expect(delaPuerta.headers["set-cookie"]).toBeUndefined();
    expect(await entradas()).toEqual([]);
  }

  it("un valor que no existe: 401 token_desconocido", async () => {
    await rechazado(inventado(), 401, "token_desconocido");
  });

  it("caducado: 401 token_caducado", async () => {
    const { valor } = await deLucia();
    ahora = new Date(ahora.getTime() + 91 * 86_400_000);
    await rechazado(valor, 401, "token_caducado");
  });

  it("retirado: 401 token_retirado, desde la petición siguiente", async () => {
    const { valor, id } = await deLucia();
    expect((await yo(valor)).statusCode).toBe(200);
    const retirar = await app.inject({
      method: "POST",
      url: `/api/tokens/${id}/retirar`,
      headers: lucia,
    });
    expect(retirar.statusCode).toBe(204);
    await rechazado(valor, 401, "token_retirado");
  });

  it.each([
    ["desactivada", { activado: 0 }],
    ["bloqueada", { fechabloqueo: new Date("2030-02-01T00:00:00Z") }],
    ["dada de baja", { fechabaja: new Date("2030-02-01T00:00:00Z") }],
  ])(
    "la persona %s solo en los datos replicados de Access, sin pasar por la web: se retiran la primera vez que se usa, y una sola vez",
    async (_caso, cambio) => {
      const [a, b] = [await deLucia(), await deLucia([INFORMES_LEER])];
      const otra = await crear(marta, MARTA);
      await ponerPersona(LUCIA, cambio);
      await rechazado(a.valor, 401, "token_retirado");

      const dadas = await filas();
      for (const t of [a, b]) {
        expect(dadas.find((f) => f.id === t.id)).toMatchObject({
          retirado_en: ahora,
          retirado_por: null,
        });
      }
      // Los de otra persona no se tocan.
      expect(dadas.find((f) => f.id === otra.id)?.retirado_en).toBeNull();
      const luciaId = dadas[0]?.usuario_id;
      const anotadas = await auditoriaRetiradas();
      expect(
        anotadas.map((f) => [f.actor_id, f.sujeto_id, f.detalle.tokenId, f.detalle.motivo]),
      ).toEqual([
        [null, luciaId, a.id, "desactivacion"],
        [null, luciaId, b.id, "desactivacion"],
      ]);
      // Usar el otro no vuelve a anotar nada, y reactivarla no los devuelve.
      await rechazado(b.valor, 401, "token_retirado");
      await ponerPersona(LUCIA, { activado: -1, fechabloqueo: null, fechabaja: null });
      await rechazado(a.valor, 401, "token_retirado");
      expect(await auditoriaRetiradas()).toEqual(anotadas);
      expect(JSON.stringify(anotadas)).not.toContain(a.valor);
    },
  );

  it("varias peticiones a la vez con la persona desactivada: todas rechazadas y cada token se anota una vez", async () => {
    const [a, b] = [await deLucia(), await deLucia()];
    await ponerPersona(LUCIA, { activado: 0 });
    const respuestas = await Promise.all([a, b, a, b, a, b].map((t) => yo(t.valor)));
    for (const r of respuestas) {
      expect(r.statusCode, r.body).toBe(401);
      expect(r.json().codigo).toBe("token_retirado");
    }
    expect((await auditoriaRetiradas()).map((f) => f.detalle.tokenId).sort()).toEqual(
      [a.id, b.id].sort(),
    );
  });

  it("la primera vez bloquea primero la fila de la persona, como quien cambia su contraseña: ninguna espera a la otra", async () => {
    const [a, b] = [await deLucia(), await deLucia()];
    await ponerPersona(LUCIA, { activado: 0 });
    const luciaId = (await filas())[0]?.usuario_id as number;
    let usando: ReturnType<typeof yo> | undefined;
    await conBd((db) =>
      db.transaction().execute(async (trx) => {
        // Lo que hace quien cambia su contraseña: su fila y, después, sus tokens.
        await trx
          .selectFrom("usuarios")
          .select("id")
          .where("id", "=", luciaId)
          .forUpdate()
          .execute();
        usando = yo(a.valor);
        await expect
          .poll(
            async () => {
              await sql`SELECT pg_stat_clear_snapshot()`.execute(trx);
              const { rows } = await sql`SELECT 1 FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND query ILIKE '%usuarios%for update%'`.execute(trx);
              return rows.length;
            },
            { timeout: 4000, interval: 50 },
          )
          .toBe(1);
        await retirarTokensDe(trx, luciaId, { ahora, actorId: luciaId, motivo: "contrasena" });
      }),
    );
    expect((await usando)?.json().codigo).toBe("token_retirado");
    expect((await yo(b.valor)).json().codigo).toBe("token_retirado");
    // Los retiró quien cambió la contraseña; el uso, que llegó después, no anota nada más.
    expect((await auditoriaRetiradas()).map((f) => f.detalle.motivo)).toEqual([
      "contrasena",
      "contrasena",
    ]);
  });

  describe("con la fila de Access ausente o repetida no se sabe nada: no se retira nada, y vale cuando esté bien", () => {
    const columnas = (db: Parameters<Parameters<typeof conBd>[0]>[0]) =>
      sql<{
        fila: unknown;
      }>`SELECT to_jsonb(t) AS fila FROM lanzadera_legacy.tbusuariosaplicaciones t
        WHERE correousuario = ${LUCIA}`.execute(db);

    /** El estado de los tokens y de la auditoría no se ha movido. */
    async function intacto(ids: number[]) {
      const dadas = await filas();
      for (const id of ids) {
        expect(dadas.find((f) => f.id === id)).toMatchObject({
          retirado_en: null,
          retirado_por: null,
        });
      }
      expect(await auditoriaRetiradas()).toEqual([]);
    }

    it("sin ninguna fila: 403 token_persona_no_admitida; al volver la fila, el token sigue valiendo", async () => {
      const [a, b] = [await deLucia(), await deLucia([INFORMES_LEER])];
      const fila = await conBd(async (db) => (await columnas(db)).rows[0]?.fila);
      expect(fila).toBeTruthy();
      await conBd((db) =>
        sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${LUCIA}`.execute(
          db,
        ),
      );
      try {
        await rechazado(a.valor, 403, "token_persona_no_admitida");
        await rechazado(b.valor, 403, "token_persona_no_admitida");
        await intacto([a.id, b.id]);
      } finally {
        await conBd((db) =>
          sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones OVERRIDING SYSTEM VALUE
            SELECT * FROM jsonb_populate_record(NULL::lanzadera_legacy.tbusuariosaplicaciones, ${JSON.stringify(fila)}::jsonb)`.execute(
            db,
          ),
        );
      }
      expect((await yo(a.valor)).statusCode).toBe(200);
      // Los permisos de la persona se fueron con su fila (en cascada): el token vive, pero ya no tiene nada que hacer.
      expect((await yo(b.valor)).json().token.ambitos).toEqual([]);
      await intacto([a.id, b.id]);
    });

    it.each([
      ["las dos activas", -1],
      ["la repetida inactiva", 0],
    ])(
      "con la fila repetida (%s): 403 token_persona_no_admitida; al quitar la repetida, vale otra vez",
      async (_caso, activado) => {
        const [a, b] = [await deLucia(), await deLucia([INFORMES_LEER])];
        await conBd((db) =>
          sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, activado, esadministrador)
          VALUES (${LUCIA.toUpperCase()}, ${activado}, 'No')`.execute(db),
        );
        try {
          await rechazado(a.valor, 403, "token_persona_no_admitida");
          await rechazado(b.valor, 403, "token_persona_no_admitida");
          await intacto([a.id, b.id]);
          // Aunque la propia fila de Lucía esté desactivada: con dos filas no se sabe cuál vale.
          await ponerPersona(LUCIA, { activado: 0 });
          await rechazado(a.valor, 403, "token_persona_no_admitida");
          await intacto([a.id, b.id]);
        } finally {
          await conBd((db) =>
            sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
            WHERE correousuario = ${LUCIA.toUpperCase()}`.execute(db),
          );
          await ponerPersona(LUCIA, { activado: -1 });
        }
        expect((await yo(a.valor)).statusCode).toBe(200);
        expect((await yo(b.valor)).statusCode).toBe(200);
      },
    );

    it("con una sola fila inactiva sí se retira, como siempre", async () => {
      const a = await deLucia();
      await ponerPersona(LUCIA, { activado: 0 });
      await rechazado(a.valor, 401, "token_retirado");
      expect((await filas()).find((f) => f.id === a.id)?.retirado_en).toEqual(ahora);
    });
  });

  it("TOKENS_PERSONAS se mira al usarlo: fuera de la lista, 403 token_persona_no_admitida, sin retirar; al volver, vale otra vez", async () => {
    const { valor } = await deLucia();
    await app.close();
    await abrir({}, false, [MARTA]);
    await rechazado(valor, 403, "token_persona_no_admitida");
    expect((await filas())[0]?.retirado_en).toBeNull();
    expect(await auditoriaRetiradas()).toEqual([]);

    await app.close();
    await abrir({}, false, [LUCIA, MARTA]);
    expect((await yo(valor)).statusCode).toBe(200);
  });

  it("sin TOKENS_PERSONAS: yo no existe, y un token da el mismo error exista o no", async () => {
    const { valor } = await deLucia();
    await app.close();
    await abrir({}, false, []);
    expect((await yo(valor)).statusCode).toBe(404);
    const [bueno, malo] = [await pase(valor), await pase(inventado())];
    for (const r of [bueno, malo]) {
      expect(r.statusCode).toBe(401);
      expect(r.headers["x-puerta-token-codigo"]).toBe("token_desconocido");
      expect(r.headers["x-lanzadera-pase"]).toBeUndefined();
    }
    const sinFecha = (h: typeof bueno.headers) => ({ ...h, date: "", "x-correlation-id": "" });
    expect(sinFecha(bueno.headers)).toEqual(sinFecha(malo.headers));
    expect(bueno.body).toBe(malo.body);
    expect((await filas())[0]?.ultimo_uso).toBeNull();
  });

  it("un valor que no existe cuenta para el límite de la dirección; uno que existe, no", async () => {
    const { valor, id } = await deLucia();
    await app.close();
    await abrir({ trustProxy: true }, false);
    const desde = (ip: string, v: string) => yo(v, { "x-forwarded-for": ip });
    for (let i = 0; i < MAX_DESCONOCIDOS; i++) {
      expect((await desde("192.0.2.1", inventado(i))).statusCode).toBe(401);
    }
    const bloqueado = await desde("192.0.2.1", inventado(999));
    expect(bloqueado.statusCode).toBe(429);
    expect(bloqueado.json().codigo).toBe("demasiados_intentos");
    expect(bloqueado.headers["retry-after"]).toBe("900");
    const delaPuerta = await pase(inventado(998), "servicios-comunes", {
      "x-forwarded-for": "192.0.2.1",
    });
    expect(delaPuerta.statusCode).toBe(401);
    expect(delaPuerta.headers).toMatchObject({
      "x-puerta-token-codigo": "demasiados_intentos",
      "x-puerta-token-espera": "900",
      "retry-after": "900",
    });
    // Quien trae un token bueno desde esa misma dirección no se queda fuera por los fallos de otros...
    expect((await desde("192.0.2.1", valor)).statusCode).toBe(200);
    expect(
      (await pase(valor, "servicios-comunes", { "x-forwarded-for": "192.0.2.1" })).statusCode,
    ).toBe(204);
    // ... ni se le cuenta nada, ni se bloquea otra dirección.
    expect((await desde("192.0.2.2", inventado(1))).statusCode).toBe(401);
    // Un token retirado existe: sus fallos no cuentan.
    await conBd((db) =>
      db
        .updateTable("tokens_personales")
        .set({ retirado_en: ahora })
        .where("id", "=", id)
        .execute(),
    );
    for (let i = 0; i < MAX_DESCONOCIDOS + 5; i++) {
      expect((await desde("192.0.2.3", valor)).json().codigo).toBe("token_retirado");
    }
    // Pasada la ventana, la dirección vuelve a poder intentarlo.
    ahora = new Date(ahora.getTime() + 15 * 60_000 + 1);
    expect((await desde("192.0.2.1", inventado(5))).statusCode).toBe(401);
  });
});

describe("U8: último uso", () => {
  const ultimoUso = async () => (await filas())[0]?.ultimo_uso;

  it("se guarda al usarlo, como mucho una vez cada cinco minutos, y no falla la petición ni alarga nada", async () => {
    const { valor } = await deLucia();
    expect(await ultimoUso()).toBeNull();
    const primero = new Date(ahora);
    expect((await yo(valor)).statusCode).toBe(200);
    expect(await ultimoUso()).toEqual(primero);

    ahora = new Date(primero.getTime() + RENOVACION_MS - 1);
    expect((await pase(valor)).statusCode).toBe(204);
    expect(await ultimoUso()).toEqual(primero);

    ahora = new Date(primero.getTime() + RENOVACION_MS);
    expect((await yo(valor)).statusCode).toBe(200);
    expect(await ultimoUso()).toEqual(ahora);
  });

  it("un rechazo no cuenta como uso", async () => {
    const { valor } = await deLucia([TAREAS_LEER]);
    // La aplicación no admite tokens (otra aud) y la petición se rechaza.
    expect((await pase(valor, "expedientes")).statusCode).toBe(401);
    expect(await ultimoUso()).toBeNull();
  });

  it("si no se puede guardar, la petición sigue y el error no lleva datos", async () => {
    const { valor } = await deLucia();
    const { lineas, logger } = registroEnMemoria("DEBUG");
    await app.close();
    await abrir({ logger }, false);
    await conBd((db) =>
      sql`ALTER TABLE lanzadera.tokens_personales ADD CONSTRAINT sin_uso CHECK (ultimo_uso IS NULL) NOT VALID`.execute(
        db,
      ),
    );
    try {
      const res = await yo(valor);
      expect(res.statusCode, res.body).toBe(200);
      expect(await ultimoUso()).toBeNull();
      expect(lineas.join("\n")).toContain("no se pudo anotar el último uso");
      expect(lineas.join("\n")).not.toContain(valor);
    } finally {
      await conBd((db) =>
        sql`ALTER TABLE lanzadera.tokens_personales DROP CONSTRAINT sin_uso`.execute(db),
      );
    }
  });

  it("avisa en la campana al usarlo desde una dirección distinta, sin duplicar en paralelo ni exponer el valor", async () => {
    const { valor } = await deLucia();
    const avisos = () =>
      conBd((db) => db.selectFrom("avisos_usuario").selectAll().orderBy("id").execute());
    const pedirDesde = (ip: string) =>
      app.inject({
        method: "GET",
        url: "/api/token/yo",
        remoteAddress: ip,
        headers: { authorization: `Bearer ${valor}` },
      });

    // Primer uso: anota la dirección, pero no avisa.
    expect((await pedirDesde("198.51.100.10")).statusCode).toBe(200);
    expect((await filas())[0]?.ultimo_uso_ip).toBe("198.51.100.10");
    expect(await avisos()).toEqual([]);

    // Repetir desde la misma dirección no avisa.
    ahora = new Date(ahora.getTime() + 10_000);
    expect((await pedirDesde("198.51.100.10")).statusCode).toBe(200);
    expect(await avisos()).toEqual([]);

    // Un rechazo desde otra dirección no cambia la dirección ni avisa.
    const rechazo = await app.inject({
      method: "GET",
      url: "/api/interno/pase",
      remoteAddress: "203.0.113.77",
      headers: { authorization: `Bearer ${valor}`, "x-puerta-aplicacion": "expedientes" },
    });
    expect(rechazo.statusCode).toBe(401);
    expect((await filas())[0]?.ultimo_uso_ip).toBe("198.51.100.10");
    expect(await avisos()).toEqual([]);

    // Dos peticiones simultáneas desde una dirección nueva (incluso dentro de los 5 min): un solo aviso.
    ahora = new Date(ahora.getTime() + 5_000);
    const [r1, r2] = await Promise.all([pedirDesde("203.0.113.20"), pedirDesde("203.0.113.20")]);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect((await filas())[0]?.ultimo_uso_ip).toBe("203.0.113.20");
    expect((await filas())[0]?.ultimo_uso).toEqual(ahora);
    const generados = await avisos();
    expect(generados).toHaveLength(1);
    expect(generados[0]?.leido).toBe(false);
    expect(generados[0]?.texto).toContain("Asistente");
    expect(generados[0]?.texto).toContain("dirección distinta");
    expect(generados[0]?.texto).not.toContain(valor);
    expect(generados[0]?.texto).not.toContain("203.0.113.20");
  });
});

describe("U5: el pase de un token", () => {
  it("es v2, con la marca y los ámbitos de esa aplicación, y solo lo entiende quien opta", async () => {
    const { valor, id } = await deLucia([TAREAS_LEER, VINCULOS_CAMBIAR]);
    const res = await pase(valor);
    expect(res.statusCode, res.body).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-puerta-token"]).toBe("1");
    const cabecera = res.headers["x-lanzadera-pase"];

    const optando = await verificar(cabecera, true);
    expect(optando).toMatchObject({
      ok: true,
      pase: {
        aud: "servicios-comunes",
        token: { id, nombre: "Asistente de prueba", ambitos: [TAREAS_LEER, VINCULOS_CAMBIAR] },
      },
    });
    expect(optando.ok && optando.pase.suplantacion).toBeUndefined();
    expect(optando.ok && optando.pase.permisos_por_aplicacion).toBeInstanceOf(Map);
    // Las aplicaciones de hoy, sin optar, lo rechazan por sí solas.
    expect(await verificar(cabecera, false)).toEqual({ ok: false, motivo: "version_desconocida" });
    const claims = JSON.parse(
      Buffer.from(String(cabecera).split(".")[1] ?? "", "base64url").toString(),
    );
    expect(claims.v).toBe(2);
  });

  it("lleva solo los ámbitos que valen ahora, también en el pase", async () => {
    const { valor } = await deLucia([TAREAS_LEER, INFORMES_LEER]);
    await app.close();
    await abrir({ tokensAmbitosApagados: ["tablero.tareas"] }, false);
    const optando = await verificar((await pase(valor)).headers["x-lanzadera-pase"], true);
    expect(optando.ok && optando.pase.token?.ambitos).toEqual([INFORMES_LEER]);

    // Si la instalación apaga todo lo que el token tenía en esa aplicación, no hay pase.
    await app.close();
    await abrir({ tokensAmbitosApagados: ["tablero.tareas", "tablero.informes"] }, false);
    const sin = await pase(valor);
    expect(sin.statusCode).toBe(401);
    expect(sin.headers["x-puerta-token-codigo"]).toBe("token_sin_ambito");
    expect(sin.headers["x-lanzadera-pase"]).toBeUndefined();
  });

  it("el pase de la web sigue como siempre: v1, sin marca, con las mismas claves", async () => {
    const res = await app.inject({
      url: "/api/interno/pase",
      headers: { ...lucia, "x-puerta-aplicacion": "servicios-comunes", "x-puerta-metodo": "GET" },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers["x-puerta-token"]).toBeUndefined();
    const claims = JSON.parse(
      Buffer.from(
        String(res.headers["x-lanzadera-pase"]).split(".")[1] ?? "",
        "base64url",
      ).toString(),
    );
    expect(Object.keys(claims)).toEqual([
      "v",
      "iss",
      "aud",
      "iat",
      "exp",
      "jti",
      "sub",
      "correo",
      "usuario_red",
      "nombre",
      "admin_general",
      "permisos_por_aplicacion",
    ]);
    expect(claims.v).toBe(1);
    expect(await verificar(res.headers["x-lanzadera-pase"], false)).toMatchObject({ ok: true });
  });

  it("para una aplicación que no lo admite, nada: 403 token_no_admitido y ningún pase", async () => {
    const { valor } = await deLucia();
    const res = await pase(valor, "expedientes");
    expect(res.statusCode).toBe(401);
    expect(res.headers["x-puerta-token-codigo"]).toBe("token_no_admitido");
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect(res.headers["x-puerta-token"]).toBeUndefined();
  });

  it("con la lista vacía, un token válido no abre nada", async () => {
    const { valor } = await deLucia();
    await app.close();
    await abrir({ aplicacionesConToken: [] }, false);
    const res = await pase(valor);
    expect(res.statusCode).toBe(401);
    expect(res.headers["x-puerta-token-codigo"]).toBe("token_no_admitido");
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
    expect((await yo(valor)).json().aplicaciones).toEqual([]);
  });

  it("con la lista del código, una aplicación que no está en ella sigue rechazada", async () => {
    const { valor } = await deLucia();
    await app.close();
    await abrir({ aplicacionesConToken: undefined }, false);
    const res = await pase(valor, "nc");
    expect(res.statusCode).toBe(401);
    expect(res.headers["x-puerta-token-codigo"]).toBe("token_no_admitido");
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
  });

  it("con la lista del código, Expedientes recibe un pase v2 solo con sus ámbitos y /api/token/yo la ofrece", async () => {
    await app.close();
    await abrir({ aplicacionesConToken: undefined }, false);
    const { valor, id } = await deLucia([
      TAREAS_LEER,
      "expedientes.expedientes:leer",
      "expedientes.tareas:leer",
    ]);
    const respYo = await yo(valor);
    expect(respYo.statusCode, respYo.body).toBe(200);
    expect(respYo.json().aplicaciones).toEqual([
      { clave: "tablero", nombre: "Desarrollo", base: "/desarrollo/" },
      { clave: "expedientes", nombre: "Expedientes", base: "/expedientes/" },
    ]);

    const res = await pase(valor, "expedientes");
    expect(res.statusCode, res.body).toBe(204);
    expect(res.headers[CABECERA_ATENDIDO]).toBe("1");
    const jwt = res.headers["x-lanzadera-pase"];
    expect(typeof jwt).toBe("string");
    const verificado = await verificar(jwt, true, "expedientes");
    expect(verificado).toMatchObject({
      ok: true,
      pase: {
        aud: "expedientes",
        token: {
          id,
          nombre: "Asistente de prueba",
          ambitos: ["expedientes.expedientes:leer", "expedientes.tareas:leer"],
        },
      },
    });
    const claims = JSON.parse(Buffer.from(String(jwt).split(".")[1] ?? "", "base64url").toString());
    expect(claims.v).toBe(2);

    // Un token sin ámbitos de Expedientes recibe token_sin_ambito al pedir pase para Expedientes.
    const soloTablero = await deLucia([TAREAS_LEER]);
    const sinAmbito = await pase(soloTablero.valor, "expedientes");
    expect(sinAmbito.statusCode).toBe(401);
    expect(sinAmbito.headers["x-puerta-token-codigo"]).toBe("token_sin_ambito");
    expect(sinAmbito.headers["x-lanzadera-pase"]).toBeUndefined();
  });

  it("sin ningún ámbito en esa aplicación ahora, token_sin_ambito", async () => {
    const { valor } = await deLucia();
    await quitarPermisos(LUCIA);
    const res = await pase(valor);
    expect(res.statusCode).toBe(401);
    expect(res.headers["x-puerta-token-codigo"]).toBe("token_sin_ambito");
    expect(res.headers["x-lanzadera-pase"]).toBeUndefined();
  });

  it("una aplicación que la Lanzadera no conoce sigue dando 400, con token o sin él", async () => {
    const { valor } = await deLucia();
    expect((await pase(valor, "inventada")).statusCode).toBe(400);
  });

  it("nunca hay suplantación con un token, aunque la persona la tenga abierta en su sesión", async () => {
    const [{ valor }, objetivo] = [await crear(marta, MARTA), await idLegacyDe(JORGE)];
    expect(objetivo).toBeGreaterThan(0);
    const sujeto = (
      await conBd((db) =>
        db.selectFrom("usuarios").select("id").where("email", "=", JORGE).executeTakeFirstOrThrow(),
      )
    ).id;
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: marta,
      payload: { sujetoId: sujeto, motivo: "Comprobar el pase de un token", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBeLessThan(300);
    const res = await pase(valor, "servicios-comunes", { "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(204);
    const optando = await verificar(res.headers["x-lanzadera-pase"], true);
    expect(optando).toMatchObject({
      ok: true,
      pase: { admin_general: true, token: { nombre: "Asistente de prueba" } },
    });
    expect(optando.ok && optando.pase.suplantacion).toBeUndefined();
    expect(optando.ok && optando.pase.correo).toBe(MARTA);
  });
});

describe("U1: lo que trae la petición", () => {
  const forma = (valor: string) => `Bearer ${valor}`;

  it.each([
    ["el esquema en minúsculas", (v: string) => `bearer ${v}`],
    ["el esquema en mayúsculas", (v: string) => `BEARER ${v}`],
    ["dos espacios", (v: string) => `Bearer  ${v}`],
    ["un tabulador", (v: string) => `Bearer\t${v}`],
    ["sin esquema", (v: string) => v],
    ["el prefijo en mayúsculas", (v: string) => forma(v.toUpperCase())],
    ["un valor corto", (v: string) => forma(v.slice(0, 20))],
    ["un valor largo", (v: string) => `${forma(v)}x`],
    ["restos tras el valor", (v: string) => `${forma(v)} resto`],
    ["con un carácter que no es de un token", (v: string) => forma(`${v.slice(0, -1)}=`)],
    ["solo el prefijo", () => "Bearer dys_"],
  ])(
    "%s: error propio, nunca como si no estuviera, ni con una sesión válida",
    async (_caso, escribir) => {
      const { valor } = await deLucia();
      const antes = await todoElEsquema();
      for (const url of ["/api/token/yo", "/api/me", "/api/tokens"]) {
        const res = await app.inject({
          url,
          headers: { ...lucia, authorization: escribir(valor) },
        });
        expect(res.statusCode, `${url} ${res.body}`).toBe(401);
        expect(res.json()).toEqual({ codigo: "token_mal_formado", error: expect.any(String) });
        expect(res.body).not.toContain(valor);
      }
      const delaPuerta = await app.inject({
        url: "/api/interno/pase",
        headers: {
          authorization: escribir(valor),
          "x-puerta-aplicacion": "servicios-comunes",
          "x-puerta-metodo": "GET",
        },
      });
      expect(delaPuerta.statusCode).toBe(401);
      expect(delaPuerta.headers["x-puerta-token-codigo"]).toBe("token_mal_formado");
      expect(delaPuerta.headers["x-lanzadera-pase"]).toBeUndefined();
      expect(await todoElEsquema()).toBe(antes);
    },
  );

  it("la cabecera repetida, con dos tokens buenos o con uno solo bueno: error propio", async () => {
    const { valor } = await deLucia();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = app.server.address() as AddressInfo;
    const pedir = (authorization: string[]) =>
      new Promise<{ estado: number; cuerpo: string }>((bien, mal) => {
        const r = httpRequest(
          {
            port,
            host: "127.0.0.1",
            path: "/api/token/yo",
            headers: { Authorization: authorization },
          },
          (res) => {
            const trozos: Buffer[] = [];
            res.on("data", (t: Buffer) => trozos.push(t));
            res.on("end", () =>
              bien({ estado: res.statusCode ?? 0, cuerpo: Buffer.concat(trozos).toString() }),
            );
          },
        );
        r.on("error", mal);
        r.end();
      });
    for (const cabeceras of [
      [forma(valor), forma(valor)],
      [forma(valor), "Basic YTpi"],
      ["Basic YTpi", forma(valor)],
    ]) {
      const r = await pedir(cabeceras);
      expect(r.estado).toBe(401);
      expect(JSON.parse(r.cuerpo).codigo).toBe("token_mal_formado");
    }
  });

  it("las máquinas de hoy, con otro formato de Bearer, siguen igual y no se mira nada de ellas", async () => {
    for (const authorization of [
      "Bearer maquina.abc-123",
      "Bearer dys-123",
      "Bearer xdys_abc",
      "Basic YTpi",
    ]) {
      const res = await app.inject({ url: "/api/me", headers: { ...lucia, authorization } });
      expect(res.statusCode, authorization).toBe(200);
    }
  });

  it("sesión de la web y token a la vez: se rechaza, sin elegir una de las dos", async () => {
    const { valor } = await deLucia();
    const antes = await todoElEsquema();
    const res = await yo(valor, lucia);
    expect(res.statusCode).toBe(400);
    expect(res.json().codigo).toBe("token_con_sesion");
    const delaPuerta = await pase(valor, "servicios-comunes", lucia);
    expect(delaPuerta.statusCode).toBe(401);
    expect(delaPuerta.headers["x-puerta-token-codigo"]).toBe("token_con_sesion");
    expect(delaPuerta.headers["x-lanzadera-pase"]).toBeUndefined();
    // Tampoco con una cookie que no vale: no se mira cuál de las dos es buena.
    expect((await yo(valor, { cookie: "lanzadera_sid=basura" })).json().codigo).toBe(
      "token_con_sesion",
    );
    expect(await todoElEsquema()).toBe(antes);
  });
});

describe("el token y la regla de mismo origen de las escrituras", () => {
  const sinOrigen = (
    headers: Cabeceras,
    url = "/api/tokens",
    metodo: "POST" | "PUT" | "DELETE" = "POST",
  ) => injectSinOrigen(app, { method: metodo, url, headers, payload: {} });
  const antes = () => todoElEsquema();

  it("una escritura con token y sin Origin recibe el error del token, no el del origen", async () => {
    const { valor } = await deLucia();
    const previo = await antes();
    for (const [url, metodo] of [
      ["/api/tokens", "POST"],
      ["/api/contrasena", "POST"],
      ["/api/suplantacion", "POST"],
      ["/api/tokens/1/retirar", "POST"],
      ["/api/inventada", "PUT"],
    ] as const) {
      const r = await sinOrigen(conToken(valor), url, metodo);
      expect(r.statusCode, url).toBe(403);
      expect(r.json(), url).toEqual({ codigo: "token_no_admitido", error: expect.any(String) });
    }
    const mal = await sinOrigen({ authorization: `bearer ${valor}` });
    expect([mal.statusCode, mal.json().codigo]).toEqual([401, "token_mal_formado"]);
    const doble = await sinOrigen(conToken(valor, lucia));
    expect([doble.statusCode, doble.json().codigo]).toEqual([400, "token_con_sesion"]);
    expect(await antes()).toBe(previo);
  });

  it("una escritura del navegador, sin token, sigue con la regla de hoy", async () => {
    const previo = await antes();
    const sin = await sinOrigen(lucia);
    expect([sin.statusCode, sin.json()]).toEqual([
      403,
      { error: "Petición rechazada: viene de otro sitio." },
    ]);
    const ajeno = await sinOrigen({ ...lucia, "sec-fetch-site": "cross-site" });
    expect(ajeno.statusCode).toBe(403);
    expect(ajeno.json()).toEqual({ error: "Petición rechazada: viene de otro sitio." });
    // Una máquina con otro formato de Bearer tampoco se libra de la regla.
    const maquina = await sinOrigen({ authorization: "Bearer maquina.abc-123" });
    expect(maquina.json()).toEqual({ error: "Petición rechazada: viene de otro sitio." });
    expect(await antes()).toBe(previo);
    // Y la misma escritura, de la propia página, pasa a la ruta.
    const propia = await app.inject({
      method: "POST",
      url: "/api/tokens",
      headers: { ...lucia, "sec-fetch-site": "same-origin" },
      payload: {},
    });
    expect(propia.statusCode).toBe(400);
  });
});

describe("U6 y U7: en la Lanzadera un token solo abre las rutas declaradas", () => {
  /**
   * Las rutas registradas, tal como las lista Fastify en su árbol: cada línea es un tramo, con sus métodos si ahí acaba
   * una ruta; el camino entero es lo que suman los tramos de arriba. Los parámetros pasan a valer 1.
   */
  async function rutasRegistradas() {
    await app.ready();
    const texto = app.printRoutes({ commonPrefix: true });
    const tramos: string[] = [];
    const rutas: [string, string][] = [];
    for (const linea of texto.split("\n")) {
      const partes = /^((?:│ {3}| {4})*)(?:├── |└── )(.*)$/.exec(linea);
      if (!partes) continue;
      const [, sangria = "", resto = ""] = partes;
      const nodo = /^(.*?)(?: \(([A-Z, ]+)\))?$/.exec(resto);
      tramos.length = sangria.length / 4;
      tramos.push(nodo?.[1] ?? "");
      for (const metodo of (nodo?.[2] ?? "").split(",").map((m) => m.trim())) {
        if (metodo)
          rutas.push([
            metodo,
            tramos
              .join("")
              .replace(/:[A-Za-z]+/g, "1")
              .replace(/\*/g, "x"),
          ]);
      }
    }
    return rutas;
  }

  it("todas las demás, también las que se añadan, lo rechazan sin tocar nada", async () => {
    const { valor } = await deLucia(undefined, "Para recorrer las rutas");
    const rutas = await rutasRegistradas();
    // Si el listado cambiara de forma, esta prueba falla en vez de recorrer nada.
    expect(rutas.length, app.printRoutes()).toBeGreaterThan(40);
    for (const esperada of [
      ["POST", "/api/tokens"],
      ["POST", "/api/tokens/1/retirar"],
      ["POST", "/api/suplantacion"],
      ["POST", "/api/suplantacion/actuar"],
      ["POST", "/api/auth/login"],
      ["GET", "/api/me"],
      ["GET", "/api/confirmaciones"],
      ["POST", "/api/confirmaciones/1/confirmar"],
      ["POST", "/api/confirmaciones/1/rechazar"],
      ["POST", "/api/admin/personas/1/enlace"],
      ["GET", "/api/token/yo"],
      ["GET", "/api/ordenes"],
      ["GET", "/api/interno/pase"],
    ]) {
      expect(rutas, String(esperada)).toContainEqual(esperada);
    }
    const permitidas = new Set([
      "GET /api/token/yo",
      "HEAD /api/token/yo",
      "GET /api/interno/pase",
      "HEAD /api/interno/pase",
      "GET /api/ordenes",
      "HEAD /api/ordenes",
      "GET /api/confirmaciones/1",
      "HEAD /api/confirmaciones/1",
      "GET /api/personas",
      "HEAD /api/personas",
      "GET /api/admin/alta/opciones",
      "HEAD /api/admin/alta/opciones",
      "GET /api/admin/personas/1/ficha",
      "HEAD /api/admin/personas/1/ficha",
      "GET /api/admin/personas/1/datos",
      "HEAD /api/admin/personas/1/datos",
      "GET /api/admin/personas/1/permisos",
      "HEAD /api/admin/personas/1/permisos",
      "POST /api/admin/personas",
      "PUT /api/admin/personas/1/datos",
      "PUT /api/admin/personas/1/permisos/1",
      "DELETE /api/admin/personas/1/permisos/1",
    ]);
    const antes = await todoElEsquema();
    let rechazadas = 0;
    for (const [metodo, url] of [
      ...rutas,
      ["GET", "/api/no-existe"],
      ["GET", "/una-pagina"],
      ["POST", "/api/otra"],
    ] as [string, string][]) {
      if (permitidas.has(`${metodo} ${url}`)) continue;
      const res = await app.inject({
        method: metodo as "GET",
        url,
        headers: conToken(valor, { "content-type": "application/json" }),
        payload:
          metodo === "GET" || metodo === "HEAD"
            ? undefined
            : { nombre: "Otro", dias: 90, ambitos: [TAREAS_LEER], contrasena: CONTRASENA(LUCIA) },
      });
      expect(res.statusCode, `${metodo} ${url}`).toBe(403);
      if (metodo !== "HEAD")
        expect(res.json(), `${metodo} ${url}`).toEqual({
          codigo: "token_no_admitido",
          error: expect.any(String),
        });
      rechazadas++;
    }
    expect(rechazadas).toBeGreaterThan(40);
    // Ni un token creado, ni una contraseña cambiada, ni una suplantación, ni un contador de fallos movido.
    expect(await todoElEsquema()).toBe(antes);
    // Y lo permitido, permitido.
    expect((await yo(valor)).statusCode).toBe(200);
    expect((await pase(valor)).statusCode).toBe(204);
  });

  it("no se puede ver ni actuar como otra persona con un token", async () => {
    const { valor } = await crear(marta, MARTA);
    const sujeto = (
      await conBd((db) =>
        db.selectFrom("usuarios").select("id").where("email", "=", JORGE).executeTakeFirstOrThrow(),
      )
    ).id;
    for (const url of ["/api/suplantacion", "/api/suplantacion/actuar"]) {
      const res = await app.inject({
        method: "POST",
        url,
        headers: conToken(valor),
        payload: { sujetoId: sujeto, motivo: "Probar un token ajeno", minutos: 30 },
      });
      expect(res.statusCode, url).toBe(403);
    }
    expect(await conBd((db) => db.selectFrom("suplantaciones").selectAll().execute())).toEqual([]);
  });
});

describe("U10: el valor no sale en ningún registro, y de un token solo consta su identificador", () => {
  it("ni entero ni recortado, ni su nombre, en ningún rechazo ni acierto", async () => {
    const { lineas, logger } = registroEnMemoria("DEBUG");
    await app.close();
    await abrir({ logger });
    const { valor, id } = await deLucia(undefined, "Nombre secreto del asistente");
    const retirado = await deLucia();
    await app.inject({ method: "POST", url: `/api/tokens/${retirado.id}/retirar`, headers: lucia });
    ahora = new Date(ahora.getTime() + 1);
    await yo(valor);
    await pase(valor);
    await yo(retirado.valor);
    await pase(retirado.valor);
    await yo(inventado());
    await yo(valor, lucia);
    await app.inject({ url: "/api/me", headers: { authorization: `bearer ${valor}` } });
    await app.inject({ url: "/api/tokens", headers: conToken(valor) });
    const texto = lineas.join("\n");
    for (const v of [valor, retirado.valor]) {
      for (const trozo of [v, v.slice(4), v.slice(4, 20), v.slice(-16), v.slice(0, 8)]) {
        expect(texto).not.toContain(trozo);
      }
    }
    expect(texto).not.toContain("Nombre secreto del asistente");
    const rechazos = lineas
      .map((l) => JSON.parse(l))
      .filter((e) => JSON.stringify(e).includes("token rechazado"));
    expect(rechazos.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(rechazos)).toContain(`"credencialId":${retirado.id}`);
    expect(JSON.stringify(rechazos)).not.toContain(`"credencialId":${id}`);
  });

  it("la redacción del registro deja ver el identificador y no deja pasar el valor de un token", () => {
    const valor = `dys_${"QwErTy-_012".repeat(4)}`.slice(0, 47);
    expect(isSensitiveKey("credencialId")).toBe(false);
    expect(isSensitiveKey("codigo")).toBe(false);
    expect(
      redactValue({ codigo: "token_caducado", credencialId: 12, authorization: `Bearer ${valor}` }),
    ).toEqual({ codigo: "token_caducado", credencialId: 12, authorization: REDACTED });
    expect(sanitizeString(`Authorization: Bearer ${valor}`)).not.toContain(valor.slice(4, 20));
  });

  it("la auditoría de una retirada por desactivación lleva identificadores, nunca el valor ni el nombre", async () => {
    const { valor } = await deLucia(undefined, "Nombre secreto del asistente");
    await ponerPersona(LUCIA, { activado: 0 });
    await yo(valor);
    const anotadas = JSON.stringify(await auditoriaRetiradas());
    expect(anotadas).not.toContain(valor);
    expect(anotadas).not.toContain("Nombre secreto");
    expect(anotadas).toContain("desactivacion");
  });
});

describe("la puerta y la Lanzadera dicen lo mismo de un token", () => {
  // Cada una tiene su copia de los estados y los mensajes (la puerta compone el JSON por su cuenta): se cambian juntas.
  const plantilla = readFileSync(
    join(import.meta.dirname, "..", "..", "puerta", "nginx", "puerta.conf.template"),
    "utf8",
  );
  const bloque = (variable: string) => {
    const [, cuerpo = ""] =
      new RegExp(`map \\$token_error \\$${variable} \\{([^}]*)\\}`).exec(plantilla) ?? [];
    return cuerpo;
  };

  it("los estados y los mensajes de los errores que la puerta compone son los de la Lanzadera", () => {
    const estados = new Map(
      [...bloque("token_estado").matchAll(/^\s+(\w+) (\d+);$/gm)].map((m) => [m[1], Number(m[2])]),
    );
    const mensajes = new Map(
      [...bloque("token_mensaje").matchAll(/^\s+(\w+) "([^"]+)";$/gm)].map((m) => [m[1], m[2]]),
    );
    // «token_necesario» solo lo dice la propia Lanzadera, en su ruta: la puerta nunca lo compone.
    const deLaPuerta = Object.entries(ERRORES_TOKEN).filter(
      ([codigo]) => codigo !== "token_necesario",
    );
    expect([...mensajes.keys()].sort()).toEqual(deLaPuerta.map(([codigo]) => codigo).sort());
    for (const [codigo, [estado, mensaje]] of deLaPuerta) {
      expect(mensajes.get(codigo), codigo).toBe(mensaje);
      expect(estados.get(codigo) ?? 401, codigo).toBe(estado);
    }
  });

  it("las cabeceras con las que la Lanzadera contesta a la puerta son las que la puerta lee", () => {
    for (const cabecera of [CABECERA_ATENDIDO, CABECERA_ERROR, CABECERA_ESPERA]) {
      expect(plantilla, cabecera).toContain(`$upstream_http_${cabecera.replaceAll("-", "_")}`);
    }
  });
});
