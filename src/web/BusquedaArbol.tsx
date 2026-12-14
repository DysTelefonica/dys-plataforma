import { Link } from "react-router";
import type { NodoBusqueda, ResultadoBusqueda, TipoNodo } from "../shared/busqueda";
import { type NodoArbol, resumenHijos } from "./busqueda-arbol";
import { estadoClase, estadoTexto } from "./etiquetas";
import { fechaNumerica } from "./fechas";
import { Icon } from "./Icon";

const TIPO: Record<TipoNodo, { corto: string; largo: string; clase: string }> = {
  AM: { corto: "AM", largo: "Acuerdo marco", clase: "t-am" },
  C: { corto: "C", largo: "Expediente individual", clase: "t-c" },
  L: { corto: "Lote", largo: "Lote", clase: "t-l" },
  B: { corto: "Basado", largo: "Basado", clase: "t-b" },
};

function vigencia(nodo: NodoBusqueda) {
  const { inicio, fin } = nodo;
  if (inicio && fin) return `${fechaNumerica(inicio)} – ${fechaNumerica(fin)}`;
  if (inicio) return `Desde ${fechaNumerica(inicio)}`;
  if (fin) return `Hasta ${fechaNumerica(fin)}`;
  return <span className="nul">Sin fechas</span>;
}

type Props = {
  arbol: { acuerdos: NodoArbol[]; individuales: NodoArbol[] };
  abiertos: ReadonlySet<number>;
  alternar: (id: number) => void;
  recuentos: ResultadoBusqueda["recuentos"];
  /** `?criterios` de esta búsqueda: la ficha lo devuelve con «Volver a la búsqueda». */
  busqueda: string;
};

/** El árbol como listas anidadas con un botón de despliegue por nodo con hijos. */
export function BusquedaArbol({ arbol, abiertos, alternar, recuentos, busqueda }: Props) {
  const fila = (n: NodoArbol) => (
    <Fila key={n.nodo.id} n={n} abiertos={abiertos} alternar={alternar} busqueda={busqueda} />
  );
  return (
    <>
      <div className="bq-thead" aria-hidden="true">
        <span>Expediente</span>
        <span>Tipo · Estado</span>
        <span>Vigencia</span>
        <span>Contratista</span>
      </div>
      {arbol.acuerdos.length > 0 && (
        <section aria-labelledby="bq-s-am">
          <h3 className="bq-sect" id="bq-s-am">
            Acuerdos marco
            <span className="bq-n num">{recuentos.am}</span>
          </h3>
          <ul className="bq-tree">{arbol.acuerdos.map(fila)}</ul>
        </section>
      )}
      {arbol.individuales.length > 0 && (
        <section aria-labelledby="bq-s-ind">
          <h3 className="bq-sect" id="bq-s-ind">
            Expedientes individuales
            <span className="bq-n num">{recuentos.individuales}</span>
          </h3>
          <ul className="bq-tree">{arbol.individuales.map(fila)}</ul>
        </section>
      )}
    </>
  );
}

function Fila({
  n,
  abiertos,
  alternar,
  busqueda,
}: Pick<Props, "abiertos" | "alternar" | "busqueda"> & { n: NodoArbol }) {
  const { nodo } = n;
  const tiene = n.hijos.length > 0;
  const abierto = tiene && abiertos.has(nodo.id);
  const tipo = TIPO[nodo.tipo];
  const origen = nodo.tipo === "B" ? nodo.ejercito : nodo.organo;
  const resumen = resumenHijos(n);
  const idHijos = `bq-h-${nodo.id}`;

  return (
    <li>
      <div className="bq-row">
        <div className="bq-nm">
          {tiene ? (
            <button
              type="button"
              className="bq-exp"
              aria-expanded={abierto}
              aria-controls={abierto ? idHijos : undefined}
              aria-label={`${abierto ? "Contraer" : "Expandir"} ${nodo.codigo}`}
              onClick={() => alternar(nodo.id)}
            >
              <span className="bq-chev">
                <Icon nombre="chev" tam="sm" />
              </span>
            </button>
          ) : (
            <span className="bq-sp0" />
          )}
          <div className="bq-tx">
            <div className="bq-t1">
              {nodo.titulo}
              {!nodo.coincide && (
                <span
                  className="bq-ctx"
                  title="No coincide con los criterios; se muestra porque contiene resultados"
                >
                  Contexto
                </span>
              )}
            </div>
            <div className="bq-t2">
              <Link className="code num" to={`/expedientes/${nodo.id}`} state={{ busqueda }}>
                {nodo.codigo}
              </Link>
              {origen && <span> · {origen}</span>}
              {resumen && <span className="bq-kids"> · {resumen}</span>}
            </div>
          </div>
        </div>
        <div className="bq-tt">
          <span className={`bq-tipo ${tipo.clase}`}>
            <span aria-hidden={tipo.corto !== tipo.largo}>{tipo.corto}</span>
            {tipo.corto !== tipo.largo && <span className="sr">{tipo.largo}</span>}
          </span>
          {nodo.estado ? (
            <span className={`badge b-${estadoClase(nodo.estado)}`}>
              <span className="sr">Estado: </span>
              {estadoTexto(nodo.estado)}
            </span>
          ) : (
            <span className="nul">—</span>
          )}
        </div>
        <div className="num bq-vig">
          <span className="sr">Vigencia: </span>
          {vigencia(nodo)}
        </div>
        <div className="bq-con" title={nodo.contratista ?? undefined}>
          <span className="sr">Contratista: </span>
          {nodo.contratista ?? <span className="nul">—</span>}
        </div>
      </div>
      {abierto && (
        <ul className={`bq-tree bq-hijos ${nodo.tipo === "L" ? "bq-nivel2" : ""}`} id={idHijos}>
          {n.hijos.map((h) => (
            <Fila
              key={h.nodo.id}
              n={h}
              abiertos={abiertos}
              alternar={alternar}
              busqueda={busqueda}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
