import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { type Anexo, MENSAJES_ANEXOS, motivoNombreAnexoNoValido } from "../shared/anexos";
import type { Ficha } from "../shared/ficha";
import { esTramitador } from "../shared/perfil";
import { ApiError, eliminarAnexo, fetchAnexos, fetchMe, subirAnexo, urlAnexo } from "./api";
import { Dialogo } from "./Dialogo";
import { Icon } from "./Icon";

/*
 * Pestaña Anexos (Form_FormExpedienteDocumentacion). Quien tiene el permiso Tramitador (y no está en «Ver como»)
 * añade un documento (elige un fichero y se guarda en el acto, como el legacy) y lo elimina tras confirmar con la
 * pregunta del Access (:107). Cualquier perfil abre un documento: el enlace lo entrega el servidor como adjunto.
 */

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido completar la operación. Inténtelo de nuevo.";

function ConfirmarEliminar({
  anexo,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  anexo: Anexo;
  ocupado: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  // La opción segura toma el foco después de que `Dialogo` abra el diálogo.
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  return (
    <Dialogo
      titulo={MENSAJES_ANEXOS.confirmarEliminar}
      descripcion={`Se eliminará «${anexo.nombre}» de este expediente.`}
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

export function Anexos({ ficha }: { ficha: Ficha }) {
  const cliente = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const modo = me.data?.suplantacion?.modo;
  const puedeEditar = !!me.data && esTramitador(me.data.perfil) && modo !== "ver";
  const actuando = modo === "actuar";
  const lista = useQuery({
    queryKey: ["anexos", ficha.id],
    queryFn: () => fetchAnexos(ficha.id),
    retry: false,
  });

  const campo = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [quitando, setQuitando] = useState<Anexo | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Otro expediente: lo de este no se arrastra.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo importa el cambio de expediente
  useEffect(() => {
    setQuitando(null);
    setError(null);
    setAviso(null);
  }, [ficha.id]);

  const escribir = async (operacion: () => Promise<void>, mensaje: string) => {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      await operacion();
      await cliente.invalidateQueries({ queryKey: ["anexos", ficha.id] });
      setAviso(mensaje);
    } catch (fallo) {
      setError(textoError(fallo));
    } finally {
      setOcupado(false);
    }
  };

  const elegido = (fichero: File | undefined) => {
    if (!fichero) return;
    // Mismo criterio que el servidor, para avisar antes de subir; el servidor decide.
    const motivo = motivoNombreAnexoNoValido(
      fichero.name,
      (lista.data?.anexos ?? []).map((a) => a.nombre),
    );
    if (motivo) {
      setError(motivo);
      setAviso(null);
      if (entrada.current) entrada.current.value = "";
      return;
    }
    void escribir(() => subirAnexo(ficha.id, fichero, actuando), "Documento añadido.").finally(
      () => {
        if (entrada.current) entrada.current.value = "";
      },
    );
  };

  const eliminar = () => {
    const anexo = quitando;
    if (!anexo) return;
    setQuitando(null);
    void escribir(() => eliminarAnexo(ficha.id, anexo.id, actuando), "Documento eliminado.");
  };

  if (lista.isError) {
    return (
      <p className="err" role="alert">
        No se han podido cargar los anexos del expediente.
      </p>
    );
  }
  if (!lista.data) return <p className="cargando">Cargando…</p>;
  const { anexos, almacen } = lista.data;

  return (
    <div className="fi-anexos">
      {!almacen && (
        <p className="err fi-error" role="alert">
          <Icon nombre="alert" tam="sm" /> {MENSAJES_ANEXOS.sinAlmacen}
        </p>
      )}
      {puedeEditar && almacen && (
        <div className="fi-anexo-alta">
          <label className="btn pri" htmlFor={`${campo}-fichero`}>
            Añadir anexo
          </label>
          <input
            id={`${campo}-fichero`}
            ref={entrada}
            type="file"
            disabled={ocupado}
            onChange={(e) => elegido(e.target.files?.[0])}
          />
        </div>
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
      {anexos.length === 0 ? (
        <p className="nul">Este expediente no tiene anexos.</p>
      ) : (
        <table className="fi-tabla">
          <thead>
            <tr>
              <th scope="col">Documento</th>
              <th scope="col">
                <span className="sr">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {anexos.map((a) => (
              <tr key={a.id}>
                <td className="fi-anexo-abrir">
                  {almacen ? (
                    <a href={urlAnexo(ficha.id, a.id)} className="code">
                      {a.nombre}
                    </a>
                  ) : (
                    a.nombre
                  )}
                </td>
                <td className="r">
                  {puedeEditar && almacen && (
                    <button
                      type="button"
                      className="btn mini"
                      disabled={ocupado}
                      aria-label={`Eliminar el anexo ${a.nombre}`}
                      onClick={() => setQuitando(a)}
                    >
                      Eliminar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {quitando && (
        <ConfirmarEliminar
          anexo={quitando}
          ocupado={ocupado}
          onConfirmar={eliminar}
          onCancelar={() => setQuitando(null)}
        />
      )}
    </div>
  );
}
