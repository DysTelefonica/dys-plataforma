import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { Ficha } from "../shared/ficha";
import type { CuerpoHito } from "../shared/hitos";
import { esTramitador } from "../shared/perfil";
import { ApiError, anadirHito, eliminarHitos, fetchMe } from "./api";
import { Dialogo } from "./Dialogo";
import { euros } from "./etiquetas";
import { fechaNumericaLarga } from "./fechas";
import {
  cuerpoHito,
  type FormularioHito,
  HITO_VACIO,
  hitosConFecha,
  horaDelInstante,
  instanteDelDia,
} from "./ficha-hitos";
import { Icon } from "./Icon";

/*
 * Pestaña Hitos (Form_FormExpedienteHitos). Quien tiene el permiso Tramitador (y no está en «Ver como»)
 * añade un hito con «Añadir» y quita los de un valor exacto de fecha con «Eliminar»; ambas escriben en
 * el acto, como el legacy, y la ficha se vuelve a cargar. El legacy no pide confirmación al eliminar
 * (`Form_FormExpedienteHitos.cls:92-164`); la web sí, porque la baja borra todos los hitos con ese valor.
 * El alta sobrescribe los hitos de la misma fecha (`RegistrarHito`): la web avisa antes y pide confirmar.
 */

type Hito = Ficha["hitos"][number];

const Vacio = () => <span className="nul">—</span>;
const fecha = (dia: string | null) => (dia ? fechaNumericaLarga(dia) : <Vacio />);

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido guardar el hito. Inténtelo de nuevo.";

/** «dd/mm/aaaa» o, si el hito tiene hora, «dd/mm/aaaa a las HH:MM:SS». */
const etiquetaDe = (hito: Hito): string => {
  const hora = hito.instante ? horaDelInstante(hito.instante) : null;
  return `${hito.fecha ? fechaNumericaLarga(hito.fecha) : ""}${hora ? ` a las ${hora}` : ""}`;
};

function ConfirmarEliminar({
  hito,
  otros,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  hito: Hito;
  otros: number;
  ocupado: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  // El diálogo se abre en el efecto de `Dialogo` (hijo), que corre antes que este: la opción segura toma el foco después.
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  const dia = etiquetaDe(hito);
  return (
    <Dialogo
      titulo={`¿Eliminar los hitos del ${dia}?`}
      descripcion={
        otros > 1
          ? `Se eliminarán los ${otros} hitos con esa fecha de este expediente.`
          : `Se eliminará el hito «${hito.descripcion ?? ""}» de este expediente.`
      }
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

function ConfirmarSustituir({
  fecha: dia,
  existentes,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  fecha: string;
  existentes: number;
  ocupado: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  return (
    <Dialogo
      titulo={`¿Sustituir los hitos del ${fechaNumericaLarga(dia)}?`}
      descripcion={
        existentes > 1
          ? `Ya hay ${existentes} hitos con esa fecha en este expediente. Se eliminarán y se guardará el nuevo en su lugar.`
          : "Ya hay un hito con esa fecha en este expediente. Se eliminará y se guardará el nuevo en su lugar."
      }
      icono="alert"
      onCerrar={onCancelar}
    >
      <div className="dfoot">
        <button type="button" className="btn" onClick={onCancelar} ref={cancelar}>
          Cancelar
        </button>
        <button type="button" className="btn pri dng" disabled={ocupado} onClick={onConfirmar}>
          Sustituir
        </button>
      </div>
    </Dialogo>
  );
}

export function Hitos({ ficha }: { ficha: Ficha }) {
  const { hitos } = ficha;
  const cliente = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const modo = me.data?.suplantacion?.modo;
  const puedeEditar = !!me.data && esTramitador(me.data.perfil) && modo !== "ver";
  const actuando = modo === "actuar";

  const base = useId();
  const [form, setForm] = useState<FormularioHito>(HITO_VACIO);
  const [quitando, setQuitando] = useState<Hito | null>(null);
  const [sustituyendo, setSustituyendo] = useState<CuerpoHito | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Otro expediente: lo escrito en este no se arrastra.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo importa el cambio de expediente
  useEffect(() => {
    setForm(HITO_VACIO);
    setQuitando(null);
    setSustituyendo(null);
    setError(null);
    setAviso(null);
  }, [ficha.id]);

  const cambiar = (cambios: Partial<FormularioHito>) => {
    setError(null);
    setForm((f) => ({ ...f, ...cambios }));
  };

  const escribir = async (operacion: () => Promise<void>, mensaje: string, despues: () => void) => {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      await operacion();
      await cliente.invalidateQueries({ queryKey: ["ficha"] });
      despues();
      setAviso(mensaje);
    } catch (fallo) {
      setError(textoError(fallo));
    } finally {
      setOcupado(false);
    }
  };

  const anadir = (evento: FormEvent) => {
    evento.preventDefault();
    const convertido = cuerpoHito(form);
    if ("error" in convertido) {
      setError(convertido.error);
      return;
    }
    // El alta sobrescribe los hitos de esa fecha (a medianoche): primero se avisa.
    if (hitosConFecha(hitos, instanteDelDia(form.fecha)) > 0) {
      setSustituyendo(convertido.cuerpo);
      return;
    }
    guardar(convertido.cuerpo);
  };

  const guardar = (cuerpo: CuerpoHito) => {
    // Como el legacy, el formulario se vacía tras guardar (`Form_FormExpedienteHitos.cls:72-75`).
    void escribir(
      () => anadirHito(ficha.id, cuerpo, actuando),
      "Hito guardado.",
      () => setForm(HITO_VACIO),
    );
  };

  const eliminar = () => {
    const hito = quitando;
    if (!hito?.instante) return;
    const instante = hito.instante;
    setQuitando(null);
    void escribir(
      () => eliminarHitos(ficha.id, instante, actuando),
      "Hito eliminado.",
      () => undefined,
    );
  };

  return (
    <div className="fi-hitos">
      {puedeEditar && (
        <form className="fi-form fi-hito-alta" onSubmit={anadir} noValidate>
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
          <div className="fld">
            <label htmlFor={`${base}-fecha`}>Fecha</label>
            <input
              id={`${base}-fecha`}
              type="date"
              value={form.fecha}
              disabled={ocupado}
              onChange={(e) => cambiar({ fecha: e.target.value })}
            />
          </div>
          <div className="fld">
            <label htmlFor={`${base}-fin`}>Fin de garantía</label>
            <input
              id={`${base}-fin`}
              type="date"
              value={form.finGarantia}
              disabled={ocupado}
              onChange={(e) => cambiar({ finGarantia: e.target.value })}
            />
          </div>
          <div className="fld">
            <label htmlFor={`${base}-importe`}>Importe (€)</label>
            <input
              id={`${base}-importe`}
              type="text"
              inputMode="decimal"
              value={form.importe}
              disabled={ocupado}
              onChange={(e) => cambiar({ importe: e.target.value })}
            />
          </div>
          <div className="fld fi-hito-boton">
            <button type="submit" className="btn pri" disabled={ocupado}>
              Añadir hito
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="err fi-error" role="alert">
          <Icon nombre="alert" tam="sm" /> {error}
        </p>
      )}
      {aviso && !error && (
        <p className="hint" role="status">
          {aviso}
        </p>
      )}
      {hitos.length === 0 ? (
        <p className="nul">Este expediente no tiene hitos.</p>
      ) : (
        <table className="fi-tabla">
          <thead>
            <tr>
              <th scope="col">Descripción</th>
              <th scope="col">Fecha</th>
              <th scope="col">Fin de garantía</th>
              <th scope="col" className="r">
                Importe
              </th>
              {puedeEditar && (
                <th scope="col">
                  <span className="sr">Acciones</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {hitos.map((h) => (
              <tr key={h.id}>
                <td>{h.descripcion ? h.descripcion : <Vacio />}</td>
                <td className="num">{fecha(h.fecha)}</td>
                <td className="num">{fecha(h.finGarantia)}</td>
                <td className="r num">{h.importe === null ? <Vacio /> : euros(h.importe)}</td>
                {puedeEditar && (
                  <td className="r">
                    {h.instante && (
                      <button
                        type="button"
                        className="btn mini"
                        disabled={ocupado}
                        aria-label={`Eliminar el hito del ${etiquetaDe(h)}`}
                        onClick={() => setQuitando(h)}
                      >
                        Eliminar
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {quitando && (
        <ConfirmarEliminar
          hito={quitando}
          otros={hitosConFecha(hitos, quitando.instante)}
          ocupado={ocupado}
          onConfirmar={eliminar}
          onCancelar={() => setQuitando(null)}
        />
      )}
      {sustituyendo?.fecha && (
        <ConfirmarSustituir
          fecha={sustituyendo.fecha}
          existentes={hitosConFecha(hitos, instanteDelDia(sustituyendo.fecha))}
          ocupado={ocupado}
          onConfirmar={() => {
            const cuerpo = sustituyendo;
            setSustituyendo(null);
            guardar(cuerpo);
          }}
          onCancelar={() => setSustituyendo(null)}
        />
      )}
    </div>
  );
}
