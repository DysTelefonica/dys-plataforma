import { readFileSync } from "node:fs";
import { type Destino, elementosDe, loVe, nombreDe, type Pantallas } from "@dys/ui/pantallas";
import { describe, expect, it } from "vitest";
import type { Me } from "../src/shared/me.js";
import {
  CLAVES_CON_DESTINO,
  destinoDe,
  ENTRADAS,
  rutaDe,
  rutaDePendiente,
} from "../src/web/pendientes/destinos.js";
import { PENDIENTES } from "../src/web/pendientes/lista.js";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");
const PANTALLAS: Pantallas = JSON.parse(leer("../src/web/pendientes/pantallas.json"));
const ROLES: readonly Me["rol"][] = ["administrador", "calidad", "tecnico"];

/** Every pending action with its place, for each profile that sees it. */
const conDestino = PENDIENTES.flatMap(({ clave, con, roles = ROLES }) =>
  roles.flatMap((rol) => {
    const destino = destinoDe(clave, rol);
    return destino ? [{ clave, con, rol, destino }] : [];
  }),
);

/** Capabilities of what a pending action points at, or of its whole screen or tab. */
function capacidades({ pantalla, pestana, marca = [] }: Destino): string[] {
  const donde = PANTALLAS[pantalla];
  if (!donde) return [];
  const elementos = elementosDe(donde, pestana);
  const suyos = marca.length ? elementos.filter((e) => marca.includes(nombreDe(e))) : elementos;
  return [...(donde.caps ?? []), ...suyos.flatMap((e) => e.caps ?? [])];
}

describe("cada acción pendiente y su pantalla pintada", () => {
  it("solo conserva el botón desactivado lo que no tiene pantalla por hacer", () => {
    const sinDestino = PENDIENTES.filter((p) => !CLAVES_CON_DESTINO.includes(p.clave));
    expect(sinDestino.map((p) => p.clave)).toEqual([
      // They complete the menu, the lists, the tree and the records that the web already has.
      "entrar-como",
      "video",
      "informe-publicacion",
      "informe-evolucion",
      "consultar-todas",
      "filtrar-expedientes",
      "abrir-gestion-existente",
      "datos-del-expediente",
      "firma-del-expediente",
      "confirmar-sin-informes",
      "sin-correos",
      "fecha-maxima",
      "oferta-fecha-origen",
      "oferta-tipo-activo",
      "oferta-sin-cambios",
      "actualizar-suministradores",
      "tecnico-datos",
      "tecnico-responsables",
      "tecnico-oferta",
      "tecnico-suministradores",
      "recordar-vista",
      "generar-informe",
      "alcance-cambios",
      "hay-informe",
      "eliminar-riesgo",
      "informe-riesgo",
      "elegir-riesgo-tipo",
      // Nobody presses these: they happen alone.
      "avisar-retipificacion",
      "avisar-aceptacion-retirada",
      "avisar-decision",
      "avisar-materializacion",
      // The library and the task trays are already in the web.
      "uso-tipo",
      "eliminar-tipo",
      "recalcular-tecnico",
      "filtrar-tareas",
      // They happen alone in the publication.
      "avisar-propuesta",
      "avisar-rechazo",
      "recalcular-al-publicar",
      "correo-publicacion",
    ]);
  });

  it("no queda un destino de una acción que ya no está pendiente", () => {
    const claves = new Set(PENDIENTES.map((p) => p.clave));
    expect(CLAVES_CON_DESTINO.filter((clave) => !claves.has(clave))).toEqual([]);
  });

  it("todo lo que se señala existe, para cada perfil que ve la acción", () => {
    const faltan = conDestino.flatMap(({ clave, rol, destino }) => {
      const pantalla = PANTALLAS[destino.pantalla];
      if (!pantalla) return [`${clave}: ${destino.pantalla}`];
      if (destino.pestana && !pantalla.pestanas?.some((p) => p.titulo === destino.pestana)) {
        return [`${clave}: ${destino.pestana}`];
      }
      const visibles = elementosDe(pantalla, destino.pestana).filter((e) => loVe(rol, e));
      const nombres = new Set(visibles.map(nombreDe));
      return [
        ...(loVe(rol, pantalla) ? [] : [`${clave}: ${rol} no ve ${destino.pantalla}`]),
        ...(destino.marca ?? [])
          .filter((m) => !nombres.has(m))
          .map((m) => `${clave}: ${rol} no ve «${m}»`),
      ];
    });
    expect(faltan).toEqual([]);
  });

  it("lo señalado es de una de sus capacidades", () => {
    const ajenos = conDestino.filter(
      ({ con, destino }) => !capacidades(destino).some((id) => con.includes(id)),
    );
    // Its button is in the tree: it opens the whole record, empty.
    expect([...new Set(ajenos.map((p) => p.clave))]).toEqual(["nuevo-riesgo"]);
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

  it("cada pantalla con dirección propia se abre en una que la web tiene", () => {
    const app = leer("../src/web/App.tsx");
    for (const [pantalla, ruta] of Object.entries(ENTRADAS)) {
      expect(PANTALLAS[pantalla], pantalla).toBeDefined();
      expect(app).toContain(`path="${ruta}"`);
    }
  });

  it("la dirección lleva la acción por la que se abre y a dónde se vuelve", () => {
    expect(rutaDe("plan")).toBe("/pantallas/plan");
    expect(rutaDePendiente("editar-plan", "calidad", { gestion: "1" })).toBe(
      "/pantallas/plan?ver=editar-plan&gestion=1",
    );
    expect(rutaDePendiente("aprobar-aceptacion", "calidad", { gestion: "1", riesgo: "101" })).toBe(
      "/pantallas/riesgo?ver=aprobar-aceptacion&gestion=1&riesgo=101",
    );
    expect(rutaDePendiente("indicador-calcular", "calidad")).toBe(
      "/indicadores?ver=indicador-calcular",
    );
    expect(rutaDePendiente("video", "calidad")).toBeUndefined();
  });

  it("la publicación es la de cada perfil, y sin su gestión solo se pinta", () => {
    expect(rutaDe("publicacion", { gestion: "7" })).toBe("/gestiones/7/publicacion");
    expect(rutaDe("publicacion")).toBe("/pantallas/publicacion");
    expect(destinoDe("evidencia-suministradores", "calidad")).toMatchObject({
      pantalla: "publicacion",
      pestana: "Suministradores",
    });
    expect(destinoDe("evidencia-suministradores", "tecnico")).toMatchObject({
      pantalla: "publicacion-tecnico",
      pestana: "Sol. riesgos suministradores",
    });
  });
});
