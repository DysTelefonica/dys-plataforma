import { type FormEvent, useId, useState } from "react";
import {
  mensajeMatriculaAsignada,
  preguntaCorreoExistente,
  TITULO_MATRICULA_ASIGNADA,
  TITULO_USUARIO_EXISTENTE,
  type UsuarioExistente,
  usuarioExistenteSchema,
} from "../shared/usuario-tecnico";
import { ApiError, altaUsuarioTecnico, fetchUsuarioExistente } from "./api";
import { Dialogo } from "./Dialogo";
import { Icon } from "./Icon";

/*
 * Ventana del «+» de Responsables (`ComandoNuevoTecnico_Click` → `FormUsuarioRegistradoAlta`,
 * `Form_FormExpedienteEntidades.cls:1138` y `Form_FormUsuarioRegistradoAlta.cls`): pide nombre, correo y matrícula
 * (opcional). Como `ComandoGuardar_Click`:
 *  - con nombre y correo rellenos pregunta antes si el correo ya existe («Usuario existente»); «No» no hace nada y la
 *    ventana sigue abierta con lo tecleado;
 *  - un rechazo (validación, repetidos, usuario de baja) se muestra en la ventana, que sigue abierta;
 *  - si se asigna una matrícula \`T-AUT-NNN\` se avisa («Matrícula asignada») antes de entregar el alta;
 *  - al terminar bien se cierra y se avisa a quien la abrió (\`RaiseEvent Alta\`) con el id del usuario.
 */

type Aviso = { titulo: string; texto: string };

export function AltaTecnico({
  actuando,
  onAlta,
  onCerrar,
}: {
  actuando: boolean;
  /** Se llama una vez guardada el alta (y aceptado el aviso de la matrícula, si lo hay). */
  onAlta: (idUsuario: number) => void;
  onCerrar: () => void;
}) {
  const base = useId();
  const [nombre, setNombre] = useState("");
  const [correo, setCorreo] = useState("");
  const [matricula, setMatricula] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pregunta, setPregunta] = useState<UsuarioExistente | null>(null);
  const [aviso, setAviso] = useState<(Aviso & { id: number }) | null>(null);

  const cuerpo = () => ({ nombre, correo, matricula });

  /** Guarda el alta; si ya se ha confirmado la pregunta (o no hacía falta) escribe. */
  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      const res = await altaUsuarioTecnico(cuerpo(), actuando);
      if (res.matriculaAsignada) {
        setAviso({
          id: res.id,
          titulo: TITULO_MATRICULA_ASIGNADA,
          texto: mensajeMatriculaAsignada(res.matriculaAsignada),
        });
      } else {
        onAlta(res.id);
      }
    } catch (fallo) {
      // Otra aplicación dio de alta el correo entre la pregunta y el guardado: se vuelve a preguntar.
      const existente =
        fallo instanceof ApiError && fallo.status === 409
          ? usuarioExistenteSchema.safeParse(fallo.cuerpo?.existente)
          : null;
      if (existente?.success) setPregunta(existente.data);
      else
        setError(
          fallo instanceof ApiError
            ? fallo.message
            : "No se ha podido dar de alta el usuario. Inténtelo de nuevo.",
        );
    } finally {
      setOcupado(false);
    }
  };

  const enviar = async (evento: FormEvent) => {
    evento.preventDefault();
    setError(null);
    // `CamposObligatoriosRellenos`: solo se pregunta si la validación de obligatorios va a pasar.
    if (nombre.trim() !== "" && correo.trim() !== "") {
      setOcupado(true);
      try {
        const existente = await fetchUsuarioExistente(correo);
        if (existente) {
          setPregunta(existente);
          return;
        }
      } catch (fallo) {
        setError(
          fallo instanceof ApiError
            ? fallo.message
            : "No se ha podido comprobar el correo. Inténtelo de nuevo.",
        );
        return;
      } finally {
        setOcupado(false);
      }
    }
    await guardar();
  };

  return (
    <>
      <Dialogo
        titulo="Nuevo usuario técnico"
        descripcion="Alta de un usuario en la Lanzadera para poder elegirlo como responsable."
        icono="plus"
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
          <div className="fld ancho">
            <label htmlFor={`${base}-correo`}>Correo</label>
            <input
              id={`${base}-correo`}
              type="text"
              value={correo}
              disabled={ocupado}
              autoComplete="off"
              placeholder="usuario@telefonica.com"
              onChange={(e) => {
                setError(null);
                setCorreo(e.target.value);
              }}
            />
          </div>
          <div className="fld ancho">
            <label htmlFor={`${base}-matricula`}>Matrícula</label>
            <input
              id={`${base}-matricula`}
              type="text"
              value={matricula}
              disabled={ocupado}
              autoComplete="off"
              aria-describedby={`${base}-matricula-ayuda`}
              onChange={(e) => {
                setError(null);
                setMatricula(e.target.value);
              }}
            />
            <p className="hint" id={`${base}-matricula-ayuda`}>
              Opcional. Si se deja vacía se asigna una matrícula T-AUT-XXX automática.
            </p>
          </div>
          <div className="ancho">
            {error && (
              <p className="err fi-error" role="alert">
                <Icon nombre="alert" tam="sm" /> <span className="en-txt">{error}</span>
              </p>
            )}
          </div>
          <div className="dfoot ancho">
            <button type="button" className="btn" onClick={onCerrar}>
              Cancelar
            </button>
            <button type="submit" className="btn pri" disabled={ocupado}>
              Guardar
            </button>
          </div>
        </form>
      </Dialogo>

      {pregunta && (
        <Dialogo
          titulo={TITULO_USUARIO_EXISTENTE}
          descripcion={preguntaCorreoExistente(pregunta.nombre, pregunta.usuarioRed)}
          icono="alert"
          onCerrar={() => setPregunta(null)}
        >
          <div className="dfoot">
            <button type="button" className="btn" onClick={() => setPregunta(null)}>
              No
            </button>
            <button
              type="button"
              className="btn pri"
              disabled={ocupado}
              onClick={() => {
                setPregunta(null);
                void guardar();
              }}
            >
              Sí
            </button>
          </div>
        </Dialogo>
      )}

      {aviso && (
        <Dialogo
          titulo={aviso.titulo}
          descripcion={aviso.texto}
          icono="check"
          onCerrar={() => onAlta(aviso.id)}
        >
          <div className="dfoot">
            <button type="button" className="btn pri" onClick={() => onAlta(aviso.id)}>
              Aceptar
            </button>
          </div>
        </Dialogo>
      )}
    </>
  );
}
