import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import type { Me } from "../shared/auth";
import { TAREAS, tareaIdSchema } from "../shared/tareas";
import { fetchInformeTarea } from "./api";
import { fechaNumericaLarga } from "./fechas";
import { Icon } from "./Icon";

/**
 * «Informe de la tarea» (EXP-061): la tabla del tipo de tarea con todas sus filas, para leerla en
 * pantalla o imprimirla. Es de solo lectura; el título, las cabeceras y las celdas llegan del
 * servidor ya formateados y React las escapa.
 */
export function InformeTarea({ me }: { me: Me }) {
  const { tipo } = useParams();
  const id = tareaIdSchema.safeParse(tipo);
  const informe = useQuery({
    queryKey: ["informe-tarea", me.usuario.id, tipo],
    queryFn: () => fetchInformeTarea(id.data as number),
    enabled: id.success,
  });
  const tarea = id.success ? TAREAS.find((t) => t.id === id.data) : undefined;
  const datos = informe.data;

  return (
    <>
      <div className="ph it-cab">
        <div>
          <h1>Informe de la tarea</h1>
          <p className="ph-sub" aria-live="polite">
            {!tarea
              ? "Tipo de tarea no codificada"
              : datos
                ? `${tarea.nombre} · ${datos.filas.length} ${datos.filas.length === 1 ? "fila" : "filas"} · a ${fechaNumericaLarga(datos.hoy)}`
                : "Cargando…"}
          </p>
        </div>
        <div className="it-acciones">
          <Link className="btn" to={tarea ? `/bandeja?tarea=${tarea.id}` : "/bandeja"}>
            Volver a la bandeja
          </Link>
          <button
            type="button"
            className="btn pri"
            disabled={!datos}
            onClick={() => window.print()}
          >
            <Icon nombre="print" />
            Imprimir
          </button>
        </div>
      </div>
      {informe.isError && (
        <p className="note red" role="alert">
          {informe.error.message}
        </p>
      )}
      {datos && (
        <section className="card it-hoja" aria-label="Informe">
          <table className="it-tabla">
            <caption>{datos.titulo}</caption>
            <thead>
              <tr>
                {datos.columnas.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {datos.filas.map((fila, i) => (
                // El tipo 3 repite IDExp (una fila por hito): la posición identifica la fila.
                // biome-ignore lint/suspicious/noArrayIndexKey: la lista no cambia de orden en pantalla.
                <tr key={i}>
                  {fila.map((celda, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columnas fijas por plantilla.
                    <td key={j}>{celda}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {datos.filas.length === 0 && (
            <p className="empty">
              <b>Sin expedientes</b>
              Ninguno cumple hoy las condiciones de esta tarea.
            </p>
          )}
        </section>
      )}
    </>
  );
}
