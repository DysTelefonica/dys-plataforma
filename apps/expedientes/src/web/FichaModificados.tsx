import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { Ficha } from "../shared/ficha";
import { esTramitador } from "../shared/perfil";
import { ApiError, anadirModificado, editarModificado, eliminarModificado, fetchMe } from "./api";
import { Dialogo } from "./Dialogo";
import { fechaNumericaLarga } from "./fechas";
import {
  cuerpoModificado,
  type FormularioModificado,
  formularioDe,
  MODIFICADO_VACIO,
  siguienteNumero,
} from "./ficha-modificados";
import { Icon } from "./Icon";

/*
 * Pestaña Modificados (Form_FormExpedienteModificados y Form_FormModificado). Quien tiene el permiso
 * Tramitador (y no está en «Ver como») añade un modificado con «Registrar», lo edita con «Editar»
 * (ventana de edición, como `FormModificado`) y lo borra con «Eliminar»; todo escribe en el acto, como
 * el legacy, y la ficha se vuelve a cargar. Los mensajes de rechazo son los del legacy y los da el
 * servidor. El legacy no pide confirmación al eliminar; la web sí.
 */

type Modificado = Ficha["modificados"][number];

const Vacio = () => <span className="nul">—</span>;
const fecha = (dia: string | null) => (dia ? fechaNumericaLarga(dia) : <Vacio />);

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido guardar el modificado. Inténtelo de nuevo.";

function Campos({
  form,
  base,
  ocupado,
  cambiar,
}: {
  form: FormularioModificado;
  base: string;
  ocupado: boolean;
  cambiar: (cambios: Partial<FormularioModificado>) => void;
}) {
  return (
    <>
      <div className="fld">
        <label htmlFor={`${base}-numero`}>Nº</label>
        <input
          id={`${base}-numero`}
          type="text"
          inputMode="decimal"
          value={form.numero}
          disabled={ocupado}
          onChange={(e) => cambiar({ numero: e.target.value })}
        />
      </div>
      <div className="fld">
        <label htmlFor={`${base}-firma`}>Firma</label>
        <input
          id={`${base}-firma`}
          type="date"
          value={form.firma}
          disabled={ocupado}
          onChange={(e) => cambiar({ firma: e.target.value })}
        />
      </div>
      <div className="fld">
        <label htmlFor={`${base}-fin`}>Fecha de fin</label>
        <input
          id={`${base}-fin`}
          type="date"
          value={form.fin}
          disabled={ocupado}
          onChange={(e) => cambiar({ fin: e.target.value })}
        />
      </div>
      <div className="fld ancho">
        <label htmlFor={`${base}-descripcion`}>Descripción</label>
        <input
          id={`${base}-descripcion`}
          type="text"
          value={form.descripcion}
          disabled={ocupado}
          onChange={(e) => cambiar({ descripcion: e.target.value })}
        />
      </div>
    </>
  );
}

function MensajeError({ mensaje }: { mensaje: string | null }) {
  return mensaje ? (
    <p className="err fi-error" role="alert">
      <Icon nombre="alert" tam="sm" /> {mensaje}
    </p>
  ) : null;
}

function Edicion({
  modificado,
  ocupado,
  error,
  onGuardar,
  onCancelar,
  onCambio,
}: {
  modificado: Modificado;
  ocupado: boolean;
  error: string | null;
  onGuardar: (form: FormularioModificado) => void;
  onCancelar: () => void;
  onCambio: () => void;
}) {
  const base = useId();
  const [form, setForm] = useState<FormularioModificado>(() => formularioDe(modificado));
  const cambiar = (cambios: Partial<FormularioModificado>) => {
    onCambio();
    setForm((f) => ({ ...f, ...cambios }));
  };
  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    onGuardar(form);
  };
  return (
    <Dialogo
      titulo={`Editar el modificado n.º ${modificado.numero ?? ""}`}
      icono="edit"
      onCerrar={onCancelar}
    >
      <form className="fi-form fi-modificado-edicion" onSubmit={enviar} noValidate>
        <Campos form={form} base={base} ocupado={ocupado} cambiar={cambiar} />
        <div className="ancho">
          <MensajeError mensaje={error} />
        </div>
        <div className="dfoot ancho">
          <button type="button" className="btn" onClick={onCancelar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={ocupado}>
            Registrar
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

function ConfirmarEliminar({
  modificado,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  modificado: Modificado;
  ocupado: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  // El diálogo se abre en el efecto de `Dialogo` (hijo), que corre antes que este: la opción segura toma el foco después.
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  return (
    <Dialogo
      titulo={`¿Eliminar el modificado n.º ${modificado.numero ?? ""}?`}
      descripcion={`Se eliminará el modificado «${modificado.descripcion ?? ""}» de este expediente.`}
      icono="trash"
      onCerrar={onCancelar}
    >
      <div className="dfoot">
        <button type="button" className="btn" onClick={onCancelar} ref={cancelar}>
          Cancelar
        </button>
        <button type="button" className="btn pri dng" disabled={ocupado} onClick={onConfirmar}>
          Eliminar
        </button>
      </div>
    </Dialogo>
  );
}

export function Modificados({ ficha }: { ficha: Ficha }) {
  const { modificados } = ficha;
  const cliente = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const modo = me.data?.suplantacion?.modo;
  const puedeEditar = !!me.data && esTramitador(me.data.perfil) && modo !== "ver";
  const actuando = modo === "actuar";

  const base = useId();
  // Mientras no se escriba el número, se propone el mayor más uno (`NModificadoCalculado`).
  const [form, setForm] = useState<FormularioModificado>(MODIFICADO_VACIO);
  const [numeroEscrito, setNumeroEscrito] = useState(false);
  const [editando, setEditando] = useState<Modificado | null>(null);
  const [quitando, setQuitando] = useState<Modificado | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorEdicion, setErrorEdicion] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Otro expediente: lo escrito en este no se arrastra.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo importa el cambio de expediente
  useEffect(() => {
    setForm(MODIFICADO_VACIO);
    setNumeroEscrito(false);
    setEditando(null);
    setQuitando(null);
    setError(null);
    setErrorEdicion(null);
    setAviso(null);
  }, [ficha.id]);

  const propuesto = siguienteNumero(modificados);
  const valores = numeroEscrito ? form : { ...form, numero: propuesto };

  const cambiar = (cambios: Partial<FormularioModificado>) => {
    setError(null);
    if ("numero" in cambios) setNumeroEscrito(true);
    setForm((f) => ({ ...f, ...cambios }));
  };

  /** Escribe en el acto y recarga la ficha; si el servidor rechaza, deja el formulario como está. */
  const escribir = async (
    operacion: () => Promise<void>,
    mensaje: string,
    alFallar: (texto: string) => void,
    alAcabar: () => void,
  ) => {
    setOcupado(true);
    setError(null);
    setErrorEdicion(null);
    setAviso(null);
    try {
      await operacion();
      await cliente.invalidateQueries({ queryKey: ["ficha"] });
      alAcabar();
      setAviso(mensaje);
    } catch (fallo) {
      alFallar(textoError(fallo));
    } finally {
      setOcupado(false);
    }
  };

  const registrar = (evento: FormEvent) => {
    evento.preventDefault();
    // Como el legacy, el formulario se vacía tras guardar (`Form_FormExpedienteModificados.cls:100-107`)
    // y vuelve a proponer el número siguiente; si se rechaza, se conserva lo escrito.
    void escribir(
      () => anadirModificado(ficha.id, cuerpoModificado(valores), actuando),
      "Modificado guardado.",
      setError,
      () => {
        setForm(MODIFICADO_VACIO);
        setNumeroEscrito(false);
      },
    );
  };

  const guardarEdicion = (formulario: FormularioModificado) => {
    const m = editando;
    if (!m) return;
    void escribir(
      () => editarModificado(ficha.id, m.id, cuerpoModificado(formulario), actuando),
      "Modificado guardado.",
      setErrorEdicion,
      () => setEditando(null),
    );
  };

  const eliminar = () => {
    const m = quitando;
    if (!m) return;
    setQuitando(null);
    void escribir(
      () => eliminarModificado(ficha.id, m.id, actuando),
      "Modificado eliminado.",
      setError,
      () => undefined,
    );
  };

  return (
    <div className="fi-modificados">
      {puedeEditar && (
        <form className="fi-form fi-modificado-alta" onSubmit={registrar} noValidate>
          <Campos form={valores} base={base} ocupado={ocupado} cambiar={cambiar} />
          <div className="fld fi-modificado-boton">
            <button type="submit" className="btn pri" disabled={ocupado}>
              Registrar
            </button>
          </div>
        </form>
      )}
      <MensajeError mensaje={error} />
      {aviso && !error && (
        <p className="hint" role="status">
          {aviso}
        </p>
      )}
      {modificados.length === 0 ? (
        <p className="nul">Este expediente no tiene modificados.</p>
      ) : (
        <table className="fi-tabla">
          <thead>
            <tr>
              <th scope="col">N.º</th>
              <th scope="col">Firma</th>
              <th scope="col">Fin</th>
              <th scope="col">Descripción</th>
              {puedeEditar && (
                <th scope="col">
                  <span className="sr">Acciones</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {modificados.map((m) => (
              <tr key={m.id}>
                <td className="num">{m.numero ? m.numero : <Vacio />}</td>
                <td className="num">{fecha(m.firma)}</td>
                <td className="num">{fecha(m.fin)}</td>
                <td>{m.descripcion ? m.descripcion : <Vacio />}</td>
                {puedeEditar && (
                  <td className="r">
                    <button
                      type="button"
                      className="btn mini"
                      disabled={ocupado}
                      aria-label={`Editar el modificado n.º ${m.numero ?? ""}`}
                      onClick={() => {
                        setErrorEdicion(null);
                        setEditando(m);
                      }}
                    >
                      Editar
                    </button>{" "}
                    <button
                      type="button"
                      className="btn mini"
                      disabled={ocupado}
                      aria-label={`Eliminar el modificado n.º ${m.numero ?? ""}`}
                      onClick={() => setQuitando(m)}
                    >
                      Eliminar
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editando && (
        <Edicion
          modificado={editando}
          ocupado={ocupado}
          error={errorEdicion}
          onGuardar={guardarEdicion}
          onCancelar={() => setEditando(null)}
          onCambio={() => setErrorEdicion(null)}
        />
      )}
      {quitando && (
        <ConfirmarEliminar
          modificado={quitando}
          ocupado={ocupado}
          onConfirmar={eliminar}
          onCancelar={() => setQuitando(null)}
        />
      )}
    </div>
  );
}
