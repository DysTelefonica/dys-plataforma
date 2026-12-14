import { Link, useParams } from "react-router";

/** Marcador de posición: la ficha con sus pestañas llega en la siguiente tarea. */
export function Expediente() {
  const { id } = useParams();
  return (
    <>
      <div className="ph">
        <div>
          <p className="eyebrow">Expediente</p>
          <h1>Expediente {id}</h1>
          <p className="ph-sub">La ficha llegará próximamente.</p>
        </div>
      </div>
      <Link className="btn" to="/bandeja">
        Volver a la bandeja
      </Link>
    </>
  );
}
