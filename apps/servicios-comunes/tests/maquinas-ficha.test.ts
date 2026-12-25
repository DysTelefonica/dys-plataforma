import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { actorDeMaquina } from "../src/server/reglas.js";
import type { Alcance } from "../src/shared/maquinas.js";
import { APLICACIONES } from "./ayudas.js";
import { type Abierto, abrirBanco } from "./maquinas-ayudas.js";
import { crearBaseDeDatos } from "./tablero-ayudas.js";

const COMBINACIONES: Alcance[][] = [
  ["leer"],
  ["actualizar"],
  ["administrar"],
  ["leer", "actualizar"],
  ["leer", "administrar"],
  ["actualizar", "administrar"],
  ["leer", "actualizar", "administrar"],
];

/** Dos barreras independientes: hacen falta dos errores para que una máquina apruebe o rechace. */
describe("la ficha de prueba es solo de personas", () => {
  let bd: BdTemporal<Kysely<Database>>;
  let a: Abierto;
  beforeAll(async () => {
    bd = await crearBaseDeDatos();
    a = await abrirBanco(bd);
  });
  afterAll(async () => {
    await a.cerrar();
    await bd.cerrar();
  });

  it.each(COMBINACIONES.map((c) => [c.join("+"), c] as const))(
    "con %s, la ruta no admite máquinas (antes de mirar la tarea)",
    async (nombre, alcances) => {
      const c = await a.darDeAlta(`ficha-${nombre.replaceAll("+", "-")}`, alcances);
      const res = await a.banco.app.inject({
        method: "POST",
        url: "/api/tareas/1/ficha",
        headers: { authorization: `Bearer ${c.token}` },
        payload: { ronda: 1, resultado: "aprobada", probado: "x" },
      });
      expect([res.statusCode, res.json()]).toEqual([
        403,
        { error: "Esta operación es solo para personas." },
      ]);
    },
  );

  it.each(COMBINACIONES.map((c) => [c.join("+"), c] as const))(
    "con %s, su papel tampoco lo permite",
    (_nombre, alcances) => {
      const actor = actorDeMaquina(
        {
          clientId: "ia",
          nombre: "IA",
          autor: "IA · IA",
          alcances,
          secretoCaducaEn: new Date(),
        },
        APLICACIONES as never,
      );
      expect(actor.puede("enviarFicha", "alfa")).toBe(false);
      expect(actor.puedeEnAlguna("enviarFicha")).toBe(false);
    },
  );
});
