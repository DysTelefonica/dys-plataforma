import { Link } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import {
  ACTIVIDAD_INMEDIATA,
  type Entrada,
  GESTIONES_SEGUIMIENTO,
  GOBIERNO_REFERENCIA,
} from "./secciones";

function Tarjeta({ entrada: e }: { entrada: Entrada }) {
  const contenido = (
    <>
      <span className="recuadro">
        <Icon nombre={e.icono} />
      </span>
      <span className="tx">
        <b>{e.nombre}</b>
        <span className="sub">{e.descripcion}</span>
        {!e.ruta && <small>Próximamente</small>}
      </span>
    </>
  );
  return e.ruta ? (
    <Link className="tarjeta" to={e.ruta}>
      {contenido}
    </Link>
  ) : (
    <button type="button" className="tarjeta" aria-disabled="true">
      {contenido}
    </button>
  );
}

function Area({
  me,
  id,
  titulo,
  entradas,
}: {
  me: Me;
  id: string;
  titulo: string;
  entradas: readonly Entrada[];
}) {
  const visibles = entradas.filter((e) => me.rol !== "tecnico" || !e.restringida);
  if (visibles.length === 0) return null;
  return (
    <section className="area" aria-labelledby={`area-${id}`}>
      <h2 id={`area-${id}`}>{titulo}</h2>
      <ul className="tarjetas">
        {visibles.map((e) => (
          <li key={e.nombre} className={e.destacada ? "doble" : undefined}>
            <Tarjeta entrada={e} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Entry screen (Direction A): grouped card grid by operational area. */
export function Inicio({ me }: { me: Me }) {
  return (
    <>
      <h1>Inicio</h1>
      <Area me={me} id="actividad" titulo="Actividad inmediata" entradas={ACTIVIDAD_INMEDIATA} />
      <Area
        me={me}
        id="gestiones"
        titulo="Gestiones y seguimiento"
        entradas={GESTIONES_SEGUIMIENTO}
      />
      {me.rol !== "tecnico" && (
        <Area me={me} id="gobierno" titulo="Gobierno y referencia" entradas={GOBIERNO_REFERENCIA} />
      )}
    </>
  );
}
