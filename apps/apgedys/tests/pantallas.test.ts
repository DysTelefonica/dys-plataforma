import { readFileSync } from "node:fs";
import { elementosDe, loVe, nombreDe, type Pantallas } from "@dys/ui/pantallas";
import { describe, expect, it } from "vitest";
import { DESTINOS, ENTRADAS, rutaDe, rutaDePendiente } from "../src/web/pendientes/destinos.js";
import { PENDIENTES, type Pendiente } from "../src/web/pendientes/lista.js";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");
const PANTALLAS: Pantallas = JSON.parse(leer("../src/web/pendientes/pantallas.json"));
const ROLES = ["administrador", "calidad", "economia", "secretaria", "tecnico"] as const;

/** The capabilities that an action announces. */
const capacidadesDe = (p: Pendiente) => p.cubre.map((c) => c.split("/")[0] ?? "");

const conDestino = PENDIENTES.flatMap((pendiente) => {
  const destino = DESTINOS[pendiente.clave];
  return destino ? [{ ...pendiente, destino }] : [];
});

/**
 * Capabilities of the screen that a pending action points at. A button that opens something has the capability of what
 * it opens, and the action may be a behaviour of the screen where the button is: any of the two counts.
 */
function capacidades({ pantalla }: (typeof DESTINOS)[string]): string[] {
  const donde = PANTALLAS[pantalla];
  return donde ? [donde, ...elementosDe(donde)].flatMap((e) => e.caps ?? []) : [];
}

describe("cada acción pendiente y su pantalla pintada", () => {
  it("solo conserva el botón desactivado lo que no tiene pantalla por hacer", () => {
    expect(PENDIENTES.filter((p) => !DESTINOS[p.clave]).map((p) => p.clave)).toEqual([
      // They complete «Inicio», which the web already has.
      "ver-cuantas-tareas-hay-pendientes-en-cada-apartado",
      "actualizar-los-contadores",
      "ver-la-version-de-la-aplicacion",
      "avisar-de-los-expedientes-que-pueden-pasar-a-historico",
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
        // A sentence is never marked.
        const visibles = elementosDe(pantalla, destino.pestana).filter(
          (e) => loVe(rol, e) && !("texto" in e),
        );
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

  it("la pantalla es de una de sus capacidades", () => {
    const ajenos = conDestino.filter(
      (p) => !capacidades(p.destino).some((id) => capacidadesDe(p).includes(id)),
    );
    // «Inicio» opens them already filtered: they are of its own capability.
    expect(ajenos.map((p) => p.clave)).toEqual([
      "ver-las-solicitudes-por-realizar",
      "ver-las-solicitudes-por-enviar",
      "ver-las-ofertas-por-registrar",
      "ver-las-ofertas-pendientes-de-visado-de-calidad",
      "ver-las-facturas-de-otros-comerciales-pendientes-de-visado",
    ]);
  });

  it("cada capacidad pintada y pendiente se señala desde alguna acción", () => {
    const { funciones } = JSON.parse(leer("../paridad.json"));
    const pendientes = Object.keys(funciones).filter((id) =>
      Object.values(funciones[id].comportamientos).some((c) => "pendiente" in (c as object)),
    );
    const pintadas = new Set(
      Object.values(PANTALLAS).flatMap((p) => [p, ...elementosDe(p)].flatMap((e) => e.caps ?? [])),
    );
    const senaladas = new Set(conDestino.flatMap(capacidadesDe));
    expect(pendientes.filter((id) => pintadas.has(id) && !senaladas.has(id))).toEqual([]);
  });

  it("cada pantalla de una entrada del menú se abre en la dirección de su entrada", () => {
    const menu = leer("../src/web/pendientes/lista.ts");
    for (const [pantalla, ruta] of Object.entries(ENTRADAS)) {
      expect(PANTALLAS[pantalla], pantalla).toBeDefined();
      expect(menu).toContain(`ruta: "${ruta}"`);
    }
  });

  it("la dirección lleva la acción por la que se abre", () => {
    expect(rutaDe("pedido")).toBe("/pantallas/pedido");
    expect(rutaDe("pedido", { desde: "tareas-pedidos" })).toBe(
      "/pantallas/pedido?desde=tareas-pedidos",
    );
    expect(rutaDePendiente("consultar-el-historial-del-dpd")).toBe(
      "/dpd?ver=consultar-el-historial-del-dpd",
    );
    expect(rutaDePendiente("actualizar-los-contadores")).toBeUndefined();
  });
});
