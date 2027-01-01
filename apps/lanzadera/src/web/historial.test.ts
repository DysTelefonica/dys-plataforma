import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/auth";
import type { Historial as DatosHistorial, SuplantacionHistorial } from "../shared/suplantacion";
import { Historial } from "./Historial";

const me: Me = {
  ahora: "2030-06-15T12:00:00.000Z",
  usuario: { id: 1, email: "p1@ejemplo.invalid", nombre: "Persona 1", cargo: "" },
  esAdmin: true,
  tokens: false,
  entornoPruebas: true,
  aplicaciones: [],
  otrasAplicaciones: [],
  suplantacion: null,
};

const suplantacion = (inicio: string, abiertas: string[] = []): SuplantacionHistorial => ({
  id: 1,
  actor: { id: 1, nombre: "Persona 1" },
  sujeto: { id: 2, nombre: "Persona 2" },
  motivo: "Comprobar la lista",
  inicio,
  finPrevisto: "2030-06-15T12:30:00.000Z",
  fin: "2030-06-15T12:10:00.000Z",
  duracionSegundos: 600,
  modo: "ver",
  motivoActuar: null,
  finalizadaPor: "actor",
  enCurso: false,
  aplicacionesAbiertas: abiertas.map((clave) => ({ clave, nombre: clave })),
  escriturasSinResultado: 0,
});

const pintar = (datos: DatosHistorial) => {
  const cliente = new QueryClient();
  cliente.setQueryData(["suplantaciones"], datos);
  return renderToString(
    createElement(QueryClientProvider, { client: cliente }, createElement(Historial, { me })),
  );
};

describe("historial: escrituras que empezaron y no tienen resultado", () => {
  const con = (escriturasSinResultado: number) =>
    pintar({
      suplantaciones: [{ ...suplantacion("2030-06-12T10:00:00.000Z"), escriturasSinResultado }],
      aplicacionesDesde: null,
    }).replaceAll("<!-- -->", "");

  it("si las hay, la fila dice cuántas", () => {
    expect(con(2)).toContain("Escrituras sin resultado: 2<");
  });

  it("con cero no se enseña nada", () => {
    expect(con(0)).not.toContain("sin resultado");
  });
});

describe("historial: desde cuándo constan las aplicaciones abiertas", () => {
  it("con fecha, la línea la dice encima de la lista", () => {
    const html = pintar({
      suplantaciones: [],
      aplicacionesDesde: "2030-06-10T09:30:00.000Z",
    });
    expect(html).toMatch(/Las aplicaciones abiertas constan desde el [^<]*2030[^<]*\./);
    expect(html).not.toContain("Todavía no constan");
  });

  it("sin fecha, dice que todavía no constan", () => {
    const html = pintar({ suplantaciones: [], aplicacionesDesde: null });
    expect(html).toContain("Todavía no constan aplicaciones abiertas.");
    expect(html).not.toContain("constan desde");
  });

  it("una suplantación anterior a la fecha y sin aplicaciones dice «Sin datos»", () => {
    const html = pintar({
      suplantaciones: [suplantacion("2030-06-01T10:00:00.000Z")],
      aplicacionesDesde: "2030-06-10T09:30:00.000Z",
    });
    expect(html).toContain("Sin datos");
    expect(html).not.toContain("Ninguna<");
  });

  it("sin fecha todavía, una suplantación sin aplicaciones también dice «Sin datos»", () => {
    const html = pintar({
      suplantaciones: [suplantacion("2030-06-12T10:00:00.000Z")],
      aplicacionesDesde: null,
    });
    expect(html).toContain("Sin datos");
  });

  it("una suplantación posterior a la fecha y sin aplicaciones dice «Ninguna»", () => {
    const html = pintar({
      suplantaciones: [suplantacion("2030-06-12T10:00:00.000Z")],
      aplicacionesDesde: "2030-06-10T09:30:00.000Z",
    });
    expect(html).toContain("Ninguna<");
    expect(html).not.toContain("Sin datos");
  });

  it("una anterior a la fecha pero con aplicaciones las enseña", () => {
    const html = pintar({
      suplantaciones: [suplantacion("2030-06-01T10:00:00.000Z", ["condor"])],
      aplicacionesDesde: "2030-06-10T09:30:00.000Z",
    });
    expect(html).toContain("condor");
    expect(html).not.toContain("Sin datos");
  });
});
