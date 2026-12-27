import type { ReactNode } from "react";
import { ErrorApi } from "./api";
import { Dialogo } from "./Dialogo";
import { SesionCaducada } from "./SesionCaducada";
import type { Formulario } from "./useFormulario";

/* Lo que rodea a los formularios de una no conformidad: qué ha pasado al pedir o al grabar, y la barra de abajo. */

/** Por qué no se ha grabado, cuando no es por un campo. */
export function Fallo({
  error,
  sinRespuesta = "Antes de grabar otra vez, compruebe en otra pestaña que la no conformidad no se ha creado.",
}: {
  error: unknown;
  sinRespuesta?: string;
}) {
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  if (estado === 401) return <SesionCaducada />;
  return (
    <p className="note red" role="alert">
      <b>{texto ?? "No ha llegado la respuesta del servidor."}</b>
      {!texto && ` Lo que ha escrito sigue aquí. ${sinRespuesta}`}
    </p>
  );
}

type Consulta = { data: unknown; error: unknown; refetch: () => unknown };

/** Lo que se lee mientras no está todo lo que necesita un formulario. */
export function Preparando({
  consultas,
  caducada,
  fallo,
}: {
  consultas: Consulta[];
  caducada: boolean;
  /** Lo que se dice si el servidor no da un motivo. */
  fallo: string;
}) {
  const falta = consultas.some((c) => !c.data);
  const errores = consultas.flatMap((c) => (c.error ? [c.error] : []));
  if (caducada || errores.some((e) => e instanceof ErrorApi && e.estado === 401)) {
    return <SesionCaducada />;
  }
  if (!falta) return null;
  const [error] = consultas.flatMap((c) => (c.error && !c.data ? [c.error] : []));
  if (!error) return <p role="status">Cargando…</p>;
  const { estado = 0, texto } = error instanceof ErrorApi ? error : {};
  return (
    <p className="note red" role="alert">
      <b>{texto ?? fallo}</b> {/* Que no exista o esté borrada no cambia por volver a pedirla. */}
      {![400, 404, 409].includes(estado) && (
        <button
          type="button"
          className="btn"
          onClick={() => {
            for (const c of consultas) if (c.error) void c.refetch();
          }}
        >
          Reintentar
        </button>
      )}
    </p>
  );
}

/** «Cancelar» y «Grabar», siempre a la vista, y la pregunta antes de salir con cambios. */
export function Barra({
  formulario: { viendo, ocupado, grabando, salida },
  texto,
  alCancelar,
  alGrabar,
}: {
  formulario: Pick<Formulario, "viendo" | "ocupado" | "grabando" | "salida">;
  texto: ReactNode;
  alCancelar: () => void;
  alGrabar: () => void;
}) {
  return (
    <>
      <div className="card barra">
        <p className="sub" id="alta-barra">
          {viendo
            ? "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar."
            : texto}
        </p>
        <button type="button" className="btn" disabled={ocupado} onClick={alCancelar}>
          Cancelar
        </button>
        <button
          type="button"
          className={viendo ? "btn" : "btn pri"}
          disabled={ocupado}
          aria-disabled={viendo || undefined}
          aria-describedby="alta-barra"
          onClick={alGrabar}
        >
          {grabando ? "Grabando…" : "Grabar"}
        </button>
      </div>
      {salida.state === "blocked" && !grabando && (
        <Dialogo
          titulo="Hay cambios sin grabar"
          texto="Si sale ahora, se pierde lo que ha escrito."
          si="Salir sin grabar"
          no="Seguir aquí"
          onSi={salida.proceed}
          onNo={salida.reset}
        />
      )}
    </>
  );
}
