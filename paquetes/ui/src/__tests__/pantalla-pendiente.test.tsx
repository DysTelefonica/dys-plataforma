import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EnlaceProximamente } from "../EnlaceProximamente";
import { PantallaPendiente } from "../PantallaPendiente";
import { elementosDe, fondoDe, type Pantalla, type Pantallas, seccionesPara } from "../pantallas";

const FICHA: Pantalla = {
  titulo: "Ficha de prueba",
  pestanas: [
    {
      titulo: "Datos",
      secciones: [
        {
          titulo: "General",
          elementos: [
            { campo: "Título", tipo: "texto" },
            { campo: "F. alta", tipo: "fecha" },
            { boton: "Grabar", solo: "administrador" },
            { boton: "Ver detalle", abre: "detalle" },
          ],
        },
      ],
    },
    {
      titulo: "Anexos",
      secciones: [
        {
          elementos: [
            { tabla: "Documentos", columnas: ["Nombre", "Fecha"] },
            { boton: "Grabar", solo: "administrador" },
          ],
        },
        { titulo: "Bajas", elementos: [{ boton: "Eliminar", solo: "administrador" }] },
      ],
    },
  ],
};

const pintar = (cambios: Partial<ComponentProps<typeof PantallaPendiente>> = {}) =>
  renderToString(
    <PantallaPendiente
      pantalla={FICHA}
      rol="administrador"
      aplicacion="Prueba"
      rutaDe={(id) => `/pantallas/${id}`}
      {...cambios}
    />,
  ).replace(/<!-- -->/g, "");
const veces = (html: string, trozo: string) => html.split(trozo).length - 1;

describe("PantallaPendiente", () => {
  it("dice el título y un solo aviso, y no deja escribir nada", () => {
    const html = pintar();
    expect(html).toMatch(/<h1[^>]*>Ficha de prueba<\/h1>/);
    expect(veces(html, "<b>Próximamente.</b>")).toBe(1);
    expect(html).not.toMatch(/<(input|select|textarea|form)\b/);
  });

  it("enseña las pestañas, con la primera abierta y una sola parada de tabulador", () => {
    const html = pintar();
    expect(veces(html, 'role="tab"')).toBe(2);
    expect(veces(html, 'aria-selected="true"')).toBe(1);
    expect(veces(html, 'role="tabpanel"')).toBe(2);
    expect(html).toMatch(/aria-selected="true" tabindex="0"[^>]*>Datos</);
  });

  it("una lista tiene sus cabeceras y ninguna fila de datos", () => {
    const html = pintar();
    expect(html).toContain('<th scope="col">Nombre</th><th scope="col">Fecha</th>');
    expect(veces(html, "<td")).toBe(1);
    expect(html).toContain("Aquí se verá la lista.");
  });

  it("solo el botón que abre otra pantalla lleva a alguna parte", () => {
    const html = pintar();
    expect(html).toContain('<a class="btn sm" href="/pantallas/detalle">Ver detalle</a>');
    expect(veces(html, 'aria-disabled="true"')).toBe(3);
  });

  it("señala con una palabra lo que se buscaba, solo en su pestaña, y la abre", () => {
    const html = pintar({
      buscada: { nombre: "Grabar los anexos", pestana: "Anexos", marca: ["Grabar"] },
    });
    expect(html).toMatch(/aria-selected="true" tabindex="0"[^>]*>Anexos</);
    expect(veces(html, ">Señalado<")).toBe(1);
    expect(html).toContain("<b>Grabar los anexos</b>. Está señalado en la pantalla.");
  });

  it("si lo que se buscaba es toda la pestaña, lo dice", () => {
    const html = pintar({ buscada: { nombre: "Ver los anexos", pestana: "Anexos", marca: [] } });
    expect(html).toContain("Es toda la pestaña «Anexos».");
    expect(html).not.toContain("Señalado");
  });

  it("no pinta lo que el perfil no tiene", () => {
    const html = pintar({ rol: "calidad" });
    expect(html).not.toContain("Grabar");
    expect(html).not.toContain("Bajas");
    expect(pintar({ rol: "calidad", pantalla: { ...FICHA, solo: "administrador" } })).toBe("");
    const gestion = { ...FICHA, solo: ["administrador", "calidad"] };
    expect(pintar({ rol: "calidad", pantalla: gestion })).toContain(FICHA.titulo);
    expect(pintar({ rol: "tecnico", pantalla: gestion })).toBe("");
  });

  it("una ventana tiene nombre y dos formas visibles de cerrarse", () => {
    const html = pintar({ pantalla: { ...FICHA, dialogo: true }, onCerrar: () => {} });
    const id = /<dialog[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain(`<h2 id="${id}">Ficha de prueba</h2>`);
    expect(html).toContain('aria-label="Cerrar"');
    expect(html).toContain(">Cerrar</button>");
    expect(html).not.toContain("<h1");
  });
});

describe("EnlaceProximamente", () => {
  it("dice que está pendiente y lleva a su pantalla", () => {
    const html = renderToString(
      <EnlaceProximamente nombre="Nueva" clave="nueva" destino="/pantallas/nueva" />,
    );
    expect(html).toContain('data-pendiente="nueva"');
    expect(html).toContain('href="/pantallas/nueva"');
    expect(html).toContain("Próximamente");
  });
});

describe("las descripciones", () => {
  it("seccionesPara quita lo que no ve un perfil y los apartados vacíos", () => {
    const anexos = FICHA.pestanas?.[1]?.secciones;
    expect(seccionesPara("administrador", anexos)).toHaveLength(2);
    expect(seccionesPara("calidad", anexos)).toEqual([
      { elementos: [{ tabla: "Documentos", columnas: ["Nombre", "Fecha"] }] },
    ]);
  });

  it("elementosDe da los de la pantalla o los de una pestaña", () => {
    expect(elementosDe(FICHA)).toHaveLength(7);
    expect(elementosDe(FICHA, "Anexos")).toHaveLength(3);
  });

  it("fondoDe busca la pantalla que queda debajo de varias ventanas", () => {
    const pantallas: Pantallas = {
      lista: { titulo: "Lista" },
      una: { titulo: "Una", dialogo: true, de: "lista" },
      otra: { titulo: "Otra", dialogo: true, de: "una" },
      bucle: { titulo: "Bucle", dialogo: true, de: "bucle" },
    };
    expect(fondoDe(pantallas, "otra")).toBe("lista");
    expect(fondoDe(pantallas, "lista")).toBe("lista");
    expect(fondoDe(pantallas, "bucle")).toBeUndefined();
    expect(fondoDe(pantallas, "/consultas")).toBeUndefined();
  });
});
