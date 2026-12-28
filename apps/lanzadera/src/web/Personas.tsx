import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { Me } from "../shared/auth";
import {
  CORREO_MAX,
  NOMBRE_MAX,
  type PermisosMarcados,
  type PermisosPersona,
  type ValoresLegacy,
} from "../shared/personas";
import { MINUTOS_PERMITIDOS, type Persona } from "../shared/suplantacion";
import {
  ApiError,
  ConflictoPermisos,
  crearEnlaceAcceso,
  fetchFicha,
  fetchPermisosPersona,
  fetchPersonas,
  guardarPermisos,
  iniciarSuplantacion,
  quitarPermisos,
  registrarPersona,
} from "./api";
import { anuncioDeResultados, filtrarPorNombre } from "./buscar";
import { DatosFicha } from "./DatosFicha";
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

const CASILLAS: { clave: keyof PermisosMarcados; etiqueta: string }[] = [
  { clave: "EsUsuarioAdministrador", etiqueta: "Tramita todas las funciones" },
  { clave: "EsUsuarioCalidad", etiqueta: "Calidad" },
  { clave: "EsUsuarioEconomia", etiqueta: "Economía" },
  { clave: "EsUsuarioSecretaria", etiqueta: "Secretaría" },
  { clave: "EsUsuarioTecnico", etiqueta: "Técnico" },
  { clave: "EsUsuarioCalidadAvisos", etiqueta: "Avisos de calidad" },
];

/** El legacy guarda «Sí» y «No» como texto y los compara sin distinguir mayúsculas. */
const marcadosDe = (valores: ValoresLegacy | null): PermisosMarcados => ({
  EsUsuarioAdministrador: valores?.EsUsuarioAdministrador?.toLowerCase() === "sí",
  EsUsuarioCalidad: valores?.EsUsuarioCalidad?.toLowerCase() === "sí",
  EsUsuarioEconomia: valores?.EsUsuarioEconomia?.toLowerCase() === "sí",
  EsUsuarioSecretaria: valores?.EsUsuarioSecretaria?.toLowerCase() === "sí",
  EsUsuarioTecnico: valores?.EsUsuarioTecnico?.toLowerCase() === "sí",
  EsUsuarioCalidadAvisos: valores?.EsUsuarioCalidadAvisos?.toLowerCase() === "sí",
});

/** Confirmación de borrado: «No» es la respuesta que tiene el foco al abrirse. */
function DialogoQuitar({
  aplicacion,
  persona,
  enviando,
  onConfirmar,
  onCerrar,
}: {
  aplicacion: string;
  persona: string;
  enviando: boolean;
  onConfirmar: () => void;
  onCerrar: () => void;
}) {
  const no = useRef<HTMLButtonElement>(null);
  // Al abrirse, el diálogo da el foco a la cruz: se pasa a «No» cuando ya está abierto.
  useEffect(() => {
    queueMicrotask(() => no.current?.focus());
  }, []);
  return (
    <Dialogo
      icono="alert"
      titulo="Quitar permisos"
      descripcion={`¿Quitar a ${persona} todos los permisos en ${aplicacion}? No podrá abrirla.`}
      onCerrar={onCerrar}
    >
      <div className="dfoot">
        <button className="btn pri" type="button" ref={no} onClick={onCerrar}>
          No
        </button>
        <button className="btn" type="button" disabled={enviando} onClick={onConfirmar}>
          Sí, quitar
        </button>
      </div>
    </Dialogo>
  );
}

function PermisosAplicacion({
  persona,
  aplicacion,
  onActual,
}: {
  persona: { id: number; nombre: string };
  aplicacion: PermisosPersona["aplicaciones"][number];
  /** Los valores guardados han cambiado (por esta pantalla o por otra persona). */
  onActual: (valores: ValoresLegacy | null) => void;
}) {
  const id = useId();
  const [marcados, setMarcados] = useState(() => marcadosDe(aplicacion.valores));
  const [confirmando, setConfirmando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  // Si los valores guardados cambian (al guardar o por un conflicto), las casillas muestran los nuevos.
  useEffect(() => setMarcados(marcadosDe(aplicacion.valores)), [aplicacion.valores]);
  const hayMarcado = Object.values(marcados).some(Boolean);
  const soloAvisos =
    marcados.EsUsuarioCalidadAvisos &&
    Object.entries(marcados).every(
      ([clave, activo]) => clave === "EsUsuarioCalidadAvisos" || !activo,
    );

  const cambiar = useMutation({
    mutationFn: (quitar: boolean) =>
      quitar
        ? quitarPermisos(persona.id, aplicacion.idAplicacion, aplicacion.valores)
        : guardarPermisos(persona.id, aplicacion.idAplicacion, aplicacion.valores, marcados),
    onSuccess: (valores, quitar) => {
      setConfirmando(false);
      setAviso(quitar ? "Permisos quitados." : "Permisos guardados.");
      onActual(valores);
    },
    onError: (error) => {
      setConfirmando(false);
      if (error instanceof ConflictoPermisos) {
        setAviso(null);
        onActual(error.actual);
      }
    },
  });

  return (
    <fieldset className="dur">
      <legend>{aplicacion.nombre}</legend>
      <div className="seg">
        {CASILLAS.map(({ clave, etiqueta }) => (
          <label key={clave}>
            <input
              type="checkbox"
              checked={marcados[clave]}
              disabled={cambiar.isPending}
              onChange={(e) => {
                setAviso(null);
                setMarcados({ ...marcados, [clave]: e.target.checked });
              }}
            />
            {etiqueta}
          </label>
        ))}
      </div>
      {soloAvisos && (
        <div className="note amb" role="note">
          <Icon nombre="alert" />
          <div>Solo con «Avisos de calidad» la persona no podrá abrir la aplicación.</div>
        </div>
      )}
      {!hayMarcado && aplicacion.valores && (
        <p className="hint">Marque al menos un permiso para guardar, o quite los permisos.</p>
      )}
      {cambiar.isError && (
        <p className="err" role="alert">
          {mensajeDe(cambiar.error, "No se han podido guardar los cambios. Inténtelo de nuevo.")}
        </p>
      )}
      <p className="hint" role="status" id={`${id}-estado`}>
        {aviso}
      </p>
      <div className="dfoot">
        {aplicacion.valores && (
          <button className="btn" type="button" onClick={() => setConfirmando(true)}>
            Quitar permisos
          </button>
        )}
        <button
          className="btn pri"
          type="button"
          disabled={!hayMarcado || cambiar.isPending}
          aria-busy={cambiar.isPending}
          onClick={() => cambiar.mutate(false)}
        >
          Guardar
        </button>
      </div>
      {confirmando && (
        <DialogoQuitar
          aplicacion={aplicacion.nombre}
          persona={persona.nombre}
          enviando={cambiar.isPending}
          onConfirmar={() => cambiar.mutate(true)}
          onCerrar={() => setConfirmando(false)}
        />
      )}
    </fieldset>
  );
}

function DialogoPermisos({
  persona,
  onCerrar,
}: {
  persona: { id: number; nombre: string };
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const clave = ["permisos", persona.id];
  const permisos = useQuery({
    queryKey: clave,
    queryFn: () => fetchPermisosPersona(persona.id),
    // Lo que se muestra es lo que se compara al guardar: no se refresca por debajo de quien edita.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });

  function actualizar(idAplicacion: number, valores: ValoresLegacy | null) {
    queryClient.setQueryData<PermisosPersona>(
      clave,
      (actual) =>
        actual && {
          aplicaciones: actual.aplicaciones.map((a) =>
            a.idAplicacion === idAplicacion ? { ...a, valores } : a,
          ),
        },
    );
  }

  return (
    <Dialogo
      icono="lock"
      titulo={`Permisos de ${persona.nombre}`}
      descripcion="Cada aplicación se guarda por separado. El cambio se ve en el menú de la persona en su siguiente petición."
      onCerrar={onCerrar}
    >
      <div className="db">
        {permisos.isError && (
          <p className="err" role="alert">
            {mensajeDe(permisos.error, "No se han podido cargar los permisos.")}
          </p>
        )}
        {permisos.data?.aplicaciones.map((a) => (
          <PermisosAplicacion
            key={a.idAplicacion}
            persona={persona}
            aplicacion={a}
            onActual={(valores) => actualizar(a.idAplicacion, valores)}
          />
        ))}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    </Dialogo>
  );
}

/** La ficha de una persona, de solo lectura: lo que el legacy guarda de ella. */
function DialogoFicha({
  persona,
  onCerrar,
}: {
  persona: { id: number; nombre: string };
  onCerrar: () => void;
}) {
  const ficha = useQuery({
    queryKey: ["ficha", persona.id],
    queryFn: () => fetchFicha(persona.id),
    gcTime: 0,
  });
  return (
    <Dialogo
      icono="file"
      titulo={`Ficha de ${persona.nombre}`}
      descripcion="Los datos se muestran bloqueados para que no se puedan editar."
      onCerrar={onCerrar}
    >
      <div className="db">
        {ficha.isPending && <p className="hint">Cargando…</p>}
        {ficha.isError && (
          <p className="err" role="alert">
            {mensajeDe(ficha.error, "No se ha podido cargar la ficha.")}
          </p>
        )}
        {ficha.data && <DatosFicha ficha={ficha.data} />}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    </Dialogo>
  );
}

function ListaPersonas({ yo }: { yo: number }) {
  const personas = useQuery({ queryKey: ["personas"], queryFn: fetchPersonas });
  const idBusqueda = useId();
  const campoBusqueda = useRef<HTMLInputElement>(null);
  const [busqueda, setBusqueda] = useState("");
  const [conFicha, setConFicha] = useState<{ id: number; nombre: string } | null>(null);
  const visibles = personas.data ? filtrarPorNombre(personas.data, busqueda) : [];
  const [elegida, setElegida] = useState<Persona | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [conEnlace, setConEnlace] = useState<{ id: number; nombre: string } | null>(null);
  const [conPermisos, setConPermisos] = useState<{ id: number; nombre: string } | null>(null);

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
          <search className="busca">
            <label htmlFor={idBusqueda}>Buscar por nombre</label>
            <div className="busca-campo">
              <Icon nombre="search" tam="sm" />
              <input
                id={idBusqueda}
                ref={campoBusqueda}
                type="text"
                autoComplete="off"
                aria-describedby={`${idBusqueda}-resultados`}
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
              />
              {busqueda !== "" && (
                <button
                  className="iconbtn"
                  type="button"
                  onClick={() => {
                    setBusqueda("");
                    campoBusqueda.current?.focus();
                  }}
                >
                  <Icon nombre="x" />
                  <span className="sr">Borrar búsqueda</span>
                </button>
              )}
            </div>
            <p className="hint" role="status" id={`${idBusqueda}-resultados`}>
              {anuncioDeResultados(visibles.length, busqueda)}
            </p>
          </search>
          {visibles.length > 0 && (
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
                  {visibles.map((p) => (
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
                          <span className="badge b-vio">Administrador global</span>
                        ) : (
                          <span className="badge b-gry">Persona usuaria</span>
                        )}
                        {!p.activa && <span className="badge b-amb">Desactivada</span>}
                      </td>
                      <td className="r" data-l="Acciones">
                        <div className="vwrap">
                          <button className="btn" type="button" onClick={() => setConFicha(p)}>
                            <Icon nombre="file" />
                            Ficha<span className="sr"> de {p.nombre}</span>
                          </button>
                        </div>
                        {p.activa && !p.esAdmin && (
                          <div className="vwrap">
                            <button className="btn" type="button" onClick={() => setConPermisos(p)}>
                              <Icon nombre="users" />
                              Permisos
                            </button>
                          </div>
                        )}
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
          )}
        </section>
      )}
      {conFicha && <DialogoFicha persona={conFicha} onCerrar={() => setConFicha(null)} />}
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
      {conPermisos && (
        <DialogoPermisos persona={conPermisos} onCerrar={() => setConPermisos(null)} />
      )}
      {conEnlace && <DialogoEnlace persona={conEnlace} onCerrar={() => setConEnlace(null)} />}
    </>
  );
}

export function Personas({ me }: { me: Me }) {
  return me.esAdmin ? <ListaPersonas yo={me.usuario.id} /> : <SinAcceso />;
}
