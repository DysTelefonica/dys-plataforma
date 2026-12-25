import { useState } from "react";
import {
  type Columna,
  type DetalleTarea,
  ETIQUETA_COLUMNA,
  type ResumenTarea,
} from "../shared/tablero";
import { ErrorCampo, ErrorFormulario, enfocar, useAccion } from "./accion";
import { api } from "./cliente";
import { useContexto } from "./contexto";
import { Dialogo } from "./dialogo";
import { validarEnlace, validarMotivo, validarPlanificar } from "./formularios";
import { pasosDesde } from "./pasos";

type Props = {
  tarea: ResumenTarea;
  destinoInicial?: Columna;
  onCerrar: () => void;
  /** Desde «Para prueba» no se mueve: se envía la ficha. */
  onFicha: (id: number) => void;
};

type Errores = Partial<Record<"fecha" | "motivo" | "numero" | "repositorio", string>>;

/** «Mover a…»: solo los pasos válidos de la columna actual, con los campos de cada uno. */
export function DialogoMover({ tarea: t, destinoInicial, onCerrar, onFicha }: Props) {
  const { caps, anunciar } = useContexto();
  const pasos = pasosDesde(t.columna);
  const [destino, setDestino] = useState<Columna>(
    pasos.find((p) => p.a === destinoInicial)?.a ?? pasos[0]?.a ?? t.columna,
  );
  const [fecha, setFecha] = useState("");
  const [motivo, setMotivo] = useState("");
  const [numero, setNumero] = useState("");
  const [repositorio, setRepositorio] = useState("");
  const [errores, setErrores] = useState<Errores>({});
  const { enviando, error, ejecutar } = useAccion();
  const paso = pasos.find((p) => p.a === destino);
  const rondaNueva = (t.ronda ?? 0) + 1;

  const cabecera = (
    <>
      <h2 id="mv-t" tabIndex={-1}>
        Mover {t.codigo}
      </h2>
      <p className="sub" style={{ marginBottom: 12 }}>
        {t.titulo} · ahora en «{ETIQUETA_COLUMNA[t.columna]}»
      </p>
    </>
  );

  if (t.columna === "prueba" || pasos.length === 0) {
    return (
      <Dialogo idTitulo="mv-t" clase="dlg" onCerrar={onCerrar}>
        <div className="dlgp">
          {cabecera}
          {t.columna === "prueba" ? (
            <div className="note amb">
              <span>
                Una tarea en «Para prueba» no se mueve: se aprueba o se rechaza{" "}
                <b>enviando la ficha de prueba</b>.
              </span>
            </div>
          ) : (
            <p>Esta tarea está en «{ETIQUETA_COLUMNA[t.columna]}» y ya no admite movimientos.</p>
          )}
          <div className="acts">
            <button type="button" className="btn" onClick={onCerrar}>
              Cerrar
            </button>
            {t.columna === "prueba" && caps.puedeProbar && (
              <button type="button" className="btn pri" onClick={() => onFicha(t.id)}>
                Abrir la ficha de prueba
              </button>
            )}
          </div>
        </div>
      </Dialogo>
    );
  }

  const confirmar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const e: Errores = {};
    let cuerpo: ((o: { confirmarActuar?: boolean }) => Promise<DetalleTarea>) | null = null;
    const campos = paso?.campos ?? [];
    if (destino === "planificada") {
      const v = validarPlanificar({ fecha, motivo });
      if (!v.ok) Object.assign(e, { fecha: v.errores.fecha, motivo: v.errores.motivo });
      else
        cuerpo = (o) =>
          api.planificar(t.id, { fechaPrevista: v.valor.fecha, motivo: v.valor.motivo }, o);
    } else if (destino === "descartada") {
      const v = validarMotivo(motivo, "Indique el motivo del descarte.");
      if (!v.ok) e.motivo = v.errores.motivo;
      else cuerpo = (o) => api.descartar(t.id, { motivo: v.valor }, o);
    } else if (destino === "desarrollo" && campos.includes("issue")) {
      const v = validarEnlace({ tipo: "issue", repositorio, numero });
      if (!v.ok) Object.assign(e, { numero: v.errores.numero, repositorio: v.errores.repositorio });
      else cuerpo = (o) => api.vincular(t.id, v.valor, o);
    } else {
      cuerpo = (o) => api.mover(t.id, { a: "prueba" }, o);
    }
    setErrores(e);
    const primero = (["fecha", "motivo", "repositorio", "numero"] as const).find((k) => e[k]);
    if (primero || !cuerpo) return enfocar(`mv-${primero ?? ""}`);
    const r = await ejecutar(`Mover ${t.codigo} a «${ETIQUETA_COLUMNA[destino]}».`, cuerpo);
    if (r) {
      anunciar(`${t.codigo} está ahora en «${ETIQUETA_COLUMNA[r.columna]}».`);
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="mv-t" clase="dlg" onCerrar={onCerrar}>
      <form className="mv" noValidate onSubmit={confirmar} style={{ padding: 20 }}>
        {cabecera}
        <fieldset className="fld">
          <legend>Mover a</legend>
          <div className="seg">
            {pasos.map((p) => (
              <label key={p.a}>
                <input
                  type="radio"
                  name="to"
                  value={p.a}
                  checked={destino === p.a}
                  onChange={() => {
                    setDestino(p.a);
                    setErrores({});
                  }}
                />{" "}
                {ETIQUETA_COLUMNA[p.a]}
              </label>
            ))}
          </div>
        </fieldset>
        {paso?.campos.includes("fecha") && (
          <div className="fld">
            <label htmlFor="mv-fecha">Fecha prevista</label>
            <input
              id="mv-fecha"
              type="date"
              value={fecha}
              aria-describedby="mv-e-fecha"
              aria-invalid={errores.fecha ? true : undefined}
              onChange={(ev) => setFecha(ev.target.value)}
            />
            <ErrorCampo id="mv-e-fecha" mensaje={errores.fecha} />
          </div>
        )}
        {paso?.campos.includes("motivo") && (
          <div className="fld">
            <label htmlFor="mv-motivo">Motivo</label>
            <input
              id="mv-motivo"
              type="text"
              value={motivo}
              aria-describedby="mv-e-motivo"
              aria-invalid={errores.motivo ? true : undefined}
              onChange={(ev) => setMotivo(ev.target.value)}
            />
            <ErrorCampo id="mv-e-motivo" mensaje={errores.motivo} />
          </div>
        )}
        {paso?.campos.includes("issue") && (
          <>
            <div className="fld">
              <label htmlFor="mv-numero">
                {t.columna === "rechazada"
                  ? `Issue nueva para la ronda ${rondaNueva}`
                  : "Issue de la ronda 1"}
              </label>
              <input
                id="mv-numero"
                inputMode="numeric"
                value={numero}
                aria-describedby="mv-h-numero mv-e-numero"
                aria-invalid={errores.numero ? true : undefined}
                onChange={(ev) => setNumero(ev.target.value)}
              />
              <p className="hint" id="mv-h-numero">
                {t.columna === "rechazada"
                  ? `Debe ser una issue que no se haya usado en las rondas anteriores. Empieza la ronda ${rondaNueva}. `
                  : ""}
                Al vincularla, la tarea pasa a «En desarrollo» en la misma operación.
              </p>
              <ErrorCampo id="mv-e-numero" mensaje={errores.numero} />
            </div>
            <div className="fld">
              <label htmlFor="mv-repositorio">
                Repositorio <span className="sub">(opcional)</span>
              </label>
              <input
                id="mv-repositorio"
                value={repositorio}
                placeholder="propietario/repositorio"
                aria-describedby="mv-h-repositorio mv-e-repositorio"
                aria-invalid={errores.repositorio ? true : undefined}
                onChange={(ev) => setRepositorio(ev.target.value)}
              />
              <p className="hint" id="mv-h-repositorio">
                Si lo deja vacío se usa el repositorio de la aplicación.
              </p>
              <ErrorCampo id="mv-e-repositorio" mensaje={errores.repositorio} />
            </div>
          </>
        )}
        {destino === "prueba" && (
          <div className="note" style={{ marginBottom: 10 }}>
            <span>
              Se lee la versión desplegada de la aplicación y queda como la versión que se prueba.
              {t.numPrs === 0 &&
                " Esta ronda todavía no tiene ninguna PR: hace falta vincular una antes (en el detalle, «Añadir issue o PR…»)."}{" "}
              Si no se puede leer, el paso se rechaza y la tarea no cambia.
            </span>
          </div>
        )}
        <ErrorFormulario mensaje={error} />
        <div className="acts">
          <button type="button" className="btn" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={enviando}>
            {enviando ? "Guardando…" : "Confirmar el movimiento"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}
