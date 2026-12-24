import { createLogger } from "@dys/registro";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { CABECERA_PASE, crearClaves, entorno, firmarPase } from "./ayudas.js";

const ACTOR = "Actora Prueba77";

describe("registros sin datos personales", () => {
  it("anotan identificadores, papel y modo, nunca nombres ni correos", async () => {
    const lineas: string[] = [];
    const sink = { write: (linea: string) => void lineas.push(linea) };
    const claves = await crearClaves();
    const app = await buildApp(
      loadConfig(
        entorno({
          NODE_ENV: "production",
          LANZADERA_JWKS: JSON.stringify(claves.jwks),
          SUPLANTACION_PERMITIDA: "1",
        }),
      ),
      {
        logger: createLogger({
          serviceName: "prueba",
          environment: "test",
          version: "test",
          level: "DEBUG",
          stdout: sink,
          stderr: sink,
        }),
      },
    );
    const pase = await firmarPase(claves, {
      suplantacion: { actor_id_lanzadera: "77", actor_nombre: ACTOR, modo: "ver" },
    });
    const cabeceras = { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" };
    const yo = await app.inject({ method: "GET", url: "/api/me", headers: cabeceras });
    await app.inject({ method: "POST", url: "/api/otra", headers: cabeceras });
    await app.close();

    // La respuesta sí lleva los nombres: son los que no deben llegar al registro.
    expect(yo.json()).toMatchObject({ name: "Persona Prueba01", impersonation: { actor: ACTOR } });
    const salida = lineas.join("\n");
    expect(salida).not.toContain("Persona Prueba01");
    expect(salida).not.toContain(ACTOR);
    expect(salida).not.toContain("persona@example.invalid");
    const usuarios = lineas.map((l) => JSON.parse(l).user).filter(Boolean);
    expect(usuarios.length).toBeGreaterThan(0);
    for (const usuario of usuarios) {
      expect(usuario).toEqual({
        id: "42",
        roles: [],
        actor_id: "77",
        impersonation_mode: "ver",
      });
    }
  });
});
