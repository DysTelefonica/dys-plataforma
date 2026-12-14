import { type FormEvent, type ReactNode, useState } from "react";
import {
  type CriteriosBusqueda,
  OPCIONES_PECAL,
  OPCIONES_POSTAGEDO,
  type OpcionesBusqueda,
} from "../shared/busqueda";
import { type ClaveCriterio, ETIQUETA } from "./busqueda-criterios";
import { estadoTexto } from "./etiquetas";
import { Icon } from "./Icon";

type Opcion = { valor: string; texto: string };
type Cambiar = (cambios: Partial<CriteriosBusqueda>) => void;

/** «Todos» (valor vacío) y las opciones; si el valor vigente no está en la lista (aún carga) se añade para mostrarlo. */
function Desplegable({
  clave,
  valor,
  opciones,
  ancho,
  alCambiar,
}: {
  clave: ClaveCriterio;
  valor: string | undefined;
  opciones: Opcion[];
  ancho?: boolean;
  alCambiar: (valor: string | undefined) => void;
}) {
  const todas =
    valor !== undefined && !opciones.some((o) => o.valor === valor)
      ? [{ valor, texto: valor }, ...opciones]
      : opciones;
  return (
    <div className={ancho ? "fld bq-w" : "fld"}>
      <label htmlFor={`bq-${clave}`}>{ETIQUETA[clave]}</label>
      <select
        id={`bq-${clave}`}
        value={valor ?? ""}
        onChange={(e) => alCambiar(e.target.value || undefined)}
      >
        <option value="">Todos</option>
        {todas.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Opciones excluyentes con «Todos» al final, como los grupos de opciones del legacy. */
function Grupo({
  clave,
  valor,
  opciones,
  alCambiar,
}: {
  clave: ClaveCriterio;
  valor: string | undefined;
  opciones: (Opcion & { resto?: string })[];
  alCambiar: (valor: string | undefined) => void;
}) {
  const todas = [...opciones, { valor: "", texto: "Todos" }];
  const actual = valor ?? "";
  return (
    <fieldset className="bq-grupo bq-w">
      <legend className="bq-leg">{ETIQUETA[clave]}</legend>
      <div className="seg">
        {todas.map((o) => (
          <label key={o.valor} className="bq-op">
            <input
              type="radio"
              name={`bq-${clave}`}
              value={o.valor}
              checked={actual === o.valor}
              onChange={() => alCambiar(o.valor || undefined)}
            />
            {o.texto}
            {o.resto && <span className="sr"> {o.resto}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const simples = (valores: string[] | undefined): Opcion[] =>
  (valores ?? []).map((v) => ({ valor: v, texto: v }));

/** Personas: el nombre de pila basta para elegir (como en el legacy); el nombre completo queda para lectores de pantalla. */
function personas(valores: string[] | undefined) {
  const lista = valores ?? [];
  const pilas = lista.map((v) => v.split(" ")[0] ?? v);
  return lista.map((v, i) => {
    const pila = pilas[i] ?? v;
    const repetida = pilas.filter((p) => p === pila).length > 1;
    return repetida || pila === v
      ? { valor: v, texto: v }
      : { valor: v, texto: pila, resto: v.slice(pila.length).trim() };
  });
}

type Props = {
  criterios: CriteriosBusqueda;
  opciones: OpcionesBusqueda | undefined;
  opcionesError: boolean;
  texto: string;
  alEscribir: (texto: string) => void;
  alAplicarTexto: (e: FormEvent) => void;
  cambiar: Cambiar;
  alLimpiar: () => void;
};

/** Panel de criterios fijo a la izquierda: palabra clave, las tres bandas del formulario del legacy y Limpiar. */
export function BusquedaCriterios({
  criterios: c,
  opciones,
  opcionesError,
  texto,
  alEscribir,
  alAplicarTexto,
  cambiar,
  alLimpiar,
}: Props) {
  // Una banda con algún criterio activo empieza abierta, para que no haya filtros ocultos.
  const [abiertas, setAbiertas] = useState([
    true,
    c.codigo !== undefined || c.idexp !== undefined || !!c.tecnico || !!c.calidad,
    !!c.comercial || !!c.jp || !!c.rac,
  ]);
  const alternarBanda = (i: number, abierta: boolean) =>
    setAbiertas((previas) => previas.map((p, j) => (j === i ? abierta : p)));

  const bandas: { titulo: string; contenido: ReactNode }[] = [
    {
      titulo: "Estado, contratista, PECAL, seguridad y ámbito",
      contenido: (
        <>
          <Desplegable
            clave="estado"
            valor={c.estado}
            opciones={(opciones?.estados ?? []).map((e) => ({ valor: e, texto: estadoTexto(e) }))}
            alCambiar={(estado) => cambiar({ estado })}
          />
          <Desplegable
            clave="ambito"
            valor={c.ambito}
            opciones={simples(opciones?.ambitos)}
            alCambiar={(ambito) => cambiar({ ambito })}
          />
          <Desplegable
            clave="contratista"
            valor={c.contratista}
            opciones={simples(opciones?.contratistas)}
            ancho
            alCambiar={(contratista) => cambiar({ contratista })}
          />
          <Grupo
            clave="pecal"
            valor={c.pecal}
            opciones={[
              { valor: OPCIONES_PECAL[0], texto: "Con PECAL" },
              { valor: OPCIONES_PECAL[1], texto: "Sin PECAL" },
            ]}
            alCambiar={(pecal) => cambiar({ pecal: pecal as CriteriosBusqueda["pecal"] })}
          />
          <Grupo
            clave="seguridad"
            valor={c.seguridad}
            opciones={simples(opciones?.seguridad)}
            alCambiar={(seguridad) => cambiar({ seguridad })}
          />
        </>
      ),
    },
    {
      titulo: "Nº Exp, IDExp, técnico de seguridad y calidad",
      contenido: (
        <>
          <Desplegable
            clave="codigo"
            valor={c.codigo}
            opciones={simples(opciones?.codigos)}
            ancho
            alCambiar={(codigo) => cambiar({ codigo })}
          />
          <Desplegable
            clave="idexp"
            valor={c.idexp?.toString()}
            opciones={(opciones?.ids ?? []).map((i) => ({ valor: String(i), texto: String(i) }))}
            alCambiar={(idexp) => cambiar({ idexp: idexp ? Number(idexp) : undefined })}
          />
          <Grupo
            clave="tecnico"
            valor={c.tecnico}
            opciones={personas(opciones?.tecnicos)}
            alCambiar={(tecnico) => cambiar({ tecnico })}
          />
          <Grupo
            clave="calidad"
            valor={c.calidad}
            opciones={personas(opciones?.calidad)}
            alCambiar={(calidad) => cambiar({ calidad })}
          />
        </>
      ),
    },
    {
      titulo: "Comercial, jefe de proyecto, RAC y post-AGEDO",
      contenido: (
        <>
          <Desplegable
            clave="comercial"
            valor={c.comercial}
            opciones={simples(opciones?.comerciales)}
            ancho
            alCambiar={(comercial) => cambiar({ comercial })}
          />
          <Desplegable
            clave="jp"
            valor={c.jp}
            opciones={simples(opciones?.jps)}
            ancho
            alCambiar={(jp) => cambiar({ jp })}
          />
          <Desplegable
            clave="rac"
            valor={c.rac}
            opciones={simples(opciones?.racs)}
            ancho
            alCambiar={(rac) => cambiar({ rac })}
          />
          <Grupo
            clave="postagedo"
            valor={c.postagedo}
            opciones={[
              { valor: OPCIONES_POSTAGEDO[0], texto: "No" },
              { valor: OPCIONES_POSTAGEDO[1], texto: "Sólo" },
            ]}
            alCambiar={(postagedo) =>
              cambiar({ postagedo: postagedo as CriteriosBusqueda["postagedo"] })
            }
          />
        </>
      ),
    },
  ];

  return (
    <aside className="card bq-crit" aria-labelledby="bq-ct">
      <div className="bq-crit-h">
        <h2 id="bq-ct">Criterios de búsqueda</h2>
        <p className="bq-crit-s">Se aplican al instante, como en el formulario del legacy.</p>
      </div>
      <div className="bq-cb">
        <search>
          <form className="bq-kw" onSubmit={alAplicarTexto}>
            <label className="bq-kw-l" htmlFor="bq-q">
              Palabra clave
            </label>
            <div className="bq-kwc">
              <Icon nombre="search" tam="sm" />
              <input
                className="bq-kwi"
                id="bq-q"
                type="search"
                value={texto}
                onChange={(e) => alEscribir(e.target.value)}
                placeholder="Título, nemotécnico, Nº Exp o ID"
                autoComplete="off"
              />
            </div>
          </form>
        </search>
        {opcionesError && (
          <p className="err" role="alert">
            No se han podido cargar las opciones de los criterios.
          </p>
        )}
        {bandas.map((b, i) => (
          <details
            key={b.titulo}
            className="bq-banda"
            open={abiertas[i]}
            onToggle={(e) => alternarBanda(i, e.currentTarget.open)}
          >
            <summary>
              <span className="bq-chev">
                <Icon nombre="chev" tam="sm" />
              </span>
              {b.titulo}
            </summary>
            <div className="bq-banda-c">{b.contenido}</div>
          </details>
        ))}
      </div>
      <div className="bq-cf">
        <button
          type="button"
          className="btn"
          title="Ámbito Defensa y Post-AGEDO No, como abre el legacy"
          onClick={alLimpiar}
        >
          Limpiar
        </button>
      </div>
    </aside>
  );
}
