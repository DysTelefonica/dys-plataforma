import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Cabecera } from "../Cabecera";
import { FranjaSuplantacion, mmss } from "../FranjaSuplantacion";
import { Lateral } from "../Lateral";
import { SeccionLateral } from "../SeccionLateral";

const sinComentarios = (html: string) => html.replace(/<!-- -->/g, "");

describe("Cabecera", () => {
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

  it("pinta la marca como un enlace normal, la persona con sus iniciales y los avisos", () => {
    const html = pintar();
    expect(html).toContain(
      '<a class="brand" href="/" aria-label="Aplicación, inicio"><span class="logo"><i>logo</i></span><span>Aplicación</span></a>',
    );
    expect(html).toContain('<span class="av" aria-hidden="true">AL</span>');
    expect(html).toContain('<div class="me-datos"><b>Ada Lovelace</b><span>Cargo A</span></div>');
    expect(html).toContain('class="avisos"');
  });

  it("sin funciones no hay botones; con ellas, cada uno con su nombre para el lector", () => {
    expect(pintar()).not.toContain('iconbtn" type="button" title="Cerrar');
    expect(pintar()).not.toContain("Cambiar contraseña");
    const html = pintar({ onSalir: () => {}, onCambiarContrasena: () => {}, saliendo: true });
    expect(html).toContain('title="Cambiar contraseña"');
    expect(html).toMatch(/disabled="" title="Cerrar sesión"/);
    expect(html).toContain('<span class="sr">Cerrar sesión</span>');
  });

  it("usa el enlace que le pasan para la marca", () => {
    const html = pintar({
      enlace: ({ destino, className, children }) => (
        <button type="button" className={className} data-destino={destino}>
          {children}
        </button>
      ),
    });
    expect(html).toContain('<button type="button" class="brand" data-destino="/">');
  });
});

describe("Lateral y SeccionLateral", () => {
  it("el menú se nombra y cada sección lleva su título y su lista", () => {
    const html = renderToString(
      <Lateral etiqueta="Menú">
        <SeccionLateral titulo="Primera">
          <li>a</li>
        </SeccionLateral>
        <SeccionLateral titulo="Otras" claseTitulo="grp" id="otras">
          <li>b</li>
        </SeccionLateral>
        <SeccionLateral etiqueta="Sin título">
          <li>c</li>
        </SeccionLateral>
      </Lateral>,
    );
    expect(html).toBe(
      '<nav class="side" aria-label="Menú"><p class="eyebrow">Primera</p><ul><li>a</li></ul>' +
        '<p class="eyebrow grp" id="otras">Otras</p><ul aria-labelledby="otras"><li>b</li></ul>' +
        '<ul aria-label="Sin título"><li>c</li></ul></nav>',
    );
  });
});

describe("FranjaSuplantacion", () => {
  const pintar = (extra: Partial<Parameters<typeof FranjaSuplantacion>[0]> = {}) =>
    sinComentarios(
      renderToString(
        <FranjaSuplantacion
          modo="ver"
          sujeto="Ada Lovelace"
          motivo="Comprobar"
          segundos={75}
          aviso=""
          {...extra}
        />,
      ),
    );

  it("mmss rellena con ceros", () => {
    expect(mmss(75)).toBe("01:15");
  });

  it("en «Ver como» dice que es solo lectura, cuenta atrás y ofrece actuar", () => {
    const html = pintar({ onActuar: () => {}, onSalir: () => {} });
    expect(html).toContain("Suplantación activa: solo lectura");
    expect(html).toContain("Estás viendo como <b>Ada Lovelace</b>");
    expect(html).toContain("<b>Solo lectura</b>");
    expect(html).toContain('<time role="timer" aria-live="off" dateTime="PT75S">01:15</time>');
    expect(html).toContain("Actuar como Ada");
    expect(html).toContain('aria-busy="false"');
  });

  it("en «Actuar como» no ofrece actuar y lo avisa", () => {
    const html = pintar({ modo: "actuar", onActuar: () => {}, onSalir: () => {} });
    expect(html).toContain("vbar actuar");
    expect(html).toContain("Actuando como <b>Ada Lovelace</b>");
    expect(html).not.toContain("actuar-btn");
  });

  it("sin motivo ni cuenta atrás no pinta ni uno ni otra; con error lo anuncia", () => {
    const html = pintar({ motivo: undefined, segundos: null, error: "No se pudo" });
    expect(html).not.toContain("Motivo");
    expect(html).not.toContain("<time");
    expect(html).toContain('<span class="vtx" role="alert">No se pudo</span>');
  });

  it("el enlace de salida sustituye a los botones; las pestañas usan el enlace dado", () => {
    const html = pintar({
      enlaceSalida: { destino: "/", texto: "Salir desde otra aplicación" },
      onSalir: () => {},
      pestanas: [{ destino: "/x", exacto: true, contenido: "Una" }],
      enlace: ({ destino, exacto, children }) => (
        <a href={destino} data-exacto={String(exacto)}>
          {children}
        </a>
      ),
    });
    expect(html).toContain('<a class="vexit" href="/">Salir desde otra aplicación</a>');
    expect(html).not.toContain("<button");
    expect(html).toContain(
      '<nav class="vtabs" aria-label="Administración"><span class="vlab">Administración</span><a href="/x" data-exacto="true">Una</a></nav>',
    );
    expect(pintar()).not.toContain("vtabs");
  });
});
