import { type ReactNode, useEffect, useState } from "react";
import { Campana, type PropsCampana } from "./Campana";
import {
  consultarDespliegueCompartido,
  formatearDespliegue,
  type InfoDespliegue,
} from "./despliegue";
import { type Enlace, enlaceHtml } from "./enlace";
import { TRAZOS_COMUNES, Trazo } from "./Icon";
import { iniciales } from "./iniciales";
import { LogoTelefonica } from "./LogoTelefonica";
import { SelectorTema } from "./SelectorTema";

export type PropsCabecera = {
  /** Dirección del enlace de la marca. */
  inicio: string;
  /** Lo que lee el lector de pantalla en el enlace de la marca. */
  etiquetaInicio: string;
  /** Icono de la aplicación, dentro del recuadro de la marca. */
  logo: ReactNode;
  /** Nombre de la aplicación. */
  titulo: ReactNode;
  /** El botón de cambiar de aplicación; ocupa el sitio de la marca. Sin él, la marca enlazada. */
  selector?: ReactNode;
  /** Cómo pintar el enlace de la marca; por defecto, un `<a href>`. */
  enlace?: Enlace;
  /** Entre la marca y el hueco: el buscador de la Lanzadera, la navegación de Expedientes. */
  centro?: ReactNode;
  /** Botones propios de la aplicación, antes de la campana. */
  acciones?: ReactNode;
  /** Si es `true`, muestra el selector de tema en la cabecera. Por defecto `false` (aplicaciones aún sin modo oscuro). */
  modoOscuro?: boolean;
  /** Marca ISO del último despliegue; si se omite, se lee de `/api/healthz` en el navegador. */
  despliegue?: string | null;
  avisos: PropsCampana;
  persona: { nombre: string; detalle: string };
  /** Sin esta función no hay botón de cambiar contraseña. */
  onCambiarContrasena?: () => void;
  /** Sin esta función no hay botón de cerrar sesión. */
  onSalir?: () => void;
  saliendo?: boolean;
  /** Al final de la cabecera: el diálogo de cambiar contraseña. */
  children?: ReactNode;
};

/** La cabecera de las aplicaciones: marca, avisos y persona. Solo pinta lo que recibe. */
export function Cabecera({
  inicio,
  etiquetaInicio,
  logo,
  titulo,
  selector,
  enlace = enlaceHtml,
  centro,
  acciones,
  modoOscuro = false,
  despliegue,
  avisos,
  persona,
  onCambiarContrasena,
  onSalir,
  saliendo = false,
  children,
}: PropsCabecera) {
  const [consultado, setConsultado] = useState<InfoDespliegue | null>(null);

  useEffect(() => {
    if (despliegue !== undefined) return;
    let activo = true;
    void consultarDespliegueCompartido().then((info) => {
      if (activo) setConsultado(info);
    });
    return () => {
      activo = false;
    };
  }, [despliegue]);

  const infoDespliegue = despliegue !== undefined ? formatearDespliegue(despliegue) : consultado;

  return (
    <header className="top" data-despliegue={infoDespliegue?.iso}>
      <span className="top-marca">
        <LogoTelefonica decorativo />
      </span>
      <span className="top-sep" aria-hidden="true" />
      {selector ??
        enlace({
          destino: inicio,
          className: "brand",
          ariaLabel: etiquetaInicio,
          children: (
            <>
              <span className="logo">{logo}</span>
              <span>{titulo}</span>
            </>
          ),
        })}
      {centro}
      <span className="grow" />
      {infoDespliegue && (
        <span className="top-despliegue num" title={infoDespliegue.detalle}>
          <span className="top-despliegue-etiq">Despliegue </span>
          <time dateTime={infoDespliegue.iso}>{infoDespliegue.corto}</time>
        </span>
      )}
      {acciones}
      {modoOscuro && <SelectorTema />}
      <Campana {...avisos} />
      <div className="me">
        <span className="av" aria-hidden="true">
          {iniciales(persona.nombre)}
        </span>
        <div className="me-datos">
          <b>{persona.nombre}</b>
          <span>{persona.detalle}</span>
        </div>
        {onCambiarContrasena && (
          <button
            className="iconbtn"
            type="button"
            onClick={onCambiarContrasena}
            title="Cambiar contraseña"
          >
            <Trazo d={TRAZOS_COMUNES.lock} />
            <span className="sr">Cambiar contraseña</span>
          </button>
        )}
        {onSalir && (
          <button
            className="iconbtn"
            type="button"
            onClick={onSalir}
            disabled={saliendo}
            title="Cerrar sesión"
          >
            <Trazo d={TRAZOS_COMUNES.logout} />
            <span className="sr">Cerrar sesión</span>
          </button>
        )}
      </div>
      {children}
    </header>
  );
}
