import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotonProximamente } from "../BotonProximamente";
import { Campana, type DatosCampana } from "../Campana";
import { TRAZOS_COMUNES, Trazo } from "../Icon";
import { iniciales } from "../iniciales";

describe("Trazo", () => {
  it("dibuja el trazo, es decorativo y admite dos tamaños más", () => {
    const html = renderToString(<Trazo d={TRAZOS_COMUNES.bell} />);
    expect(html).toContain(`<path d="${TRAZOS_COMUNES.bell}"`);
    expect(html).toContain('class="ic"');
    expect(html).toContain('aria-hidden="true"');
    expect(renderToString(<Trazo d="M0 0" tam="lg" />)).toContain('class="ic lg"');
  });
});

describe("iniciales", () => {
  it.each([
    ["Ada Lovelace", "AL"],
    ["ada", "A"],
    ["  Ada   María  Lovelace ", "AM"],
    ["álvaro ñu", "ÁÑ"],
    ["", ""],
  ])("de «%s»: «%s»", (nombre, esperado) => {
    expect(iniciales(nombre)).toBe(esperado);
  });
});

describe("BotonProximamente", () => {
  it("se ve y se puede leer con el teclado, pero está desactivado", () => {
    const html = renderToString(
      <BotonProximamente nombre="Nueva solicitud" clave="nueva" condicion="Solo en Registro" />,
    );
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain(" disabled");
    expect(html).toContain('data-pendiente="nueva"');
    for (const texto of ["Nueva solicitud", "Próximamente", "Solo en Registro"]) {
      expect(html).toContain(texto);
    }
  });
});

describe("Campana", () => {
  const pintar = (datos: DatosCampana | undefined) =>
    renderToString(<Campana datos={datos} leyendo={false} falla={false} onLeer={() => {}} />);

  it("dice cuántos hay sin leer, a la vista y al lector de pantalla", () => {
    const html = pintar({ noLeidos: 3, avisos: [] }).replace(/<!-- -->/g, "");
    expect(html).toContain('<span class="avisos-n" aria-hidden="true">3</span>');
    expect(html).toContain("Notificaciones: 3 sin leer");
  });

  it.each([
    ["sin ninguno pendiente", { noLeidos: 0, avisos: [] }],
    ["mientras no llegan", undefined],
  ])("%s no enseña ningún número, y empieza cerrada", (_caso, datos) => {
    const html = pintar(datos);
    expect(html).not.toContain("avisos-n");
    expect(html).toContain('<span class="sr">Notificaciones');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('panel-avisos" aria-label');
  });
});
