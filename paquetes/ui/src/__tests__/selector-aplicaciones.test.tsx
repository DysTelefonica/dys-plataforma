import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Cabecera } from "../Cabecera";
import { iconoDe, TRAZOS_COMUNES } from "../Icon";
import { ICONOS_APLICACION } from "../IconoAplicacion";
import type { AplicacionMarco } from "../marco";
import { PanelAplicaciones, SelectorAplicaciones } from "../SelectorAplicaciones";

const sinComentarios = (html: string) => html.replace(/<!-- -->/g, "");
const web = (clave: string, nombre: string): AplicacionMarco => ({
  clave,
  nombre,
  url: `/${clave}/`,
  estado: "web",
});
const access = (clave: string, nombre: string): AplicacionMarco => ({
  clave,
  nombre,
  url: null,
  estado: "access",
});
const APPS = [
  web("expedientes", "Expedientes"),
  web("nc", "No Conformidades"),
  access("riesgos", "Riesgos"),
];

const boton = (clave: string | null, aplicaciones = APPS, nombre = "Expedientes") =>
  sinComentarios(
    renderToString(
      <SelectorAplicaciones nombre={nombre} clave={clave} aplicaciones={aplicaciones} />,
    ),
  );
const panel = (clave: string | null, aplicaciones = APPS) =>
  sinComentarios(
    renderToString(
      <PanelAplicaciones clave={clave} aplicaciones={aplicaciones} onElegir={() => {}} />,
    ),
  );

describe("el botón cerrado", () => {
  it("lleva el icono de la aplicación, su nombre, la flecha y el texto para el lector", () => {
    const html = boton("expedientes");
    expect(html).toContain('class="cambio"');
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="panel-aplicaciones"');
    expect(html).toContain('<span class="logo"><svg class="ic-app"');
    expect(html).toContain(`d="${ICONOS_APLICACION.folder[0]}"`);
    expect(html).toContain('<span class="sr">Cambiar de aplicación. Está en </span>Expedientes');
    expect(html).toContain(`<path d="${TRAZOS_COMUNES.down}"`);
  });

  it("empieza cerrado: sin panel", () => {
    expect(boton("expedientes")).not.toContain('id="panel-aplicaciones"');
  });

  it("sin clave abierta (la Lanzadera) usa el icono de la rejilla", () => {
    const html = boton(null, APPS, "Lanzadera");
    expect(html).toContain(`d="${ICONOS_APLICACION.apps[0]}"`);
    expect(html).toContain("Está en </span>Lanzadera");
  });

  it("escapa el nombre", () => {
    expect(boton(null, [], "<b>x</b>")).not.toContain("<b>x</b>");
  });
});

describe("el panel", () => {
  it("empieza por «Inicio de la Lanzadera», que lleva a la raíz, y sigue con «Sus aplicaciones»", () => {
    const html = panel("expedientes");
    expect(html).toContain('id="panel-aplicaciones"');
    const inicio = html.indexOf("Inicio de la Lanzadera");
    const titulo = html.indexOf("Sus aplicaciones");
    expect(inicio).toBeGreaterThan(-1);
    expect(titulo).toBeGreaterThan(inicio);
    expect(html).toMatch(/<a class="apps-item" href="\/">(?:(?!<\/a>).)*Inicio de la Lanzadera/);
  });

  it("enseña las aplicaciones en el orden recibido", () => {
    const html = panel("expedientes");
    const resto = html.slice(html.indexOf("Sus aplicaciones"));
    const nombres = [...resto.matchAll(/<span>([^<]+)(?:<small>|<\/span>)/g)].map((m) => m[1]);
    expect(nombres).toEqual(["Expedientes", "No Conformidades", "Riesgos"]);
  });

  it("las que tienen dirección son enlaces normales, a otra página", () => {
    const html = panel(null);
    expect(html).toContain('<a class="apps-item" href="/nc/">');
    expect(html).not.toContain("data-discover");
  });

  it("la abierta lleva «Abierta» y aria-current; las demás, no", () => {
    const html = panel("nc");
    expect(html).toMatch(
      /<a class="apps-item" href="\/nc\/" aria-current="true">(?:(?!<\/a>).)*<small>Abierta<\/small>/,
    );
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html.match(/Abierta/g)).toHaveLength(1);
  });

  it("sin ninguna abierta, ninguna se marca", () => {
    const html = panel(null);
    expect(html).not.toContain("aria-current");
    expect(html).not.toContain("Abierta");
  });

  it("una aplicación solo en Access es texto con «En Access», sin enlace", () => {
    const html = panel("expedientes");
    expect(html).toMatch(
      /<span class="apps-item">(?:(?!<\/span>\s*<\/li>).)*Riesgos<small>En Access<\/small>/,
    );
    expect(html).not.toContain('href="null"');
    expect(html.match(/<a /g)).toHaveLength(3);
  });

  it("cada aplicación pinta el icono de su clave", () => {
    const html = panel(null);
    expect(html).toContain(`d="${ICONOS_APLICACION["file-error"][0]}"`);
    expect(html).toContain(`d="${ICONOS_APLICACION.warning[0]}"`);
  });

  it("sin aplicaciones solo queda el inicio, sin título vacío", () => {
    const html = panel(null, []);
    expect(html).toContain("Inicio de la Lanzadera");
    expect(html).not.toContain("Sus aplicaciones");
    expect(html).not.toContain("<ul");
  });

  it("con muchas aplicaciones las pinta todas, con una sola abierta", () => {
    const muchas = Array.from({ length: 25 }, (_, i) =>
      i % 5 === 4 ? access(`a${i}`, `App ${i}`) : web(`a${i}`, `App ${i}`),
    );
    const html = panel("a7", muchas);
    expect(html.match(/<li>/g)).toHaveLength(25);
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html.match(/En Access/g)).toHaveLength(5);
  });
});

describe("iconoDe", () => {
  it.each([
    ["expedientes", "file"],
    ["nc", "nc"],
    ["condor", "condor"],
    ["riesgos", "risk"],
    ["una-desconocida", "grid"],
  ])("%s → %s", (clave, esperado) => {
    expect(iconoDe(clave)).toBe(esperado);
  });
});

describe("en la cabecera", () => {
  const avisos = { datos: undefined, leyendo: false, falla: false, onLeer: () => {} };
  const pintar = (extra: Partial<Parameters<typeof Cabecera>[0]> = {}) =>
    sinComentarios(
      renderToString(
        <Cabecera
          inicio="/"
          etiquetaInicio="Aplicación, inicio"
          logo={<i>logo</i>}
          titulo="Aplicación"
          avisos={avisos}
          persona={{ nombre: "Ada Lovelace", detalle: "Cargo A" }}
          {...extra}
        />,
      ),
    );

  it("el selector ocupa el sitio de la marca", () => {
    const html = pintar({ selector: <b id="sel">selector</b> });
    expect(html).toContain('class="top-marca"');
    expect(html).toContain('class="logo-telefonica"');
    expect(html).toContain(
      '<span class="top-sep" aria-hidden="true"></span><b id="sel">selector</b><span class="grow">',
    );
    expect(html).not.toContain('class="brand"');
  });

  it("sin selector la marca sale como siempre", () => {
    const html = pintar();
    expect(html).toContain('class="top-marca"');
    expect(html).toContain(
      '<span class="top-sep" aria-hidden="true"></span><a class="brand" href="/"',
    );
  });
});
