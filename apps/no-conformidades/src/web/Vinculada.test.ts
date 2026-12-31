import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import type { OpcionesAlta } from "../shared/alta-proyecto";
import type { Me } from "../shared/me";
import type { InicioVinculada } from "../shared/vinculada-proyecto";
import { App } from "./App";
import { ErrorApi } from "./api";
import { comprobarVinculada, textosCopiados, valoresVinculada } from "./reglas-vinculada";

const CALIDAD: Me = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
const persona = { id: 3, valor: "Persona Prueba03", nombre: "Persona Prueba03" };
const OPCIONES: OpcionesAlta = { tipos: [], calidad: [persona], jefes: [] };
const INICIO: InicioVinculada = {
  original: { id: 4, codigo: "NC0004", fechaApertura: "2026-02-01", borrada: false },
  valores: {
    idExpediente: 1,
    descripcion: "Descripción de prueba",
    fechaApertura: "2026-12-27",
    detectadoPor: "Valor antiguo",
  },
  expediente: {
    id: 1,
    codexp: "EXP-PRUEBA-01",
    nemotecnico: "PRUEBA UNO",
    titulo: "Expediente de prueba 1",
    juridicas: "Jurídica Prueba A",
    responsableCalidad: persona,
    jefeProyecto: null,
  },
  copiado: {
    causa: "Causa de prueba",
    tipo: "Tipo de prueba 1",
    entidadResponsable: "Telefónica",
    requiereControlEficacia: "Sí",
    fechaPrevistaControlEficacia: "2027-02-15",
    vehiculo: "",
    acciones: 2,
    tareas: 3,
    conNota: true,
  },
};

const leido = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** La aplicación en esa dirección, con lo que ya ha contestado la API. */
function pintar({
  me = CALIDAD,
  error,
  inicio = INICIO,
  entrada = "/proyecto/4/vinculada",
}: {
  me?: Me;
  error?: Error;
  inicio?: InicioVinculada;
  entrada?: string | { pathname: string; state: unknown };
} = {}): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  cliente.setQueryData(["me"], me);
  cliente.setQueryData(["opciones-alta"], OPCIONES);
  if (error) {
    cliente
      .getQueryCache()
      .build(cliente, { queryKey: ["vinculada-nc", "4"] })
      .setState({ status: "error", error });
  } else cliente.setQueryData(["vinculada-nc", "4"], inicio);
  const router = createMemoryRouter([{ path: "*", element: createElement(App) }], {
    initialEntries: [entrada],
  });
  const html = renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(RouterProvider, { router }),
    ),
  );
  return /<main.*<\/main>/s.exec(html.replaceAll("<!-- -->", ""))?.[0] ?? "";
}

describe("las reglas del alta vinculada", () => {
  it("solo envía los cuatro campos, y vale el «Detectado por» de la original", () => {
    const { alta, errores } = comprobarVinculada(valoresVinculada(INICIO), INICIO);
    expect(errores).toEqual({});
    expect(alta).toEqual(INICIO.valores);
  });

  it("la descripción se envía tal cual, aunque sea solo un apóstrofo", () => {
    for (const descripcion of [" L'avería; sigue ", "'"]) {
      const { alta, errores } = comprobarVinculada(
        { ...valoresVinculada(INICIO), descripcion },
        INICIO,
      );
      expect([alta?.descripcion, errores]).toEqual([descripcion, {}]);
    }
  });

  it("dice lo que falta de los cuatro, y la apertura no puede ser anterior a la de la original", () => {
    const vacia = { ...valoresVinculada({ ...INICIO, expediente: null }), detectadoPor: "" };
    expect(comprobarVinculada({ ...vacia, descripcion: " " }, INICIO).errores).toEqual({
      idExpediente: "Elija un expediente",
      descripcion: "Escriba la descripción",
      detectadoPor: "Diga quién la ha detectado",
    });
    const con = (fechaApertura: string) =>
      comprobarVinculada({ ...valoresVinculada(INICIO), fechaApertura }, INICIO).errores;
    expect(con("2026-01-31")).toEqual({
      fechaApertura: "No puede ser anterior a la de la original, 01/02/2026",
    });
    expect(con("2026-02-01")).toEqual({});
    expect(con("")).toEqual({ fechaApertura: "Ponga la fecha de apertura" });
  });

  it("cuenta lo que se copia", () => {
    expect(textosCopiados(INICIO.copiado)).toEqual({
      control: "Sí, previsto para el 15/02/2027",
      acciones: "2 acciones y 3 tareas",
    });
    const poco = { fechaPrevistaControlEficacia: null, acciones: 1, tareas: 1 };
    expect(textosCopiados({ ...INICIO.copiado, ...poco })).toEqual({
      control: "Sí",
      acciones: "1 acción y 1 tarea",
    });
    expect(textosCopiados({ ...INICIO.copiado, acciones: 0, tareas: 0 }).acciones).toBe("Ninguna");
  });
});

describe("la pantalla", () => {
  it("pide lo que cambia y enseña lo que se copia y las personas del expediente", () => {
    const html = pintar();
    const texto = leido(html);
    expect(html).toContain("<h1>Alta de no conformidad vinculada a NC0004</h1>");
    const etiquetas = [...html.matchAll(/<label for="[^"]+">(.*?)<\/label>/g)];
    expect(etiquetas.map(([, t = ""]) => leido(t))).toEqual([
      "Cambiar el expediente",
      "Responsable de Calidad del expediente",
      "Descripción *",
      "Fecha de apertura *",
      "Detectado por *",
    ]);
    expect(texto).toContain("Responsable de Calidad Persona Prueba03");
    expect(texto).toContain("Jefe de proyecto Sin jefe de proyecto");
    expect(texto).toContain("No puede ser anterior a la de la original, 01/02/2026.");
    expect(texto).toContain("Lo que se copia de NC0004 Causa raíz y análisis Causa de prueba");
    expect(texto).toContain("Vehículo Sin vehículo Acciones y tareas 2 acciones y 3 tareas");
    expect(texto).toContain("Los riesgos y los documentos no se copian.");
    expect(texto).toContain("Valor antiguo (valor actual)");
  });

  it("si la original está borrada lo dice antes de los datos, y se puede grabar", () => {
    const aviso =
      "NC0004 está borrada. La nueva no nace borrada, pero se verá con el estado de la original, «Borrada», hasta que la original se habilite.";
    const original = { ...INICIO.original, borrada: true };
    const html = pintar({ inicio: { ...INICIO, original } });
    expect(html.split("Datos de la nueva")[0]).toContain(aviso);
    expect(html).toContain("Grabar</button>");
    expect(pintar()).not.toContain("está borrada");
  });

  it("un rechazo al abrirla se dice, con el enlace para volver y sin reintentar", () => {
    const motivo = "No existe o ya no está.";
    const html = pintar({ error: new ErrorApi(409, undefined, motivo) });
    expect(html).toContain(`<b>${motivo}</b>`);
    expect(html).toMatch(/<a [^>]*href="\/proyecto\/4"[^>]*>Volver a la no conformidad/);
    expect(html).not.toMatch(/<form|Reintentar/);
    expect(pintar({ error: new TypeError("Failed to fetch") })).toContain("Reintentar</button>");
  });

  it("al volver a la lista dice cuál se ha creado, con su enlace", () => {
    const hecho = "Registro correcto de la NC de Proyecto NC0901 asociada con la NC NC0004";
    const state = { hecho, nueva: { id: 901, codigo: "NC0901" } };
    const html = pintar({ entrada: { pathname: "/proyecto", state } });
    const aviso = /<p class="note grn".*?<\/p>/s.exec(html)?.[0] ?? "";
    expect(leido(aviso)).toBe(`${hecho} Abrir NC0901`);
    expect(aviso).toContain('href="/proyecto/901"');
    const ademas = "La NC de proyecto pasa a estar cerrada";
    const ficha = pintar({ entrada: { pathname: "/proyecto/4", state: { hecho, ademas } } });
    expect(leido(ficha)).toContain(`${hecho} ${ademas}`);
  });

  it("a un técnico le dice que no es para él", () => {
    expect(leido(pintar({ me: { ...CALIDAD, rol: "tecnico" } }))).toContain(
      "Solo Calidad y los administradores dan de alta no conformidades.",
    );
  });
});
