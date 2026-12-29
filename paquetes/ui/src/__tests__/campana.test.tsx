import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  Campana,
  type ConfirmacionPendiente,
  type DatosCampana,
  etiquetaCampana,
  PanelCampana,
  type PropsCampana,
} from "../Campana";

const sinComentarios = (html: string) => html.replace(/<!-- -->/g, "");

const CONFIRMACION_1: ConfirmacionPendiente = {
  clave: "tablero:10",
  id: 10,
  aplicacion: "tablero",
  texto: "Cerrar la tarea #10 solicitada con su token personal.",
  creadoEn: "2026-12-29T10:00:00.000Z",
  caducaEn: "2026-12-29T10:15:00.000Z",
};

const CONFIRMACION_2: ConfirmacionPendiente = {
  clave: "tablero:11",
  id: 11,
  aplicacion: "expedientes",
  texto: "Reabrir la tarea #11 en el tablero.",
  creadoEn: "2026-12-29T11:00:00.000Z",
  caducaEn: "2026-12-29T11:15:00.000Z",
};

const AVISOS_CON_UNO: DatosCampana = {
  noLeidos: 1,
  avisos: [
    {
      id: 42,
      momento: "2026-12-29T09:00:00.000Z",
      texto: "Se ha fijado su contraseña.",
      leido: false,
    },
  ],
};

function buscarBotones(nodo: ReactNode): ReactElement<{
  children?: ReactNode;
  disabled?: boolean;
  onClick?: () => void;
}>[] {
  if (!nodo || typeof nodo === "boolean" || typeof nodo === "string" || typeof nodo === "number") {
    return [];
  }
  if (Array.isArray(nodo)) return nodo.flatMap(buscarBotones);
  if (!isValidElement(nodo)) return [];
  const props = nodo.props as {
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
  };
  const propios =
    nodo.type === "button"
      ? [
          nodo as ReactElement<{
            children?: ReactNode;
            disabled?: boolean;
            onClick?: () => void;
          }>,
        ]
      : [];
  return [...propios, ...buscarBotones(props.children)];
}

describe("Campana — compatibilidad y confirmaciones pendientes", () => {
  const baseProps = (extra: Partial<PropsCampana> = {}): PropsCampana => ({
    datos: undefined,
    leyendo: false,
    falla: false,
    onLeer: () => {},
    ...extra,
  });

  it("mantiene el comportamiento anterior sin la prop confirmaciones", () => {
    const html = sinComentarios(
      renderToString(<Campana {...baseProps({ datos: AVISOS_CON_UNO })} />),
    );
    expect(html).toContain('<span class="avisos-n" aria-hidden="true">1</span>');
    expect(html).toContain("Notificaciones: 1 sin leer");

    const panelVacio = sinComentarios(renderToString(<PanelCampana {...baseProps()} />));
    expect(panelVacio).toContain("No tiene avisos.");
    expect(panelVacio).not.toContain("Pendientes de confirmar");
  });

  it("suma avisos sin leer y confirmaciones pendientes en la insignia y la etiqueta accesible", () => {
    const html = sinComentarios(
      renderToString(
        <Campana
          {...baseProps({
            datos: { noLeidos: 2, avisos: [] },
            confirmaciones: [CONFIRMACION_1, CONFIRMACION_2],
          })}
        />,
      ),
    );
    expect(html).toContain('<span class="avisos-n" aria-hidden="true">4</span>');
    expect(html).toContain("Notificaciones: 2 pendientes de confirmar, 2 sin leer");
  });

  it("etiquetaCampana distingue singular, plural y ausencia de pendientes", () => {
    expect(etiquetaCampana(0, 0)).toBe("Notificaciones");
    expect(etiquetaCampana(3, 0)).toBe("Notificaciones: 3 sin leer");
    expect(etiquetaCampana(0, 1)).toBe("Notificaciones: 1 pendiente de confirmar");
    expect(etiquetaCampana(0, 2)).toBe("Notificaciones: 2 pendientes de confirmar");
    expect(etiquetaCampana(1, 1)).toBe("Notificaciones: 1 pendiente de confirmar, 1 sin leer");
  });

  it("muestra la sección «Pendientes de confirmar» con texto, fechas y botones de confirmar y rechazar", () => {
    const html = sinComentarios(
      renderToString(
        <PanelCampana
          {...baseProps({
            datos: AVISOS_CON_UNO,
            confirmaciones: [CONFIRMACION_1],
          })}
        />,
      ),
    );
    expect(html).toContain("Pendientes de confirmar");
    expect(html).toContain(CONFIRMACION_1.texto);
    expect(html).toContain(`dateTime="${CONFIRMACION_1.creadoEn}"`);
    expect(html).toContain(`dateTime="${CONFIRMACION_1.caducaEn}"`);
    expect(html).toContain(">Confirmar</button>");
    expect(html).toContain(">Rechazar</button>");
    expect(html).toContain(">Avisos</h2>");
    expect(html).toContain("Se ha fijado su contraseña.");
    expect(html.indexOf("Pendientes de confirmar")).toBeLessThan(html.indexOf(">Avisos</h2>"));
  });

  it("con confirmaciones y sin avisos muestra «Sin otros avisos.» en lugar de «No tiene avisos.»", () => {
    const html = sinComentarios(
      renderToString(
        <PanelCampana
          {...baseProps({
            datos: { noLeidos: 0, avisos: [] },
            confirmaciones: [CONFIRMACION_1],
          })}
        />,
      ),
    );
    expect(html).toContain("Pendientes de confirmar");
    expect(html).toContain("Sin otros avisos.");
    expect(html).not.toContain("No tiene avisos.");
  });

  it("invoca onConfirmar y onRechazar con el elemento pulsado", () => {
    const onConfirmar = vi.fn();
    const onRechazar = vi.fn();
    const arbol = PanelCampana(
      baseProps({
        confirmaciones: [CONFIRMACION_1, CONFIRMACION_2],
        onConfirmar,
        onRechazar,
      }),
    );
    const botones = buscarBotones(arbol);
    const confirmar = botones.filter((b) => b.props.children === "Confirmar");
    const rechazar = botones.filter((b) => b.props.children === "Rechazar");
    expect(confirmar).toHaveLength(2);
    expect(rechazar).toHaveLength(2);

    confirmar[0]?.props.onClick?.();
    rechazar[1]?.props.onClick?.();
    expect(onConfirmar).toHaveBeenCalledTimes(1);
    expect(onConfirmar).toHaveBeenCalledWith(CONFIRMACION_1);
    expect(onRechazar).toHaveBeenCalledTimes(1);
    expect(onRechazar).toHaveBeenCalledWith(CONFIRMACION_2);
  });

  it("deshabilita solo los botones de la confirmación que se está resolviendo", () => {
    const arbol = PanelCampana(
      baseProps({
        confirmaciones: [CONFIRMACION_1, CONFIRMACION_2],
        resolviendoClave: CONFIRMACION_1.clave,
      }),
    );
    const botones = buscarBotones(arbol);
    expect(botones.map((b) => [b.props.children, Boolean(b.props.disabled)])).toEqual([
      ["Confirmar", true],
      ["Rechazar", true],
      ["Confirmar", false],
      ["Rechazar", false],
    ]);
  });

  it("muestra errorConfirmacion en un aviso accesible con role=alert", () => {
    const html = sinComentarios(
      renderToString(
        <PanelCampana
          {...baseProps({
            confirmaciones: [CONFIRMACION_1],
            errorConfirmacion: "La solicitud de confirmación ha caducado.",
          })}
        />,
      ),
    );
    expect(html).toContain(
      '<p class="avisos-error" role="alert">La solicitud de confirmación ha caducado.</p>',
    );
  });
});
