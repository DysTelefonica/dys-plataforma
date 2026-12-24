import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { Writable } from "node:stream";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { registrarAcceso } from "../acceso.js";
import { crearAdaptadorPase } from "../pase-adaptador.js";
import { crearVerificadorPase, type NotaPase, type PaseVerificado } from "../pase-verificador.js";
import type { IdentidadBase, ResolverIdentidad } from "../puerto.js";
import {
  AHORA,
  claimsNegocio,
  crearClaves,
  firmar,
  manipular,
  SEG,
  SUPLANTACION_VER,
} from "./pase-ayudas.js";

type IdentidadPrueba = IdentidadBase & { admin: boolean; permisos: PaseVerificado["permisos"] };

// El tipo registrado en todo el proyecto es el de registro.type-test.ts; aquí se usa un cast local.
const identidadDe = (request: FastifyRequest) =>
  request.identidad as unknown as IdentidadPrueba | null;
const comoResolver = (resolver: ResolverIdentidad<IdentidadPrueba>) =>
  resolver as unknown as ResolverIdentidad;

/** Lo que haría una aplicación: mapear el pase a su identidad (suplantación incluida). */
const aIdentidad = (pase: PaseVerificado): IdentidadPrueba => ({
  usuarioId: String(pase.sub),
  nombre: pase.nombre,
  admin: pase.admin_general,
  permisos: pase.permisos,
  ...(pase.suplantacion && {
    suplantacion: {
      actor: {
        id: String(pase.suplantacion.actor_id_lanzadera),
        nombre: pase.suplantacion.actor_nombre,
      },
      sujeto: { id: String(pase.sub), nombre: pase.nombre },
      modo: pase.suplantacion.modo,
    },
  }),
});

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function montar(opciones: { suplantacionPermitida?: boolean; logger?: Writable } = {}) {
  const claves = await crearClaves();
  const notasVerificador: NotaPase[] = [];
  const notasAdaptador: NotaPase[] = [];
  const adaptador = crearAdaptadorPase({
    verificador: crearVerificadorPase({
      jwks: claves.jwks,
      aud: "expedientes",
      ahora: () => AHORA,
      alAnotar: (n) => notasVerificador.push(n),
    }),
    aIdentidad,
    suplantacionPermitida: opciones.suplantacionPermitida ?? true,
    alAnotar: (nota, request) => {
      notasAdaptador.push(nota);
      request.log.warn({ motivo: nota.motivo }, "pase rechazado");
    },
  });
  app = Fastify(
    opciones.logger ? { logger: { level: "trace", stream: opciones.logger } } : undefined,
  );
  registrarAcceso(app, comoResolver(adaptador), []);
  app.get("/api/yo", async (request) => ({ identidad: identidadDe(request) }));
  await app.ready();
  return { app, claves, notasVerificador, notasAdaptador };
}

const conPase = (app: FastifyInstance, token: string) =>
  app.inject({ method: "GET", url: "/api/yo", headers: { "x-lanzadera-pase": token } });

/** Petición real con cabeceras crudas: inject no permite repetir una cabecera. */
async function peticionCruda(app: FastifyInstance, cabeceras: string[]) {
  if (!app.server.listening) await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as AddressInfo;
  return new Promise<{ status: number; cuerpo: string }>((resolver, rechazar) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path: "/api/yo",
        agent: false, // sin keep-alive: no queda ningún socket abierto al cerrar la app
        headers: ["Host", "127.0.0.1", "Connection", "close", ...cabeceras],
      },
      (res) => {
        let cuerpo = "";
        res.on("data", (d) => {
          cuerpo += d;
        });
        res.on("end", () => resolver({ status: res.statusCode ?? 0, cuerpo }));
      },
    );
    req.on("error", rechazar);
    req.end();
  });
}

describe("adaptador del pase", () => {
  it("sin cabecera: sin identidad, sin anotación", async () => {
    const { app, notasAdaptador, notasVerificador } = await montar();
    const res = await app.inject({ method: "GET", url: "/api/yo" });
    expect(res.statusCode).toBe(401);
    expect(res.body).toBe(JSON.stringify({ error: "Sesión no iniciada." }));
    expect(notasAdaptador).toEqual([]);
    expect(notasVerificador).toEqual([]);
  });

  it("pase válido: la identidad es la que construye la aplicación", async () => {
    const { app, claves } = await montar();
    const res = await conPase(app, await firmar(claves, claimsNegocio()));
    expect(res.statusCode).toBe(200);
    expect(res.json().identidad).toMatchObject({
      usuarioId: "42",
      nombre: "Persona de prueba",
      admin: false,
    });
    expect(res.json().identidad.suplantacion).toBeUndefined();
  });

  it("pase inválido: 401 sin detalle y el motivo solo en la anotación", async () => {
    const { app, claves, notasVerificador } = await montar();
    const token = await firmar(claves, claimsNegocio({ iat: SEG - 120, exp: SEG - 60 }));
    const res = await conPase(app, token);
    expect(res.statusCode).toBe(401);
    expect(res.body).toBe(JSON.stringify({ error: "Sesión no iniciada." }));
    expect(notasVerificador).toEqual([{ motivo: "caducado" }]);
  });

  it("cabecera con coma: 401 con motivo", async () => {
    const { app, claves, notasAdaptador, notasVerificador } = await montar();
    const token = await firmar(claves, claimsNegocio());
    const res = await conPase(app, `${token}, ${token}`);
    expect(res.statusCode).toBe(401);
    expect(notasAdaptador).toEqual([{ motivo: "cabecera_con_coma" }]);
    expect(notasVerificador).toEqual([]);
  });

  it("cabecera repetida en rawHeaders (mismo nombre, o con otra capitalización): 401", async () => {
    const { app, claves, notasAdaptador, notasVerificador } = await montar();
    const token = await firmar(claves, claimsNegocio());
    const mismo = await peticionCruda(app, ["x-lanzadera-pase", token, "x-lanzadera-pase", token]);
    expect(mismo.status).toBe(401);
    const otra = await peticionCruda(app, ["x-lanzadera-pase", token, "X-Lanzadera-Pase", token]);
    expect(otra.status).toBe(401);
    expect(notasAdaptador).toEqual([
      { motivo: "cabecera_repetida" },
      { motivo: "cabecera_repetida" },
    ]);
    expect(notasVerificador).toEqual([]);
  });

  it("cabecera repetida con un valor vacío, o tres veces con capitalizaciones mezcladas: 401", async () => {
    const { app, claves, notasAdaptador, notasVerificador } = await montar();
    const token = await firmar(claves, claimsNegocio());
    const vacia = await peticionCruda(app, ["x-lanzadera-pase", token, "x-lanzadera-pase", ""]);
    expect(vacia.status).toBe(401);
    const tres = await peticionCruda(app, [
      "x-lanzadera-pase",
      token,
      "X-LANZADERA-PASE",
      token,
      "X-Lanzadera-Pase",
      token,
    ]);
    expect(tres.status).toBe(401);
    expect(notasAdaptador).toEqual([
      { motivo: "cabecera_repetida" },
      { motivo: "cabecera_repetida" },
    ]);
    expect(notasVerificador).toEqual([]);
  });

  it("una sola cabecera por la vía cruda sí vale (la prueba anterior no es vacía)", async () => {
    const { app, claves } = await montar();
    const token = await firmar(claves, claimsNegocio());
    expect((await peticionCruda(app, ["X-Lanzadera-Pase", token])).status).toBe(200);
  });

  it("el administrador general sin permisos pasa; quien no tiene permisos recibe 403 de la aplicación", async () => {
    // La regla de qué permisos bastan es de cada aplicación: aquí se comprueba que el pase
    // le entrega admin_general y los siete booleanos para que la aplique.
    const { claves } = await montar();
    await app?.close();
    const { NINGUN_PERMISO } = await import("../permisos.js");
    const adaptador = crearAdaptadorPase({
      verificador: crearVerificadorPase({
        jwks: claves.jwks,
        aud: "expedientes",
        ahora: () => AHORA,
      }),
      aIdentidad,
      suplantacionPermitida: true,
    });
    app = Fastify();
    registrarAcceso(app, comoResolver(adaptador), []);
    app.addHook("preHandler", async (request, reply) => {
      const i = identidadDe(request);
      const permisos = i?.permisos;
      const bastan =
        i?.admin ||
        (permisos && !permisos.EsUsuarioSinAcceso && Object.values(permisos).some(Boolean));
      if (!bastan) return reply.code(403).send({ error: "Sin permisos." });
    });
    app.get("/api/yo", async () => ({ ok: true }));
    await app.ready();
    const admin = await conPase(
      app,
      await firmar(claves, claimsNegocio({ admin_general: true, permisos: NINGUN_PERMISO })),
    );
    expect(admin.statusCode).toBe(200);
    const nadie = await conPase(
      app,
      await firmar(claves, claimsNegocio({ permisos: NINGUN_PERMISO })),
    );
    expect(nadie.statusCode).toBe(403);
    const sinAcceso = await conPase(
      app,
      await firmar(
        claves,
        claimsNegocio({
          permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true, EsUsuarioSinAcceso: true },
        }),
      ),
    );
    expect(sinAcceso.statusCode).toBe(403);
  });
});

describe("suplantación en el adaptador", () => {
  it("permitida: la identidad es la de la persona vista y el actor viaja aparte", async () => {
    const { app, claves } = await montar();
    const res = await conPase(
      app,
      await firmar(claves, claimsNegocio({ suplantacion: SUPLANTACION_VER })),
    );
    expect(res.statusCode).toBe(200);
    const { identidad } = res.json();
    expect(identidad.usuarioId).toBe("42");
    expect(identidad.suplantacion).toMatchObject({
      actor: { id: "7", nombre: "Admin de prueba" },
      sujeto: { id: "42", nombre: "Persona de prueba" },
      modo: "ver",
    });
  });

  it("con el interruptor apagado: 401 con motivo", async () => {
    const { app, claves, notasAdaptador } = await montar({ suplantacionPermitida: false });
    const res = await conPase(
      app,
      await firmar(claves, claimsNegocio({ suplantacion: SUPLANTACION_VER })),
    );
    expect(res.statusCode).toBe(401);
    expect(res.body).toBe(JSON.stringify({ error: "Sesión no iniciada." }));
    expect(notasAdaptador).toEqual([{ motivo: "suplantacion_desactivada" }]);
  });

  it("con el interruptor apagado, un pase sin suplantación sigue valiendo", async () => {
    const { app, claves } = await montar({ suplantacionPermitida: false });
    expect((await conPase(app, await firmar(claves, claimsNegocio()))).statusCode).toBe(200);
  });

  it.each(["ver", "actuar"])("suplantar (%s) a un administrador general: 401", async (modo) => {
    const { app, claves, notasAdaptador } = await montar();
    const token = await firmar(
      claves,
      claimsNegocio({ admin_general: true, suplantacion: { ...SUPLANTACION_VER, modo } }),
    );
    const res = await conPase(app, token);
    expect(res.statusCode).toBe(401);
    expect(notasAdaptador).toEqual([{ motivo: "suplantacion_de_administrador" }]);
  });

  it("un administrador general sin suplantación pasa", async () => {
    const { app, claves } = await montar();
    expect(
      (await conPase(app, await firmar(claves, claimsNegocio({ admin_general: true })))).statusCode,
    ).toBe(200);
  });
});

describe("la cabecera no aparece en ningún log", () => {
  it("ni en los de petición, ni en los del adaptador y el verificador, ni en lo anotado", async () => {
    const lineas: string[] = [];
    const salida = new Writable({
      write(trozo, _codificacion, listo) {
        lineas.push(String(trozo));
        listo();
      },
    });
    const { app, claves, notasVerificador, notasAdaptador } = await montar({ logger: salida });
    const valido = await firmar(claves, claimsNegocio());
    const caducado = await firmar(claves, claimsNegocio({ iat: SEG - 120, exp: SEG - 60 }));
    const manipulado = manipular(valido, { admin_general: true });
    const conClaimDesconocido = await firmar(claves, claimsNegocio({ nuevo: "x" }));
    const sinFirma = valido.split(".").slice(0, 2).join(".");

    const enviados = [
      valido,
      caducado,
      manipulado,
      conClaimDesconocido,
      sinFirma,
      `${valido},${valido}`,
    ];
    for (const token of enviados) await conPase(app, token);
    await peticionCruda(app, ["x-lanzadera-pase", valido, "x-lanzadera-pase", valido]);

    const registro = lineas.join("");
    expect(lineas.length).toBeGreaterThan(10); // la captura funciona: hay logs de petición
    expect(registro).toContain("cabecera_repetida");
    expect(registro).toContain("caducado");
    expect(registro).toContain("firma_invalida");
    const anotado = JSON.stringify([notasVerificador, notasAdaptador]);
    const secretos = enviados.flatMap((token) => token.split(".")).filter((s) => s.length > 20);
    for (const secreto of [...enviados, ...secretos]) {
      expect(registro).not.toContain(secreto);
      expect(anotado).not.toContain(secreto);
    }
    expect(registro.toLowerCase()).not.toContain("x-lanzadera-pase");
    expect(anotado.toLowerCase()).not.toContain("x-lanzadera-pase");
    expect(anotado).not.toContain("persona@example.invalid");
  });

  it("tampoco cuando la identidad no se puede construir", async () => {
    const claves = await crearClaves();
    const lineas: string[] = [];
    const salida = new Writable({
      write(trozo, _c, listo) {
        lineas.push(String(trozo));
        listo();
      },
    });
    const adaptador = crearAdaptadorPase({
      verificador: crearVerificadorPase({
        jwks: claves.jwks,
        aud: "expedientes",
        ahora: () => AHORA,
      }),
      aIdentidad: () => {
        throw new Error("fallo de la aplicación");
      },
      suplantacionPermitida: true,
    });
    app = Fastify({ logger: { level: "trace", stream: salida } });
    registrarAcceso(app, comoResolver(adaptador), []);
    app.get("/api/yo", async () => ({}));
    await app.ready();
    const token = await firmar(claves, claimsNegocio());
    const res = await conPase(app, token);
    expect(res.statusCode).toBe(500);
    const registro = lineas.join("");
    expect(registro).toContain("fallo de la aplicación");
    expect(registro).not.toContain(token);
    expect(registro).not.toContain(token.split(".")[1] as string);
  });
});
