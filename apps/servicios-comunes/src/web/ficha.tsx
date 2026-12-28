import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { type DetalleTarea, PANTALLAZOS_MAX, type ResultadoFicha } from "../shared/tablero";
import { ErrorCampo, ErrorFormulario, enfocar } from "./accion";
import { api } from "./cliente";
import { CANCELADA, useContexto } from "./contexto";
import { CONFLICTO_FICHA, ErrorApi, mensajeDe } from "./errores";
import { fechaCorta } from "./fechas";
import { validarFicha } from "./formularios";
import { disponibles } from "./pantallazos";
import { faltan, subirPendientes } from "./subidas";
import { useColeccion, ZonaPantallazos } from "./zona-pantallazos";

type Props = {
  tarea: DetalleTarea;
  onVolver: () => void;
  onEnviada: (detalle: DetalleTarea) => void;
};

type Errores = Partial<Record<"resultado" | "probado" | "mal", string>>;

/**
 * Ficha de prueba. Nada viene preseleccionado. Si otra persona envía la ficha antes (409), se dice,
 * se recarga la tarea y lo escrito se conserva en pantalla. La ficha es de la ronda que había al abrirla: si la tarea
 * pasa a otra, deja de poder enviarse.
 */
export function FichaPrueba({ tarea, onVolver, onEnviada }: Props) {
  const { escribir, aplicarDetalle, anunciar, caps } = useContexto();
  const cliente = useQueryClient();
  const [ronda] = useState(tarea.ronda ?? 0);
  const actual = tarea.rondas.find((r) => r.numero === ronda);
  // El hueco se cuenta al abrir: los que se suban desde aquí ya están en la colección y no cuentan dos veces.
  const [hueco] = useState(() =>
    Math.max(
      0,
      PANTALLAZOS_MAX - disponibles(tarea.pantallazos.filter((p) => p.ronda === ronda)).length,
    ),
  );
  const [resultado, setResultado] = useState<ResultadoFicha | "">("");
  const [probado, setProbado] = useState("");
  const [mal, setMal] = useState("");
  const [errores, setErrores] = useState<Errores>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ocupada = useRef(false);
  const coleccion = useColeccion(hueco);

  // Otra persona se adelantó: la tarea recargada ya no está en prueba o su ronda ya tiene ficha.
  const ficha = actual?.ficha ?? null;
  const otraRonda = tarea.ronda !== ronda;
  const cerrada = tarea.columna !== "prueba" || otraRonda || ficha !== null;
  // Sin PR en la ronda no se puede aprobar (el servidor lo vuelve a comprobar); rechazar sigue siendo posible.
  const sinPr = !cerrada && actual !== undefined && actual.prs.length === 0;
  // Con la ronda cerrada, reintentar no serviría: no se propone.
  const sinSubir = !cerrada && coleccion.elementos.some((e) => e.error);

  const recargar = () => {
    void cliente.invalidateQueries({ queryKey: ["detalle", tarea.id] });
    void cliente.invalidateQueries({ queryKey: ["tareas"] });
  };

  const enviar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (ocupada.current || cerrada) return;
    const v = validarFicha({ resultado, probado, mal });
    if (sinPr && resultado === "aprobada") {
      setErrores({ resultado: "No se puede aprobar sin una PR registrada en la ronda." });
      enfocar("fi-res-ko");
      return;
    }
    setErrores(v.ok ? {} : v.errores);
    if (!v.ok) {
      enfocar({ resultado: "fi-res-ok", probado: "fi-prob", mal: "fi-mal" }[v.primero]);
      return;
    }
    ocupada.current = true;
    setEnviando(true);
    setError(null);
    try {
      const r = await escribir(
        `Enviar la ficha de prueba de ${tarea.codigo}.`,
        async (o): Promise<{ faltan: string[]; motivo: string } | { detalle: DetalleTarea }> => {
          // Los pantallazos de la prueba van a la ronda en curso: hay que subirlos antes, mientras sigue en prueba.
          const lista = faltan(coleccion.elementos).length
            ? await subirPendientes(
                coleccion.elementos,
                async (e) => {
                  await api.subirPantallazo(tarea.id, ronda, e.archivo, e.tipo, o);
                },
                (e) => mensajeDe(e, true),
                coleccion.reemplazar,
              )
            : coleccion.elementos;
          coleccion.reemplazar(lista);
          if (faltan(lista).length) {
            const pendientes = faltan(lista);
            return {
              faltan: pendientes.map((e) => e.nombre),
              motivo: pendientes[0]?.error ?? "",
            };
          }
          return {
            detalle: await api.ficha(
              tarea.id,
              {
                ronda,
                resultado: v.valor.resultado,
                probado: v.valor.probado,
                ...(v.valor.mal && { mal: v.valor.mal }),
              },
              o,
            ),
          };
        },
      );
      if (r === CANCELADA) return;
      if ("faltan" in r) {
        // Puede ser que la ronda ya no sea esta: con la tarea recargada se ve si aún se puede enviar.
        recargar();
        setError(
          `No se ha enviado la ficha: no se han podido subir ${r.faltan.map((n) => `«${n}»`).join(", ")}. ${r.motivo} Lo escrito se conserva.`,
        );
        return;
      }
      aplicarDetalle(r.detalle);
      onEnviada(r.detalle);
    } catch (e) {
      if (e instanceof ErrorApi && e.estado === 409) {
        setError(`${CONFLICTO_FICHA} ${e.message}`);
        recargar();
        anunciar("La ficha no se ha enviado: se ha recargado la tarea.", true);
      } else {
        // 422: puede que se haya quitado la PR mientras se escribía; con la tarea recargada la nota lo dice.
        if (e instanceof ErrorApi && e.estado === 422) recargar();
        setError(mensajeDe(e, true));
      }
    } finally {
      ocupada.current = false;
      setEnviando(false);
    }
  };

  return (
    <form noValidate className="ficha" onSubmit={enviar}>
      <h3 style={{ fontSize: 18 }}>Ficha de prueba · {tarea.codigo}</h3>
      <p className="sub" style={{ marginBottom: 12 }}>
        Ronda {ronda} · versión probada{" "}
        <span className="num">{actual?.version ?? "sin versión registrada"}</span>
      </p>
      <p className="hint" style={{ marginBottom: 14 }}>
        Al enviar la ficha se vuelve a leer la versión desplegada. Si es otra, se guardan las dos y
        se le avisa; no impide enviarla.
      </p>
      {cerrada && (
        <div className="note amb" role="alert" style={{ marginBottom: 14 }}>
          <span>
            <b>Esta ronda ya no admite ficha.</b>{" "}
            {ficha
              ? `La envió ${ficha.autor} el ${fechaCorta(ficha.enviadaEn)}: ${ficha.resultado === "aprobada" ? "aprobada" : "rechazada"}.`
              : "La tarea ya no está en «Para prueba»."}{" "}
            {otraRonda && `La tarea está ahora en la ronda ${tarea.ronda}. `}
            Lo que había escrito sigue aquí, pero no se puede enviar.
          </span>
        </div>
      )}
      {sinPr && (
        <div className="note amb" id="fi-sin-pr" style={{ marginBottom: 14 }}>
          <span>
            <b>Esta ronda no tiene ninguna PR registrada: no se puede aprobar.</b>{" "}
            {caps.puedeAdministrar
              ? "Regístrela en el detalle de la tarea, con «Añadir issue o PR…». "
              : "La administración tiene que registrarla en el detalle de la tarea, con «Añadir issue o PR…». "}
            Mientras tanto, «Rechazar» sigue disponible.
          </span>
        </div>
      )}
      <fieldset className="fld">
        <legend>Resultado de la prueba</legend>
        <div
          className="seg"
          role="radiogroup"
          aria-describedby={sinPr ? "fi-e-res fi-sin-pr" : "fi-e-res"}
        >
          <label>
            <input
              id="fi-res-ok"
              type="radio"
              name="res"
              checked={resultado === "aprobada"}
              disabled={sinPr}
              aria-describedby={sinPr ? "fi-sin-pr" : undefined}
              onChange={() => setResultado("aprobada")}
            />{" "}
            Aprobar
          </label>
          <label>
            <input
              id="fi-res-ko"
              type="radio"
              name="res"
              checked={resultado === "rechazada"}
              onChange={() => setResultado("rechazada")}
            />{" "}
            Rechazar
          </label>
        </div>
        <ErrorCampo id="fi-e-res" mensaje={errores.resultado} />
      </fieldset>
      <div className="fld">
        <label htmlFor="fi-prob">
          ¿Qué ha probado? <span className="sub">(obligatorio)</span>
        </label>
        <textarea
          id="fi-prob"
          value={probado}
          aria-describedby="fi-e-prob"
          aria-invalid={errores.probado ? true : undefined}
          onChange={(ev) => setProbado(ev.target.value)}
        />
        <ErrorCampo id="fi-e-prob" mensaje={errores.probado} />
      </div>
      <div className="fld">
        <label htmlFor="fi-mal">
          ¿Qué está mal?{" "}
          <span className="sub">
            {resultado === "rechazada"
              ? "(obligatorio al rechazar)"
              : "(obligatorio solo si rechaza)"}
          </span>
        </label>
        <textarea
          id="fi-mal"
          value={mal}
          aria-describedby="fi-e-mal"
          aria-invalid={errores.mal ? true : undefined}
          onChange={(ev) => setMal(ev.target.value)}
        />
        <ErrorCampo id="fi-e-mal" mensaje={errores.mal} />
      </div>
      {coleccion.max > 0 ? (
        <ZonaPantallazos
          coleccion={coleccion}
          titulo="Pantallazos de esta prueba"
          ayuda="Opcional. Se guardan en esta ronda, aparte de los de la propuesta."
        />
      ) : (
        <p className="hint">La ronda ya tiene los {PANTALLAZOS_MAX} pantallazos permitidos.</p>
      )}
      <ErrorFormulario
        mensaje={
          error && sinSubir ? `${error} Reintente el envío: solo se subirán los que faltan.` : error
        }
      />
      <div className="acts">
        <button type="button" className="btn" onClick={onVolver}>
          Cancelar
        </button>
        <button type="submit" className="btn pri" disabled={enviando || cerrada}>
          {enviando ? "Enviando…" : "Enviar la ficha"}
        </button>
      </div>
    </form>
  );
}
