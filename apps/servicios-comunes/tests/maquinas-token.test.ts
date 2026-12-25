import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger, type StructuredLogEvent } from "@dys/registro";
import { decodeJwt, decodeProtectedHeader } from "jose";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { revocarCliente, rotarCliente } from "../src/server/clientes.js";
import type { Database } from "../src/server/db.js";
import { LIMITES_POR_DEFECTO } from "../src/server/limite-token.js";
import { CABECERA_PASE } from "./ayudas.js";
import {
  type Abierto,
  AHORA,
  abrirBanco,
  contador,
  forjar,
  NO_VALIDAS,
  type OpcionesBancoMaquinas,
  SIN_SESION,
} from "./maquinas-ayudas.js";
import { crearBaseDeDatos } from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let abierto: Abierto | undefined;
beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
afterEach(async () => {
  await abierto?.cerrar();
  abierto = undefined;
  await sql`TRUNCATE desarrollo.clientes CASCADE`.execute(bd.db);
});

const abrir = async (opciones?: OpcionesBancoMaquinas) => {
  abierto = await abrirBanco(bd, opciones);
  return abierto;
};

describe("POST /api/token: el token", () => {
  it("emite un JWT HS256 de 900 s con iss, aud, sub, iat, exp, scope y versión del secreto", async () => {
    const a = await abrir();
    const { secreto } = await (async () => {
      await a.darDeAlta("ia-editor", ["leer", "actualizar"]);
      return rotarCliente(bd.db, a.ahora, "ia-editor");
    })();
    const res = await a.pedirToken("ia-editor", secreto);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const cuerpo = res.json();
    expect(cuerpo).toEqual({
      access_token: expect.any(String),
      token_type: "Bearer",
      expires_in: 900,
    });
    expect(decodeProtectedHeader(cuerpo.access_token)).toEqual({ alg: "HS256" });
    const iat = Math.floor(new Date(AHORA).getTime() / 1000);
    expect(decodeJwt(cuerpo.access_token)).toEqual({
      iss: "servicios-comunes",
      aud: "servicios-comunes/maquinas",
      sub: "ia-editor",
      scope: "leer actualizar",
      // La rotación subió la versión del secreto de 1 a 2.
      sv: 2,
      iat,
      exp: iat + 900,
    });
  });

  it("se pide sin pase: la ruta es pública para el control de acceso", async () => {
    const a = await abrir();
    const cliente = await a.darDeAlta("ia-lector", ["leer"]);
    const res = await a.banco.app.inject({
      method: "POST",
      url: "/api/token",
      payload: { client_id: cliente.id, client_secret: cliente.secreto },
    });
    expect(res.statusCode).toBe(200);
  });

  it("rechaza con 400 un cuerpo sin client_id o client_secret, sin verificar nada", async () => {
    const cuenta = contador();
    const a = await abrir({ verificar: cuenta.verificar });
    for (const payload of [{}, { client_id: "ia-lector" }, { client_secret: "x" }]) {
      const res = await a.banco.app.inject({ method: "POST", url: "/api/token", payload });
      expect(res.statusCode).toBe(400);
    }
    expect(cuenta.hashes).toHaveLength(0);
  });
});

describe("POST /api/token: no distingue por qué se rechaza", () => {
  it("misma respuesta (estado, cuerpo y cabeceras) y una verificación argon2 en cada caso", async () => {
    const cuenta = contador();
    const a = await abrir({ verificar: cuenta.verificar });
    const buena = await a.darDeAlta("ia-buena", ["leer"]);
    const revocada = await a.darDeAlta("ia-revocada", ["leer"]);
    const caducada = await a.darDeAlta("ia-caducada", ["leer"]);
    await revocarCliente(bd.db, a.ahora, "ia-revocada");
    await sql`UPDATE desarrollo.clientes SET secreto_caduca_en = ${new Date(a.reloj.actual.getTime() - 1000)} WHERE client_id = 'ia-caducada'`.execute(
      bd.db,
    );
    const hashDe = async (id: string) =>
      (
        await bd.db
          .selectFrom("desarrollo.clientes")
          .select("secreto_hash")
          .where("client_id", "=", id)
          .executeTakeFirstOrThrow()
      ).secreto_hash;

    const casos: [string, string, string][] = [
      ["secreto erróneo", "ia-buena", "secreto-equivocado"],
      ["cliente inexistente", "no-existe", buena.secreto],
      ["cliente con formato inválido", "NO VÁLIDO!", buena.secreto],
      ["cliente revocado (con su secreto bueno)", "ia-revocada", revocada.secreto],
      ["secreto caducado (con su secreto bueno)", "ia-caducada", caducada.secreto],
    ];
    const respuestas = [];
    for (const [caso, id, secreto] of casos) {
      cuenta.reiniciar();
      const res = await a.pedirToken(id, secreto);
      expect(res.statusCode, caso).toBe(401);
      expect(res.json(), caso).toEqual(NO_VALIDAS);
      // Exactamente una verificación, también cuando el cliente no existe.
      expect(cuenta.hashes, caso).toHaveLength(1);
      respuestas.push({
        estado: res.statusCode,
        cuerpo: res.body,
        tipo: res.headers["content-type"],
        longitud: res.headers["content-length"],
        cache: res.headers["cache-control"],
        retry: res.headers["retry-after"],
        autenticar: res.headers["www-authenticate"],
      });
      if (id === "ia-buena") expect(cuenta.hashes[0]).toBe(await hashDe(id));
      if (id === "ia-revocada") expect(cuenta.hashes[0]).toBe(await hashDe(id));
      if (id === "ia-caducada") expect(cuenta.hashes[0]).toBe(await hashDe(id));
      // Con cliente inexistente se verifica contra un hash de relleno con los mismos parámetros que los reales.
      if (id === "no-existe") {
        const parametros = (h: string) => h.split("$").slice(1, 4).join("$");
        expect(parametros(cuenta.hashes[0] as string)).toBe(parametros(await hashDe("ia-buena")));
      }
    }
    for (const r of respuestas) expect(r).toEqual(respuestas[0]);
  });
});

describe("POST /api/token: entrada apagada", () => {
  it("sin DESARROLLO_JWT_SECRET responde 503 al token y 401 a cualquier Bearer", async () => {
    const cuenta = contador();
    const a = await abrir({ sinSecreto: true, verificar: cuenta.verificar });
    const res = await a.pedirToken("ia-lector", "lo-que-sea");
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: "La entrada de máquinas no está configurada." });
    expect(cuenta.hashes).toHaveLength(0);
    // Un token que sería válido con el secreto de las demás pruebas tampoco abre nada.
    const token = await forjar("ia-lector", { scope: "leer" });
    const lectura = await a.api(token, "GET", "/api/tareas");
    expect(lectura.statusCode).toBe(401);
    expect(lectura.json()).toEqual(SIN_SESION);
    expect((await a.api("basura", "GET", "/api/tareas")).statusCode).toBe(401);
  });
});

describe("POST /api/token: límite de frecuencia", () => {
  const pequenos = {
    ip: { max: 3, ventanaMs: 60_000 },
    cliente: { max: 5, ventanaMs: 60_000 },
    trabajoIp: { max: 50, ventanaMs: 60_000 },
    confianzaMs: 600_000,
    maxClaves: 100,
  };

  it("cuenta los fallos por IP, responde 429 con Retry-After y no hace argon2", async () => {
    const cuenta = contador();
    const a = await abrir({ limites: pequenos, verificar: cuenta.verificar });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    cuenta.reiniciar();
    expect((await a.pedirToken(c.id, "mal-1", "10.0.0.1")).statusCode).toBe(401);
    expect((await a.pedirToken("no-existe", "mal-2", "10.0.0.1")).statusCode).toBe(401);
    expect((await a.pedirToken(c.id, "mal-3", "10.0.0.1")).statusCode).toBe(401);
    expect(cuenta.hashes).toHaveLength(3);
    // El cuarto intento, aunque el secreto sea el bueno, ya no llega a verificarse.
    const res = await a.pedirToken(c.id, c.secreto, "10.0.0.1");
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ error: "Demasiados intentos: espera antes de pedir otro token." });
    expect(res.headers["retry-after"]).toBe("60");
    expect(cuenta.hashes).toHaveLength(3);
    // Otra IP no se ve afectada.
    expect((await a.pedirToken(c.id, c.secreto, "10.0.0.2")).statusCode).toBe(200);
  });

  it("los tokens que salen bien no gastan la cuota de fallos: con los límites de producción, 45 seguidos desde una IP", async () => {
    const a = await abrir({ limites: LIMITES_POR_DEFECTO });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    for (let i = 0; i < 45; i++) {
      expect((await a.pedirToken(c.id, c.secreto, "10.0.0.1")).statusCode, String(i)).toBe(200);
    }
    // Los fallos conservan su tope estricto de 20 por IP.
    const estados: number[] = [];
    for (let i = 0; i < 22; i++)
      estados.push((await a.pedirToken(c.id, `mal-${i}`, "10.0.0.1")).statusCode);
    expect(estados.filter((e) => e === 401)).toHaveLength(20);
    expect(estados.slice(20)).toEqual([429, 429]);
    // Otra IP de la misma empresa que usa el cliente no se entera.
    expect((await a.pedirToken(c.id, c.secreto, "10.0.0.2")).statusCode).toBe(200);
  });

  it("los fallos de una IP entre aciertos solo gastan sus plazas: dos fallos entre diez aciertos no llegan al tope", async () => {
    const a = await abrir({ limites: pequenos });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    for (let i = 0; i < 10; i++) {
      expect((await a.pedirToken(c.id, c.secreto, "10.0.0.1")).statusCode).toBe(200);
      if (i % 5 === 0) expect((await a.pedirToken(c.id, "mal", "10.0.0.1")).statusCode).toBe(401);
    }
  });

  it("el trabajo total de una IP tiene su tope aunque todo salga bien, y el rechazo no hace argon2", async () => {
    const cuenta = contador();
    const a = await abrir({
      limites: { ...pequenos, trabajoIp: { max: 6, ventanaMs: 60_000 } },
      verificar: cuenta.verificar,
    });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    cuenta.reiniciar();
    const estados: number[] = [];
    for (let i = 0; i < 9; i++)
      estados.push((await a.pedirToken(c.id, c.secreto, "10.0.0.1")).statusCode);
    expect(estados).toEqual([200, 200, 200, 200, 200, 200, 429, 429, 429]);
    expect(cuenta.hashes).toHaveLength(6);
    expect((await a.pedirToken(c.id, c.secreto, "10.0.0.2")).statusCode).toBe(200);
  });

  it("las peticiones a la vez cuentan antes de verificarse: 12 a la vez con secreto erróneo, solo 3 llegan a argon2", async () => {
    const cuenta = contador();
    const a = await abrir({ limites: pequenos, verificar: cuenta.verificar });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    cuenta.reiniciar();
    const respuestas = await Promise.all(
      Array.from({ length: 12 }, (_, i) => a.pedirToken(c.id, `mal-${i}`, "10.0.0.1")),
    );
    const estados = respuestas.map((r) => r.statusCode).sort();
    expect(estados).toEqual([401, 401, 401, ...Array(9).fill(429)]);
    expect(cuenta.hashes).toHaveLength(3);
  });

  it("un cliente que entra bien cada vez desde su IP sigue entrando aunque otras IP le causen fallos", async () => {
    const a = await abrir({ limites: pequenos });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    expect((await a.pedirToken(c.id, c.secreto, "10.0.0.9")).statusCode).toBe(200);
    for (let i = 0; i < 5; i++) await a.pedirToken(c.id, "mal", `10.6.6.${i + 1}`);
    // Una IP nueva espera, como mucho, una ventana; la de siempre no nota nada.
    const nueva = await a.pedirToken(c.id, c.secreto, "10.0.0.77");
    expect(nueva.statusCode).toBe(429);
    expect(nueva.headers["retry-after"]).toBe("60");
    expect((await a.pedirToken(c.id, c.secreto, "10.0.0.9")).statusCode).toBe(200);
  });

  it("los intentos rechazados no alargan el bloqueo: termina con la ventana, con el reloj inyectado", async () => {
    const a = await abrir({ limites: pequenos });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    const t0 = a.reloj.actual.getTime();
    for (let i = 0; i < 3; i++) await a.pedirToken(c.id, "mal", "10.0.0.1");
    a.reloj.actual = new Date(t0 + 30_000);
    const insiste = await a.pedirToken(c.id, c.secreto, "10.0.0.1");
    expect(insiste.statusCode).toBe(429);
    expect(insiste.headers["retry-after"]).toBe("30");
    // Insistir durante el bloqueo no lo prolonga: a los 60 s desde el primer intento vuelve a pasar.
    for (let i = 0; i < 20; i++) await a.pedirToken(c.id, c.secreto, "10.0.0.1");
    a.reloj.actual = new Date(t0 + 60_000);
    expect((await a.pedirToken(c.id, c.secreto, "10.0.0.1")).statusCode).toBe(200);
  });

  it("una sola IP no puede dejar sin token a un cliente desde otra IP", async () => {
    const a = await abrir({ limites: pequenos });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    // El atacante insiste cuanto quiere desde su IP: el límite de IP lo frena antes de gastar la cuota del cliente.
    for (let i = 0; i < 50; i++) await a.pedirToken(c.id, `mal-${i}`, "10.6.6.6");
    const legitimo = await a.pedirToken(c.id, c.secreto, "10.0.0.9");
    expect(legitimo.statusCode).toBe(200);
  });

  it("repartido entre varias IP sí agota al cliente, pero solo durante una ventana", async () => {
    const a = await abrir({ limites: pequenos });
    const c = await a.darDeAlta("ia-lector", ["leer"]);
    const t0 = a.reloj.actual.getTime();
    for (let i = 0; i < 5; i++) await a.pedirToken(c.id, "mal", `10.6.6.${i + 1}`);
    const bloqueado = await a.pedirToken(c.id, c.secreto, "10.0.0.9");
    expect(bloqueado.statusCode).toBe(429);
    expect(bloqueado.headers["retry-after"]).toBe("60");
    a.reloj.actual = new Date(t0 + 60_000);
    expect((await a.pedirToken(c.id, c.secreto, "10.0.0.9")).statusCode).toBe(200);
  });

  it("el 429 se audita sin secreto y también responde igual para un cliente que no existe", async () => {
    const salida: string[] = [];
    const sink = { write: (l: string) => void salida.push(l) };
    const logger = createLogger({
      serviceName: "prueba",
      environment: "test",
      stdout: sink,
      stderr: sink,
    });
    const a = await abrir({ limites: pequenos, logger });
    const secreto = "secreto-que-no-debe-salir";
    for (let i = 0; i < 3; i++) await a.pedirToken("no-existe", secreto, "10.0.0.1");
    salida.length = 0;
    const frenado = await a.pedirToken("no-existe", secreto, "10.0.0.1");
    expect(frenado.statusCode).toBe(429);
    expect(frenado.json()).toEqual({
      error: "Demasiados intentos: espera antes de pedir otro token.",
    });
    const auditados = salida
      .map((l) => JSON.parse(l))
      .filter((e) => e.event.action === "maquina.token");
    expect(auditados).toHaveLength(1);
    expect(auditados[0]).toMatchObject({
      event: { category: "audit", outcome: "failure" },
      details: { client_id: "no-existe", motivo: "limite" },
    });
    expect(salida.join("")).not.toContain(secreto);
  });

  it("sin TRUST_PROXY una cabecera X-Forwarded-For no cambia la IP que se limita", async () => {
    const a = await abrir({ limites: pequenos });
    const pedir = (xff: string) =>
      a.banco.app.inject({
        method: "POST",
        url: "/api/token",
        remoteAddress: "10.0.0.1",
        headers: { "x-forwarded-for": xff },
        payload: { client_id: "no-existe", client_secret: "x" },
      });
    const estados = [];
    for (const xff of ["1.1.1.1", "2.2.2.2", "3.3.3.3", "4.4.4.4"]) {
      estados.push((await pedir(xff)).statusCode);
    }
    expect(estados).toEqual([401, 401, 401, 429]);
  });

  it("con TRUST_PROXY=1 se limita la IP del cliente que declara la puerta, no la de la puerta", async () => {
    const a = await abrir({ limites: pequenos, env: { TRUST_PROXY: "1" } });
    const pedir = (xff: string) =>
      a.banco.app.inject({
        method: "POST",
        url: "/api/token",
        remoteAddress: "10.0.0.1",
        headers: { "x-forwarded-for": xff },
        payload: { client_id: "no-existe", client_secret: "x" },
      });
    const estados = [];
    for (const xff of ["1.1.1.1", "1.1.1.1", "1.1.1.1", "1.1.1.1", "2.2.2.2"]) {
      estados.push((await pedir(xff)).statusCode);
    }
    expect(estados).toEqual([401, 401, 401, 429, 401]);
  });
});

describe("registro", () => {
  it("ni el token ni el secreto aparecen en ningún registro, ni con el nivel más detallado", async () => {
    const salida: string[] = [];
    const logger = createLogger({
      serviceName: "prueba",
      environment: "test",
      version: "test",
      level: "DEBUG",
      stdout: { write: (l: string) => salida.push(l) },
      stderr: { write: (l: string) => salida.push(l) },
    });
    const a = await abrir({ logger });
    const c = await a.darDeAlta("ia-editor", ["leer", "actualizar"]);
    salida.length = 0;
    const malo = "secreto-erroneo-que-no-debe-salir-0123456789";
    await a.pedirToken(c.id, malo, "10.4.5.6");
    const bueno = await a.pedirToken(c.id, c.secreto, "10.4.5.6");
    const nuevo = bueno.json().access_token as string;
    await a.api(nuevo, "GET", "/api/tareas");
    await a.api(nuevo, "POST", "/api/tareas/1/comentarios", { texto: "hola" });
    await a.api(`${nuevo}x`, "GET", "/api/tareas");
    await a.api(nuevo, "GET", "/api/me");
    await a.api(nuevo, "GET", "/api/tareas", undefined, { [CABECERA_PASE]: "pase-falso" });
    const todo = salida.join("\n");
    expect(salida.length).toBeGreaterThan(5);
    for (const secreto of [c.secreto, malo, nuevo, c.token, `${nuevo}x`, "pase-falso"]) {
      expect(todo).not.toContain(secreto);
    }
    // Ni el cuerpo ni la firma del token, que serían el token a trozos.
    for (const trozo of nuevo.split(".").slice(1)) expect(todo).not.toContain(trozo);
    const eventos = salida.map((l) => JSON.parse(l) as StructuredLogEvent);
    const auditoria = eventos.filter((e) => e.event.action === "maquina.token");
    expect(auditoria).toHaveLength(2);
    expect(auditoria[0]).toMatchObject({
      event: { outcome: "failure" },
      details: { client_id: "ia-editor", ip: "10.4.5.6", motivo: "secreto" },
    });
    expect(auditoria[1]).toMatchObject({
      event: { outcome: "success" },
      details: { client_id: "ia-editor", ip: "10.4.5.6" },
    });
  });

  it("un client_id con formato inválido (por ejemplo, el secreto puesto en su sitio) no se registra", async () => {
    const salida: string[] = [];
    const logger = createLogger({
      serviceName: "prueba",
      environment: "test",
      version: "test",
      level: "DEBUG",
      stdout: { write: (l: string) => salida.push(l) },
      stderr: { write: (l: string) => salida.push(l) },
    });
    const a = await abrir({ logger });
    const confundido = "Secreto Pegado En El Campo Equivocado 0123456789";
    const res = await a.pedirToken(confundido, "otro");
    expect(res.statusCode).toBe(401);
    expect(salida.join("\n")).not.toContain(confundido);
  });
});
