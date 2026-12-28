import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  COLUMNAS,
  type Columna,
  type DetalleTarea,
  ETIQUETA_COLUMNA,
  ETIQUETA_SIN_FICHA,
  type Recolocada,
  type ResumenTarea,
} from "../shared/tablero";
import { ErrorCampo, ErrorFormulario, enfocar, useAccion } from "./accion";
import { api } from "./cliente";
import { useContexto } from "./contexto";
import { Dialogo } from "./dialogo";
import { ErrorApi } from "./errores";
import {
  validarEnlace,
  validarMotivo,
  validarMotivoOpcional,
  validarPlanificar,
} from "./formularios";
import { avisoDeFaltas, faltasAlMover, modoDeMover, pasosDesde } from "./pasos";
import { puedeProbarTarea, puedeRecolocarTarea } from "./permisos";

type Props = {
  tarea: ResumenTarea;
  destinoInicial?: Columna;
  onCerrar: () => void;
  /** Desde «Para prueba» no se mueve: se envía la ficha. */
  onFicha: (id: number) => void;
};

type Errores = Partial<Record<"fecha" | "motivo" | "numero" | "repositorio", string>>;

/**
 * «Mover a…»: solo los pasos válidos de la columna actual, con los campos de cada uno. La administración general ve las
 * otras seis columnas: con los campos de un paso normal vacíos, o en un destino sin paso normal, el movimiento es libre,
 * y el diálogo lo dice antes de confirmar.
 */
export function DialogoMover({ tarea: t, destinoInicial, onCerrar, onFicha }: Props) {
  const { caps, anunciar } = useContexto();
  const cliente = useQueryClient();
  const libre = puedeRecolocarTarea(caps, t);
  const pasos = pasosDesde(t.columna);
  const destinos: readonly Columna[] = libre
    ? COLUMNAS.filter((c) => c !== t.columna)
    : pasos.map((p) => p.a);
  const [destino, setDestino] = useState<Columna>(
    destinos.find((c) => c === destinoInicial) ?? pasos[0]?.a ?? destinos[0] ?? t.columna,
  );
  const [fecha, setFecha] = useState("");
  const [motivo, setMotivo] = useState("");
  const [numero, setNumero] = useState("");
  const [repositorio, setRepositorio] = useState("");
  const [errores, setErrores] = useState<Errores>({});
  /** El paso normal a prueba se rechazó por lo que falta (la versión no se puede leer): se ofrece moverla sin ello. */
  const [sinVersion, setSinVersion] = useState(false);
  const { enviando, error, ejecutar } = useAccion();
  const paso = pasos.find((p) => p.a === destino);
  // La ficha de la última ronda se lee del detalle (el panel ya lo tiene) para listar lo que faltaría al aprobar o rechazar.
  const detalle = useQuery({
    queryKey: ["detalle", t.id],
    queryFn: ({ signal }) => api.detalle(t.id, signal),
    enabled: libre,
    retry: false,
  });
  const faltaVersion = sinVersion && destino === "prueba";
  const modo = !libre
    ? "normal"
    : faltaVersion
      ? "libre"
      : modoDeMover(paso, { fecha, motivo, numero, repositorio }, t.numPrs);
  const esperaFicha =
    modo === "libre" && detalle.isPending && (destino === "aprobada" || destino === "rechazada");
  const ultimaFicha = detalle.data?.rondas.at(-1)?.ficha?.resultado ?? null;
  const faltas = [
    ...faltasAlMover({ ...t, ultimaFicha }, destino),
    ...(faltaVersion ? ["La versión desplegada."] : []),
  ];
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

  if (!libre && (t.columna === "prueba" || pasos.length === 0)) {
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
            {puedeProbarTarea(caps, t) && (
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
    let cuerpo: ((o: { confirmarActuar?: boolean }) => Promise<DetalleTarea | Recolocada>) | null =
      null;
    const campos = paso?.campos ?? [];
    if (esperaFicha) return;
    if (modo === "libre") {
      const v = validarMotivoOpcional(motivo);
      if (!v.ok) e.motivo = v.errores.motivo;
      else {
        const sinMotivo = { de: t.columna, a: destino };
        cuerpo = (o) =>
          api.recolocar(t.id, v.valor ? { ...sinMotivo, motivo: v.valor } : sinMotivo, o);
      }
    } else if (destino === "planificada") {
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
      cuerpo = (o) =>
        api.mover(t.id, { a: "prueba" }, o).catch((err) => {
          if (libre && err instanceof ErrorApi && err.estado === 422) setSinVersion(true);
          throw err;
        });
    }
    setErrores(e);
    const primero = (["fecha", "motivo", "repositorio", "numero"] as const).find((k) => e[k]);
    if (primero || !cuerpo) return enfocar(`mv-${primero ?? ""}`);
    const r = await ejecutar(`Mover ${t.codigo} a «${ETIQUETA_COLUMNA[destino]}».`, cuerpo, () => {
      // Otra persona la movió antes: se refresca el tablero y el motivo del servidor queda a la vista.
      void cliente.invalidateQueries({ queryKey: ["tareas"] });
      void cliente.invalidateQueries({ queryKey: ["detalle", t.id] });
    });
    if (r) {
      const sinDatos = "avisos" in r ? avisoDeFaltas(r.avisos.length) : "";
      anunciar(`${t.codigo} está ahora en «${ETIQUETA_COLUMNA[r.columna]}».${sinDatos}`);
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="mv-t" clase="dlg" onCerrar={onCerrar}>
      <form className="mv" noValidate onSubmit={confirmar} style={{ padding: 20 }}>
        {cabecera}
        {libre && t.columna === "prueba" && (
          <div className="note amb" style={{ marginBottom: 10 }}>
            <span>
              Una tarea en «Para prueba» se aprueba o se rechaza, como es habitual,{" "}
              <b>enviando la ficha de prueba</b>.
            </span>
            {puedeProbarTarea(caps, t) && (
              <button type="button" className="btn mini" onClick={() => onFicha(t.id)}>
                Abrir la ficha de prueba
              </button>
            )}
          </div>
        )}
        <fieldset className="fld">
          <legend>Mover a</legend>
          <div className="seg">
            {destinos.map((c) => (
              <label key={c}>
                <input
                  type="radio"
                  name="to"
                  value={c}
                  checked={destino === c}
                  onChange={() => {
                    setDestino(c);
                    setErrores({});
                  }}
                />{" "}
                {ETIQUETA_COLUMNA[c]}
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
        {modo === "libre" && !paso?.campos.includes("motivo") && (
          <div className="fld">
            <label htmlFor="mv-motivo">
              Motivo <span className="sub">(opcional)</span>
            </label>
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
        {modo === "libre" && (
          <div className="note amb" id="mv-libre" style={{ marginBottom: 10 }}>
            <div>
              <p>
                <b>Movimiento de administración</b>, de «{ETIQUETA_COLUMNA[t.columna]}» a «
                {ETIQUETA_COLUMNA[destino]}»{paso ? "" : ", fuera del recorrido normal"}.
              </p>
              {esperaFicha ? (
                <p>Comprobando la ficha de prueba…</p>
              ) : faltas.length > 0 ? (
                <>
                  <p>Se mueve sin lo que pide el paso normal y que ahora falta:</p>
                  <ul style={{ margin: "4px 0 4px 18px", listStyle: "disc" }}>
                    {faltas.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>No se ve que falte nada para este movimiento.</p>
              )}
              {destino === "aprobada" && !esperaFicha && faltas.length > 0 && (
                <p>
                  En la tarjeta se leerá «{ETIQUETA_SIN_FICHA}»: no cuenta como una prueba superada.
                </p>
              )}
              {destino === "prueba" && !faltaVersion && (
                <p>Se intentará leer la versión desplegada; si no se puede, se avisará de ello.</p>
              )}
              <p className="hint">
                La lista definitiva la calcula el sistema al mover y queda en el historial.
                {paso?.campos.length ? " Si prefiere el paso normal, rellene sus datos." : ""}
              </p>
            </div>
          </div>
        )}
        {destino === "prueba" && modo === "normal" && (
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
          <button type="submit" className="btn pri" disabled={enviando || esperaFicha}>
            {enviando
              ? "Guardando…"
              : modo === "libre" && faltas.length > 0
                ? "Mover sin esos datos"
                : "Confirmar el movimiento"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}
