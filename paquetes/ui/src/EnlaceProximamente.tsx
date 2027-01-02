import { type Enlace, enlaceHtml } from "./enlace";

type Props = {
  nombre: string;
  /** Identificador de la acción en la lista de pendientes: las pruebas de pantalla buscan por él. */
  clave: string;
  condicion?: string;
  /** La pantalla pintada en la que está la acción (`PantallaPendiente`). */
  destino: string;
  enlace?: Enlace;
};

/** Como `BotonProximamente`, para la acción que ya tiene su pantalla pintada: lleva a verla. */
export function EnlaceProximamente({
  nombre,
  clave,
  condicion,
  destino,
  enlace = enlaceHtml,
}: Props) {
  return (
    <span data-pendiente={clave}>
      {enlace({
        destino,
        className: "btn sm pendiente",
        children: (
          <>
            <span>{nombre}</span>
            <small className="pd">Próximamente · Ver la pantalla</small>
            {condicion && <small>{condicion}</small>}
          </>
        ),
      })}
    </span>
  );
}
