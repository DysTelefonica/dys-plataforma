import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Catalogo, Funcion, Resultados } from "../shared/catalogo";
import { Cuestionario, ENLACE_CATALOGO } from "./Catalogo";
import { CatalogoResultados } from "./CatalogoResultados";

const DATOS: Catalogo = {
  version: "2030-001",
  fecha: "2030-01-01",
  areas: [
    { id: "a1", nombre: "Área de prueba uno" },
    { id: "a2", nombre: "Área de prueba dos" },
  ],
  funciones: [
    {
      id: "EXP-101",
      area: "a1",
      nombre: "Función de prueba contestada",
      descripcion: "Descripción de la primera.",
      donde: "Menú de prueba",
      quien: "Todas las personas",
      uso: "normal",
    },
    {
      id: "EXP-102",
      area: "a1",
      nombre: "Función de prueba solo comentada",
      descripcion: "Descripción de la segunda.",
      donde: "Menú de prueba",
      quien: "Todas las personas",
      uso: "normal",
    },
    {
      id: "EXP-103",
      area: "a2",
      nombre: "Función de prueba sin respuesta",
      descripcion: "Descripción de la tercera.",
      donde: "Menú de prueba",
      quien: "Todas las personas",
      uso: "normal",
    },
  ],
  respuestas: {
    "EXP-101": { decision: "depreca", comentario: "Ya no la utilizo" },
    "EXP-102": { decision: null, comentario: "Solo un comentario" },
  },
  terminado: true,
};
const SIN_RESPUESTAS: Catalogo = { ...DATOS, respuestas: {}, terminado: false };
const pintar = (datos: Catalogo) => renderToString(createElement(Cuestionario, { datos }));

/** Los enlaces `<a>` de la página, con su dirección. */
const enlaces = (html: string) =>
  [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>/g)].map((m) => m[1]);

describe("el cuestionario cerrado: pantalla de la persona", () => {
  it("avisa de que está cerrado y enlaza al catálogo de Expedientes en los servicios comunes", () => {
    const html = pintar(DATOS);
    expect(html).toContain("Este cuestionario está cerrado.");
    expect(html).toContain("El cuestionario continúa en «Desarrollo».");
    // La ruta es la de `catalogo/<clave>` de servicios-comunes (base `/desarrollo/`), con la clave `expedientes`.
    expect(ENLACE_CATALOGO).toBe("/desarrollo/catalogo/expedientes");
    expect(html).toMatch(
      /<a class="btn pri" href="\/desarrollo\/catalogo\/expedientes">Ir al catálogo de Expedientes en Desarrollo<\/a>/,
    );
  });

  it("el enlace es relativo al mismo sitio y de navegación completa: sin servidor y fuera del router", () => {
    const html = pintar(DATOS);
    const aviso = enlaces(html).filter((h) => h?.startsWith("/desarrollo/"));
    expect(aviso).toEqual(["/desarrollo/catalogo/expedientes"]);
    expect(html).not.toMatch(/href="(?:[a-z]+:)?\/\//);
    // `<Link>` del router no deja marca propia; lo que sí se ve es que no hay `data-discover` ni `onClick` propio.
    expect(html).not.toContain("data-discover");
  });

  it("muestra las respuestas y los comentarios, y nada para contestar, comentar o terminar", () => {
    const html = pintar(DATOS);
    expect(html).toContain("Sus respuestas se muestran a continuación, solo para consulta.");
    expect(html).toContain("Función de prueba contestada");
    expect(html).toContain("Se depreca");
    expect(html).toContain("Ya no la utilizo");
    expect(html).toContain("Solo un comentario");
    expect(html).toContain("Marcó el cuestionario como terminado");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain('type="radio"');
    expect(html).not.toContain("<fieldset");
    expect(html).not.toContain("<button");
    for (const texto of ["He terminado", "Seguir respondiendo", "Quitar respuesta", "Guardando"]) {
      expect(html).not.toContain(texto);
    }
  });

  it("solo enseña las funciones con respuesta", () => {
    const html = pintar(DATOS);
    expect(html).not.toContain("Función de prueba sin respuesta");
  });

  it("sin respuestas también enseña el aviso y el enlace, y no el panel ni la lista", () => {
    const html = pintar(SIN_RESPUESTAS);
    expect(html).toContain("Este cuestionario está cerrado.");
    expect(enlaces(html)).toContain("/desarrollo/catalogo/expedientes");
    expect(html).toContain("No hay respuestas guardadas a su nombre.");
    expect(html).not.toContain("Sus respuestas se muestran a continuación");
    expect(html).not.toContain("Función de prueba");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<textarea");
  });
});

describe("las funciones retiradas y las añadidas después del cierre", () => {
  const [contestada, comentada, sinRespuesta] = DATOS.funciones as [Funcion, Funcion, Funcion];
  const datos: Catalogo = {
    ...DATOS,
    funciones: [
      {
        ...contestada,
        marca: "retirada",
        preguntada: { nombre: "Nombre de antes", descripcion: "Texto de antes." },
      },
      {
        ...comentada,
        preguntada: { nombre: "Otro nombre", descripcion: comentada.descripcion },
      },
      { ...sinRespuesta, marca: "posterior" },
    ],
  };

  const PREGUNTADA =
    /<details[^>]*><summary>La descripción ha cambiado desde que se preguntó<\/summary><p>Nombre de antes\. Texto de antes\.<\/p><\/details>/g;

  it("la pantalla marca la retirada con texto, enseña su respuesta y no cuenta la posterior", () => {
    const html = pintar(datos).replaceAll("<!-- -->", "");
    expect(html.match(/Ya no existe en el Access 2026-013/g)).toHaveLength(1);
    expect(html).toContain("Ya no la utilizo");
    expect(html).toContain("Respondió 1 de 2 funciones (50 %).");
    expect(html.match(PREGUNTADA)).toHaveLength(1);
    // Con la misma descripción, lo que ha cambiado es el nombre.
    expect(html).toContain("<summary>El nombre ha cambiado desde que se preguntó</summary>");
  });

  it("los resultados marcan las dos y no enseñan recuentos de la posterior", () => {
    const vacio = { queda: 0, depreca: 0, nose: 0, sinRespuesta: 1, comentarios: [] };
    const resultados: Resultados = {
      version: DATOS.version,
      totalFunciones: 2,
      personas: [],
      funciones: [
        { ...vacio, id: "EXP-101", depreca: 1, sinRespuesta: 0 },
        { ...vacio, id: "EXP-102" },
      ],
    };
    const client = new QueryClient();
    client.setQueryData(["catalogo-resultados"], resultados);
    client.setQueryData(["catalogo-contenido"], datos);
    const me = {
      ahora: "2030-01-01T00:00:00Z",
      usuario: { id: "1", nombre: "Persona Prueba01" },
      perfil: "Consulta",
      esAdmin: true,
      porLanzadera: false,
      suplantacion: null,
    } as const;
    const html = renderToString(
      createElement(QueryClientProvider, { client }, createElement(CatalogoResultados, { me })),
    ).replaceAll("<!-- -->", "");
    const fila = (id: string) => html.split("<tr").find((f) => f.includes(id)) ?? "";
    expect(fila("EXP-101")).toContain("Ya no existe en el Access 2026-013");
    expect(fila("EXP-101").match(/<td/g)).toHaveLength(5);
    expect(fila("EXP-103")).toContain("Añadida después del cierre");
    expect(fila("EXP-103")).toContain("No se preguntó");
    expect(fila("EXP-103").match(/<td/g)).toHaveLength(1);
    expect(html).toContain("2 de 2 funciones.");
    expect(fila("EXP-101")).toMatch(PREGUNTADA);
    expect(html.match(PREGUNTADA)).toHaveLength(1);
  });
});
