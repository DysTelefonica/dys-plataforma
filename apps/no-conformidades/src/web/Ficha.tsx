import { Link, useLocation } from "react-router";
import { SesionCaducada } from "./SesionCaducada";

/** La dirección de cada NC de proyecto. Su contenido llega con la ficha. */
export function Ficha({ caducada }: { caducada: boolean }) {
  // La lista deja aquí su búsqueda; el navegador la conserva al recargar.
  const { state } = useLocation();
  return (
    <>
      <div className="ph">
        <h1>No conformidad de proyecto</h1>
      </div>
      {caducada && <SesionCaducada />}
      <p>
        <b>Próximamente.</b> Aquí podrá consultar la ficha de esta no conformidad.
      </p>
      <p>
        <Link to={{ pathname: "/proyecto", search: state?.busqueda }}>Volver a los resultados</Link>
      </p>
    </>
  );
}
