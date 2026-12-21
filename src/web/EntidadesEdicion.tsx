import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  type ClaveEditable,
  type ClaveEscribible,
  type CuerpoEmpresa,
  type CuerpoRac,
  type FilaEntidad,
  NOMBRE_SINGULAR,
  type RespuestaEmpresa,
  type RespuestaEntidad,
} from "../shared/entidades";
import { ApiError } from "./api";
import { Dialogo } from "./Dialogo";
import { Icon } from "./Icon";

/*
 * Ventanas de alta, edición y baja de una fila de catálogo (legacy `Form<X>` y su `Eliminar`). Los rechazos
 * (nombre vacío o repetido, «N/A», «en uso», sin cambios…) los da el servidor con el mensaje del legacy y se
 * muestran dentro de la ventana, que se queda abierta con lo escrito; los saltos de línea del mensaje (la lista
 * de expedientes) se respetan. El legacy no pide confirmación al eliminar; la web sí.
 */

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido completar la operación. Inténtelo de nuevo.";

function MensajeError({ mensaje }: { mensaje: string | null }) {
  return mensaje ? (
    <p className="err fi-error" role="alert">
      <Icon nombre="alert" tam="sm" /> <span className="en-txt">{mensaje}</span>
    </p>
  ) : null;
}

export function FormularioEntidad({
  clave,
  fila,
  onGuardar,
  onCerrar,
}: {
  clave: ClaveEditable;
  /** La fila que se edita; sin ella es un alta. */
  fila: FilaEntidad | null;
  onGuardar: (cuerpo: CuerpoRac) => Promise<RespuestaEntidad>;
  onCerrar: () => void;
}) {
  const base = useId();
  const [nombre, setNombre] = useState(fila?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(fila?.descripcion ?? "");
  const [correo, setCorreo] = useState(fila?.correo ?? "");
  const conCorreo = clave === "racs";
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    setOcupado(true);
    setError(null);
    try {
      await onGuardar(conCorreo ? { nombre, descripcion, correo } : { nombre, descripcion });
    } catch (fallo) {
      setError(textoError(fallo));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Dialogo
      titulo={`${fila ? "Edición" : "Alta"} de ${NOMBRE_SINGULAR[clave]}`}
      icono={fila ? "edit" : "plus"}
      onCerrar={onCerrar}
    >
      <form className="fi-form fi-modificado-edicion" onSubmit={enviar} noValidate>
        <div className="fld ancho">
          <label htmlFor={`${base}-nombre`}>Nombre</label>
          <input
            id={`${base}-nombre`}
            type="text"
            value={nombre}
            disabled={ocupado}
            autoComplete="off"
            onChange={(e) => {
              setError(null);
              setNombre(e.target.value);
            }}
          />
        </div>
        {conCorreo && (
          <div className="fld ancho">
            <label htmlFor={`${base}-correo`}>Correo</label>
            <input
              id={`${base}-correo`}
              type="text"
              value={correo}
              disabled={ocupado}
              autoComplete="off"
              onChange={(e) => {
                setError(null);
                setCorreo(e.target.value);
              }}
            />
          </div>
        )}
        <div className="fld ancho">
          <label htmlFor={`${base}-descripcion`}>Descripción</label>
          <textarea
            id={`${base}-descripcion`}
            value={descripcion}
            disabled={ocupado}
            onChange={(e) => {
              setError(null);
              setDescripcion(e.target.value);
            }}
          />
        </div>
        <div className="ancho">
          <MensajeError mensaje={error} />
        </div>
        <div className="dfoot ancho">
          <button type="button" className="btn" onClick={onCerrar}>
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

/**
 * Alta o edición de una empresa (legacy `FormSuministrador`): nombre, CIF, nemotécnico, dirección, código postal,
 * ciudad y «Tramitadora de HPS». La descripción y el consorcio propio no se editan (el formulario del legacy no los
 * tiene). Los rechazos (campo vacío, CIF o nemotécnico repetidos, sin cambios) los da el servidor con el mensaje del legacy.
 * Con `soloLectura` (técnicos y «Ver como» que abren «Ver detalle» desde la ficha) los campos no se pueden cambiar y no hay
 * «Registrar»: en el legacy solo `EsAdministrador` lo habilita (Form_FormSuministrador.cls:218).
 */
export function FormularioEmpresa({
  fila,
  soloLectura = false,
  onGuardar,
  onCerrar,
}: {
  /** La empresa que se edita; sin ella es un alta. */
  fila: FilaEntidad | null;
  soloLectura?: boolean;
  onGuardar: (cuerpo: CuerpoEmpresa) => Promise<RespuestaEmpresa>;
  onCerrar: () => void;
}) {
  const base = useId();
  const [nombre, setNombre] = useState(fila?.nombre ?? "");
  const [cif, setCif] = useState(fila?.cif ?? "");
  const [nemotecnico, setNemotecnico] = useState(fila?.nemotecnico ?? "");
  const [direccion, setDireccion] = useState(fila?.direccion ?? "");
  const [cp, setCp] = useState(fila?.cp ?? "");
  const [ciudad, setCiudad] = useState(fila?.ciudad ?? "");
  const [tramitadoraHps, setTramitadoraHps] = useState(fila?.tramitadoraHps === "Sí" ? "Sí" : "No");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    if (soloLectura) return;
    setOcupado(true);
    setError(null);
    try {
      await onGuardar({ nombre, cif, nemotecnico, direccion, cp, ciudad, tramitadoraHps });
    } catch (fallo) {
      setError(textoError(fallo));
    } finally {
      setOcupado(false);
    }
  };

  const campo = (etiqueta: string, valor: string, cambiar: (v: string) => void, ancho = true) => {
    const id = `${base}-${etiqueta}`;
    return (
      <div className={ancho ? "fld ancho" : "fld"}>
        <label htmlFor={id}>{etiqueta}</label>
        <input
          id={id}
          type="text"
          value={valor}
          disabled={ocupado}
          readOnly={soloLectura}
          autoComplete="off"
          onChange={(e) => {
            setError(null);
            cambiar(e.target.value);
          }}
        />
      </div>
    );
  };

  return (
    <Dialogo
      titulo={
        soloLectura
          ? "Detalle de la empresa"
          : `${fila ? "Edición" : "Alta"} de ${NOMBRE_SINGULAR.empresas}`
      }
      icono={soloLectura ? "info" : fila ? "edit" : "plus"}
      onCerrar={onCerrar}
    >
      <form className="fi-form fi-modificado-edicion" onSubmit={enviar} noValidate>
        {campo("Nombre", nombre, setNombre)}
        {campo("CIF", cif, setCif, false)}
        {campo("Nemotécnico", nemotecnico, setNemotecnico, false)}
        {campo("Dirección", direccion, setDireccion)}
        {campo("Código postal", cp, setCp, false)}
        {campo("Ciudad", ciudad, setCiudad, false)}
        <div className="fld">
          <label htmlFor={`${base}-hps`}>Tramitadora de HPS</label>
          <select
            id={`${base}-hps`}
            value={tramitadoraHps}
            disabled={ocupado || soloLectura}
            onChange={(e) => {
              setError(null);
              setTramitadoraHps(e.target.value);
            }}
          >
            <option value="No">No</option>
            <option value="Sí">Sí</option>
          </select>
        </div>
        <div className="ancho">
          <MensajeError mensaje={error} />
        </div>
        <div className="dfoot ancho">
          {soloLectura ? (
            <button type="button" className="btn pri" onClick={onCerrar}>
              Cerrar
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={onCerrar}>
                Cancelar
              </button>
              <button type="submit" className="btn pri" disabled={ocupado}>
                Registrar
              </button>
            </>
          )}
        </div>
      </form>
    </Dialogo>
  );
}

export function ConfirmarBajaEntidad({
  clave,
  fila,
  onConfirmar,
  onCerrar,
}: {
  clave: ClaveEscribible;
  fila: FilaEntidad;
  onConfirmar: () => Promise<void>;
  onCerrar: () => void;
}) {
  // El diálogo se abre en el efecto de `Dialogo` (hijo), que corre antes que este: la opción segura toma el foco después.
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await onConfirmar();
    } catch (fallo) {
      setError(textoError(fallo));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Dialogo
      titulo={`¿Eliminar ${NOMBRE_SINGULAR[clave]}?`}
      descripcion={`Se eliminará «${fila.nombre ?? ""}» del catálogo.`}
      icono="trash"
      onCerrar={onCerrar}
    >
      {error && (
        <div className="db">
          <MensajeError mensaje={error} />
        </div>
      )}
      <div className="dfoot">
        <button type="button" className="btn" onClick={onCerrar} ref={cancelar}>
          Cancelar
        </button>
        <button type="button" className="btn pri dng" disabled={ocupado} onClick={confirmar}>
          Eliminar
        </button>
      </div>
    </Dialogo>
  );
}
