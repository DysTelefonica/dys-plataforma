import { channel } from "node:diagnostics_channel";
import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { crearLanzadera, permisos } from "../scripts/cert/pases.js";
import { crearApp } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/* Lo que tiene que cumplir toda ruta que escribe, también las que se añadan. */

type Escritura = { method: "POST" | "PUT" | "PATCH" | "DELETE"; url: string };

/** Lo propio de cada persona: también lo escribe quien solo consulta. */
const DE_CADA_PERSONA = [
  "POST /api/avisos/:id/leido",
  "PUT /api/catalogo/respuestas/:funcionId",
  "PUT /api/catalogo/terminado",
  "PUT /api/preferencias/mostrar-estado",
];

const lanzadera = crearLanzadera();
const escrituras: Escritura[] = [];
let bd: BdTemporal;
let app: FastifyInstance;

beforeAll(async () => {
  bd = await crearBd();
  // Fastify avisa de cada instancia antes de que tenga rutas.
  const creada = (mensaje: unknown) => {
    const { fastify } = mensaje as { fastify: FastifyInstance };
    fastify.addHook("onRoute", ({ method, url }) => {
      for (const m of [method].flat()) {
        if (!["GET", "HEAD", "OPTIONS"].includes(m)) {
          escrituras.push({ method: m as Escritura["method"], url });
        }
      }
    });
  };
  const canal = channel("fastify.initialization");
  canal.subscribe(creada);
  try {
    app = await crearApp(bd, {
      lanzadera: { jwks: lanzadera.jwks, suplantacionPermitida: false },
    });
  } finally {
    canal.unsubscribe(creada);
  }
});
afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
});

const pedir = ({ method, url }: Escritura, headers: Record<string, string>) =>
  app.inject({ method, url: url.replace(/:\w+/g, "1"), headers, payload: {} });
const nombre = ({ method, url }: Escritura) => `${method} ${url}`;

describe("toda ruta que escribe", () => {
  it("se encuentra", () => {
    expect(escrituras.length).toBeGreaterThan(35);
    expect(escrituras.map(nombre)).toEqual(expect.arrayContaining(DE_CADA_PERSONA));
  });

  it("rechaza lo que viene de otra web, aunque quien lo pide lo administre todo", async () => {
    for (const ruta of escrituras) {
      const res = await pedir(ruta, {
        ...lanzadera.pase({ admin_general: true }),
        "sec-fetch-site": "cross-site",
      });
      expect([nombre(ruta), res.statusCode, res.json()]).toEqual([
        nombre(ruta),
        403,
        { error: "Petición rechazada: viene de otro sitio." },
      ]);
    }
  });

  it("rechaza a quien solo consulta, salvo lo propio de cada persona", async () => {
    const permitidas: string[] = [];
    for (const ruta of escrituras) {
      const { statusCode } = await pedir(
        ruta,
        lanzadera.pase({ permisos: permisos("EsUsuarioTecnico") }),
      );
      if (statusCode !== 403) permitidas.push(nombre(ruta));
    }
    expect(permitidas.sort()).toEqual([...DE_CADA_PERSONA].sort());
  });
});

describe("la dirección de la web", () => {
  it("cuelga de /expedientes/ si no se dice otra cosa, al compilarla y en la imagen", async () => {
    vi.stubEnv("BASE_WEB", undefined);
    vi.resetModules();
    const { default: config } = await import("../vite.config.js");
    vi.unstubAllEnvs();
    expect(config).toMatchObject({ base: "/expedientes/" });
    const dockerfile = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
    expect(dockerfile).toMatch(/^ARG BASE_WEB=\/expedientes\/$/m);
  });
});
