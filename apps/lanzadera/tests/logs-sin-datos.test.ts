import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import {
  CREDENCIALES,
  construirApp,
  contrasenaDe,
  contrasenaNueva,
  correoNuevo,
  MARTA,
  nombreNuevo,
  obligatorios,
  registroEnMemoria,
  SESSION_SECRET,
} from "./helpers.js";

let app: FastifyInstance;
afterEach(() => app.close());

describe("S7 · el registro de la aplicación no contiene datos personales ni secretos", () => {
  it("al entrar, registrar, crear un enlace y usarlo no aparecen correos, nombres, tokens ni contraseñas", async () => {
    const { lineas, logger } = registroEnMemoria("DEBUG");
    const db = createDb(loadDatabaseUrl());
    await sembrar(db, CREDENCIALES);
    // El registro estructurado real, al máximo detalle, recogido en memoria.
    app = await construirApp({
      commit: "test",
      db,
      sessionSecret: SESSION_SECRET,
      logger,
    });

    const correo = correoNuevo();
    const nombre = nombreNuevo();
    const nueva = contrasenaNueva();
    const mala = contrasenaNueva();

    const fallido = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: MARTA, password: mala },
    });
    expect(fallido.statusCode).toBe(401);
    const entrada = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: MARTA, password: contrasenaDe(MARTA) },
    });
    expect(entrada.statusCode).toBe(204);
    const c = entrada.cookies[0];
    const cookie = `${c?.name}=${c?.value}`;
    const registro = await app.inject({
      method: "POST",
      url: "/api/admin/personas",
      headers: { cookie },
      payload: { correo, nombre, ...obligatorios() },
    });
    expect(registro.statusCode).toBe(201);
    const repetido = await app.inject({
      method: "POST",
      url: "/api/admin/personas",
      headers: { cookie },
      payload: { correo, nombre, ...obligatorios() },
    });
    expect(repetido.statusCode).toBe(409);
    const { id } = registro.json();
    const enlace = await app.inject({
      method: "POST",
      url: `/api/admin/personas/${id}/enlace`,
      headers: { cookie },
    });
    expect(enlace.statusCode).toBe(201);
    const { token } = enlace.json();
    const malo = await app.inject({
      method: "POST",
      url: "/api/acceso",
      payload: { token: `${token}x`, password: nueva },
    });
    expect(malo.statusCode).toBe(400);
    const uso = await app.inject({
      method: "POST",
      url: "/api/acceso",
      payload: { token, password: nueva },
    });
    expect(uso.statusCode).toBe(204);

    // Una línea JSON por suceso, sin saltos de línea dentro.
    for (const linea of lineas) {
      expect(linea.indexOf("\n")).toBe(linea.length - 1);
      expect(() => JSON.parse(linea)).not.toThrow();
    }
    const registroCompleto = lineas.join("");
    // Prueba de que se ha capturado el registro de verdad: las peticiones están ahí.
    expect(registroCompleto).toContain("/api/admin/personas");
    expect(registroCompleto).toContain("/api/acceso");
    expect(registroCompleto).toContain("/api/auth/login");
    const secretos = [
      MARTA,
      MARTA.split("@")[0] ?? "?",
      "Persona Prueba01",
      correo,
      correo.split("@")[0] ?? "?",
      nombre,
      token,
      nueva,
      mala,
      contrasenaDe(MARTA),
      CREDENCIALES.personas,
      c?.value ?? "?",
    ];
    for (const secreto of secretos) {
      expect(registroCompleto, secreto).not.toContain(secreto);
    }
  });

  it("al guardar, rechazar y quitar permisos no aparecen correos, nombres ni valores guardados", async () => {
    const { lineas, logger } = registroEnMemoria("DEBUG");
    const db = createDb(loadDatabaseUrl());
    await sembrar(db, CREDENCIALES);
    app = await construirApp({
      commit: "test",
      db,
      sessionSecret: SESSION_SECRET,
      logger,
    });
    const entrada = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: MARTA, password: contrasenaDe(MARTA) },
    });
    const c = entrada.cookies[0];
    const cookie = `${c?.name}=${c?.value}`;
    const correo = correoNuevo();
    const nombre = nombreNuevo();
    const { id } = (
      await app.inject({
        method: "POST",
        url: "/api/admin/personas",
        headers: { cookie },
        payload: { correo, nombre, ...obligatorios() },
      })
    ).json();
    const url = `/api/admin/personas/${id}/permisos/19`;
    const marcados = {
      EsUsuarioAdministrador: false,
      EsUsuarioCalidad: false,
      EsUsuarioEconomia: false,
      EsUsuarioSecretaria: false,
      EsUsuarioTecnico: true,
      EsUsuarioCalidadAvisos: false,
    };
    const guardado = await app.inject({
      method: "PUT",
      url,
      headers: { cookie },
      payload: { anterior: null, nuevo: marcados },
    });
    expect(guardado.statusCode).toBe(200);
    const desfasado = await app.inject({
      method: "PUT",
      url,
      headers: { cookie },
      payload: { anterior: null, nuevo: marcados },
    });
    expect(desfasado.statusCode).toBe(409);
    const quitado = await app.inject({
      method: "DELETE",
      url,
      headers: { cookie },
      payload: { anterior: guardado.json().permisos },
    });
    expect(quitado.statusCode).toBe(200);

    const registroCompleto = lineas.join("");
    expect(registroCompleto).toContain("/permisos/:idAplicacion");
    expect(registroCompleto).not.toContain("/permisos/19");
    for (const secreto of [correo, correo.split("@")[0] ?? "?", nombre, MARTA, c?.value ?? "?"]) {
      expect(registroCompleto, secreto).not.toContain(secreto);
    }
    expect(registroCompleto).not.toContain("EsUsuarioTecnico");
  });

  it("al bloquear una cuenta avisa con su id, sin el correo", { timeout: 30_000 }, async () => {
    const { lineas, logger } = registroEnMemoria("WARN");
    const db = createDb(loadDatabaseUrl());
    await sembrar(db, CREDENCIALES);
    const { id } = await db
      .selectFrom("usuarios")
      .select("id")
      .where("email", "=", MARTA)
      .executeTakeFirstOrThrow();
    app = await construirApp({
      commit: "test",
      db,
      sessionSecret: SESSION_SECRET,
      logger,
    });
    // Los 401 también salen a nivel WARN (`request.end`); el aviso de bloqueo es el único `app.log`.
    const avisos = () =>
      lineas.map((l) => JSON.parse(l)).filter((l) => l.event.action === "app.log");
    for (let i = 0; i < 50; i++) {
      expect(avisos()).toEqual([]);
      await app.inject({
        method: "POST",
        url: "/api/auth/login",
        remoteAddress: `10.0.3.${Math.floor(i / 5)}`,
        payload: { email: MARTA, password: "incorrecta" },
      });
    }
    const bloqueos = avisos();
    expect(bloqueos).toHaveLength(1);
    expect(bloqueos[0]).toMatchObject({
      log: { level: "WARN" },
      message: "cuenta bloqueada por fallos de acceso desde varias direcciones",
      details: { usuarioId: id },
    });
    expect(lineas.join("")).not.toContain(MARTA);
  });
});
