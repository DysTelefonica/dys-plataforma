import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { useNavigate } from "react-router";
import type { Me } from "../shared/auth";
import { CORREO_MAX, NOMBRE_MAX } from "../shared/personas";
import { MINUTOS_PERMITIDOS, type Persona } from "../shared/suplantacion";
import {
  ApiError,
  crearEnlaceAcceso,
  fetchPersonas,
  iniciarSuplantacion,
  registrarPersona,
} from "./api";
import { Dialogo } from "./Dialogo";
import { FormularioMotivo } from "./FormularioMotivo";
import { Icon } from "./Icon";
import { SinAcceso } from "./SinAcceso";

const SUGERENCIAS = [
  "Incidencia: no ve la tesela de Condor",
  "Comprobar el acceso tras un cambio de permisos",
];

const iniciales = (nombre: string) =>
  nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

/**
 * Lo que recibe quien administra al crear un enlace: hoy, la dirección completa para copiarla. Es el único sitio
 * que lo decide; el origen de la dirección es el de la propia página.
 */
const direccionDelEnlace = (token: string) => `${window.location.origin}/acceso#${token}`;

const mensajeDe = (error: unknown, respaldo: string) =>
  error instanceof ApiError ? error.message : respaldo;

const primerNombre = (nombre: string) => nombre.split(" ")[0] ?? nombre;

function DialogoVerComo({ persona, onCerrar }: { persona: Persona; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [minutos, setMinutos] = useState<(typeof MINUTOS_PERMITIDOS)[number]>(30);
  const nombre = primerNombre(persona.nombre);
  const iniciar = useMutation({
    mutationFn: (motivo: string) => iniciarSuplantacion({ sujetoId: persona.id, motivo, minutos }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      onCerrar();
      navigate("/");
    },
  });

  return (
    <Dialogo
      icono="eye"
      titulo={`Ver como ${persona.nombre}`}
      descripcion="Verás Lanzadera exactamente como la ve esa persona, para reproducir lo que te cuenta."
      onCerrar={onCerrar}
    >
      <FormularioMotivo
        ayuda="Se guarda en el registro y lo ven los demás administradores."
        sugerencias={SUGERENCIAS}
        etiquetaEnviar={
          <>
            <Icon nombre="eye" tam="sm" />
            Empezar a ver como {nombre}
          </>
        }
        enviando={iniciar.isPending}
        error={
          iniciar.isError
            ? iniciar.error instanceof ApiError
              ? iniciar.error.message
              : "No se ha podido empezar la sesión. Inténtalo de nuevo."
            : undefined
        }
        onEnviar={(motivo) => iniciar.mutate(motivo)}
        onCancelar={onCerrar}
      >
        <fieldset className="dur">
          <legend>Duración máxima</legend>
          <div className="seg dur">
            {MINUTOS_PERMITIDOS.map((m) => (
              <label key={m}>
                <input
                  type="radio"
                  name="duracion"
                  value={m}
                  checked={minutos === m}
                  onChange={() => setMinutos(m)}
                />
                {m} min
              </label>
            ))}
          </div>
          <p className="hint">La sesión termina sola al agotarse el tiempo. Puedes salir antes.</p>
        </fieldset>
        <div className="note" style={{ marginTop: 14 }}>
          <Icon nombre="lock" />
          <div>
            <b>Solo lectura · quedará registrado con tu usuario</b>
            <br />
            No podrás modificar nada ni aprobar solicitudes. Un aviso fijo te recordará en todo
            momento que estás en esta vista.
          </div>
        </div>
      </FormularioMotivo>
    </Dialogo>
  );
}

function DialogoRegistrar({
  onCerrar,
  onRegistrada,
}: {
  onCerrar: () => void;
  onRegistrada: (persona: { id: number; nombre: string }) => void;
}) {
  const queryClient = useQueryClient();
  const id = useId();
  const [correo, setCorreo] = useState("");
  const [nombre, setNombre] = useState("");
  const registrar = useMutation({
    mutationFn: () => registrarPersona({ correo, nombre }),
    onSuccess: async (persona) => {
      await queryClient.invalidateQueries({ queryKey: ["personas"] });
      onRegistrada(persona);
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    registrar.mutate();
  }

  return (
    <Dialogo
      icono="users"
      titulo="Registrar a una persona"
      descripcion="La persona entrará por primera vez con un enlace de un solo uso y elegirá ella misma su contraseña."
      onCerrar={onCerrar}
    >
      <form onSubmit={enviar}>
        <div className="db">
          <div className="fld">
            <label htmlFor={`${id}-correo`}>Correo electrónico</label>
            <input
              id={`${id}-correo`}
              type="email"
              required
              maxLength={CORREO_MAX}
              autoComplete="off"
              // biome-ignore lint/a11y/noAutofocus: el diálogo se abre para escribir
              autoFocus
              value={correo}
              onChange={(e) => setCorreo(e.target.value)}
            />
          </div>
          <div className="fld">
            <label htmlFor={`${id}-nombre`}>Nombre y apellidos</label>
            <input
              id={`${id}-nombre`}
              type="text"
              required
              maxLength={NOMBRE_MAX}
              autoComplete="off"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </div>
          {registrar.isError && (
            <p className="err" role="alert">
              {mensajeDe(
                registrar.error,
                "No se ha podido registrar a la persona. Inténtelo de nuevo.",
              )}
            </p>
          )}
        </div>
        <div className="dfoot">
          <button className="btn" type="button" onClick={onCerrar}>
            Cancelar
          </button>
          <button
            className="btn pri"
            type="submit"
            disabled={registrar.isPending}
            aria-busy={registrar.isPending}
          >
            Registrar
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

function DialogoEnlace({
  persona,
  onCerrar,
}: {
  persona: { id: number; nombre: string };
  onCerrar: () => void;
}) {
  const id = useId();
  const [copiada, setCopiada] = useState(false);
  const crear = useMutation({ mutationFn: () => crearEnlaceAcceso(persona.id) });

  async function copiar(direccion: string) {
    try {
      await navigator.clipboard.writeText(direccion);
      setCopiada(true);
    } catch {
      setCopiada(false);
    }
  }

  const enlace = crear.data;
  return (
    <Dialogo
      icono="lock"
      titulo={`Enlace de acceso para ${persona.nombre}`}
      descripcion="Un enlace de un solo uso, válido 24 horas, para que la persona elija su contraseña."
      onCerrar={onCerrar}
    >
      <div className="db">
        {enlace ? (
          <>
            <div className="fld">
              <label htmlFor={`${id}-enlace`}>Dirección del enlace</label>
              <input
                id={`${id}-enlace`}
                type="text"
                readOnly
                value={direccionDelEnlace(enlace.token)}
                onFocus={(e) => e.target.select()}
              />
              <p className="hint">
                Válido hasta el {new Date(enlace.expiraEn).toLocaleString("es-ES")}.
              </p>
            </div>
            <div className="note amb" role="note">
              <Icon nombre="alert" />
              <div>
                <b>Solo se muestra esta vez</b>
                <br />
                Cópielo ahora y hágaselo llegar a la persona. Si lo pierde, cree otro: el anterior
                dejará de valer.
              </div>
            </div>
            <p className="hint" role="status">
              {copiada ? "Dirección copiada." : ""}
            </p>
          </>
        ) : (
          <div className="note">
            <Icon nombre="info" />
            <div>
              Se creará un enlace nuevo y se cancelará cualquier otro que la persona tuviera sin
              usar.
            </div>
          </div>
        )}
        {crear.isError && (
          <p className="err" role="alert">
            {mensajeDe(crear.error, "No se ha podido crear el enlace. Inténtelo de nuevo.")}
          </p>
        )}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          {enlace ? "Cerrar" : "Cancelar"}
        </button>
        {enlace ? (
          <button
            className="btn pri"
            type="button"
            onClick={() => copiar(direccionDelEnlace(enlace.token))}
          >
            Copiar dirección
          </button>
        ) : (
          <button
            className="btn pri"
            type="button"
            disabled={crear.isPending}
            aria-busy={crear.isPending}
            onClick={() => crear.mutate()}
          >
            Crear enlace
          </button>
        )}
      </div>
    </Dialogo>
  );
}

function ListaPersonas({ yo }: { yo: number }) {
  const personas = useQuery({ queryKey: ["personas"], queryFn: fetchPersonas });
  const [elegida, setElegida] = useState<Persona | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [conEnlace, setConEnlace] = useState<{ id: number; nombre: string } | null>(null);

  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Administración · Personas</p>
          <h1>Personas</h1>
          <p>
            Empieza una sesión de «Ver como» para ver la Lanzadera exactamente como la ve otra
            persona. Queda registrada con tu usuario.
          </p>
        </div>
        <button className="btn pri" type="button" onClick={() => setRegistrando(true)}>
          <Icon nombre="users" />
          Registrar a una persona
        </button>
      </div>
      {personas.isError && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>No se ha podido cargar la lista de personas.</span>
        </p>
      )}
      {personas.data && (
        <section className="card panel" aria-label="Personas">
          <div className="tblw">
            <table className="tbl">
              <caption className="sr">Personas con acceso a la Lanzadera</caption>
              <thead>
                <tr>
                  <th scope="col">Persona</th>
                  <th scope="col">Cargo</th>
                  <th scope="col">Rol</th>
                  <th scope="col">
                    <span className="sr">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {personas.data.map((p) => (
                  <tr key={p.id}>
                    <td data-l="Persona">
                      <div className="nm2">
                        <span className={p.esAdmin ? "pav adm" : "pav"} aria-hidden="true">
                          {iniciales(p.nombre)}
                        </span>
                        <span>
                          <b>{p.nombre}</b>
                          <small>{p.email}</small>
                        </span>
                      </div>
                    </td>
                    <td data-l="Cargo">{p.cargo}</td>
                    <td data-l="Rol">
                      {p.esAdmin ? (
                        <span className="badge b-vio">Administrador</span>
                      ) : (
                        <span className="badge b-gry">Persona usuaria</span>
                      )}
                    </td>
                    <td className="r" data-l="Acciones">
                      {p.activa && (!p.esAdmin || p.id === yo) && (
                        <div className="vwrap">
                          <button className="btn" type="button" onClick={() => setConEnlace(p)}>
                            <Icon nombre="lock" />
                            Crear enlace de acceso
                          </button>
                        </div>
                      )}
                      {p.esAdmin ? (
                        <div className="vwrap">
                          <button
                            className="btn ver"
                            type="button"
                            aria-disabled="true"
                            aria-describedby={`no-${p.id}`}
                          >
                            <Icon nombre="lock" />
                            Ver como {primerNombre(p.nombre)}
                          </button>
                          <p className="nobar" id={`no-${p.id}`}>
                            <Icon nombre="info" tam="sm" />
                            <span>
                              No disponible: las personas administradoras no se pueden suplantar.
                            </span>
                          </p>
                        </div>
                      ) : (
                        <div className="vwrap">
                          <button className="btn ver" type="button" onClick={() => setElegida(p)}>
                            <Icon nombre="eye" />
                            Ver como {primerNombre(p.nombre)}
                          </button>
                          <p className="hint">Solo lectura · quedará registrado con tu usuario</p>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {elegida && <DialogoVerComo persona={elegida} onCerrar={() => setElegida(null)} />}
      {registrando && (
        <DialogoRegistrar
          onCerrar={() => setRegistrando(false)}
          onRegistrada={(persona) => {
            setRegistrando(false);
            setConEnlace(persona);
          }}
        />
      )}
      {conEnlace && <DialogoEnlace persona={conEnlace} onCerrar={() => setConEnlace(null)} />}
    </>
  );
}

export function Personas({ me }: { me: Me }) {
  return me.esAdmin ? <ListaPersonas yo={me.usuario.id} /> : <SinAcceso />;
}
