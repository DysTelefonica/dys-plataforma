import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { DetalleTarea, Pantallazo, ResumenTarea, Vinculo } from "../shared/tablero";
import { ErrorCampo, ErrorFormulario, enfocar, useAccion } from "./accion";
import { api } from "./cliente";
import { useContexto } from "./contexto";
import { Dialogo } from "./dialogo";
import { EntradaPersonas } from "./entrada-personas";
import { fechaCorta } from "./fechas";
import {
  validarCambioFecha,
  validarEdicion,
  validarEnlace,
  validarEnlaceOlvidado,
  validarMotivo,
} from "./formularios";
import { cambiosPersonas } from "./personas";

type Base = { onCerrar: () => void };

/** Cambiar la fecha prevista: siempre con motivo, y queda en el historial. */
export function DialogoFecha({ tarea, onCerrar }: Base & { tarea: DetalleTarea }) {
  const { anunciar } = useContexto();
  const [fecha, setFecha] = useState(tarea.fechaPrevista ?? "");
  const [motivo, setMotivo] = useState("");
  const [errores, setErrores] = useState<{ fecha?: string; motivo?: string }>({});
  const { enviando, error, ejecutar } = useAccion();

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const v = validarCambioFecha({ fecha, motivo });
    setErrores(v.ok ? {} : v.errores);
    if (!v.ok) return enfocar(`fe-${v.primero}`);
    const r = await ejecutar(`Cambiar la fecha prevista de ${tarea.codigo}.`, (o) =>
      api.fechas(tarea.id, { fechaPrevista: v.valor.fecha, motivo: v.valor.motivo }, o),
    );
    if (r) {
      anunciar("Fecha prevista actualizada.");
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="fe-t" clase="dlg" onCerrar={onCerrar}>
      <form noValidate onSubmit={guardar} style={{ padding: 20 }}>
        <h2 id="fe-t" tabIndex={-1}>
          Cambiar la fecha prevista de {tarea.codigo}
        </h2>
        <p className="sub" style={{ marginBottom: 12 }}>
          Fecha actual: {tarea.fechaPrevista ? fechaCorta(tarea.fechaPrevista) : "sin fecha"}. Queda
          en el historial.
        </p>
        <div className="fld">
          <label htmlFor="fe-fecha">Fecha prevista</label>
          <input
            id="fe-fecha"
            type="date"
            value={fecha}
            aria-describedby="fe-e-fecha"
            aria-invalid={errores.fecha ? true : undefined}
            onChange={(ev) => setFecha(ev.target.value)}
          />
          <ErrorCampo id="fe-e-fecha" mensaje={errores.fecha} />
        </div>
        <div className="fld">
          <label htmlFor="fe-motivo">Motivo</label>
          <input
            id="fe-motivo"
            value={motivo}
            aria-describedby="fe-e-motivo"
            aria-invalid={errores.motivo ? true : undefined}
            onChange={(ev) => setMotivo(ev.target.value)}
          />
          <ErrorCampo id="fe-e-motivo" mensaje={errores.motivo} />
        </div>
        <ErrorFormulario mensaje={error} />
        <div className="acts">
          <button type="button" className="btn" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar la fecha"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

/**
 * Editar el título, la descripción y la pantalla. Se envía también lo que se vio al abrir: si otra persona lo cambió
 * mientras tanto, el servidor responde 409 y no se pisa nada; lo escrito aquí se conserva.
 */
export function DialogoEditar({ tarea, onCerrar }: Base & { tarea: DetalleTarea }) {
  const { anunciar } = useContexto();
  const cliente = useQueryClient();
  const [visto] = useState({
    titulo: tarea.titulo,
    descripcion: tarea.descripcion,
    pantalla: tarea.pantalla,
  });
  const [titulo, setTitulo] = useState(visto.titulo);
  const [descripcion, setDescripcion] = useState(visto.descripcion);
  const [pantalla, setPantalla] = useState(visto.pantalla);
  const [errores, setErrores] = useState<{
    titulo?: string;
    descripcion?: string;
    pantalla?: string;
  }>({});
  const { enviando, error, setError, ejecutar } = useAccion();

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const v = validarEdicion({ titulo, descripcion, pantalla });
    setErrores(v.ok ? {} : v.errores);
    if (!v.ok)
      return enfocar({ titulo: "ed-tit", descripcion: "ed-des", pantalla: "ed-pan" }[v.primero]);
    if (
      v.valor.titulo === visto.titulo &&
      v.valor.descripcion === visto.descripcion &&
      v.valor.pantalla === visto.pantalla
    ) {
      return setError("No ha cambiado nada. No se ha guardado nada.");
    }
    const r = await ejecutar(
      `Editar la propuesta ${tarea.codigo}.`,
      (o) => api.editar(tarea.id, { ...v.valor, antes: visto }, o),
      () => {
        // Otra persona se ha adelantado, o la tarea ha cambiado de columna: se refresca lo que se ve y el motivo queda a la vista.
        void cliente.invalidateQueries({ queryKey: ["tareas"] });
        void cliente.invalidateQueries({ queryKey: ["detalle", tarea.id] });
      },
    );
    if (r) {
      anunciar("Propuesta actualizada. Lo anterior queda en el historial.");
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="ed-t" clase="dlg wide" onCerrar={onCerrar}>
      <form noValidate onSubmit={guardar} style={{ padding: 20 }}>
        <h2 id="ed-t" tabIndex={-1}>
          Editar la propuesta {tarea.codigo}
        </h2>
        <p className="sub" style={{ marginBottom: 12 }}>
          Lo que había antes queda en el historial.
        </p>
        <div className="fld">
          <label htmlFor="ed-tit">Título</label>
          <input
            id="ed-tit"
            type="text"
            maxLength={200}
            value={titulo}
            aria-describedby="ed-e-tit"
            aria-invalid={errores.titulo ? true : undefined}
            onChange={(ev) => setTitulo(ev.target.value)}
          />
          <ErrorCampo id="ed-e-tit" mensaje={errores.titulo} />
        </div>
        <div className="fld">
          <label htmlFor="ed-des">Descripción</label>
          <textarea
            id="ed-des"
            value={descripcion}
            aria-describedby="ed-h-des ed-e-des"
            aria-invalid={errores.descripcion ? true : undefined}
            onChange={(ev) => setDescripcion(ev.target.value)}
          />
          <p className="hint" id="ed-h-des">
            Explique qué necesita y para qué. No incluya datos personales reales.
          </p>
          <ErrorCampo id="ed-e-des" mensaje={errores.descripcion} />
        </div>
        <div className="fld">
          <label htmlFor="ed-pan">Pantalla</label>
          <input
            id="ed-pan"
            type="text"
            maxLength={200}
            value={pantalla}
            aria-describedby="ed-h-pan ed-e-pan"
            aria-invalid={errores.pantalla ? true : undefined}
            onChange={(ev) => setPantalla(ev.target.value)}
          />
          <p className="hint" id="ed-h-pan">
            El nombre de la pantalla a la que se refiere. Puede dejarse vacío.
          </p>
          <ErrorCampo id="ed-e-pan" mensaje={errores.pantalla} />
        </div>
        <ErrorFormulario mensaje={error} />
        <div className="acts">
          <button type="button" className="btn" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar los cambios"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

/** Añadir una issue o PR a la ronda en curso. */
export function DialogoEnlace({ tarea, onCerrar }: Base & { tarea: DetalleTarea }) {
  const { anunciar } = useContexto();
  const [tipo, setTipo] = useState<"issue" | "pr">("issue");
  const [repositorio, setRepositorio] = useState("");
  const [numero, setNumero] = useState("");
  const [errores, setErrores] = useState<{ repositorio?: string; numero?: string }>({});
  const { enviando, error, ejecutar } = useAccion();

  const anadir = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const v = validarEnlace({ tipo, repositorio, numero });
    setErrores(v.ok ? {} : v.errores);
    if (!v.ok) return enfocar(`en-${v.primero}`);
    const r = await ejecutar(
      `Vincular ${tipo === "pr" ? "una PR" : "una issue"} a ${tarea.codigo}.`,
      (o) => api.vincular(tarea.id, v.valor, o),
    );
    if (r) {
      anunciar("Enlace añadido.");
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="en-t" clase="dlg" onCerrar={onCerrar}>
      <form noValidate onSubmit={anadir} style={{ padding: 20 }}>
        <h2 id="en-t" tabIndex={-1}>
          Añadir una issue o una PR
        </h2>
        <p className="sub" style={{ marginBottom: 12 }}>
          {tarea.codigo} · ronda {tarea.ronda}. Una tarea puede tener varias de cada tipo.
        </p>
        <fieldset className="fld">
          <legend>Tipo</legend>
          <div className="seg">
            <label>
              <input
                type="radio"
                name="tipo"
                checked={tipo === "issue"}
                onChange={() => setTipo("issue")}
              />{" "}
              Issue
            </label>
            <label>
              <input
                type="radio"
                name="tipo"
                checked={tipo === "pr"}
                onChange={() => setTipo("pr")}
              />{" "}
              PR
            </label>
          </div>
        </fieldset>
        <div className="fld">
          <label htmlFor="en-repositorio">
            Repositorio <span className="sub">(opcional)</span>
          </label>
          <input
            id="en-repositorio"
            value={repositorio}
            placeholder="propietario/repositorio"
            aria-describedby="en-h-repositorio en-e-repositorio"
            aria-invalid={errores.repositorio ? true : undefined}
            onChange={(ev) => setRepositorio(ev.target.value)}
          />
          <p className="hint" id="en-h-repositorio">
            Si lo deja vacío se usa el repositorio de la aplicación. Indique otro si la tarea toca,
            por ejemplo, un paquete común.
          </p>
          <ErrorCampo id="en-e-repositorio" mensaje={errores.repositorio} />
        </div>
        <div className="fld">
          <label htmlFor="en-numero">Número</label>
          <input
            id="en-numero"
            inputMode="numeric"
            value={numero}
            aria-describedby="en-e-numero"
            aria-invalid={errores.numero ? true : undefined}
            onChange={(ev) => setNumero(ev.target.value)}
          />
          <ErrorCampo id="en-e-numero" mensaje={errores.numero} />
        </div>
        <ErrorFormulario mensaje={error} />
        <div className="acts">
          <button type="button" className="btn" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={enviando}>
            {enviando ? "Guardando…" : "Añadir"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

/** Añadir una issue o PR que faltaba a una ronda ya cerrada: solo la administración general, con motivo; queda marcada. */
export function DialogoEnlaceOlvidado({
  tarea,
  ronda,
  onCerrar,
}: Base & { tarea: DetalleTarea; ronda: number }) {
  const { anunciar } = useContexto();
  const [tipo, setTipo] = useState<"issue" | "pr">("pr");
  const [repositorio, setRepositorio] = useState("");
  const [numero, setNumero] = useState("");
  const [motivo, setMotivo] = useState("");
  const [errores, setErrores] = useState<{
    repositorio?: string;
    numero?: string;
    motivo?: string;
  }>({});
  const { enviando, error, ejecutar } = useAccion();

  const anadir = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const v = validarEnlaceOlvidado({ tipo, repositorio, numero, motivo }, ronda);
    setErrores(v.ok ? {} : v.errores);
    if (!v.ok) return enfocar(`ol-${v.primero}`);
    const r = await ejecutar(
      `Añadir ${tipo === "pr" ? "una PR" : "una issue"} a la ronda ${ronda} de ${tarea.codigo}.`,
      (o) => api.vincular(tarea.id, v.valor, o),
    );
    if (r) {
      anunciar("Enlace añadido a la ronda cerrada. Queda marcado y en el historial.");
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="ol-t" clase="dlg" onCerrar={onCerrar}>
      <form noValidate onSubmit={anadir} style={{ padding: 20 }}>
        <h2 id="ol-t" tabIndex={-1}>
          Añadir un enlace olvidado
        </h2>
        <p className="sub" style={{ marginBottom: 12 }}>
          {tarea.codigo} · ronda {ronda}, cerrada. Solo se añade: nada de lo que ya tiene se cambia
          ni se quita, y la tarea no se mueve. Queda marcado como añadido después y en el historial.
        </p>
        <fieldset className="fld">
          <legend>Tipo</legend>
          <div className="seg">
            <label>
              <input
                type="radio"
                name="tipo-olvidado"
                checked={tipo === "issue"}
                onChange={() => setTipo("issue")}
              />{" "}
              Issue
            </label>
            <label>
              <input
                type="radio"
                name="tipo-olvidado"
                checked={tipo === "pr"}
                onChange={() => setTipo("pr")}
              />{" "}
              PR
            </label>
          </div>
        </fieldset>
        <div className="fld">
          <label htmlFor="ol-repositorio">
            Repositorio <span className="sub">(opcional)</span>
          </label>
          <input
            id="ol-repositorio"
            value={repositorio}
            placeholder="propietario/repositorio"
            aria-describedby="ol-e-repositorio"
            aria-invalid={errores.repositorio ? true : undefined}
            onChange={(ev) => setRepositorio(ev.target.value)}
          />
          <ErrorCampo id="ol-e-repositorio" mensaje={errores.repositorio} />
        </div>
        <div className="fld">
          <label htmlFor="ol-numero">Número</label>
          <input
            id="ol-numero"
            inputMode="numeric"
            value={numero}
            aria-describedby="ol-e-numero"
            aria-invalid={errores.numero ? true : undefined}
            onChange={(ev) => setNumero(ev.target.value)}
          />
          <ErrorCampo id="ol-e-numero" mensaje={errores.numero} />
        </div>
        <div className="fld">
          <label htmlFor="ol-motivo">Motivo</label>
          <input
            id="ol-motivo"
            value={motivo}
            aria-describedby="ol-e-motivo"
            aria-invalid={errores.motivo ? true : undefined}
            onChange={(ev) => setMotivo(ev.target.value)}
          />
          <ErrorCampo id="ol-e-motivo" mensaje={errores.motivo} />
        </div>
        <ErrorFormulario mensaje={error} />
        <div className="acts">
          <button type="button" className="btn" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={enviando}>
            {enviando ? "Guardando…" : "Añadir el enlace"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

/** Quitar un enlace: exige motivo; si la ronda se quedaría sin issue (o sin PR en prueba), el servidor lo rechaza y no cambia nada. */
export function DialogoQuitar({
  tarea,
  vinculo,
  ronda,
  onCerrar,
}: Base & { tarea: DetalleTarea; vinculo: Vinculo; ronda: number }) {
  const { anunciar } = useContexto();
  const [motivo, setMotivo] = useState("");
  const [errorMotivo, setErrorMotivo] = useState<string>();
  const { enviando, error, ejecutar } = useAccion();
  const nombre = `${vinculo.tipo === "pr" ? "la PR" : "la issue"} ${vinculo.repositorio}#${vinculo.numero}`;

  const quitar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const v = validarMotivo(motivo, "Quitar un enlace exige un motivo.");
    setErrorMotivo(v.ok ? undefined : v.errores.motivo);
    if (!v.ok) return enfocar("qu-motivo");
    const r = await ejecutar(`Quitar ${nombre} de ${tarea.codigo}.`, (o) =>
      api.quitarVinculo(tarea.id, vinculo.id, { motivo: v.valor }, o),
    );
    if (r) {
      anunciar("Enlace quitado. Queda en el historial.");
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="qu-t" clase="dlg" onCerrar={onCerrar}>
      <form noValidate onSubmit={quitar} style={{ padding: 20 }}>
        <h2 id="qu-t" tabIndex={-1}>
          Quitar {nombre}
        </h2>
        <p className="sub" style={{ marginBottom: 12 }}>
          {tarea.codigo} · ronda {ronda}. El cambio queda en el historial.
        </p>
        <div className="fld">
          <label htmlFor="qu-motivo">Motivo</label>
          <input
            id="qu-motivo"
            value={motivo}
            aria-describedby="qu-e-motivo"
            aria-invalid={errorMotivo ? true : undefined}
            onChange={(ev) => setMotivo(ev.target.value)}
          />
          <ErrorCampo id="qu-e-motivo" mensaje={errorMotivo} />
        </div>
        <ErrorFormulario mensaje={error} />
        <div className="acts">
          <button type="button" className="btn" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri dng" disabled={enviando}>
            {enviando ? "Quitando…" : "Quitar el enlace"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

/**
 * Retirar un pantallazo subido por error: solo la administración general, con motivo. El fichero se borra de
 * verdad; el historial guarda quién, cuándo y por qué. Si falla, lo escrito se conserva y el error se ve.
 */
export function DialogoRetirarPantallazo({
  tarea,
  pantallazo,
  numero,
  grupo,
  onCerrar,
}: Base & { tarea: DetalleTarea; pantallazo: Pantallazo; numero: number; grupo: string }) {
  const { anunciar } = useContexto();
  const consultas = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const [errorMotivo, setErrorMotivo] = useState<string>();
  const { enviando, error, ejecutar } = useAccion();

  // Si otra persona ya lo ha retirado, la tarea se refresca sola: el aviso queda aunque el diálogo desaparezca.
  const refrescar = (mensaje: string) => {
    anunciar(mensaje, true);
    void consultas.invalidateQueries({ queryKey: ["detalle", tarea.id] });
    void consultas.invalidateQueries({ queryKey: ["tareas"] });
  };

  const retirar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const v = validarMotivo(motivo, "Retirar un pantallazo exige un motivo.");
    setErrorMotivo(v.ok ? undefined : v.errores.motivo);
    if (!v.ok) return enfocar("rp-motivo");
    const r = await ejecutar(
      `Retirar el pantallazo ${numero} de ${tarea.codigo}.`,
      (o) => api.retirarPantallazo(tarea.id, pantallazo.id, { motivo: v.valor }, o),
      refrescar,
    );
    if (r) {
      anunciar("Pantallazo retirado. Queda en el historial.");
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="rp-t" clase="dlg" cerrable={!enviando} onCerrar={onCerrar}>
      <form noValidate onSubmit={retirar} style={{ padding: 20 }}>
        <h2 id="rp-t" tabIndex={-1}>
          Retirar el pantallazo {numero} ({grupo})
        </h2>
        <p className="sub" style={{ marginBottom: 12 }}>
          {tarea.codigo}. El historial guarda quién lo retira, cuándo y por qué, sin el nombre del
          fichero.
        </p>
        <p className="note amb">
          <span>
            <b>
              El fichero se borra y no se puede recuperar desde aquí. Las copias de seguridad
              anteriores lo conservan.
            </b>
          </span>
        </p>
        <p className="note amb">
          <span>
            <b>No escriba en el motivo los datos que quiere retirar.</b>
          </span>
        </p>
        <div className="fld">
          <label htmlFor="rp-motivo">Motivo</label>
          <input
            id="rp-motivo"
            value={motivo}
            aria-describedby="rp-e-motivo"
            aria-invalid={errorMotivo ? true : undefined}
            onChange={(ev) => setMotivo(ev.target.value)}
          />
          <ErrorCampo id="rp-e-motivo" mensaje={errorMotivo} />
        </div>
        <ErrorFormulario mensaje={error} />
        <div className="acts">
          <button type="button" className="btn" disabled={enviando} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri dng" disabled={enviando}>
            {enviando ? "Retirando…" : "Retirar el pantallazo"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

/** Cambiar quién solicita y quién resuelve; solo se envía la lista que cambia. */
export function DialogoPersonas({
  tarea,
  todas,
  onCerrar,
}: Base & { tarea: DetalleTarea; todas: readonly ResumenTarea[] }) {
  const { anunciar } = useContexto();
  const [solicitantes, setSolicitantes] = useState<string[]>([...tarea.solicitantes]);
  const [resolutores, setResolutores] = useState<string[]>([...tarea.resolutores]);
  const [errorSol, setErrorSol] = useState<string>();
  const { enviando, error, setError, ejecutar } = useAccion();

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setErrorSol(undefined);
    if (solicitantes.length === 0) {
      setErrorSol("Indique al menos una persona que lo solicita.");
      return enfocar("pe-sol-i");
    }
    const cambios = cambiosPersonas(
      { solicitantes: tarea.solicitantes, resolutores: tarea.resolutores },
      { solicitantes, resolutores },
    );
    if (!cambios.solicitantes && !cambios.resolutores) {
      return setError("No ha cambiado ninguna lista. No se ha guardado nada.");
    }
    const r = await ejecutar(`Cambiar las personas de ${tarea.codigo}.`, (o) =>
      api.personas(tarea.id, cambios, o),
    );
    if (r) {
      anunciar("Personas actualizadas. Queda en el historial.");
      onCerrar();
    }
  };

  return (
    <Dialogo idTitulo="pe-t" clase="dlg wide" onCerrar={onCerrar}>
      <form noValidate onSubmit={guardar} style={{ padding: 20 }}>
        <h2 id="pe-t" tabIndex={-1}>
          Cambiar las personas de {tarea.codigo}
        </h2>
        <p className="sub" style={{ marginBottom: 12 }}>
          El cambio queda en el historial, con lo que había antes y lo que hay después.
        </p>
        <EntradaPersonas
          id="pe-sol"
          etiqueta="Quién lo solicita"
          valor={solicitantes}
          onCambio={setSolicitantes}
          tareas={todas}
          error={errorSol}
        />
        <EntradaPersonas
          id="pe-res"
          etiqueta="Quién lo resuelve"
          ayuda="Puede dejarse vacío mientras nadie esté asignado."
          valor={resolutores}
          onCambio={setResolutores}
          tareas={todas}
        />
        <ErrorFormulario mensaje={error} />
        <div className="acts">
          <button type="button" className="btn" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar las personas"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}
