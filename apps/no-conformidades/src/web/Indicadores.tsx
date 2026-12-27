import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import type { Indicador, Periodo } from "../shared/indicadores";
import { ErrorApi } from "./api";
import { fetchExcelIndicador, fetchIndicadores, type PeriodoEscrito } from "./api-indicadores";
import { Carga } from "./Carga";
import { descargar } from "./descarga";
import { Icon } from "./Icon";
import { ErrorCampo, idDe, idError } from "./NuevaCampos";
import { comprobarAnio, diasDe } from "./reglas-indicadores";
import { SesionCaducada } from "./SesionCaducada";

const TEXTOS: Record<Indicador, { titulo: string; cuenta: string; excel: string }> = {
  ABIERTAS: {
    titulo: "Abiertas en el periodo",
    cuenta: "Las que tienen la fecha de apertura dentro del periodo, aunque ya estén cerradas.",
    excel: "Una fila por no conformidad.",
  },
  REPLAN: {
    titulo: "Replanificadas",
    cuenta:
      "Las que en el periodo cambiaron la fecha de alguna tarea y eso retrasó el final del conjunto de sus tareas. Cada una cuenta una vez, aunque se retrasara varias.",
    excel: "Una fila por no conformidad, y otra hoja con cada retraso.",
  },
  DURANTE: {
    titulo: "Abiertas durante el periodo",
    cuenta:
      "Las que han estado abiertas algún día del periodo. Cuentan también las que se abrieron antes y las que ya se han cerrado.",
    excel: "Una fila por no conformidad.",
  },
  RIESGO: {
    titulo: "Con riesgo asociado",
    cuenta:
      "Las que tienen riesgos asociados y la última decisión sobre ellos se tomó en el periodo.",
    excel: "Una fila por no conformidad, con los códigos de sus riesgos.",
  },
};

/** Uno de los cuatro, con su Excel. */
function Tarjeta({ clave, total, periodo }: { clave: Indicador; total: number; periodo: Periodo }) {
  const { titulo, cuenta, excel } = TEXTOS[clave];
  const { mutate, isPending, error, data } = useMutation({
    mutationFn: () => fetchExcelIndicador(clave, periodo),
    // Sin red, que falle y se diga, en vez de descargarlo solo cuando vuelva.
    networkMode: "always",
    onSuccess: ({ blob, nombre }) => descargar(blob, nombre),
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  return (
    <section className="card panel indicador" aria-labelledby={`indicador-${clave}`}>
      <h2 id={`indicador-${clave}`}>{titulo}</h2>
      <p className="total">{total.toLocaleString("es-ES")}</p>
      <p>{cuenta}</p>
      <div className="fld">
        {/* Mientras descarga no se desactiva: perdería el foco. */}
        <button
          type="button"
          className="btn"
          disabled={total === 0}
          aria-describedby={`excel-${clave}`}
          onClick={() => !isPending && mutate()}
        >
          <Icon nombre="file" />
          <span>{isPending ? "Descargando…" : "Descargar Excel"}</span>
          <span className="sr"> de «{titulo}»</span>
        </button>
        <span className="hint" id={`excel-${clave}`}>
          {total === 0 ? "No hay ninguna en este periodo." : excel}
        </span>
        <span role="status">
          {data && <span className="bien">Excel descargado: {data.nombre}</span>}
          {error && estado !== 401 && (
            <span className="err">
              {estado === 400 && texto ? texto : "No se ha podido descargar. Vuelva a intentarlo."}
            </span>
          )}
        </span>
        {estado === 401 && <SesionCaducada />}
      </div>
    </section>
  );
}

/** «Informe indicador»: los cuatro indicadores de proyecto de un semestre. */
export function Indicadores({ caducada }: { caducada: boolean }) {
  // Con `vez`, «Calcular» los vuelve a pedir aunque el periodo sea el mismo. Al llegar, el semestre de hoy.
  const [pedido, setPedido] = useState<{ periodo: Partial<PeriodoEscrito>; vez: number }>({
    periodo: {},
    vez: 0,
  });
  const [escrito, setEscrito] = useState<PeriodoEscrito>();
  const [error, setError] = useState<string>();
  const anio = useRef<HTMLInputElement>(null);
  const consulta = useQuery({
    queryKey: ["indicadores", pedido],
    queryFn: ({ signal }) => fetchIndicadores(pedido.periodo, signal),
  });
  const { data } = consulta;
  const calculado = data && { anio: String(data.anio), semestre: String(data.semestre) };
  const valores = escrito ?? calculado;
  const cambiado =
    calculado &&
    valores &&
    (valores.anio.trim() !== calculado.anio || valores.semestre !== calculado.semestre);
  const calcular = (e: FormEvent) => {
    e.preventDefault();
    if (!valores) return;
    const periodo = { ...valores, anio: valores.anio.trim() };
    const mal = comprobarAnio(periodo.anio);
    setError(mal);
    if (mal) {
      anio.current?.focus();
      return;
    }
    setEscrito(periodo);
    setPedido(({ vez }) => ({ periodo, vez: vez + 1 }));
  };
  return (
    <div className="alta">
      <div className="ph">
        <div>
          <h1>Indicadores de proyecto</h1>
          <p className="sub">
            Cuántas no conformidades de proyecto hay en cada semestre. Las borradas no cuentan.
          </p>
        </div>
      </div>
      {valores && (
        <form className="card panel periodo" aria-label="Periodo" noValidate onSubmit={calcular}>
          <div className="fld">
            <label htmlFor={idDe("anio")}>Año</label>
            <input
              ref={anio}
              id={idDe("anio")}
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              value={valores.anio}
              aria-invalid={error ? true : undefined}
              aria-describedby={error && idError("anio")}
              onChange={(e) => {
                setEscrito({ ...valores, anio: e.target.value });
                setError(undefined);
              }}
            />
            <ErrorCampo campo="anio" errores={{ anio: error }} />
          </div>
          <div className="fld">
            <label htmlFor={idDe("semestre")}>Semestre</label>
            <select
              id={idDe("semestre")}
              value={valores.semestre}
              onChange={(e) => setEscrito({ ...valores, semestre: e.target.value })}
            >
              <option value="1">Primero, de enero a junio</option>
              <option value="2">Segundo, de julio a diciembre</option>
            </select>
          </div>
          <button type="submit" className="btn pri">
            Calcular
          </button>
        </form>
      )}
      <Carga
        consulta={consulta}
        caducada={caducada}
        fallo="No se han podido calcular los indicadores."
      />
      <div className="ph" role="status">
        {data && (
          <div>
            <h2>Periodo {diasDe(data)}</h2>
            <p className="sub">Una misma no conformidad puede contar en varios indicadores.</p>
          </div>
        )}
      </div>
      {data && cambiado && (
        <p className="note amb" role="status">
          Ha cambiado el periodo. Pulse «Calcular»: las cifras y los Excel son todavía los{" "}
          {diasDe(data)}.
        </p>
      )}
      {data && (
        <div className="columnas">
          {data.indicadores.map(({ clave, total }) => (
            <Tarjeta key={clave} clave={clave} total={total} periodo={data} />
          ))}
        </div>
      )}
    </div>
  );
}
