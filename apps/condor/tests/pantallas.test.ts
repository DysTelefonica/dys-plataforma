import { readFileSync } from "node:fs";
import { elementosDe, loVe, nombreDe, type Pantallas } from "@dys/ui/pantallas";
import { describe, expect, it } from "vitest";
import { DESTINOS, rutaDe, rutaDePendiente, salidaDe } from "../src/web/pendientes/destinos.js";
import { PENDIENTES } from "../src/web/pendientes/lista.js";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");
const PANTALLAS: Pantallas = JSON.parse(leer("../src/web/pendientes/pantallas.json"));
const ROLES = ["administrador", "calidad", "tecnico"] as const;

const conDestino = PENDIENTES.flatMap((pendiente) => {
  const destino = DESTINOS[pendiente.clave];
  return destino ? [{ ...pendiente, destino }] : [];
});

/** Capabilities of what a pending action points at, or of its whole screen. */
function capacidades({ pantalla, marca = [] }: (typeof DESTINOS)[string]): string[] {
  const donde = PANTALLAS[pantalla];
  if (!donde) return [];
  const elementos = elementosDe(donde);
  const suyos = marca.length ? elementos.filter((e) => marca.includes(nombreDe(e))) : elementos;
  return [...(donde.caps ?? []), ...suyos.flatMap((e) => e.caps ?? [])];
}

describe("cada acción pendiente y su pantalla pintada", () => {
  it("solo conserva el botón desactivado lo que no tiene pantalla por hacer", () => {
    const deLosDatos = ["datos", "bloque"];
    const sinPantalla = PENDIENTES.filter(
      (p) => !DESTINOS[p.clave] && !p.lugares.some((lugar) => deLosDatos.includes(lugar)),
    );
    expect(sinPantalla.map((p) => p.clave)).toEqual([
      // They complete the record, which the web already has: they only ask for confirmation or for a file.
      "avanzar",
      "avanzar-desarrollo",
      "aceptar-tecnica",
      "exportar-borrador",
      "aprobar-rac",
      "importar-rac",
      "generar-pdf",
      "adjuntar-firmado",
      "deshacer-fase",
      "deshacer-revision",
      "reabrir",
      "corregir-motivo",
      "deshacer-rechazo",
      "eliminar",
      "eliminar-adjunto",
      // Nobody opens them: they happen alone.
      "correo-fase",
      "correo-deshacer",
      "correo-rechazo",
      "correo-eliminar",
      "anotar-cambios",
      "anotar-errores",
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
      return roles.flatMap((rol) => {
        const visibles = elementosDe(pantalla).filter((e) => loVe(rol, e));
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
    expect(ajenos.map((p) => p.clave)).toEqual([]);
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

  it("todas las pantallas se abren desde alguna acción", () => {
    const abiertas = new Set(conDestino.map((p) => p.destino.pantalla));
    expect(Object.keys(PANTALLAS).filter((clave) => !abiertas.has(clave))).toEqual([]);
  });
});

describe("direcciones", () => {
  it("la de una pantalla lleva la acción por la que se abre", () => {
    expect(rutaDe("peticion")).toBe("/pantallas/peticion");
    expect(rutaDe("solicitud-nueva", { desde: "peticion" })).toBe(
      "/pantallas/solicitud-nueva?desde=peticion",
    );
    expect(rutaDePendiente("rechazar")).toBe("/pantallas/rechazar-condor?ver=rechazar");
    expect(rutaDePendiente("eliminar")).toBeUndefined();
  });

  it("se vuelve a la misma ficha o lista, y solo a pantallas de la web", () => {
    expect(salidaDe("/solicitudes/1002?texto=PC")).toEqual({
      destino: "/solicitudes/1002?texto=PC",
      nombre: "la solicitud",
    });
    expect(salidaDe("/peticiones")?.nombre).toBe("Peticiones");
    for (const ruta of ["/pantallas/peticion", "//otro.invalid", "/solicitudesx", "", 1, null]) {
      expect(salidaDe(ruta), String(ruta)).toBeUndefined();
    }
  });
});
