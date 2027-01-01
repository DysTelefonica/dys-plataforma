import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { Me } from "../shared/auth";
import {
  CORREO_MAX,
  type EdicionPersona,
  NOMBRE_MAX,
  type PermisosMarcados,
  type PermisosPersona,
  TEXTO_MAX,
  USUARIO_RED_MAX,
  type ValoresLegacy,
  validarCambios,
  validarDatos,
} from "../shared/personas";
import { MINUTOS_PERMITIDOS, type Persona } from "../shared/suplantacion";
import {
  ApiError,
  CamposRechazados,
  ConflictoDatos,
  ConflictoPermisos,
  crearEnlaceAcceso,
  enviarEnlacePorCorreo,
  fetchEdicion,
  fetchFicha,
  fetchOpciones,
  fetchOpcionesAlta,
  fetchPermisosPersona,
  fetchPersonas,
  fetchPersonasSinCuenta,
  guardarDatos,
  guardarPermisos,
  iniciarSuplantacion,
  quitarPermisos,
  registrarPersona,
} from "./api";
import { anuncioDeResultados, filtrarPorNombre } from "./buscar";
import { CambiarContrasena } from "./CambiarContrasena";
import { DatosFicha } from "./DatosFicha";
import { Dialogo } from "./Dialogo";
import {
  confirmaciones,
  cuerpoDeAlta,
  datosDe,
  type Formulario,
  formularioDe,
  formularioVacio,
  hayCambios,
} from "./editar";
import { FormularioMotivo } from "./FormularioMotivo";
import { fechaLegible, NUNCA_CADUCA } from "./ficha";
import { Icon } from "./Icon";
import { BotonPermisosLectura } from "./PermisosLectura";
import { FilasSinCuenta } from "./PersonasSinCuenta";
import { iniciales } from "./personas-lista";
import { ReactivarConBaja } from "./ReactivarConBaja";
import { SinAcceso } from "./SinAcceso";

const SUGERENCIAS = [
  "Incidencia: no ve la tesela de Condor",
  "Comprobar el acceso tras un cambio de permisos",
];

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
      descripcion="Verá la Lanzadera exactamente como la ve esa persona, para reproducir lo que le cuenta."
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
              : "No se ha podido empezar la sesión. Inténtelo de nuevo."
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
          <p className="hint">La sesión termina sola al agotarse el tiempo. Puede salir antes.</p>
        </fieldset>
        <div className="note" style={{ marginTop: 14 }}>
          <Icon nombre="lock" />
          <div>
            <b>Solo lectura · quedará registrado con su usuario</b>
            <br />
            No podrá modificar nada ni aprobar solicitudes. Un aviso fijo le recordará en todo
            momento que está en esta vista.
          </div>
        </div>
      </FormularioMotivo>
    </Dialogo>
  );
}

const SIN_PERMISOS = "Sin permisos, podrá entrar en la Lanzadera pero no abrir ninguna aplicación.";
const NINGUNO_MARCADO: PermisosMarcados = {
  EsUsuarioAdministrador: false,
  EsUsuarioCalidad: false,
  EsUsuarioEconomia: false,
  EsUsuarioSecretaria: false,
  EsUsuarioTecnico: false,
  EsUsuarioCalidadAvisos: false,
};

/** Registrar a una persona con todos sus datos y permisos en un solo paso: o se guarda todo o no se guarda nada. */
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
  const [datos, setDatos] = useState<Formulario>(formularioVacio);
  const [permisos, setPermisos] = useState<Record<number, PermisosMarcados>>({});
  const [errores, setErrores] = useState<Record<string, string>>({});
  const opciones = useQuery({
    queryKey: ["alta-opciones"],
    queryFn: fetchOpcionesAlta,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  const registrar = useMutation({
    mutationFn: () => registrarPersona(cuerpoDeAlta(correo, datos, permisos)),
    onSuccess: async (persona) => {
      await queryClient.invalidateQueries({ queryKey: ["personas"] });
      onRegistrada(persona);
    },
    onError: (error) => {
      if (error instanceof CamposRechazados) {
        setErrores(error.campos);
        enfocarPrimero(error.campos);
      }
    },
  });

  /** El primer campo con error, en el orden de la pantalla. */
  function enfocarPrimero(campos: Record<string, string>) {
    const orden = ["correo", ...CAMPOS_DE_TEXTO.map((c) => c.campo), "responsable"];
    const primero = orden.find((c) => campos[c]);
    if (primero) document.getElementById(`${id}-${primero}`)?.focus();
  }

  function cambiar<K extends keyof Formulario>(campo: K, valor: Formulario[K]) {
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
    setDatos((d) => ({ ...d, [campo]: valor }));
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    // Del nombre, y de si hacen falta la matrícula y el usuario de red, se ocupa el servidor, con sus mensajes.
    const invalidos: Record<string, string> = validarCambios(
      datosDe(datos),
      datosDe(formularioVacio),
    );
    delete invalidos.nombre;
    setErrores(invalidos);
    if (Object.keys(invalidos).length > 0) {
      enfocarPrimero(invalidos);
      return;
    }
    registrar.mutate();
  }

  const marcadas = Object.values(permisos).filter((m) => Object.values(m).some(Boolean)).length;
  const general = registrar.isError && !(registrar.error instanceof CamposRechazados);

  return (
    <Dialogo
      icono="users"
      titulo="Registrar a una persona"
      descripcion="La persona entrará por primera vez con un enlace de un solo uso y elegirá ella misma su contraseña de la Lanzadera web."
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
              aria-invalid={errores.correo !== undefined}
              aria-describedby={errores.correo && `${id}-correo-error`}
              onChange={(e) => {
                setErrores(({ correo: _quitado, ...resto }) => resto);
                setCorreo(e.target.value);
              }}
            />
            {errores.correo && (
              <p className="err" id={`${id}-correo-error`} role="alert">
                {errores.correo}
              </p>
            )}
          </div>
          <div className="fld">
            <label htmlFor={`${id}-nombre`}>Nombre y apellidos</label>
            <input
              id={`${id}-nombre`}
              type="text"
              required
              maxLength={NOMBRE_MAX}
              autoComplete="off"
              value={datos.nombre}
              aria-invalid={errores.nombre !== undefined}
              aria-describedby={errores.nombre && `${id}-nombre-error`}
              onChange={(e) => cambiar("nombre", e.target.value)}
            />
            {errores.nombre && (
              <p className="err" id={`${id}-nombre-error`} role="alert">
                {errores.nombre}
              </p>
            )}
          </div>
          {CAMPOS_DE_TEXTO.filter((c) => c.campo !== "nombre").map(
            ({ campo, etiqueta, obligatorio, maximo }) => (
              <CampoDeTexto
                key={campo}
                id={`${id}-${campo}`}
                etiqueta={etiqueta}
                obligatorio={obligatorio}
                maximo={maximo}
                valor={datos[campo]}
                error={errores[campo]}
                ayuda={
                  obligatorio
                    ? "Obligatorio, salvo que la persona ya esté en la Lanzadera de Access."
                    : undefined
                }
                onCambio={(v) => cambiar(campo, v)}
              />
            ),
          )}
          <SelectorResponsable
            id={`${id}-responsable`}
            valor={datos.responsable}
            responsables={opciones.data?.responsables ?? []}
            error={errores.responsable}
            onCambio={(v) => cambiar("responsable", v)}
          />
          <fieldset className="dur">
            <legend>Permisos por aplicación</legend>
            {opciones.isPending && <p className="hint">Cargando…</p>}
            {opciones.isError && (
              <p className="err" role="alert">
                {mensajeDe(opciones.error, "No se ha podido cargar la lista de aplicaciones.")}
              </p>
            )}
            {opciones.data?.aplicaciones.map((a) => {
              const marcados = permisos[a.idAplicacion] ?? NINGUNO_MARCADO;
              const n = Object.values(marcados).filter(Boolean).length;
              return (
                <details key={a.idAplicacion} className="perm-app">
                  <summary>
                    {a.nombre}
                    {n > 0 && (
                      <span className="badge b-gry">{n === 1 ? "1 permiso" : `${n} permisos`}</span>
                    )}
                  </summary>
                  <CasillasPermisos
                    marcados={marcados}
                    onCambio={(nuevos) => setPermisos((p) => ({ ...p, [a.idAplicacion]: nuevos }))}
                  />
                </details>
              );
            })}
            <p className="hint" role="status">
              {marcadas === 0
                ? SIN_PERMISOS
                : `Se darán permisos en ${marcadas === 1 ? "1 aplicación" : `${marcadas} aplicaciones`}.`}
            </p>
          </fieldset>
          {general && (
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
  persona: { id: number; nombre: string; esAdmin?: boolean };
  onCerrar: () => void;
}) {
  const id = useId();
  const [copiada, setCopiada] = useState(false);
  const crear = useMutation({ mutationFn: () => crearEnlaceAcceso(persona.id) });
  const enviarPorCorreo = useMutation({ mutationFn: () => enviarEnlacePorCorreo(persona.id) });
  // El botón de enviar solo existe con la función activada; si no se puede saber, no se ofrece.
  const opciones = useQuery({
    queryKey: ["opciones"],
    queryFn: fetchOpciones,
    retry: false,
    staleTime: 60_000,
  });
  // A una persona administradora general no se le ofrece enviarlo por correo: tiene la orden `enlace-admin`.
  const conCorreo = opciones.data?.enlacePorCorreo === true && !persona.esAdmin;
  const envio = enviarPorCorreo.data;
  const enviado = envio?.enviado === true;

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
      descripcion="Un enlace de un solo uso, válido 24 horas, para que la persona elija su contraseña de la Lanzadera web."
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
        ) : enviado ? (
          <div className="note" role="status">
            <Icon nombre="check" />
            <div>
              <b>Enlace enviado por correo</b>
              <br />
              La persona lo recibirá en su correo. Por seguridad no se muestra aquí
              {envio?.expiraEn
                ? `; es válido hasta el ${new Date(envio.expiraEn).toLocaleString("es-ES")}`
                : ""}
              . Si pide otro, este dejará de valer.
            </div>
          </div>
        ) : (
          <>
            {envio && (
              <div className="note amb" role="status">
                <Icon nombre="alert" />
                <div>
                  <b>No se ha enviado ningún correo</b>
                  <br />
                  En este entorno de pruebas los enlaces no se envían por correo, y no se ha creado
                  ningún enlace. Puede crear uno y mostrarlo en pantalla.
                </div>
              </div>
            )}
            <div className="note">
              <Icon nombre="info" />
              <div>
                Se creará un enlace nuevo y se cancelará cualquier otro que la persona tuviera sin
                usar.
              </div>
            </div>
          </>
        )}
        {crear.isError && (
          <p className="err" role="alert">
            {mensajeDe(crear.error, "No se ha podido crear el enlace. Inténtelo de nuevo.")}
          </p>
        )}
        {enviarPorCorreo.isError && (
          <p className="err" role="alert">
            {mensajeDe(
              enviarPorCorreo.error,
              "No se ha podido enviar el enlace por correo. Inténtelo de nuevo.",
            )}
          </p>
        )}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          {enlace || enviado ? "Cerrar" : "Cancelar"}
        </button>
        {!enlace && !enviado && conCorreo && (
          <button
            className="btn"
            type="button"
            disabled={enviarPorCorreo.isPending || crear.isPending}
            aria-busy={enviarPorCorreo.isPending}
            onClick={() => enviarPorCorreo.mutate()}
          >
            Enviar enlace por correo
          </button>
        )}
        {enviado ? null : enlace ? (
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
            disabled={crear.isPending || enviarPorCorreo.isPending}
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

/** Confirmación de un cambio importante: «No» es la respuesta que tiene el foco al abrirse. */
export function DialogoConfirmar({
  titulo,
  descripcion,
  etiquetaSi,
  enviando,
  onConfirmar,
  onCerrar,
  children,
}: {
  titulo: string;
  descripcion: string;
  etiquetaSi: string;
  enviando: boolean;
  onConfirmar: () => void;
  onCerrar: () => void;
  children?: ReactNode;
}) {
  const no = useRef<HTMLButtonElement>(null);
  // Al abrirse, el diálogo da el foco a la cruz: se pasa a «No» cuando ya está abierto.
  useEffect(() => {
    queueMicrotask(() => no.current?.focus());
  }, []);
  return (
    <Dialogo icono="alert" titulo={titulo} descripcion={descripcion} onCerrar={onCerrar}>
      {children}
      <div className="dfoot">
        <button className="btn pri" type="button" ref={no} onClick={onCerrar}>
          No
        </button>
        <button className="btn" type="button" disabled={enviando} onClick={onConfirmar}>
          {etiquetaSi}
        </button>
      </div>
    </Dialogo>
  );
}

/** Las casillas de permisos de una aplicación y su aviso: las usan la pantalla de permisos y el alta. */
function CasillasPermisos({
  marcados,
  deshabilitado,
  onCambio,
}: {
  marcados: PermisosMarcados;
  deshabilitado?: boolean;
  onCambio: (marcados: PermisosMarcados) => void;
}) {
  const soloAvisos =
    marcados.EsUsuarioCalidadAvisos &&
    Object.entries(marcados).every(
      ([clave, activo]) => clave === "EsUsuarioCalidadAvisos" || !activo,
    );
  return (
    <>
      <div className="seg">
        {CASILLAS.map(({ clave, etiqueta }) => (
          <label key={clave}>
            <input
              type="checkbox"
              checked={marcados[clave]}
              disabled={deshabilitado}
              onChange={(e) => onCambio({ ...marcados, [clave]: e.target.checked })}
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
    </>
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
      <CasillasPermisos
        marcados={marcados}
        deshabilitado={cambiar.isPending}
        onCambio={(nuevos) => {
          setAviso(null);
          setMarcados(nuevos);
        }}
      />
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
        <DialogoConfirmar
          titulo="Quitar permisos"
          descripcion={`¿Quitar a ${persona.nombre} todos los permisos en ${aplicacion.nombre}? No podrá abrirla.`}
          etiquetaSi="Sí, quitar"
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

type CampoTexto = "nombre" | "matricula" | "usuarioRed" | "telefono" | "movil";

export function CampoDeTexto({
  id,
  etiqueta,
  obligatorio,
  maximo,
  valor,
  error,
  soloLectura,
  ayuda,
  onCambio,
}: {
  id: string;
  etiqueta: string;
  obligatorio?: boolean;
  maximo: number;
  valor: string;
  error: string | undefined;
  soloLectura?: boolean;
  ayuda?: string;
  onCambio: (valor: string) => void;
}) {
  return (
    <div className="fld">
      <label htmlFor={id}>
        {etiqueta}
        {obligatorio && (
          <>
            {" "}
            <span className="req-m" aria-hidden="true">
              *
            </span>
            <span className="sr">(obligatorio)</span>
          </>
        )}
      </label>
      <input
        id={id}
        type="text"
        maxLength={maximo}
        autoComplete="off"
        value={valor}
        readOnly={soloLectura}
        aria-invalid={error !== undefined}
        aria-describedby={
          [ayuda && `${id}-ayuda`, error && `${id}-error`].filter(Boolean).join(" ") || undefined
        }
        onChange={(e) => onCambio(e.target.value)}
      />
      {ayuda && (
        <p className="hint" id={`${id}-ayuda`}>
          {ayuda}
        </p>
      )}
      {error && (
        <p className="err" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const CAMPOS_DE_TEXTO: {
  campo: CampoTexto;
  etiqueta: string;
  obligatorio?: boolean;
  maximo: number;
}[] = [
  { campo: "nombre", etiqueta: "Nombre", obligatorio: true, maximo: NOMBRE_MAX },
  { campo: "matricula", etiqueta: "Matrícula", obligatorio: true, maximo: TEXTO_MAX },
  { campo: "usuarioRed", etiqueta: "Usuario de red", obligatorio: true, maximo: USUARIO_RED_MAX },
  { campo: "telefono", etiqueta: "Teléfono", maximo: TEXTO_MAX },
  { campo: "movil", etiqueta: "Móvil", maximo: TEXTO_MAX },
];

export function SiNo({
  nombre,
  etiqueta,
  valor,
  deshabilitado,
  ayuda,
  error,
  onCambio,
}: {
  nombre: string;
  etiqueta: string;
  /** `null`: sin valor, ninguna de las dos marcada. */
  valor: boolean | null;
  deshabilitado: boolean;
  ayuda?: string;
  error?: string;
  onCambio: (valor: boolean) => void;
}) {
  const ayudaId = `${nombre}-ayuda`;
  const errorId = `${nombre}-error`;
  return (
    <fieldset
      className="dur"
      aria-describedby={[ayuda && ayudaId, error && errorId].filter(Boolean).join(" ") || undefined}
    >
      <legend>{etiqueta}</legend>
      <div className="seg">
        {[true, false].map((v) => (
          <label key={String(v)}>
            <input
              type="radio"
              id={v ? nombre : undefined}
              name={nombre}
              checked={valor === v}
              disabled={deshabilitado}
              onChange={() => onCambio(v)}
            />
            {v ? "Sí" : "No"}
          </label>
        ))}
      </div>
      {ayuda && (
        <p className="hint" id={ayudaId}>
          {ayuda}
        </p>
      )}
      {error && (
        <p className="err" id={errorId} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** El campo «Responsable»: las personas registradas con usuario de red. Un valor guardado que no es de nadie se sigue ofreciendo. */
function SelectorResponsable({
  id,
  valor,
  responsables,
  error,
  onCambio,
}: {
  id: string;
  valor: string;
  responsables: { usuarioRed: string; nombre: string }[];
  error: string | undefined;
  onCambio: (valor: string) => void;
}) {
  const elegida = responsables.find(
    (r) => r.usuarioRed.toLowerCase() === valor.trim().toLowerCase(),
  );
  return (
    <div className="fld">
      <label htmlFor={id}>Responsable</label>
      <select
        id={id}
        value={elegida?.usuarioRed ?? valor}
        aria-invalid={error !== undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onCambio(e.target.value)}
      >
        <option value="">Sin responsable</option>
        {!elegida && valor.trim() !== "" && <option value={valor}>{valor} (valor guardado)</option>}
        {responsables.map((r) => (
          <option key={r.usuarioRed} value={r.usuarioRed}>
            {r.nombre} ({r.usuarioRed})
          </option>
        ))}
      </select>
      {error && (
        <p className="err" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function FormularioDatos({
  persona,
  edicion,
  esPropia,
  onCerrar,
  onGuardada,
}: {
  persona: { id: number; nombre: string };
  edicion: EdicionPersona;
  esPropia: boolean;
  onCerrar: () => void;
  onGuardada: (nombre: string | null) => void;
}) {
  const queryClient = useQueryClient();
  const id = useId();
  const anterior = edicion.datos;
  const [valores, setValores] = useState<Formulario>(() => formularioDe(anterior));
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  // Si los datos guardados cambian (por otra persona), el formulario muestra los nuevos.
  useEffect(() => setValores(formularioDe(anterior)), [anterior]);
  useEffect(() => document.getElementById(`${id}-nombre`)?.focus(), [id]);

  const { fechaBaja, fechaBloqueo } = edicion;
  const conBaja = !anterior.activado && fechaBaja !== null;
  // Reactivar a quien tiene fecha de baja: la confirmación la enseña y el servidor comprueba que sigue siendo esa.
  const bajaVista = conBaja && valores.activado ? { fechaBaja, fechaBloqueo } : undefined;

  const guardar = useMutation({
    mutationFn: () => guardarDatos(persona.id, anterior, datosDe(valores), bajaVista),
    onSuccess: async (datos) => {
      await Promise.all(
        [["personas"], ["ficha", persona.id], ["me"], ["perfil"]].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      onGuardada(datos.nombre);
    },
    onError: (error) => {
      setConfirmando(false);
      if (error instanceof ConflictoDatos) {
        setErrores({});
        setAviso(error.message);
        queryClient.setQueryData<EdicionPersona>(["edicion", persona.id], {
          ...edicion,
          datos: error.actual,
        });
        // La respuesta no trae las fechas de baja y de bloqueo, que también pueden haber cambiado.
        queryClient.invalidateQueries({ queryKey: ["edicion", persona.id] });
      } else if (error instanceof CamposRechazados) {
        setAviso(null);
        setErrores(error.campos);
        const primero = CAMPOS_DE_TEXTO.find((c) => error.campos[c.campo]);
        if (primero) document.getElementById(`${id}-${primero.campo}`)?.focus();
        else document.getElementById(`${id}-responsable`)?.focus();
      }
    },
  });

  function cambiar<K extends keyof Formulario>(campo: K, valor: Formulario[K]) {
    setAviso(null);
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
    setValores((v) => ({ ...v, [campo]: valor }));
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    const invalidos: Record<string, string> = validarDatos(datosDe(valores), anterior);
    setErrores(invalidos);
    const primero = CAMPOS_DE_TEXTO.find((c) => invalidos[c.campo]);
    if (primero) {
      document.getElementById(`${id}-${primero.campo}`)?.focus();
      return;
    }
    if (confirmaciones(persona.nombre, anterior, valores).length > 0) setConfirmando(true);
    else guardar.mutate();
  }

  const cambios = hayCambios(anterior, valores);
  const frases = confirmaciones(persona.nombre, anterior, valores);
  const bloqueada = !anterior.activado && edicion.fechaBaja === null;

  return (
    <form onSubmit={enviar} noValidate>
      <div className="db">
        {bloqueada && edicion.fechaBloqueo && (
          <div className="note amb" role="alert" style={{ marginBottom: 14 }}>
            <Icon nombre="alert" />
            <div>
              <b>Bloqueada desde el {fechaLegible(edicion.fechaBloqueo)}.</b> Esta persona no puede
              entrar en la Lanzadera.
            </div>
          </div>
        )}
        <div className="fld">
          <label htmlFor={`${id}-correo`}>Correo electrónico</label>
          <input
            id={`${id}-correo`}
            type="text"
            readOnly
            value={edicion.correo}
            aria-describedby={`${id}-correo-ayuda`}
          />
          <p className="hint" id={`${id}-correo-ayuda`}>
            El correo no se puede modificar desde aquí. Para cambiarlo, registre la cuenta nueva y
            desactive la anterior; los permisos hay que darlos de nuevo.
          </p>
        </div>
        {CAMPOS_DE_TEXTO.map(({ campo, etiqueta, obligatorio, maximo }) => (
          <CampoDeTexto
            key={campo}
            id={`${id}-${campo}`}
            etiqueta={etiqueta}
            obligatorio={obligatorio}
            maximo={maximo}
            valor={valores[campo]}
            error={errores[campo]}
            soloLectura={campo === "usuarioRed" && anterior.usuarioRed !== null}
            ayuda={
              campo === "usuarioRed" && anterior.usuarioRed !== null
                ? "Ya está asignado: no se puede cambiar ni vaciar."
                : undefined
            }
            onCambio={(v) => cambiar(campo, v)}
          />
        ))}
        <SelectorResponsable
          id={`${id}-responsable`}
          valor={valores.responsable}
          responsables={edicion.responsables}
          error={errores.responsable}
          onCambio={(v) => cambiar("responsable", v)}
        />
        <SiNo
          nombre={`${id}-administrador`}
          etiqueta="Administrador global"
          valor={valores.administrador}
          deshabilitado={esPropia}
          ayuda={
            esPropia ? "No puede cambiar su propia condición de administrador global." : undefined
          }
          onCambio={(v) => cambiar("administrador", v)}
        />
        <SiNo
          nombre={`${id}-activado`}
          etiqueta="Activado"
          valor={valores.activado}
          deshabilitado={esPropia}
          ayuda={
            esPropia
              ? "No puede cambiar su propia activación."
              : conBaja
                ? `Tiene fecha de baja (${fechaLegible(fechaBaja)}): para reactivarla, marque «Sí» y guarde.`
                : !anterior.activado && edicion.fechaBloqueo
                  ? "Bloqueada: marque «Sí» y guarde para desbloquearla."
                  : undefined
          }
          onCambio={(v) => cambiar("activado", v)}
        />
        <div style={{ marginTop: 14 }}>
          <label className="chk2">
            <input
              type="checkbox"
              checked={valores.nuncaCaduca}
              aria-describedby={`${id}-nunca-caduca-ayuda`}
              onChange={(e) => cambiar("nuncaCaduca", e.target.checked)}
            />
            {NUNCA_CADUCA}
          </label>
          <p className="hint" id={`${id}-nunca-caduca-ayuda`}>
            Vale para las dos Lanzaderas, la web y la de Access: si está marcada, la contraseña no
            caduca en ninguna.
          </p>
        </div>
        {aviso && (
          <p className="err" role="alert">
            {aviso}
          </p>
        )}
        {guardar.isError &&
          !(
            guardar.error instanceof ConflictoDatos || guardar.error instanceof CamposRechazados
          ) && (
            <p className="err" role="alert">
              {mensajeDe(
                guardar.error,
                "No se han podido guardar los cambios. Inténtelo de nuevo.",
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
          disabled={!cambios || guardar.isPending}
          aria-busy={guardar.isPending}
        >
          Guardar
        </button>
      </div>
      {confirmando && (
        <DialogoConfirmar
          titulo="Confirmar el cambio"
          descripcion={frases.join(" ")}
          etiquetaSi="Sí, guardar"
          enviando={guardar.isPending}
          onConfirmar={() => {
            setConfirmando(false);
            guardar.mutate();
          }}
          onCerrar={() => setConfirmando(false)}
        >
          {bajaVista && <ReactivarConBaja baja={bajaVista} />}
        </DialogoConfirmar>
      )}
    </form>
  );
}

function DialogoModificar({
  persona,
  esPropia,
  onCerrar,
  onGuardada,
}: {
  persona: { id: number; nombre: string };
  esPropia: boolean;
  onCerrar: () => void;
  onGuardada: (nombre: string | null) => void;
}) {
  const edicion = useQuery({
    queryKey: ["edicion", persona.id],
    queryFn: () => fetchEdicion(persona.id),
    // Lo que se muestra es lo que se compara al guardar: no se refresca por debajo de quien edita.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  return (
    <Dialogo
      icono="file"
      titulo={`Modificar a ${persona.nombre}`}
      descripcion="Los cambios se guardan juntos y quedan registrados con su usuario."
      onCerrar={onCerrar}
    >
      {edicion.data ? (
        <FormularioDatos
          persona={persona}
          edicion={edicion.data}
          esPropia={esPropia}
          onCerrar={onCerrar}
          onGuardada={onGuardada}
        />
      ) : (
        <>
          <div className="db">
            {edicion.isPending && <p className="hint">Cargando…</p>}
            {edicion.isError && (
              <p className="err" role="alert">
                {mensajeDe(edicion.error, "No se han podido cargar los datos.")}
              </p>
            )}
          </div>
          <div className="dfoot">
            <button className="btn" type="button" onClick={onCerrar}>
              Cerrar
            </button>
          </div>
        </>
      )}
    </Dialogo>
  );
}

/** La ficha de una persona, de solo lectura: lo que el legacy guarda de ella. */
function DialogoFicha({
  persona,
  esPropia,
  onCerrar,
  onRenombrada,
}: {
  persona: { id: number; nombre: string };
  esPropia: boolean;
  onCerrar: () => void;
  /** La persona se ha guardado con otro nombre. */
  onRenombrada: (nombre: string) => void;
}) {
  const ficha = useQuery({
    queryKey: ["ficha", persona.id],
    queryFn: () => fetchFicha(persona.id),
    gcTime: 0,
  });
  const [modificando, setModificando] = useState(false);
  const [cambiando, setCambiando] = useState(false);
  const [guardada, setGuardada] = useState(false);
  return (
    <Dialogo
      icono="file"
      titulo={`Ficha de ${persona.nombre}`}
      descripcion="Los datos se muestran bloqueados; para cambiarlos, pulse «Modificar»."
      onCerrar={onCerrar}
    >
      <div className="db">
        <p className="hint" role="status">
          {guardada ? "Datos guardados." : ""}
        </p>
        {ficha.isPending && <p className="hint">Cargando…</p>}
        {ficha.isError && (
          <p className="err" role="alert">
            {mensajeDe(ficha.error, "No se ha podido cargar la ficha.")}
          </p>
        )}
        {ficha.data && <DatosFicha ficha={ficha.data} propia={esPropia} />}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          Cerrar
        </button>
        {esPropia && (
          <button className="btn" type="button" onClick={() => setCambiando(true)}>
            Cambiar contraseña
          </button>
        )}
        {ficha.data && (
          <button className="btn pri" type="button" onClick={() => setModificando(true)}>
            Modificar
          </button>
        )}
      </div>
      {cambiando && <CambiarContrasena onCerrar={() => setCambiando(false)} />}
      {modificando && (
        <DialogoModificar
          persona={persona}
          esPropia={esPropia}
          onCerrar={() => setModificando(false)}
          onGuardada={(nombre) => {
            setModificando(false);
            setGuardada(true);
            if (nombre && nombre !== persona.nombre) onRenombrada(nombre);
          }}
        />
      )}
    </Dialogo>
  );
}

function ListaPersonas({ yo }: { yo: number }) {
  const personas = useQuery({ queryKey: ["personas"], queryFn: fetchPersonas });
  // Bajo «personas» para que se vuelva a pedir con ella: al registrar a una de estas personas, pasa a tener cuenta.
  const sinCuenta = useQuery({
    queryKey: ["personas", "sin-cuenta"],
    queryFn: fetchPersonasSinCuenta,
  });
  const idBusqueda = useId();
  const campoBusqueda = useRef<HTMLInputElement>(null);
  const [busqueda, setBusqueda] = useState("");
  const [conFicha, setConFicha] = useState<{ id: number; nombre: string } | null>(null);
  const visibles = personas.data ? filtrarPorNombre(personas.data, busqueda) : [];
  const visiblesSinCuenta = filtrarPorNombre(sinCuenta.data ?? [], busqueda);
  const total = visibles.length + visiblesSinCuenta.length;
  const [elegida, setElegida] = useState<Persona | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [conEnlace, setConEnlace] = useState<{
    id: number;
    nombre: string;
    esAdmin?: boolean;
  } | null>(null);
  const [conPermisos, setConPermisos] = useState<{ id: number; nombre: string } | null>(null);

  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Administración · Personas</p>
          <h1>Personas</h1>
          <p>
            Desde aquí puede buscar personas, ver y modificar su ficha, darles permisos y registrar
            a otras nuevas. También puede empezar una sesión de «Ver como» para ver la Lanzadera tal
            como la ve otra persona:{" "}
            <span id="ver-como-aviso">es de solo lectura y queda registrada con su usuario.</span>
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
      {sinCuenta.isError && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>No se ha podido cargar a las personas sin cuenta en la web.</span>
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
              {anuncioDeResultados(total, busqueda)}
            </p>
          </search>
          {total > 0 && (
            <div className="tblw">
              <table className="tbl">
                <caption className="sr">Personas de la Lanzadera</caption>
                <thead>
                  <tr>
                    <th scope="col">Persona</th>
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
                      <td data-l="Rol">
                        {p.esAdmin ? (
                          <span className="badge b-vio">Administrador global</span>
                        ) : (
                          <span className="badge b-gry">Persona usuaria</span>
                        )}
                        {!p.activa && <span className="badge b-amb">Desactivada</span>}
                        {p.cargo && (
                          <small className="s2">
                            <span className="sr">Cargo: </span>
                            {p.cargo}
                          </small>
                        )}
                      </td>
                      <td className="r" data-l="Acciones">
                        <div className="acciones">
                          <div className="vwrap">
                            <button className="btn sm" type="button" onClick={() => setConFicha(p)}>
                              <Icon nombre="file" />
                              Ficha<span className="sr"> de {p.nombre}</span>
                            </button>
                          </div>
                          {(!p.activa || p.esAdmin) && <BotonPermisosLectura persona={p} />}
                          {p.activa && !p.esAdmin && (
                            <div className="vwrap">
                              <button
                                className="btn sm"
                                type="button"
                                onClick={() => setConPermisos(p)}
                              >
                                <Icon nombre="users" />
                                Permisos<span className="sr"> de {p.nombre}</span>
                              </button>
                            </div>
                          )}
                          {p.activa && !p.esAdmin && (
                            <div className="vwrap">
                              <button
                                className="btn sm"
                                type="button"
                                onClick={() => setConEnlace(p)}
                              >
                                <Icon nombre="lock" />
                                Enlace de acceso<span className="sr"> de {p.nombre}</span>
                              </button>
                            </div>
                          )}
                          {p.esAdmin ? (
                            <div className="vwrap">
                              <button
                                className="btn sm ver"
                                type="button"
                                aria-disabled="true"
                                aria-describedby={`no-${p.id}`}
                              >
                                <Icon nombre="lock" />
                                Ver como<span className="sr"> {p.nombre}</span>
                              </button>
                              <p className="nobar" id={`no-${p.id}`}>
                                No disponible: es administrador global
                              </p>
                            </div>
                          ) : (
                            <div className="vwrap">
                              <button
                                className="btn sm ver"
                                type="button"
                                aria-describedby="ver-como-aviso"
                                onClick={() => setElegida(p)}
                              >
                                <Icon nombre="eye" />
                                Ver como<span className="sr"> {p.nombre}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  <FilasSinCuenta personas={visiblesSinCuenta} />
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {conFicha && (
        <DialogoFicha
          persona={conFicha}
          esPropia={conFicha.id === yo}
          onCerrar={() => setConFicha(null)}
          onRenombrada={(nombre) => setConFicha((c) => c && { ...c, nombre })}
        />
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
