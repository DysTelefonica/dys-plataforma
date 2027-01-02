import { readFileSync } from "node:fs";
import { elementosDe, loVe, nombreDe, type Pantallas } from "@dys/ui/pantallas";
import { describe, expect, it } from "vitest";
import { DESTINOS, ENTRADAS, rutaDe, rutaDePendiente } from "../src/web/pendientes/destinos.js";
import { PENDIENTES } from "../src/web/pendientes/lista.js";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");
const PANTALLAS: Pantallas = JSON.parse(leer("../src/web/pendientes/pantallas.json"));
const ROLES = ["administrador", "calidad"] as const;

const conDestino = PENDIENTES.flatMap((pendiente) => {
  const destino = DESTINOS[pendiente.clave];
  return destino ? [{ ...pendiente, destino }] : [];
});

/** Capabilities of what a pending action points at, or of its whole screen or tab. */
function capacidades({ pantalla, pestana, marca = [] }: (typeof DESTINOS)[string]): string[] {
  const donde = PANTALLAS[pantalla];
  if (!donde) return [];
  const elementos = elementosDe(donde, pestana);
  const suyos = marca.length ? elementos.filter((e) => marca.includes(nombreDe(e))) : elementos;
  return [...(donde.caps ?? []), ...suyos.flatMap((e) => e.caps ?? [])];
}

describe("cada acción pendiente y su pantalla pintada", () => {
  it("solo conserva el botón desactivado lo que no tiene pantalla por hacer", () => {
    expect(PENDIENTES.filter((p) => !DESTINOS[p.clave]).map((p) => p.clave)).toEqual([
      // They complete «Inicio», its menu and «Consultas», which the web already has.
      "buscar-inicio",
      "lista-irregulares",
      "lista-expedientes",
      "lista-dni",
      "lista-especialidades",
      "lista-empresas",
      "global-campos",
      "global-abrir",
      "eliminar-persona",
      "excel-completo",
      // Nobody opens them: they happen alone.
      "persona-baja-sica",
      "avisos-programar",
      "avisos-quitar",
      "correos-envio",
      "correos-informe-diario",
    ]);
  });

  it("no queda un destino de una acción que ya no está pendiente", () => {
    const claves = new Set(PENDIENTES.map((p) => p.clave));
    expect(Object.keys(DESTINOS).filter((clave) => !claves.has(clave))).toEqual([]);
  });

  it("todo lo que se señala existe, para cada perfil que ve la acción", () => {
    const faltan = conDestino.flatMap(({ clave, roles = ROLES, destino }) => {
      const pantalla = PANTALLAS[destino.pantalla];
      if (!pantalla) return [`${clave}: ${destino.pantalla}`];
      if (destino.pestana && !pantalla.pestanas?.some((p) => p.titulo === destino.pestana)) {
        return [`${clave}: ${destino.pestana}`];
      }
      return roles.flatMap((rol) => {
        const visibles = elementosDe(pantalla, destino.pestana).filter((e) => loVe(rol, e));
        const nombres = new Set(visibles.map(nombreDe));
        return [
          ...(loVe(rol, pantalla) ? [] : [`${clave}: ${rol} no ve ${destino.pantalla}`]),
          ...(destino.marca ?? [])
            .filter((m) => !nombres.has(m))
            .map((m) => `${clave}: ${rol} no ve «${m}»`),
        ];
      });
    });
    expect(faltan).toEqual([]);
  });

  it("lo señalado es de una de sus capacidades", () => {
    const ajenos = conDestino.filter(
      ({ con, destino }) => !capacidades(destino).some((id) => con.includes(id)),
    );
    // The one of the profiles has no control of its own in any screen.
    expect(ajenos.map((p) => p.clave)).toEqual(["solicitudes-propias"]);
  });

  it("cada capacidad pintada y pendiente se señala desde alguna acción", () => {
    const { funciones } = JSON.parse(leer("../paridad.json"));
    const pendientes = Object.keys(funciones).filter((id) =>
      Object.values(funciones[id].comportamientos).some((c) => "pendiente" in (c as object)),
    );
    const pintadas = new Set(
      Object.values(PANTALLAS).flatMap((p) => [p, ...elementosDe(p)].flatMap((e) => e.caps ?? [])),
    );
    const senaladas = new Set(conDestino.flatMap((p) => p.con));
    expect(pendientes.filter((id) => pintadas.has(id) && !senaladas.has(id))).toEqual([]);
  });

  it("cada pantalla de una entrada del menú se abre en la dirección de su entrada", () => {
    const menu = leer("../src/web/secciones.ts");
    for (const [pantalla, ruta] of Object.entries(ENTRADAS)) {
      expect(PANTALLAS[pantalla], pantalla).toBeDefined();
      expect(menu).toContain(`ruta: "${ruta}"`);
    }
  });

  it("la dirección lleva la acción por la que se abre", () => {
    expect(rutaDe("correo")).toBe("/pantallas/correo");
    expect(rutaDePendiente("persona-sica")).toBe("/personal?ver=persona-sica");
    expect(rutaDePendiente("persona-expediente")).toBe(
      "/pantallas/expedientes?ver=persona-expediente&desde=persona",
    );
    expect(rutaDePendiente("eliminar-persona")).toBeUndefined();
  });
});
