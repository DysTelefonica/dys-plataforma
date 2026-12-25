import { describe, expect, it } from "vitest";
import { ejecutar } from "../src/cli/ejecutar.js";

/* El secreto viaja a la dirección configurada: solo por https, o por http dentro del mismo equipo. */

async function cli(args: string[], url: string) {
  const pedidas: string[] = [];
  let out = "";
  let err = "";
  const codigo = await ejecutar(args, {
    env: {
      DESARROLLO_URL: url,
      DESARROLLO_CLIENT_ID: "ia-lector",
      DESARROLLO_CLIENT_SECRET: "secreto-de-ejemplo-0123456789",
    },
    fetch: async (u) => {
      pedidas.push(String(u));
      return new Response("{}", { status: 503, headers: { "content-type": "application/json" } });
    },
    out: (t) => {
      out += t;
    },
    err: (t) => {
      err += t;
    },
    ahora: () => new Date("2026-12-15T10:00:00.000Z"),
    variablesCss: "",
  });
  return { codigo, out, err, pedidas };
}

describe("dirección del servicio", () => {
  it.each([
    "http://servidor.example/desarrollo",
    "http://localhost.servidor.example/desarrollo",
    "http://localhost@servidor.example/desarrollo",
  ])("%s se rechaza con código 2, lo explica y no envía nada", async (url) => {
    const r = await cli(["resumen"], url);
    expect(r.codigo).toBe(2);
    expect(r.err).toContain("DESARROLLO_URL debe empezar por https://");
    expect(r.err).toContain("el secreto viajaría sin cifrar");
    expect(r.pedidas).toEqual([]);
  });

  it.each([
    "http://localhost:8000/desarrollo",
    "http://127.0.0.1:8000/desarrollo",
    "http://[::1]:8000/desarrollo",
    "https://servidor.example/desarrollo",
  ])("%s se admite: pide el token ahí", async (url) => {
    const r = await cli(["resumen"], url);
    expect(r.pedidas).toEqual([`${url}/api/token`]);
  });

  it("comprobar falla en ese paso y no prueba la conexión", async () => {
    const r = await cli(["comprobar"], "http://servidor.example/desarrollo");
    expect(r.codigo).toBe(1);
    expect(r.out).toContain("FALLA  DESARROLLO_URL: debe empezar por https://");
    expect(r.pedidas).toEqual([]);
  });
});
