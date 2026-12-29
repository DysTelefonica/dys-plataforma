import { describe, expect, it } from "vitest";
import { ordenesSchema, ordenSchema, VERSION_ORDENES } from "../ordenes.js";

const ORDEN_BASE = {
  nombre: "listar-elementos",
  explicacion: "Lista los elementos visibles para la persona.",
  cuando: "Cuando quiera consultar los elementos abiertos.",
  parte: "no-conformidades",
  nivel: "leer" as const,
  confirmacionFuerte: false,
  metodo: "GET" as const,
  ruta: "/api/nc-proyecto",
  devuelve: ["application/json"],
  datos: [],
  ejemplo: { ruta: {}, consulta: {} },
  siguientes: [],
};

describe("contrato común de GET /api/ordenes", () => {
  it("acepta partes simples y con guiones, como no-conformidades y administracion-global", () => {
    for (const parte of ["tareas", "no-conformidades", "administracion-global"]) {
      expect(ordenSchema.parse({ ...ORDEN_BASE, parte }).parte).toBe(parte);
    }
    const respuesta = ordenesSchema.parse({
      version: VERSION_ORDENES,
      ordenes: [ORDEN_BASE],
    });
    expect(respuesta.ordenes).toHaveLength(1);
  });

  it("rechaza partes mal formadas o con mayúsculas, guiones dobles o bordes", () => {
    for (const mala of ["", "NoConformidades", "-nc", "nc-", "a--b", "a_b", "a 1"]) {
      expect(ordenSchema.safeParse({ ...ORDEN_BASE, parte: mala }).success, mala).toBe(false);
    }
  });

  it("admite los cinco métodos HTTP del contrato e ignora campos futuros desconocidos", () => {
    for (const metodo of ["GET", "POST", "PATCH", "PUT", "DELETE"] as const) {
      expect(ordenSchema.parse({ ...ORDEN_BASE, metodo }).metodo).toBe(metodo);
    }
    expect(
      ordenesSchema.safeParse({
        version: VERSION_ORDENES,
        ordenes: [{ ...ORDEN_BASE, campoFuturo: true }],
        otroCampo: 123,
      }).success,
    ).toBe(true);
  });
});
