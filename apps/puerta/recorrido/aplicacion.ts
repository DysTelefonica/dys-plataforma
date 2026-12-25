import type { AddressInfo } from "node:net";
import {
  crearAdaptadorPase,
  crearVerificadorPase,
  exigirEscrituraPermitida,
  type PaseVerificado,
  registrarAcceso,
} from "@dys/identidad";
import Fastify from "fastify";

export type Jwks = Parameters<typeof crearVerificadorPase>[0]["jwks"];
export type Llegada = { metodo: string; url: string; cookie?: string; pase?: string };

/**
 * La aplicación más pequeña que cumple el contrato de entrada: sin login, verifica el pase con `@dys/identidad` y
 * devuelve quién cree que es la persona. Anota todo lo que le llega.
 */
export async function crearAplicacion(jwks: Jwks, aud: string) {
  const llegadas: Llegada[] = [];
  const motivos: string[] = [];
  const pases = new WeakMap<object, PaseVerificado>();
  let desfaseMs = 0;
  const verificadorCon = (claves: Jwks) =>
    crearVerificadorPase({
      jwks: claves,
      aud,
      ahora: () => new Date(Date.now() + desfaseMs),
    });
  let verificador = verificadorCon(jwks);

  const app = Fastify({ logger: false });
  app.addHook("onRequest", async (request) => {
    const pase = request.headers["x-lanzadera-pase"];
    llegadas.push({
      metodo: request.method,
      url: request.url,
      ...(request.headers.cookie ? { cookie: request.headers.cookie } : {}),
      ...(typeof pase === "string" ? { pase } : {}),
    });
  });
  registrarAcceso(
    app,
    crearAdaptadorPase({
      verificador: { verificar: (token) => verificador.verificar(token) },
      suplantacionPermitida: true,
      alAnotar: ({ motivo }) => void motivos.push(motivo),
      aIdentidad: (pase) => {
        const sujeto = { id: String(pase.sub), nombre: pase.nombre };
        const s = pase.suplantacion;
        const identidad = {
          usuarioId: sujeto.id,
          nombre: sujeto.nombre,
          ...(s
            ? {
                suplantacion: {
                  actor: { id: String(s.actor_id_lanzadera), nombre: s.actor_nombre },
                  sujeto,
                  modo: s.modo,
                },
              }
            : {}),
        };
        pases.set(identidad, pase);
        return identidad;
      },
    }),
    [],
  );
  app.addHook("onRequest", exigirEscrituraPermitida);
  app.get("/api/healthz", async () => ({ status: "ok" }));
  app.route({
    method: ["GET", "POST"],
    url: "/api/yo",
    handler: async (request) => {
      const pase = request.identidad ? pases.get(request.identidad) : undefined;
      return {
        ...request.identidad,
        adminGeneral: pase?.admin_general,
        permisos: pase?.permisos ?? Object.fromEntries(pase?.permisos_por_aplicacion ?? []),
      };
    },
  });
  await app.listen({ port: 0, host: "0.0.0.0" });

  return {
    puerto: (app.server.address() as AddressInfo).port,
    llegadas,
    /** Por qué ha rechazado pases. */
    motivos,
    /** Lo que hace una aplicación al reiniciarse con otro `jwks.json`. */
    cambiarClaves: (claves: Jwks) => {
      verificador = verificadorCon(claves);
    },
    adelantarReloj: (ms: number) => {
      desfaseMs = ms;
    },
    cerrar: () => app.close(),
  };
}
export type Aplicacion = Awaited<ReturnType<typeof crearAplicacion>>;
