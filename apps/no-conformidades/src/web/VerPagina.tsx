import { useFicha } from "./FichaEditable";

/** La página del doble clic en el pie de las listas del Access, en otra pestaña. */
export function VerPagina() {
  const { nc } = useFicha();
  return (
    <a
      className="btn"
      href={`${import.meta.env.BASE_URL}api/${nc.base}/${nc.id}/pagina`}
      target="_blank"
      rel="noreferrer"
    >
      Ver como página
    </a>
  );
}
