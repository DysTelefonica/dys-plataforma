import { type FormEvent, useState } from "react";
import {
  type CriteriosBusqueda,
  OPCIONES_E2E,
  OPCIONES_PECAL,
  OPCIONES_POSTAGEDO,
  type OpcionesBusqueda,
} from "../shared/busqueda";
import { type Activo, type ClaveCriterio, ETIQUETA } from "./busqueda-criterios";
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
  /** Clase de la rejilla (`bq-s2`…), para campos que ocupan varias columnas. */
  ancho?: string;
  alCambiar: (valor: string | undefined) => void;
}) {
  const todas =
    valor !== undefined && !opciones.some((o) => o.valor === valor)
      ? [{ valor, texto: valor }, ...opciones]
      : opciones;
  return (
    <div className={ancho ? `fld ${ancho}` : "fld"}>
      <label className="bq-fl" htmlFor={`bq-${clave}`}>
        {ETIQUETA[clave]}
      </label>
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
  opciones: Opcion[];
  alCambiar: (valor: string | undefined) => void;
}) {
  const todas = [...opciones, { valor: "", texto: "Todos" }];
  const actual = valor ?? "";
  return (
    <fieldset className="bq-grupo">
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
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const simples = (valores: string[] | undefined): Opcion[] =>
  (valores ?? []).map((v) => ({ valor: v, texto: v }));

type Props = {
  criterios: CriteriosBusqueda;
  activos: Activo[];
  /** Solo la persona administradora elige «Post AGEDO». */
  esAdmin: boolean;
  opciones: OpcionesBusqueda | undefined;
  opcionesError: boolean;
  texto: string;
  alEscribir: (texto: string) => void;
  alAplicarTexto: (e: FormEvent) => void;
  cambiar: Cambiar;
  alRestablecer: () => void;
  alQuitarTodos: () => void;
  /** Avisa de que el panel se ha plegado o desplegado (la altura de las listas depende de él). */
  alPlegar: (abierto: boolean) => void;
};

/** Los criterios agrupados por significado; se pliegan a una línea que resume los activos. */
export function BusquedaCriterios({
  criterios: c,
  activos,
  esAdmin,
  opciones,
  opcionesError,
  texto,
  alEscribir,
  alAplicarTexto,
  cambiar,
  alRestablecer,
  alQuitarTodos,
  alPlegar,
}: Props) {
  const [abierto, setAbierto] = useState(true);
  const alternar = () => {
    setAbierto(!abierto);
    alPlegar(!abierto);
  };
  const resumen = activos.length
    ? activos.map((a) => `${a.etiqueta} ${a.valor}`).join(" · ")
    : esAdmin
      ? "Sin criterios: se muestran todos los expedientes"
      : "Sin criterios: se muestran todos los expedientes posteriores a AGEDO";

  return (
    <section className="card bq-cp" aria-label="Criterios de búsqueda">
      <div className="bq-cph">
        <button
          type="button"
          className="bq-tg"
          aria-expanded={abierto}
          aria-controls="bq-cpb"
          onClick={alternar}
        >
          <span className="bq-chev">
            <Icon nombre="chev" tam="sm" />
          </span>
          Criterios de búsqueda
        </button>
        <span className="bq-resumen" aria-live="polite">
          {abierto ? "" : resumen}
        </span>
        <button
          type="button"
          className="btn mini"
          title={
            esAdmin
              ? "Ámbito DEFENSA y Post-AGEDO «Sólo», como abre el formulario"
              : "Ámbito DEFENSA, como abre el formulario"
          }
          onClick={alRestablecer}
        >
          Restablecer criterios
        </button>
        <button type="button" className="btn mini" onClick={alQuitarTodos}>
          Quitar todos
        </button>
      </div>
      <search hidden={!abierto}>
        <form
          className="bq-cpb"
          id="bq-cpb"
          aria-label="Criterios de búsqueda"
          autoComplete="off"
          onSubmit={alAplicarTexto}
        >
          {opcionesError && (
            <p className="err bq-cpe" role="alert">
              No se han podido cargar las opciones de los criterios.
            </p>
          )}
          <fieldset className="bq-g">
            <legend>Identificación</legend>
            <div className="bq-gg bq-c2">
              <div className="fld bq-s2">
                <label className="bq-fl" htmlFor="bq-q">
                  {ETIQUETA.q}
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
              </div>
              <Desplegable
                clave="estado"
                valor={c.estado}
                opciones={(opciones?.estados ?? []).map((e) => ({
                  valor: e,
                  texto: estadoTexto(e),
                }))}
                alCambiar={(estado) => cambiar({ estado })}
              />
              <Desplegable
                clave="ambito"
                valor={c.ambito}
                opciones={simples(opciones?.ambitos)}
                alCambiar={(ambito) => cambiar({ ambito })}
              />
              <Desplegable
                clave="codigo"
                valor={c.codigo}
                opciones={simples(opciones?.codigos)}
                alCambiar={(codigo) => cambiar({ codigo })}
              />
              <Desplegable
                clave="idexp"
                valor={c.idexp?.toString()}
                opciones={(opciones?.ids ?? []).map((i) => ({
                  valor: String(i),
                  texto: String(i),
                }))}
                alCambiar={(idexp) => cambiar({ idexp: idexp ? Number(idexp) : undefined })}
              />
            </div>
          </fieldset>
          <fieldset className="bq-g">
            <legend>Empresa y responsables</legend>
            <div className="bq-gg bq-c6">
              <Desplegable
                clave="contratista"
                valor={c.contratista}
                opciones={simples(opciones?.contratistas)}
                ancho="bq-s6"
                alCambiar={(contratista) => cambiar({ contratista })}
              />
              <Desplegable
                clave="comercial"
                valor={c.comercial}
                opciones={simples(opciones?.comerciales)}
                ancho="bq-s3"
                alCambiar={(comercial) => cambiar({ comercial })}
              />
              <Desplegable
                clave="jp"
                valor={c.jp}
                opciones={simples(opciones?.jps)}
                ancho="bq-s3"
                alCambiar={(jp) => cambiar({ jp })}
              />
              <Desplegable
                clave="rac"
                valor={c.rac}
                opciones={simples(opciones?.racs)}
                ancho="bq-s2"
                alCambiar={(rac) => cambiar({ rac })}
              />
              <Desplegable
                clave="tecnico"
                valor={c.tecnico}
                opciones={simples(opciones?.tecnicos)}
                ancho="bq-s2"
                alCambiar={(tecnico) => cambiar({ tecnico })}
              />
              <Desplegable
                clave="calidad"
                valor={c.calidad}
                opciones={simples(opciones?.calidad)}
                ancho="bq-s2"
                alCambiar={(calidad) => cambiar({ calidad })}
              />
            </div>
          </fieldset>
          <fieldset className="bq-g">
            <legend>Clasificación</legend>
            <div className="bq-gg bq-c1">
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
              {esAdmin && (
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
              )}
              <Grupo
                clave="e2e"
                valor={c.e2e}
                opciones={[
                  { valor: OPCIONES_E2E[0], texto: "Sí" },
                  { valor: OPCIONES_E2E[1], texto: "No" },
                ]}
                alCambiar={(e2e) => cambiar({ e2e: e2e as CriteriosBusqueda["e2e"] })}
              />
            </div>
          </fieldset>
        </form>
      </search>
    </section>
  );
}
