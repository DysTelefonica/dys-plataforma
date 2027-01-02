type Props = {
  nombre: string;
  /** Identificador de la acción en la lista de pendientes de la aplicación: las pruebas de pantalla buscan por él. */
  clave: string;
  /** Una condición que la pantalla no puede comprobar, en palabras. */
  condicion?: string;
};

/**
 * Una acción que tiene el Access y la web todavía no, en el sitio donde se buscaría. Recibe el foco para que se pueda
 * leer, y no hace nada.
 */
export function BotonProximamente({ nombre, clave, condicion }: Props) {
  return (
    <button type="button" className="btn sm pendiente" aria-disabled="true" data-pendiente={clave}>
      <span>{nombre}</span>
      <small className="pd">Próximamente</small>
      {condicion && <small>{condicion}</small>}
    </button>
  );
}
