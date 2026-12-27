import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INDICADORES, type Indicadores, TITULOS_INDICADOR } from "../shared/indicadores";
import type { Me } from "../shared/me";
import { App } from "./App";
import { ErrorApi } from "./api";
import { fetchExcelIndicador, fetchIndicadores } from "./api-indicadores";
import { comprobarAnio, diasDe } from "./reglas-indicadores";

const CALIDAD: Me = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
const TECNICO: Me = { nombre: "Persona Prueba01", rol: "tecnico", tablero: false };
const datos = (totales: number[]): Indicadores => ({
  anio: 2026,
  semestre: 2,
  desde: "2026-07-01",
  hasta: "2026-12-31",
  indicadores: INDICADORES.map((clave, i) => ({
    clave,
    titulo: TITULOS_INDICADOR[clave],
    total: totales[i] ?? 0,
  })),
});

const leido = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** La página al abrirla, que pide el semestre de hoy sin decir cuál es. */
function pintar({ me = CALIDAD, data, error }: { me?: Me; data?: Indicadores; error?: Error }) {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  cliente.setQueryData(["me"], me);
  const clave = ["indicadores", { periodo: {}, vez: 0 }];
  if (data) cliente.setQueryData(clave, data);
  if (error) {
    cliente
      .getQueryCache()
      .build(cliente, { queryKey: clave })
      .setState({ status: "error", error });
  }
  const html = renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(MemoryRouter, { initialEntries: ["/indicadores"] }, createElement(App)),
    ),
  ).replaceAll("<!-- -->", "");
  return /<main.*<\/main>/s.exec(html)?.[0] ?? "";
}

describe("las reglas de los indicadores", () => {
  it("el año hace falta y tiene cuatro cifras", () => {
    expect(comprobarAnio("")).toBe("Escriba el año");
    for (const mal of ["26", "20266", "2e3", "año"]) {
      expect(comprobarAnio(mal)).toBe("Escriba un año con cuatro cifras");
    }
    expect(comprobarAnio("1899")).toBe("Escriba un año a partir de 1900");
    expect(comprobarAnio("1900")).toBeUndefined();
  });

  it("los días del periodo", () => {
    expect(diasDe(datos([]))).toBe("del 01/07/2026 al 31/12/2026");
  });
});

describe("la pantalla de los indicadores", () => {
  it("empieza en el semestre que da el servidor, con los cuatro y qué cuenta cada uno", () => {
    const html = pintar({ data: datos([1180, 5, 41, 3]) });
    expect(html).toMatch(/<input[^>]*value="2026"/);
    expect(html).toMatch(/<option value="2" selected="">Segundo, de julio a diciembre/);
    expect(leido(html)).toContain("Periodo del 01/07/2026 al 31/12/2026");
    const tarjetas = [...html.matchAll(/<section.*?<\/section>/g)].map(([t]) => leido(t));
    expect(tarjetas.map((t) => /^\D+[\d.]+/.exec(t)?.[0])).toEqual([
      `Abiertas en el periodo ${(1180).toLocaleString("es-ES")}`,
      "Replanificadas 5",
      "Abiertas durante el periodo 41",
      "Con riesgo asociado 3",
    ]);
    expect(tarjetas[1]).toContain("y otra hoja con cada retraso.");
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("Ha cambiado el periodo");
  });

  it("sin ninguna no hay Excel, y lo dice", () => {
    const html = pintar({ data: datos([0, 0, 23, 0]) });
    expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(3);
    expect(html.match(/No hay ninguna en este periodo\./g)).toHaveLength(3);
  });

  it("mientras calcula, si falla y si la sesión ha caducado, lo dice y no enseña cifras", () => {
    for (const [html, texto] of [
      [pintar({}), "Cargando…"],
      [
        pintar({ error: new ErrorApi(500) }),
        "No se han podido calcular los indicadores. Reintentar",
      ],
      [pintar({ error: new ErrorApi(401) }), "Su sesión ha caducado. Volver a entrar"],
    ] as const) {
      expect(leido(html)).toContain(texto);
      expect(html).not.toContain("<section");
    }
  });

  it("un técnico no los ve", () => {
    expect(leido(pintar({ me: TECNICO, data: datos([1, 1, 1, 1]) }))).toBe(
      "Indicadores de proyecto Los indicadores solo los ven Calidad y los administradores.",
    );
  });
});

describe("la API de los indicadores", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("pide ese periodo, y el Excel, el suyo con el nombre del servidor", async () => {
    const pedidas: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      pedidas.push(url.replace(/^.*\/api/, "/api"));
      return url.includes("/excel")
        ? new Response("x", {
            headers: { "Content-Disposition": 'attachment; filename="Informe_REPLAN.xlsx"' },
          })
        : Response.json(datos([1, 2, 3, 4]));
    });
    expect(await fetchIndicadores({ anio: "2026", semestre: "2" })).toEqual(datos([1, 2, 3, 4]));
    const { nombre } = await fetchExcelIndicador("REPLAN", { anio: 2026, semestre: 2 });
    expect(nombre).toBe("Informe_REPLAN.xlsx");
    expect(pedidas).toEqual([
      "/api/indicadores?anio=2026&semestre=2",
      "/api/indicadores/REPLAN/excel?anio=2026&semestre=2",
    ]);
  });
});
