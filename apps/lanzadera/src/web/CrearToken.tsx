import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { type AplicacionAmbito, parteDisponible } from "../shared/ambitos";
import type { Me } from "../shared/auth";
import {
  DIAS_CADUCIDAD,
  MENSAJE_AMBITOS,
  MENSAJE_SIN_CONTRASENA,
  nombreTokenSchema,
  type TokenCreado,
} from "../shared/tokens";
import {
  ambitosElegidos,
  avisoRojo,
  leerTodo,
  nivelesDeAplicacion,
  ponerAplicacion,
  ponerParte,
  resumenDe,
  type Seleccion,
  seleccionVacia,
  type Valor,
  valorDeAplicacion,
  valoresDe,
} from "./ambitos-token";
import { ApiError, crearToken, fetchCatalogoTokens } from "./api";
import { Dialogo } from "./Dialogo";
import { Icon } from "./Icon";

const OPCIONES_DIAS: Record<(typeof DIAS_CADUCIDAD)[number], string> = {
  30: "En 30 días",
  90: "En 90 días",
  365: "En un año",
};
const FECHA = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "Europe/Madrid" });

const NUNCA_PODRA = "Crear otros tokens, cambiar contraseñas ni actuar como otra persona.";

type Campo = "nombre" | "dias" | "ambitos" | "contrasena";
type Errores = Partial<Record<Campo, string>>;

/** Una aplicación: su nivel de un vistazo y, plegado, parte por parte. */
function FilaAplicacion({
  aplicacion,
  seleccion,
  onCambio,
}: {
  aplicacion: AplicacionAmbito;
  seleccion: Seleccion;
  onCambio: (siguiente: Seleccion) => void;
}) {
  const nivel = valorDeAplicacion(aplicacion, seleccion);
  const { disponible } = aplicacion;
  return (
    <div className={disponible ? "tk-app" : "tk-app tk-apagada"}>
      <div>
        <b>
          {aplicacion.nombre}
          {!disponible && <span className="badge b-gry">Todavía no</span>}
          {disponible && nivel === null && <span className="badge b-gry">Personalizado</span>}
        </b>
        <p className="hint">{nivel === 2 ? aplicacion.cambiar : aplicacion.leer}</p>
      </div>
      <fieldset className="seg" disabled={!disponible}>
        <legend className="sr">Nivel de {aplicacion.nombre}</legend>
        {nivelesDeAplicacion(aplicacion).map(({ valor, etiqueta }) => (
          <label key={valor}>
            <input
              type="radio"
              name={`n-${aplicacion.clave}`}
              checked={nivel === valor}
              onChange={() => onCambio(ponerAplicacion(aplicacion, seleccion, valor))}
            />
            {etiqueta}
          </label>
        ))}
      </fieldset>
      {disponible && (
        <details className="perm-app tk-partes">
          <summary>Elegir por partes ({aplicacion.partes.length})</summary>
          {aplicacion.partes.map((parte) => (
            <div
              className={parteDisponible(aplicacion, parte) ? "tk-parte" : "tk-parte tk-apagada"}
              key={parte.clave}
            >
              <span>
                {parte.nombre}
                {!parteDisponible(aplicacion, parte) && (
                  <span className="badge b-gry">Todavía no</span>
                )}
              </span>
              <fieldset className="seg" disabled={!parteDisponible(aplicacion, parte)}>
                <legend className="sr">
                  {aplicacion.nombre}: {parte.nombre}
                </legend>
                {valoresDe(parte).map((valor) => (
                  <label key={valor}>
                    <input
                      type="radio"
                      name={`s-${aplicacion.clave}-${parte.clave}`}
                      checked={(seleccion[aplicacion.clave]?.[parte.clave] ?? 0) === valor}
                      onChange={() => onCambio(ponerParte(aplicacion, seleccion, parte, valor))}
                    />
                    {etiquetaDeValor(parte.niveles.length, valor)}
                  </label>
                ))}
              </fieldset>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

/** Una parte con un solo nivel solo se enciende o se apaga. */
function etiquetaDeValor(niveles: number, valor: Valor): string {
  if (valor === 0) return "Sin acceso";
  if (niveles === 1) return valor === 1 ? "Leer" : "Cambiar";
  return valor === 1 ? "Leer" : "Leer y cambiar";
}

export function CrearToken({
  me,
  enfocar,
  onCancelar,
  onCreado,
}: {
  me: Me;
  enfocar: boolean;
  onCancelar: () => void;
  onCreado: (token: TokenCreado) => void;
}) {
  const catalogo = useQuery({
    queryKey: ["tokens-catalogo", me.usuario.id],
    queryFn: fetchCatalogoTokens,
    gcTime: 0,
  });
  const aplicaciones: AplicacionAmbito[] = catalogo.data?.aplicaciones ?? [];
  const [nombre, setNombre] = useState("");
  const [dias, setDias] = useState<(typeof DIAS_CADUCIDAD)[number]>(365);
  const [elegido, setElegido] = useState<Seleccion | null>(null);
  const seleccion = elegido ?? seleccionVacia(aplicaciones);
  const [errores, setErrores] = useState<Errores>({});
  const [confirmando, setConfirmando] = useState(false);
  const [general, setGeneral] = useState("");
  const idNombre = useId();
  const idDias = useId();
  const campoNombre = useRef<HTMLInputElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const ambitos = useRef<HTMLDivElement>(null);

  // Al llegar a esta vista el foco va al título, pero solo si se ha llegado desde otra.
  useEffect(() => {
    if (enfocar) titulo.current?.focus();
  }, [enfocar]);

  const fin = new Date(new Date(me.ahora).getTime() + dias * 86_400_000);
  const resumen = resumenDe(aplicaciones, seleccion);
  const rojo = avisoRojo(aplicaciones, seleccion);

  function intentar() {
    const encontrados: Errores = {};
    const nombreValido = nombreTokenSchema.safeParse(nombre);
    if (!nombreValido.success) encontrados.nombre = nombreValido.error.issues[0]?.message;
    if (ambitosElegidos(aplicaciones, seleccion).length === 0)
      encontrados.ambitos = MENSAJE_AMBITOS;
    setErrores(encontrados);
    setGeneral("");
    if (encontrados.nombre) campoNombre.current?.focus();
    else if (encontrados.ambitos) ambitos.current?.focus();
    else setConfirmando(true);
  }

  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Mi cuenta · Tokens · Nuevo</p>
          <h1 ref={titulo} tabIndex={-1}>
            Crear token
          </h1>
          <p>Elija un nivel para cada aplicación o ábrala para decidir parte por parte.</p>
        </div>
      </div>
      <div className="tk-dos">
        <div>
          <section className="card panel tk-datos" aria-label="Datos del token">
            <div className="fld">
              <label htmlFor={idNombre}>Nombre</label>
              <input
                id={idNombre}
                ref={campoNombre}
                type="text"
                autoComplete="off"
                value={nombre}
                aria-invalid={Boolean(errores.nombre)}
                aria-describedby={`${idNombre}-ayuda`}
                onChange={(e) => setNombre(e.target.value)}
              />
              <p className={errores.nombre ? "err" : "hint"} id={`${idNombre}-ayuda`}>
                {errores.nombre ?? "Para reconocerlo en la lista."}
              </p>
            </div>
            <div className="fld">
              <label htmlFor={idDias}>Caduca</label>
              <select
                id={idDias}
                value={dias}
                aria-describedby={`${idDias}-fin`}
                onChange={(e) => setDias(Number(e.target.value) as typeof dias)}
              >
                {DIAS_CADUCIDAD.map((d) => (
                  <option key={d} value={d}>
                    {OPCIONES_DIAS[d]}
                  </option>
                ))}
              </select>
              <p className="hint" id={`${idDias}-fin`}>
                El {FECHA.format(fin)}.
              </p>
            </div>
          </section>

          <section className="card panel" aria-labelledby="tk-que-puede">
            <div className="tk-cab">
              <h2 id="tk-que-puede" ref={ambitos} tabIndex={-1}>
                Qué puede hacer
              </h2>
              <div className="acts">
                <button
                  className="btn mini"
                  type="button"
                  onClick={() => setElegido(leerTodo(aplicaciones))}
                >
                  Leer todo
                </button>
                <button
                  className="btn mini"
                  type="button"
                  onClick={() => setElegido(seleccionVacia(aplicaciones))}
                >
                  Quitar todo
                </button>
              </div>
            </div>
            {errores.ambitos && (
              <p className="err" role="alert">
                {errores.ambitos}
              </p>
            )}
            {catalogo.isPending && (
              <p className="hint" role="status">
                Cargando…
              </p>
            )}
            {catalogo.isError && (
              <p className="degbox" role="alert">
                <Icon nombre="alert" />
                <span>
                  {catalogo.error instanceof ApiError
                    ? catalogo.error.message
                    : "No se ha podido cargar lo que puede elegir."}
                </span>
              </p>
            )}
            {catalogo.data && aplicaciones.length === 0 && (
              <p className="hint">No tiene acceso a ninguna aplicación a la que dar permiso.</p>
            )}
            {aplicaciones.map((aplicacion) => (
              <FilaAplicacion
                key={aplicacion.clave}
                aplicacion={aplicacion}
                seleccion={seleccion}
                onCambio={setElegido}
              />
            ))}
          </section>
        </div>

        <aside className="card panel tk-lado" aria-label="Resumen">
          <h2>Este token podrá</h2>
          <div aria-live="polite">
            {resumen.length > 0 ? (
              <ul>
                {resumen.map((r) => (
                  <li key={r.clave}>
                    <b>{r.nombre}:</b> {r.texto}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Nada todavía. Elija al menos una aplicación.</p>
            )}
            {rojo && (
              <p className="note red">
                <Icon nombre="alert" />
                <span>
                  <b>Token muy potente.</b> Quien lo copie podrá cambiar personas o permisos en toda
                  la plataforma.
                </span>
              </p>
            )}
          </div>
          <h3>Nunca podrá</h3>
          <p className="hint">{NUNCA_PODRA}</p>
          <div className="acts tk-acciones">
            <button className="btn pri" type="button" onClick={intentar}>
              Crear token
            </button>
            <button className="btn" type="button" onClick={onCancelar}>
              Cancelar
            </button>
          </div>
          {general && (
            <p className="err" role="alert">
              {general}
            </p>
          )}
        </aside>
      </div>
      {confirmando && (
        <ConfirmarContrasena
          datos={{ nombre, dias, ambitos: ambitosElegidos(aplicaciones, seleccion) }}
          onCerrar={() => setConfirmando(false)}
          onCreado={onCreado}
          onRechazado={(campo, mensaje) => {
            setConfirmando(false);
            if (campo === "nombre" || campo === "ambitos") {
              setErrores({ [campo]: mensaje });
              (campo === "nombre" ? campoNombre : ambitos).current?.focus();
            } else setGeneral(mensaje);
          }}
        />
      )}
    </>
  );
}

/** Pide la contraseña, con los mismos límites y bloqueo que al cambiarla, y crea el token. */
function ConfirmarContrasena({
  datos,
  onCerrar,
  onCreado,
  onRechazado,
}: {
  datos: { nombre: string; dias: (typeof DIAS_CADUCIDAD)[number]; ambitos: string[] };
  onCerrar: () => void;
  onCreado: (token: TokenCreado) => void;
  onRechazado: (campo: Campo | undefined, mensaje: string) => void;
}) {
  const [contrasena, setContrasena] = useState("");
  const [error, setError] = useState("");
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  // El valor del token solo vive en lo que devuelve esta petición: no se deja en la caché.
  const crear = useMutation({
    gcTime: 0,
    mutationFn: () => crearToken({ ...datos, contrasena }),
    onSuccess: onCreado,
    onError: (e) => {
      const cuerpo = e instanceof ApiError ? (e.cuerpo as { campo?: Campo } | null) : null;
      const mensaje = e instanceof ApiError ? e.message : "No se ha podido crear el token.";
      if (cuerpo?.campo === "contrasena" || !(e instanceof ApiError)) {
        setError(mensaje);
        campo.current?.focus();
      } else if (e.status === 400 || e.status === 409) onRechazado(cuerpo?.campo, mensaje);
      else setError(mensaje);
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!contrasena) {
      setError(MENSAJE_SIN_CONTRASENA);
      campo.current?.focus();
      return;
    }
    setError("");
    crear.mutate();
  }

  return (
    <Dialogo
      icono="lock"
      titulo="Confirme que es usted"
      descripcion="Escriba su contraseña de la Lanzadera web para crear el token."
      onCerrar={onCerrar}
    >
      <form onSubmit={enviar} noValidate>
        <div className="db">
          <div className="fld">
            <label htmlFor={id}>Contraseña</label>
            <input
              id={id}
              ref={campo}
              type="password"
              autoComplete="current-password"
              maxLength={200}
              value={contrasena}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(e) => setContrasena(e.target.value)}
            />
            {error && (
              <p className="err" id={`${id}-error`} role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
        <div className="dfoot">
          <button className="btn" type="button" onClick={onCerrar}>
            Cancelar
          </button>
          <button
            className="btn pri"
            type="submit"
            disabled={crear.isPending}
            aria-busy={crear.isPending}
          >
            Crear token
          </button>
        </div>
      </form>
    </Dialogo>
  );
}
