import { urlApi } from "./api";
import { useFicha } from "./FichaEditable";

/** La página del doble clic en el pie de las listas del Access, en otra pestaña. */
export function VerPagina() {
  const { nc } = useFicha();
  return (
    <a
      className="btn"
      href={urlApi(`/api/${nc.base}/${nc.id}/pagina`)}
      target="_blank"
      rel="noreferrer"
    >
      Ver como página
    </a>
  );
}
