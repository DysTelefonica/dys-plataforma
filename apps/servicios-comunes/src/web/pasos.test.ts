import { describe, expect, it } from "vitest";
import { PASOS } from "../shared/pasos";
import { COLUMNAS } from "../shared/tablero";
import { esColumnaFinal, explicarDestino, pasosDesde } from "./pasos";
import {
  capacidades,
  explicarSoltar,
  puedeAnadirOlvidado,
  puedeMover,
  puedeProbarTarea,
  puedeRetirarPantallazo,
} from "./permisos";

describe("pasos permitidos", () => {
  it("ofrece desde cada columna solo los pasos de la regla", () => {
    expect(pasosDesde("backlog").map((p) => p.a)).toEqual(["planificada", "descartada"]);
    expect(pasosDesde("planificada").map((p) => p.a)).toEqual(["desarrollo"]);
    expect(pasosDesde("desarrollo").map((p) => p.a)).toEqual(["prueba"]);
    expect(pasosDesde("rechazada").map((p) => p.a)).toEqual(["desarrollo"]);
    for (const c of ["prueba", "aprobada", "descartada"] as const) {
      expect(pasosDesde(c)).toEqual([]);
    }
  });

  it("sale de la tabla compartida con el servidor: cada paso de movimiento está, y ninguno más", () => {
    const deLaTabla = PASOS.filter((p) => p.via !== "ficha").map((p) => `${p.de}>${p.a}`);
    const ofrecidos = COLUMNAS.flatMap((c) => pasosDesde(c).map((p) => `${c}>${p.a}`));
    expect(ofrecidos.sort()).toEqual(deLaTabla.sort());
  });

  it("pide los campos de cada paso", () => {
    expect(pasosDesde("backlog")[0]?.campos).toEqual(["fecha", "motivo"]);
    expect(pasosDesde("backlog")[1]?.campos).toEqual(["motivo"]);
    expect(pasosDesde("planificada")[0]?.campos).toContain("issue");
  });

  it("un destino no válido nombra los permitidos", () => {
    expect(explicarDestino("backlog", "desarrollo")).toEqual({
      permitido: false,
      mensaje:
        "No se puede pasar de «Propuestas» a «En desarrollo». Desde aquí solo a «Planificadas» o «Descartadas».",
    });
    expect(explicarDestino("backlog", "planificada")).toEqual({ permitido: true });
  });

  it("de «Para prueba» no se arrastra: remite a la ficha", () => {
    const e = explicarDestino("prueba", "aprobada");
    expect(e.permitido).toBe(false);
    expect(e.permitido ? "" : e.mensaje).toContain("ficha de prueba");
  });

  it("las columnas finales no admiten movimientos", () => {
    expect(explicarDestino("aprobada", "backlog")).toEqual({
      permitido: false,
      mensaje:
        "No se puede pasar de «Aprobadas» a «Propuestas». Esta tarea ya no admite movimientos.",
    });
    expect(COLUMNAS.filter(esColumnaFinal)).toEqual(["aprobada", "descartada"]);
  });
});

const me = (extra: object = {}) => ({
  name: "Persona Prueba01",
  adminGeneral: false,
  permisosPorAplicacion: {},
  datosReales: false,
  aplicaciones: [{ clave: "alfa", nombre: "Alfa", repositorio: "org-ejemplo/repo-alfa" }],
  ...extra,
});

describe("capacidades por papel y suplantación", () => {
  it("soltar una tarjeta pide el mismo permiso que el botón de mover", () => {
    const persona = (adminGeneral: boolean) =>
      capacidades({
        name: "Persona Prueba01",
        adminGeneral,
        permisosPorAplicacion: {},
        datosReales: false,
        aplicaciones: [
          { clave: "alfa", nombre: "Aplicación Alfa", repositorio: "org-ejemplo/repo-alfa" },
        ],
      });
    const tarea = { aplicacionActiva: true, columna: "backlog" } as const;
    expect(explicarSoltar(persona(true), tarea, "planificada")).toEqual({ permitido: true });
    expect(explicarSoltar(persona(false), tarea, "planificada")).toEqual({
      permitido: false,
      mensaje: "No tiene permiso para mover esta tarea.",
    });
    expect(
      explicarSoltar(persona(true), { ...tarea, aplicacionActiva: false }, "planificada").permitido,
    ).toBe(false);
  });

  it("el tramitador escribe pero no administra", () => {
    const c = capacidades(me());
    expect(c).toMatchObject({
      papel: "tramitador",
      puedeEscribir: true,
      puedeAdministrar: false,
      puedeProbar: true,
    });
  });

  it("sin papel no hay nada que hacer", () => {
    const c = capacidades(me({ aplicaciones: [] }));
    expect(c).toMatchObject({ papel: "ninguno", puedeEscribir: false, puedeProbar: false });
  });

  it("en solo lectura no se escribe", () => {
    const c = capacidades(me({ adminGeneral: true, impersonation: { actor: "A", mode: "ver" } }));
    expect(c).toMatchObject({ puedeEscribir: false, puedeAdministrar: false, puedeProbar: false });
  });

  it("en «actuar» se escribe con confirmación, y la ficha nunca", () => {
    const c = capacidades(
      me({ adminGeneral: true, impersonation: { actor: "A", mode: "actuar" } }),
    );
    expect(c).toMatchObject({ puedeEscribir: true, confirmaActuar: true, puedeProbar: false });
    expect(puedeMover(c, { aplicacionActiva: true, columna: "backlog" })).toBe(true);
    expect(puedeProbarTarea(c, { aplicacionActiva: true, columna: "prueba" })).toBe(false);
  });

  it("un enlace olvidado en una ronda cerrada solo lo añade la administración general, y con la aplicación activa", () => {
    const admin = capacidades(me({ adminGeneral: true }));
    const tramitador = capacidades(me());
    for (const columna of ["rechazada", "aprobada", "desarrollo"] as const) {
      expect(puedeAnadirOlvidado(admin, { aplicacionActiva: true, columna })).toBe(true);
      expect(puedeAnadirOlvidado(tramitador, { aplicacionActiva: true, columna })).toBe(false);
    }
    expect(puedeAnadirOlvidado(admin, { aplicacionActiva: false, columna: "aprobada" })).toBe(
      false,
    );
    const lectura = capacidades(
      me({ adminGeneral: true, impersonation: { actor: "A", mode: "ver" } }),
    );
    expect(puedeAnadirOlvidado(lectura, { aplicacionActiva: true, columna: "aprobada" })).toBe(
      false,
    );
  });

  it("retirar un pantallazo es solo de la administración general, sin suplantar en ningún modo y con la aplicación activa", () => {
    const activa = { aplicacionActiva: true };
    expect(puedeRetirarPantallazo(capacidades(me({ adminGeneral: true })), activa)).toBe(true);
    expect(puedeRetirarPantallazo(capacidades(me()), activa)).toBe(false);
    expect(puedeRetirarPantallazo(capacidades(me({ aplicaciones: [] })), activa)).toBe(false);
    expect(
      puedeRetirarPantallazo(capacidades(me({ adminGeneral: true })), { aplicacionActiva: false }),
    ).toBe(false);
    for (const mode of ["ver", "actuar"] as const) {
      const suplantando = capacidades(
        me({ adminGeneral: true, impersonation: { actor: "A", mode } }),
      );
      expect(puedeRetirarPantallazo(suplantando, activa), mode).toBe(false);
    }
  });

  it("una aplicación retirada solo se lee", () => {
    const c = capacidades(me({ adminGeneral: true }));
    expect(puedeMover(c, { aplicacionActiva: false, columna: "backlog" })).toBe(false);
    expect(puedeMover(c, { aplicacionActiva: true, columna: "aprobada" })).toBe(false);
  });
});
