import { useQuery } from "@tanstack/react-query";
import {
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Location, useBlocker, useHref } from "react-router";
import type {
  CuerpoEdicionRegistro,
  CuerpoEscrituraRegistro,
  RegistroEditable,
} from "../../shared/escritura";
import {
  longitudAlGuardar,
  SIN_CAMBIOS,
  validarCuerpoParaTipo,
  validarEdicion,
} from "../../shared/escritura";
import type { FichaRegistro } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import {
  type CampoExtra,
  type DefinicionTipo,
  MAX_LONGITUD_TEXTO_DEFECTO,
  maxLongitudCampo,
  maxLongitudNotas,
  obtenerTipo,
  ofreceValoresUsados,
  TIPOS_CERTIFICADOS,
} from "../../shared/tipos";
import { ErrorApi, fetchOpcionesTipo } from "../api";
import { type ClaveJuridica, JURIDICAS } from "../buscador/formato";
import { DocumentosAyuda } from "../DocumentosAyuda";
import { type AdjuntosElegidos, ListaAdjuntosElegidos } from "./AdjuntosElegidos";
import { PreguntaSalir } from "./PreguntaSalir";

export type ModoFormularioRegistro = "crear" | "copiar" | "editar";

type PropsComunes = {
  /** Type that comes chosen for `crear`, if any; ignored in `copiar`/`editar` where `fichaInicial.idTipo` is used. */
  idTipoInicial?: number;
  /** Source record when editing or copying verbatim. */
  fichaInicial?: FichaRegistro;
  /** Authenticated user (enables explicit confirmation checkbox in `actuar` mode). */
  me: Me;
  guardando: boolean;
  errorServidor?: unknown;
  /** Leaves the form, once there is nothing to lose. */
  onCancelar: () => void;
  /** To ask to leave from outside the form, as its Cancelar button does. */
  salirRef?: RefObject<(() => void) | null>;
  variante?: "en-sitio" | "modal";
};

export type PropsFormularioRegistro = PropsComunes &
  (
    | {
        modo: "editar";
        /** Only what the person has changed. */
        onEditar: (
          cambios: CuerpoEdicionRegistro,
          confirmarActuar: boolean,
          destino?: Location,
        ) => void;
      }
    | {
        modo: "crear" | "copiar";
        /** Files to attach once the record is created. */
        adjuntos: AdjuntosElegidos;
        onGuardar: (
          idTipo: number,
          cuerpo: CuerpoEscrituraRegistro,
          confirmarActuar: boolean,
          destino?: Location,
        ) => void;
      }
  );

function aFechaInput(valor: string | null | undefined): string {
  if (!valor) return "";
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(valor);
  return match?.[1] ?? "";
}

function inicializarCamposEspecificos(ficha?: FichaRegistro): Record<string, string> {
  if (!ficha) return {};
  const resultado: Record<string, string> = {};
  for (const campo of ficha.camposEspecificos) {
    if (campo.valor === null || campo.valor === "") continue;
    resultado[campo.columna] = campo.tipo === "fecha" ? aFechaInput(campo.valor) : campo.valor;
  }
  return resultado;
}

function combinarOpcionesLista(
  campo: CampoExtra,
  distintos: readonly string[] | undefined,
): string[] {
  const conjunto = new Set<string>();
  for (const opt of campo.opcionesEstaticas ?? []) {
    if (opt.trim() !== "") conjunto.add(opt);
  }
  for (const opt of distintos ?? []) {
    if (opt.trim() !== "") conjunto.add(opt);
  }
  return [...conjunto].sort((a, b) => a.localeCompare(b, "es"));
}

const SIN_TIPO = "Seleccione un tipo de registro.";

const JURIDICAS_VACIAS = { tde: false, tme: false, tsol: false, tis: false };

/** Whether what is typed differs from the record of origin, or from an empty one. */
function difiere(
  tipo: DefinicionTipo,
  origen: FichaRegistro | undefined,
  cuerpo: CuerpoEscrituraRegistro,
): boolean {
  const vacio: RegistroEditable = {
    asunto: "",
    fecha: null,
    juridicas: JURIDICAS_VACIAS,
    notas: null,
    camposEspecificos: tipo.campos.map(({ columna }) => ({ columna, valor: null })),
  };
  const resultado = validarEdicion(tipo, origen ?? vacio, cuerpo as CuerpoEdicionRegistro);
  return resultado.ok || resultado.error !== SIN_CAMBIOS;
}

/**
 * Shared typed form for creating, copying, and inline editing records across all 21 certified
 * Seguridad types.
 */
export function FormularioRegistro(props: PropsFormularioRegistro) {
  const {
    modo,
    idTipoInicial,
    me,
    guardando,
    errorServidor,
    onCancelar,
    salirRef,
    variante = "en-sitio",
  } = props;
  // As it was on opening: if it is read again meanwhile, what others change is not taken for a change made here.
  const [fichaInicial] = useState(props.fichaInicial);
  const prefijoId = useId();
  const primerTipo = TIPOS_CERTIFICADOS[0] as DefinicionTipo;
  const [idTipoAlAbrir] = useState(fichaInicial?.idTipo ?? idTipoInicial);
  const [idTipo, setIdTipo] = useState(idTipoAlAbrir);
  const [asunto, setAsunto] = useState<string>(() => fichaInicial?.asunto ?? "");
  const [fecha, setFecha] = useState<string>(() => aFechaInput(fichaInicial?.fecha));
  const [juridicas, setJuridicas] = useState(() =>
    fichaInicial ? { ...fichaInicial.juridicas } : JURIDICAS_VACIAS,
  );
  const [notas, setNotas] = useState<string>(() => fichaInicial?.notas ?? "");
  const [camposEspecificos, setCamposEspecificos] = useState<Record<string, string>>(() =>
    inicializarCamposEspecificos(fichaInicial),
  );
  const [erroresLocales, setErroresLocales] = useState<Record<string, string>>({});
  const [resumenLocal, setResumenLocal] = useState<string | null>(null);
  const [camposEditadosTrasError, setCamposEditadosTrasError] = useState<Set<string>>(
    () => new Set(),
  );
  const [confirmarActuar, setConfirmarActuar] = useState(false);

  const elegido = idTipo === undefined ? undefined : obtenerTipo(idTipo);
  // Until a type is chosen, the common fields work as in any other; nothing specific to it is shown.
  const tipo: DefinicionTipo = elegido ?? primerTipo;
  const tieneListas = useMemo(() => elegido?.campos.some(ofreceValoresUsados) ?? false, [elegido]);
  const modoActuar = me.suplantacion?.modo === "actuar";

  const opcionesQuery = useQuery({
    queryKey: ["tipos-opciones", tipo.id],
    queryFn: ({ signal }) => fetchOpcionesTipo(tipo.id, signal),
    enabled: tieneListas,
    staleTime: 60_000,
  });

  const errorApi = errorServidor instanceof ErrorApi ? errorServidor : null;

  const erroresVisibles = useMemo(() => {
    const combinados: Record<string, string> = {};
    if (errorApi?.erroresCampo) {
      for (const [clave, mensaje] of Object.entries(errorApi.erroresCampo)) {
        if (!camposEditadosTrasError.has(clave)) combinados[clave] = mensaje;
      }
    }
    for (const [clave, mensaje] of Object.entries(erroresLocales)) {
      combinados[clave] = mensaje;
    }
    return combinados;
  }, [errorApi, erroresLocales, camposEditadosTrasError]);

  const mensajeErrorServidor = errorApi
    ? (errorApi.texto ?? "No se ha podido guardar el registro. Inténtelo de nuevo.")
    : errorServidor
      ? "No se ha podido conectar con el servidor. Inténtelo de nuevo."
      : null;

  const alertaSuperior = resumenLocal ?? mensajeErrorServidor;
  const limiteNotas = maxLongitudNotas(tipo);
  const mostrarContadorNotas = tipo.notasMax !== undefined;
  const longitudNotas = longitudAlGuardar(notas);
  const notasExcedidas = longitudNotas > limiteNotas;

  const limpiarErrorCampo = (clave: string) => {
    setErroresLocales((prev) => {
      if (!(clave in prev)) return prev;
      const copia = { ...prev };
      delete copia[clave];
      return copia;
    });
    setCamposEditadosTrasError((prev) => {
      if (prev.has(clave)) return prev;
      const siguiente = new Set(prev);
      siguiente.add(clave);
      return siguiente;
    });
  };

  const cambiarTipo = (nuevoId: number) => {
    if (!obtenerTipo(nuevoId)) return;
    setIdTipo(nuevoId);
    setCamposEspecificos({});
    setErroresLocales((prev) => {
      const copia: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!k.startsWith("camposEspecificos.") && k !== "notas" && k !== "tipo") copia[k] = v;
      }
      return copia;
    });
    setResumenLocal(null);
  };

  const alternarJuridica = (clave: ClaveJuridica) => {
    setJuridicas((prev) => ({ ...prev, [clave]: !prev[clave] }));
    limpiarErrorCampo("juridicas");
  };

  const cuerpo: CuerpoEscrituraRegistro = {
    asunto,
    fecha,
    juridicas,
    notas,
    camposEspecificos,
  };
  const hayCambios =
    idTipo !== idTipoAlAbrir ||
    difiere(tipo, fichaInicial, cuerpo) ||
    (props.modo !== "editar" && props.adjuntos.elegidos.length > 0);

  const [preguntando, setPreguntando] = useState(false);
  const retener = hayCambios || guardando;
  const navegacion = useBlocker(
    ({ currentLocation, nextLocation }) =>
      retener && currentLocation.pathname !== nextLocation.pathname,
  );
  const retenida = navegacion.state === "blocked";
  // While saving, nobody leaves: the answer says what has happened.
  useEffect(() => {
    if (retenida && guardando) navegacion.reset?.();
  }, [retenida, guardando, navegacion]);
  useEffect(() => {
    if (!retener) return;
    // On closing or reloading the tab the browser asks, with its own text.
    const preguntar = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener("beforeunload", preguntar);
    return () => window.removeEventListener("beforeunload", preguntar);
  }, [retener]);

  const seguirEditando = () => {
    setPreguntando(false);
    navegacion.reset?.();
  };
  const salir = () => {
    if (guardando) return;
    // Escape reaches the form, not the question, when the focus is on neither.
    if (preguntando || retenida) seguirEditando();
    else if (hayCambios) setPreguntando(true);
    else onCancelar();
  };
  useImperativeHandle(salirRef, () => salir);

  // `guardando` arrives on the next paint: until then, a second click would save again.
  const enviado = useRef(false);
  // An immediate failure may never show `guardando`: its error releases it too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: errorServidor only triggers it.
  useEffect(() => {
    if (!guardando) enviado.current = false;
  }, [guardando, errorServidor]);
  const raiz = useHref("/").replace(/\/$/, "");

  /** `destino`: where the person was going when asked; it goes on there once saved. */
  const guardar = (destino?: Location) => {
    if (guardando || enviado.current) return;
    if (modoActuar && !confirmarActuar) {
      setResumenLocal("Para guardar, marque antes la casilla de confirmación.");
      return;
    }

    if (!elegido) {
      setErroresLocales({ tipo: SIN_TIPO });
      setResumenLocal(SIN_TIPO);
      return;
    }

    const validacion =
      modo === "editar" && fichaInicial
        ? validarEdicion(tipo, fichaInicial, cuerpo as CuerpoEdicionRegistro)
        : validarCuerpoParaTipo(tipo, cuerpo);
    if (!validacion.ok) {
      setErroresLocales(validacion.erroresCampo);
      setResumenLocal(validacion.error);
      return;
    }

    setErroresLocales({});
    setResumenLocal(null);
    setCamposEditadosTrasError(new Set());
    const confirmado = modoActuar && confirmarActuar;
    enviado.current = true;
    if (props.modo !== "editar") props.onGuardar(tipo.id, cuerpo, confirmado, destino);
    else if ("cambios" in validacion) props.onEditar(validacion.cambios, confirmado, destino);
  };

  const textoBotonGuardar =
    modo === "crear"
      ? guardando
        ? "Creando…"
        : "Crear registro"
      : modo === "copiar"
        ? guardando
          ? "Creando copia…"
          : "Crear copia"
        : guardando
          ? "Guardando…"
          : "Guardar cambios";

  const idSelectTipo = `${prefijoId}-tipo`;
  const idAsunto = `${prefijoId}-asunto`;
  const idFecha = `${prefijoId}-fecha`;
  const idNotas = `${prefijoId}-notas`;
  const idErrTipo = `${prefijoId}-err-tipo`;
  const idErrAsunto = `${prefijoId}-err-asunto`;
  const idErrFecha = `${prefijoId}-err-fecha`;
  const idErrJuridicas = `${prefijoId}-err-juridicas`;
  const idErrNotas = `${prefijoId}-err-notas`;

  return (
    <form
      className="formulario-registro"
      onSubmit={(evento) => {
        evento.preventDefault();
        guardar();
      }}
      noValidate
    >
      {(preguntando || retenida) && !guardando && (
        <PreguntaSalir
          onGuardar={() => {
            seguirEditando();
            // The held address carries the base path, which `navigate` adds again.
            const { location } = navegacion;
            guardar(location && { ...location, pathname: location.pathname.slice(raiz.length) });
          }}
          onSalir={() => (retenida ? navegacion.proceed?.() : onCancelar())}
          onSeguir={seguirEditando}
        />
      )}
      {modo === "copiar" && (
        <p className="note blu" role="status">
          Se copian exactamente todos los campos de datos de este registro (sin documentos adjuntos
          ni relaciones). Al guardar se creará un nuevo registro con un identificador distinto.
        </p>
      )}

      {alertaSuperior && (
        <p className="note red" role="alert">
          {alertaSuperior}
        </p>
      )}

      <div className="formulario-seccion">
        <div className="formulario-rejilla">
          <div className="campo-form campo-completo">
            {modo === "crear" ? (
              <>
                <label htmlFor={idSelectTipo}>
                  Tipo de registro{" "}
                  <span className="campo-obligatorio" aria-hidden="true">
                    *
                  </span>
                </label>
                <select
                  id={idSelectTipo}
                  value={elegido?.id ?? ""}
                  onChange={(e) => cambiarTipo(Number(e.target.value))}
                  aria-invalid={erroresVisibles.tipo ? "true" : undefined}
                  aria-describedby={erroresVisibles.tipo ? idErrTipo : undefined}
                  disabled={guardando}
                  required
                >
                  {!elegido && <option value="">Seleccione un tipo</option>}
                  {TIPOS_CERTIFICADOS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id}. {t.nombre}
                    </option>
                  ))}
                </select>
                {elegido && <span className="campo-ayuda">{elegido.descripcion}</span>}
                {erroresVisibles.tipo && (
                  <span id={idErrTipo} className="campo-error" role="alert">
                    {erroresVisibles.tipo}
                  </span>
                )}
              </>
            ) : (
              <>
                <span className="etiqueta-grupo">Tipo de registro</span>
                <div className="tipo-solo-lectura">
                  <span className="insignia-tipo">
                    {tipo.id} · {tipo.nombre}
                  </span>
                </div>
              </>
            )}
            {modo !== "editar" && elegido && (
              <DocumentosAyuda pantalla="registro" tipo={elegido.id} />
            )}
          </div>

          <div className="campo-form campo-completo">
            <label htmlFor={idAsunto}>
              Asunto{" "}
              <span className="campo-obligatorio" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id={idAsunto}
              type="text"
              value={asunto}
              maxLength={MAX_LONGITUD_TEXTO_DEFECTO}
              onChange={(e) => {
                setAsunto(e.target.value);
                limpiarErrorCampo("asunto");
              }}
              aria-invalid={erroresVisibles.asunto ? "true" : undefined}
              aria-describedby={erroresVisibles.asunto ? idErrAsunto : undefined}
              disabled={guardando}
              required
            />
            {erroresVisibles.asunto && (
              <span id={idErrAsunto} className="campo-error" role="alert">
                {erroresVisibles.asunto}
              </span>
            )}
          </div>

          <div className="campo-form">
            <label htmlFor={idFecha}>
              {elegido?.etiquetaFecha ?? "Fecha"}{" "}
              <span className="campo-obligatorio" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id={idFecha}
              type="date"
              value={fecha}
              onChange={(e) => {
                setFecha(e.target.value);
                limpiarErrorCampo("fecha");
              }}
              aria-invalid={erroresVisibles.fecha ? "true" : undefined}
              aria-describedby={erroresVisibles.fecha ? idErrFecha : undefined}
              disabled={guardando}
              required
            />
            {erroresVisibles.fecha && (
              <span id={idErrFecha} className="campo-error" role="alert">
                {erroresVisibles.fecha}
              </span>
            )}
          </div>

          <fieldset
            className="campo-form campo-juridicas-grupo"
            aria-describedby={erroresVisibles.juridicas ? idErrJuridicas : undefined}
          >
            <legend className="etiqueta-grupo">
              Entidades jurídicas{" "}
              <span className="campo-obligatorio" aria-hidden="true">
                *
              </span>
            </legend>
            <div className="juridicas-pills-form">
              {JURIDICAS.map((j) => {
                const activa = juridicas[j.clave];
                return (
                  <label
                    key={j.clave}
                    className={activa ? "pill-check activo" : "pill-check"}
                    title={j.descripcion}
                  >
                    <input
                      type="checkbox"
                      checked={activa}
                      onChange={() => alternarJuridica(j.clave)}
                      disabled={guardando}
                    />
                    <span>{j.etiqueta}</span>
                  </label>
                );
              })}
            </div>
            {erroresVisibles.juridicas && (
              <span id={idErrJuridicas} className="campo-error" role="alert">
                {erroresVisibles.juridicas}
              </span>
            )}
          </fieldset>
        </div>
      </div>

      {elegido && tipo.campos.length > 0 && (
        <div className="formulario-seccion">
          <h3 className="formulario-subtitulo">Campos específicos · {tipo.nombre}</h3>
          <div className="formulario-rejilla">
            {tipo.campos.map((campo) => {
              const claveError = `camposEspecificos.${campo.columna}`;
              const errorCampo = erroresVisibles[claveError];
              const idCampo = `${prefijoId}-campo-${campo.columna}`;
              const idErrCampo = `${prefijoId}-err-${campo.columna}`;
              const valor = camposEspecificos[campo.columna] ?? "";
              const limite = maxLongitudCampo(campo);

              if (campo.tipo === "fecha") {
                return (
                  <div key={campo.columna} className="campo-form">
                    <label htmlFor={idCampo}>{campo.etiqueta}</label>
                    <input
                      id={idCampo}
                      type="date"
                      value={valor}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCamposEspecificos((prev) => ({ ...prev, [campo.columna]: v }));
                        limpiarErrorCampo(claveError);
                      }}
                      aria-invalid={errorCampo ? "true" : undefined}
                      aria-describedby={errorCampo ? idErrCampo : undefined}
                      disabled={guardando}
                    />
                    {errorCampo && (
                      <span id={idErrCampo} className="campo-error" role="alert">
                        {errorCampo}
                      </span>
                    )}
                  </div>
                );
              }

              if (ofreceValoresUsados(campo)) {
                const idLista = `${prefijoId}-lista-${campo.columna}`;
                const opciones = combinarOpcionesLista(
                  campo,
                  opcionesQuery.data?.opciones[campo.columna],
                );
                return (
                  <div key={campo.columna} className="campo-form">
                    <label htmlFor={idCampo}>{campo.etiqueta}</label>
                    <input
                      id={idCampo}
                      type="text"
                      list={idLista}
                      value={valor}
                      maxLength={limite}
                      placeholder="Seleccione o escriba un valor…"
                      onChange={(e) => {
                        const v = e.target.value;
                        setCamposEspecificos((prev) => ({ ...prev, [campo.columna]: v }));
                        limpiarErrorCampo(claveError);
                      }}
                      aria-invalid={errorCampo ? "true" : undefined}
                      aria-describedby={errorCampo ? idErrCampo : undefined}
                      disabled={guardando}
                    />
                    <datalist id={idLista}>
                      {opciones.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                    {errorCampo && (
                      <span id={idErrCampo} className="campo-error" role="alert">
                        {errorCampo}
                      </span>
                    )}
                  </div>
                );
              }

              if (campo.multilinea) {
                return (
                  <div key={campo.columna} className="campo-form campo-completo">
                    <label htmlFor={idCampo}>{campo.etiqueta}</label>
                    <textarea
                      id={idCampo}
                      rows={3}
                      value={valor}
                      maxLength={limite}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCamposEspecificos((prev) => ({ ...prev, [campo.columna]: v }));
                        limpiarErrorCampo(claveError);
                      }}
                      aria-invalid={errorCampo ? "true" : undefined}
                      aria-describedby={errorCampo ? idErrCampo : undefined}
                      disabled={guardando}
                    />
                    {errorCampo && (
                      <span id={idErrCampo} className="campo-error" role="alert">
                        {errorCampo}
                      </span>
                    )}
                  </div>
                );
              }

              return (
                <div key={campo.columna} className="campo-form">
                  <label htmlFor={idCampo}>{campo.etiqueta}</label>
                  <input
                    id={idCampo}
                    type="text"
                    value={valor}
                    maxLength={limite}
                    onChange={(e) => {
                      const v = e.target.value;
                      setCamposEspecificos((prev) => ({ ...prev, [campo.columna]: v }));
                      limpiarErrorCampo(claveError);
                    }}
                    aria-invalid={errorCampo ? "true" : undefined}
                    aria-describedby={errorCampo ? idErrCampo : undefined}
                    disabled={guardando}
                  />
                  {errorCampo && (
                    <span id={idErrCampo} className="campo-error" role="alert">
                      {errorCampo}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="formulario-seccion">
        <div className="campo-form campo-completo">
          <div className="campo-etiqueta-con-contador">
            <label htmlFor={idNotas}>Notas</label>
            {mostrarContadorNotas && (
              <span
                className={notasExcedidas ? "campo-contador excedido" : "campo-contador"}
                aria-live="polite"
              >
                {longitudNotas} / {limiteNotas} caracteres
              </span>
            )}
          </div>
          <textarea
            id={idNotas}
            rows={4}
            value={notas}
            maxLength={limiteNotas}
            onChange={(e) => {
              setNotas(e.target.value);
              limpiarErrorCampo("notas");
            }}
            aria-invalid={erroresVisibles.notas ? "true" : undefined}
            aria-describedby={erroresVisibles.notas ? idErrNotas : undefined}
            disabled={guardando}
          />
          {erroresVisibles.notas && (
            <span id={idErrNotas} className="campo-error" role="alert">
              {erroresVisibles.notas}
            </span>
          )}
        </div>
      </div>

      {props.modo !== "editar" && (
        <div className="formulario-seccion">
          <h3 className="formulario-subtitulo">Documentos adjuntos</h3>
          <ListaAdjuntosElegidos adjuntos={props.adjuntos} bloqueado={guardando} />
        </div>
      )}

      <div className={variante === "en-sitio" ? "formulario-pie fijo" : "formulario-pie"}>
        {modoActuar && (
          <div className="confirmacion-actuar">
            <label className="confirmacion-actuar-label">
              <input
                type="checkbox"
                checked={confirmarActuar}
                onChange={(e) => setConfirmarActuar(e.target.checked)}
                disabled={guardando}
              />
              <span>
                Confirmo que deseo guardar estos cambios actuando en nombre de <b>{me.nombre}</b>
              </span>
            </label>
          </div>
        )}

        <div className="formulario-pie-acciones">
          <button type="button" className="btn btn-compacto" onClick={salir} disabled={guardando}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn pri btn-compacto"
            disabled={guardando || (modoActuar && !confirmarActuar)}
          >
            {textoBotonGuardar}
          </button>
        </div>
      </div>
    </form>
  );
}
