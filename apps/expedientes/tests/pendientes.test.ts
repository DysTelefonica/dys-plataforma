import { readFileSync } from "node:fs";
import { elementosDe, loVe, nombreDe, type Pantallas } from "@dys/ui/pantallas";
import { describe, expect, it } from "vitest";
import { DESTINOS, rutaDe, rutaDePendiente } from "../src/web/pendientes/destinos.js";
import { PENDIENTES, pendientesDe, type Rol, rolDe } from "../src/web/pendientes/lista.js";

type Comportamiento = { pruebas?: string[]; pendiente?: number };
type Paridad = {
  funciones: Record<string, { comportamientos: Record<string, Comportamiento> }>;
};

const leer = (ruta: string) => JSON.parse(readFileSync(new URL(ruta, import.meta.url), "utf8"));
const PARIDAD: Paridad = leer("../paridad.json");
const PANTALLAS: Pantallas = leer("../src/web/pendientes/pantallas.json");
const ROLES: readonly Rol[] = ["administrador", "tecnico"];

/** The owner took them out of the web, or decided that it does not write them: they are not promised. */
const SIN_ANUNCIAR = ["EXP-074", "EXP-213", "EXP-216"];

const ids = Object.keys(PARIDAD.funciones);
/** `sin-desglosar`: it is in the web with its proof, and its details are still being compared. */
const faltaAlgo = (id: string) =>
  Object.entries(PARIDAD.funciones[id]?.comportamientos ?? {}).some(
    ([nombre, c]) => c.pendiente !== undefined && nombre !== "sin-desglosar",
  );
const anunciadas = new Set(PENDIENTES.flatMap((p) => p.con));

describe("la lista de pendientes y paridad.json", () => {
  it("anuncia todas las capacidades a las que les falta algo con nombre, salvo las retiradas", () => {
    const sinAnunciar = ids.filter((id) => faltaAlgo(id) && !anunciadas.has(id));
    expect(sinAnunciar).toEqual(SIN_ANUNCIAR);
  });

  it("no anuncia una capacidad ya hecha ni una que no existe", () => {
    expect([...anunciadas].filter((id) => !faltaAlgo(id))).toEqual([]);
  });

  it("lo que solo está sin desglosar tiene algo construido y probado", () => {
    const vacias = ids.filter((id) => {
      const comportamientos = PARIDAD.funciones[id]?.comportamientos ?? {};
      return (
        "sin-desglosar" in comportamientos &&
        !Object.values(comportamientos).some((c) => c.pruebas?.length)
      );
    });
    expect(vacias).toEqual([]);
  });

  it("no repite ninguna clave", () => {
    const claves = PENDIENTES.map((p) => p.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });

  it("los usuarios registrados solo se anuncian a quien puede abrir Entidades", () => {
    const claves = (rol: Rol) => pendientesDe({ lugar: "entidades", rol }).map((p) => p.clave);
    expect(claves("administrador")).toEqual(["usuarios-registrados", "usuario-alta"]);
    expect(claves("tecnico")).toEqual([]);
    expect(rolDe({ perfil: "Consulta" })).toBe("tecnico");
    expect(rolDe({ perfil: "Tramitación" })).toBe("administrador");
    expect(rolDe({ perfil: "Responsable" })).toBe("administrador");
  });
});

describe("cada acción pendiente y su pantalla pintada", () => {
  const conDestino = PENDIENTES.flatMap((pendiente) => {
    const destino = DESTINOS[pendiente.clave];
    return destino ? [{ ...pendiente, destino }] : [];
  });

  it("solo conserva el botón desactivado lo que completa una pantalla que ya existe", () => {
    expect(PENDIENTES.filter((p) => !DESTINOS[p.clave]).map((p) => p.clave)).toEqual([
      "version",
      "tarea-estado-desconocido",
      "perfil-calidad",
      "marca-de-cambios",
      "busqueda-completa",
      "ultimo-cambio",
      "ordinal-e2e",
      "empresas-lista",
    ]);
  });

  it("no queda un destino de una acción que ya no está pendiente", () => {
    const claves = new Set(PENDIENTES.map((p) => p.clave));
    expect(Object.keys(DESTINOS).filter((clave) => !claves.has(clave))).toEqual([]);
  });

  it("todo lo que se señala existe, para cada perfil que ve la acción, y es de su capacidad", () => {
    for (const { clave, con, roles = ROLES, destino } of conDestino) {
      const pantalla = PANTALLAS[destino.pantalla];
      if (!pantalla) throw new Error(`${clave}: no existe ${destino.pantalla}`);
      for (const rol of roles) {
        expect(loVe(rol, pantalla), clave).toBe(true);
        for (const marca of destino.marca ?? []) {
          const suyo = elementosDe(pantalla, destino.pestana).find(
            (e) => loVe(rol, e) && nombreDe(e) === marca,
          );
          expect(
            suyo?.caps?.some((id) => con.includes(id)),
            `${clave}: «${marca}»`,
          ).toBe(true);
        }
      }
    }
  });

  it("cada capacidad pintada y pendiente se señala desde alguna acción", () => {
    const pintadas = new Set(
      Object.values(PANTALLAS).flatMap((p) => [p, ...elementosDe(p)].flatMap((e) => e.caps ?? [])),
    );
    const senaladas = new Set(conDestino.flatMap((p) => p.con));
    expect([...pintadas].filter((id) => faltaAlgo(id) && !senaladas.has(id))).toEqual([]);
  });

  it("la dirección lleva la acción por la que se abre", () => {
    expect(rutaDe("usuarios-registrados")).toBe("/pantallas/usuarios-registrados");
    expect(rutaDePendiente("usuario-alta")).toBe(
      "/pantallas/usuarios-registrados?ver=usuario-alta",
    );
    expect(rutaDePendiente("version")).toBeUndefined();
  });
});
