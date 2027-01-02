import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PENDIENTES, pendientesDe, SECCIONES, seccionesPara } from "../src/web/pendientes/lista.js";

type Paridad = { funciones: Record<string, { comportamientos: Record<string, object> }> };

const paridad: Paridad = JSON.parse(
  readFileSync(new URL("../paridad.json", import.meta.url), "utf8"),
);
const pendientes = Object.entries(paridad.funciones).flatMap(([id, funcion]) =>
  Object.entries(funcion.comportamientos)
    .filter(([, comportamiento]) => "pendiente" in comportamiento)
    .map(([nombre]) => `${id}/${nombre}`),
);
const anunciados = PENDIENTES.flatMap((p) => p.cubre);

describe("la lista de pendientes y paridad.json", () => {
  it("anuncia todo lo que falta", () => {
    expect(pendientes.filter((c) => !anunciados.includes(c))).toEqual([]);
  });

  it("no anuncia nada ya hecho ni que no exista", () => {
    expect(anunciados.filter((c) => !pendientes.includes(c))).toEqual([]);
  });

  it("no repite ninguna clave ni anuncia dos veces lo mismo", () => {
    const claves = PENDIENTES.map((p) => p.clave);
    expect(new Set(claves).size).toBe(claves.length);
    expect(new Set(anunciados).size).toBe(anunciados.length);
  });

  it("cada elemento está en una página que quien puede verlo tiene en el menú", () => {
    const roles = ["administrador", "calidad", "economia", "secretaria", "tecnico"] as const;
    for (const rol of roles) {
      const rutas = ["/", ...seccionesPara(rol).map((s) => s.ruta)];
      for (const p of PENDIENTES) {
        if (p.roles && !p.roles.includes(rol)) continue;
        expect(rutas, `${p.clave} para ${rol}`).toContain(p.ruta);
      }
    }
    for (const s of SECCIONES) {
      expect(PENDIENTES.filter((p) => p.ruta === s.ruta).length, s.ruta).toBeGreaterThan(0);
    }
  });
});

const claves = (ruta: string, rol: Parameters<typeof pendientesDe>[1]) =>
  pendientesDe(ruta, rol).map((p) => p.clave);

describe("las condiciones de perfil que aplica el Access", () => {
  it("el visado de Calidad solo lo ven Administrador y Calidad", () => {
    const con = (rol: Parameters<typeof seccionesPara>[0]) =>
      seccionesPara(rol).some((s) => s.ruta === "/visado");
    expect([con("administrador"), con("calidad")]).toEqual([true, true]);
    expect([con("economia"), con("secretaria"), con("tecnico")]).toEqual([false, false, false]);
    expect(claves("/visado", "tecnico")).toEqual([]);
  });

  it("Economía no visa como técnico", () => {
    expect(claves("/facturas", "tecnico")).toContain(
      "visar-una-factura-y-puntuar-al-suministrador",
    );
    expect(claves("/facturas", "economia")).not.toContain(
      "visar-una-factura-y-puntuar-al-suministrador",
    );
  });

  it("las provisiones las mantienen solo Economía y Administrador", () => {
    const alta = "dar-de-alta-una-provision-entre-dos-fechas";
    expect(claves("/provisiones", "economia")).toContain(alta);
    expect(claves("/provisiones", "calidad")).not.toContain(alta);
  });

  it("el Técnico no cambia los datos fijos de la solicitud de oferta", () => {
    const guardar = "guardar-la-unidad-los-dias-de-pago-y-el-texto";
    expect(claves("/datos-cartas", "economia")).toContain(guardar);
    expect(claves("/datos-cartas", "tecnico")).not.toContain(guardar);
  });
});
