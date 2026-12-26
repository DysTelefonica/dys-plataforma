import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Catalogo } from "../shared/catalogo";
import { Cuestionario, ENLACE_CATALOGO } from "./Catalogo";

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
