import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ICONOS_APLICACION,
  IconoAplicacion,
  iconoAplicacionDe,
  type NombreIconoAplicacion,
} from "../IconoAplicacion";
import { LogoTelefonica } from "../LogoTelefonica";

describe("IconoAplicacion — catálogo oficial Mística relleno", () => {
  const MAPEO_ESPERADO: Array<[string, NombreIconoAplicacion]> = [
    ["lanzadera", "apps"],
    ["expedientes", "folder"],
    ["nc", "file-error"],
    ["no-conformidades", "file-error"],
    ["riesgos", "warning"],
    ["gestion-riesgos", "warning"],
    ["desarrollo", "code-square"],
    ["tablero", "code-square"],
    ["hps", "id-card"],
    ["solicitudes-hps", "send"],
    ["hps-solicitudes", "send"],
    ["agedys", "coins"],
    ["agedys-eco", "coins"],
    ["agedys-tec", "coins"],
    ["brass", "boat"],
    ["condor", "plane"],
    ["registros", "archive"],
    ["seguridad", "shield-lock"],
    ["contratos", "edit-paper"],
  ];

  it.each(MAPEO_ESPERADO)("mapea '%s' al icono oficial '%s'", (clave, esperado) => {
    expect(iconoAplicacionDe(clave)).toBe(esperado);
    expect(ICONOS_APLICACION[esperado].length).toBeGreaterThan(0);
  });

  it("agedys, agedys-eco y agedys-tec comparten exactamente el icono coins", () => {
    expect(iconoAplicacionDe("agedys")).toBe("coins");
    expect(iconoAplicacionDe("agedys-eco")).toBe("coins");
    expect(iconoAplicacionDe("agedys-tec")).toBe("coins");
  });

  it("cubre los 13 iconos distintos sin respaldo genérico en ninguna aplicación registrada", () => {
    const nombres = new Set(MAPEO_ESPERADO.map(([, icono]) => icono));
    expect(nombres.size).toBe(13);
    for (const [clave, esperado] of MAPEO_ESPERADO) {
      if (clave !== "lanzadera") {
        expect(esperado).not.toBe("apps");
      }
    }
    expect(iconoAplicacionDe("desconocida")).toBe("apps");
    expect(iconoAplicacionDe(null)).toBe("apps");
  });

  it("pinta a mínimo 24px, con fill=currentColor, sin IDs SVG y con accesibilidad correcta", () => {
    const decorativo = renderToString(<IconoAplicacion clave="expedientes" />);
    expect(decorativo).toContain('width="24"');
    expect(decorativo).toContain('height="24"');
    expect(decorativo).toContain('viewBox="0 0 24 24"');
    expect(decorativo).toContain('fill="currentColor"');
    expect(decorativo).toContain('aria-hidden="true"');
    expect(decorativo).not.toContain('role="img"');
    expect(decorativo).not.toMatch(/\sid="/);

    const autonomo = renderToString(
      <IconoAplicacion clave="seguridad" tam={16} etiqueta="Seguridad" />,
    );
    expect(autonomo).toContain('width="24"');
    expect(autonomo).toContain('height="24"');
    expect(autonomo).toContain('role="img"');
    expect(autonomo).toContain('aria-label="Seguridad"');
    expect(autonomo).not.toContain('aria-hidden="true"');
  });
});

describe("LogoTelefonica — imagotipo oficial Mística", () => {
  it("renderiza los 17 trazos oficiales del imagotipo en blanco por defecto", () => {
    const html = renderToString(<LogoTelefonica />);
    expect(html).toContain('fill="#FFFFFF"');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Telefónica"');
    expect(html.match(/<path /g)).toHaveLength(17);
    expect(html).toContain("M12.5551 28.1101C16.1753 28.1101");
    expect(html).toContain("M63.8902 31.8505H57.789V28.2161H73.7887");
  });

  it("acepta color corporativo azul para superficies claras y modo decorativo", () => {
    const html = renderToString(<LogoTelefonica color="#0066FF" decorativo />);
    expect(html).toContain('fill="#0066FF"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="img"');
  });
});
