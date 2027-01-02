import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Contexto, PENDIENTES, pendientesDe } from "../src/web/pendientes/lista.js";

type Paridad = { funciones: Record<string, { comportamientos: Record<string, object> }> };

const paridad: Paridad = JSON.parse(
  readFileSync(new URL("../paridad.json", import.meta.url), "utf8"),
);
const ids = Object.keys(paridad.funciones);
const falta = (id: string) =>
  Object.values(paridad.funciones[id]?.comportamientos ?? {}).some((c) => "pendiente" in c);
const anunciadas = new Set<string>(PENDIENTES.flatMap((p) => p.con));

describe("la lista de pendientes y paridad.json", () => {
  it("tiene todas las capacidades a las que les falta algo", () => {
    expect(ids.filter((id) => falta(id) && !anunciadas.has(id))).toEqual([]);
  });

  it("no anuncia una capacidad ya hecha ni una que no existe", () => {
    expect([...anunciadas].filter((id) => !ids.includes(id) || !falta(id))).toEqual([]);
  });

  it("no repite ninguna clave", () => {
    const claves = PENDIENTES.map((p) => p.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });
});

const claves = (contexto: Contexto) => pendientesDe(contexto).map((p) => p.clave);

describe("las condiciones de perfil y de estado", () => {
  it("la aceptación y la retirada se deciden solo si están propuestas, y las decide Calidad", () => {
    const ficha = (rol: Contexto["rol"], ...situaciones: Contexto["situaciones"] & {}) =>
      claves({ lugar: "aceptacion", rol, activa: true, situaciones });
    expect(ficha("calidad")).not.toContain("aprobar-aceptacion");
    expect(ficha("calidad", "aceptacionPorVisar")).toContain("aprobar-aceptacion");
    expect(ficha("tecnico", "aceptacionPorVisar")).not.toContain("aprobar-aceptacion");
    expect(ficha("calidad", "retiradaPorVisar", "retirado")).toContain("aprobar-retirada");
    expect(ficha("tecnico", "retirado")).toContain("deshacer-retirada");
    expect(ficha("tecnico", "retirado", "retiradaAprobada")).not.toContain("deshacer-retirada");
    expect(ficha("tecnico")).toContain("proponer-retirada");
    expect(ficha("tecnico", "retirado")).not.toContain("proponer-retirada");
    expect(ficha("tecnico", "materializado")).toContain("editar-materializacion");
    expect(ficha("tecnico")).not.toContain("editar-materializacion");
  });

  it("en una edición que no es la activa no se ofrece ningún cambio", () => {
    for (const lugar of ["edicion", "riesgo", "plan", "accion", "aceptacion"] as const) {
      const cambios = claves({ lugar, rol: "calidad", activa: false }).filter(
        (c) => !["generar-informe", "alcance-cambios", "hay-informe", "informe-riesgo"].includes(c),
      );
      expect(cambios, lugar).toEqual([]);
    }
  });

  it("proponer la publicación es del Técnico; rechazar y publicar, de Calidad", () => {
    const publicacion = (rol: Contexto["rol"]) => claves({ lugar: "publicacion", rol });
    expect(publicacion("tecnico")).toContain("proponer");
    expect(publicacion("tecnico")).not.toContain("publicar");
    expect(publicacion("calidad")).toContain("publicar");
    expect(publicacion("calidad")).not.toContain("proponer");
  });

  it("cada categoría de las tareas tiene su decisión", () => {
    const categoria = (rol: Contexto["rol"], clave: Contexto["categoria"]) =>
      claves({ lugar: "categoria", rol, categoria: clave });
    expect(categoria("calidad", "RIESGOSACEPTADOSPORVISAR")).toContain("visar-tarea");
    expect(categoria("calidad", "RIESGOSMATERIALIZADOSPORDECIDIR")).toContain("decidir-nc");
    expect(categoria("tecnico", "RIESGOSRETIRADOSRECHAZADOS")).toEqual([
      "detalle-riesgo-rechazado",
    ]);
  });
});
