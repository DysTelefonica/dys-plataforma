import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { type ClaveEditable, NOMBRE_SINGULAR, type RespuestaEntidad } from "../shared/entidades";
import {
  type AltaAnualidad,
  ANIO_MAX,
  ANIO_MIN,
  anioNumerico,
  MENSAJES_ENTIDADES_FICHA,
  type OpcionCatalogo,
  type OpcionRac,
} from "../shared/entidades-ficha";
import type { Ficha, ResponsableCalidadSeguridad } from "../shared/ficha";
import { esTramitador } from "../shared/perfil";
import type { OpcionCombo } from "../shared/registrar";
import { AltaRapida, ETIQUETA_ALTA } from "./AltaRapida";
import { AltaTecnico } from "./AltaTecnico";
import {
  ApiError,
  anadirAnualidad,
  anadirComercial,
  anadirCpv,
  anadirLugar,
  anadirPecal,
  anadirRac,
  anadirResponsable,
  anadirResponsableCalidadSeguridad,
  confirmacionCambioPrincipal,
  editarResponsable,
  fetchEdicion,
  fetchMe,
  fetchOpcionesEntidades,
  promoverResponsablePrincipal,
  quitarAnualidad,
  quitarComercial,
  quitarCpv,
  quitarLugar,
  quitarPecal,
  quitarRac,
  quitarResponsable,
  quitarResponsableCalidadSeguridad,
  type TipoRespCalidadSeguridad,
} from "./api";
import { ComboAnadir } from "./ComboAnadir";
import { type FamiliaCombo, yaEstabaAnadida } from "./combo-anadir";
import { Dialogo } from "./Dialogo";
import { euros } from "./etiquetas";
import { FORMATO_IMPORTE, parseImporte } from "./ficha-edicion";
import { Icon } from "./Icon";
import { candidatosDisponibles } from "./resp-calidad-seguridad";
import { responsableExistente } from "./responsable-existente";

/*
 * Pestaña Entidades editable (`Form_FormExpedienteEntidades` y `Form_FormExpedientesResponsables`):
 * PECAL, CPV, Lugares de ejecución, Comerciales, RAC, Responsables y Anualidades.
 * Quien tiene el permiso Tramitador (y no está en «Ver como») puede añadir, editar responsables y
 * quitar con confirmación; técnicos y «Ver como» ven los siete bloques en solo lectura. PECAL, CPV, lugares,
 * comerciales y RAC se añaden al elegir en su combo, sin botón «Añadir» (`ComboAnadir`, L12), como el
 * `AfterUpdate` del Access (`Form_FormExpedienteEntidades.cls:1290-1315` y `:2018-2027`).
 */

const Vacio = () => <span className="nul">—</span>;
const importe = (valor: number | null) => (valor === null ? <Vacio /> : euros(valor));

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido guardar el cambio. Inténtelo de nuevo.";

type Confirmacion = {
  titulo: string;
  descripcion: string;
  ejecutar: () => Promise<void>;
  mensajeExito: string;
};

type ConfirmacionPrincipal = {
  mensaje: string;
  ejecutar: () => Promise<void>;
  mensajeExito: string;
  despues?: () => void;
};

function ConfirmarCambioPrincipal({
  confirmacion,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  confirmacion: ConfirmacionPrincipal;
  ocupado: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  return (
    <Dialogo
      titulo="Cambiar responsable principal"
      descripcion={confirmacion.mensaje}
      icono="alert"
      onCerrar={onCancelar}
    >
      <div className="dfoot">
        <button type="button" className="btn" onClick={onCancelar} ref={cancelar}>
          Cancelar
        </button>
        <button type="button" className="btn pri" disabled={ocupado} onClick={onConfirmar}>
          Confirmar
        </button>
      </div>
    </Dialogo>
  );
}

function BloqueRespCalidadSeguridad({
  titulo,
  etiqueta,
  filas,
  opciones,
  opcionesListas,
  puedeEditar,
  ocupado,
  resetKey,
  onLimpiarError,
  onErrorValidacion,
  onAnadir,
  onHacerPrincipal,
  onQuitar,
}: {
  titulo: string;
  etiqueta: TipoRespCalidadSeguridad;
  filas: ResponsableCalidadSeguridad[];
  opciones: OpcionCombo[];
  opcionesListas: boolean;
  puedeEditar: boolean;
  ocupado: boolean;
  resetKey: number;
  onLimpiarError: () => void;
  onErrorValidacion: (mensaje: string) => void;
  onAnadir: (idUsuario: number, esPrincipal: boolean | undefined, limpiar: () => void) => void;
  onHacerPrincipal: (fila: ResponsableCalidadSeguridad) => void;
  onQuitar: (fila: ResponsableCalidadSeguridad) => void;
}) {
  const baseId = useId();
  const [idUsuario, setIdUsuario] = useState("");
  const [rol, setRol] = useState<"" | "principal" | "secundario">("");

  const candidatos = useMemo(() => candidatosDisponibles(opciones, filas), [opciones, filas]);
  const requiereEleccion = filas.length >= 1;

  // biome-ignore lint/correctness/useExhaustiveDependencies: reiniciar formulario al cambiar de expediente
  useEffect(() => {
    setIdUsuario("");
    setRol("");
  }, [resetKey]);

  useEffect(() => {
    if (!requiereEleccion) setRol("");
  }, [requiereEleccion]);

  const limpiar = () => {
    setIdUsuario("");
    setRol("");
  };

  const enviar = (evento: FormEvent) => {
    evento.preventDefault();
    const uid = Number(idUsuario);
    if (!Number.isInteger(uid) || uid <= 0) {
      onErrorValidacion(MENSAJES_ENTIDADES_FICHA.usuarioNoIndicado);
      return;
    }
    const esPrincipal = requiereEleccion
      ? rol === "principal"
        ? true
        : rol === "secundario"
          ? false
          : undefined
      : undefined;
    onAnadir(uid, esPrincipal, limpiar);
  };

  return (
    <section className="fi-grupo ancho">
      <h2>
        {titulo} <span className="num fi-n">{filas.length}</span>
      </h2>
      {puedeEditar && (
        <form className="fe-resp-alta" onSubmit={enviar} noValidate>
          <div className="fld fe-resp-sel">
            <label htmlFor={`${baseId}-persona`}>Persona</label>
            <select
              id={`${baseId}-persona`}
              value={idUsuario}
              disabled={ocupado || !opcionesListas}
              onChange={(e) => {
                onLimpiarError();
                setIdUsuario(e.target.value);
              }}
            >
              <option value="">Seleccionar…</option>
              {candidatos.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre}
                </option>
              ))}
            </select>
          </div>
          {requiereEleccion && (
            <fieldset className="fe-resp-rol">
              <legend className="sr">Tipo de responsable de {etiqueta}</legend>
              <label className="fe-check">
                <input
                  type="radio"
                  name={`${baseId}-rol`}
                  value="principal"
                  checked={rol === "principal"}
                  disabled={ocupado}
                  onChange={() => {
                    onLimpiarError();
                    setRol("principal");
                  }}
                />
                Principal
              </label>
              <label className="fe-check">
                <input
                  type="radio"
                  name={`${baseId}-rol`}
                  value="secundario"
                  checked={rol === "secundario"}
                  disabled={ocupado}
                  onChange={() => {
                    onLimpiarError();
                    setRol("secundario");
                  }}
                />
                Secundario
              </label>
            </fieldset>
          )}
          <button type="submit" className="btn pri" disabled={ocupado}>
            Añadir responsable de {etiqueta}
          </button>
        </form>
      )}
      {filas.length === 0 ? (
        <p className="nul">Ninguno</p>
      ) : (
        <ul className="fe-lista">
          {filas.map((r) => (
            <li key={r.id} className="fe-item">
              <span className="fe-item-txt fe-resp-multi-txt">
                {r.nombre}
                {r.esPrincipal && <span className="badge b-blu">Principal</span>}
              </span>
              {puedeEditar && (
                <span className="fe-item-acts">
                  {!r.esPrincipal && (
                    <button
                      type="button"
                      className="btn mini"
                      disabled={ocupado}
                      aria-label={`Hacer principal de ${etiqueta} a ${r.nombre}`}
                      onClick={() => onHacerPrincipal(r)}
                    >
                      Hacer principal
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn mini"
                    disabled={ocupado}
                    aria-label={`Quitar a ${r.nombre} de responsables de ${etiqueta}`}
                    onClick={() => onQuitar(r)}
                  >
                    Quitar
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ConfirmarQuitar({
  confirmacion,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  confirmacion: Confirmacion;
  ocupado: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  return (
    <Dialogo
      titulo={confirmacion.titulo}
      descripcion={confirmacion.descripcion}
      icono="trash"
      onCerrar={onCancelar}
    >
      <div className="dfoot">
        <button type="button" className="btn" onClick={onCancelar} ref={cancelar}>
          Cancelar
        </button>
        <button type="button" className="btn pri dng" disabled={ocupado} onClick={onConfirmar}>
          Quitar
        </button>
      </div>
    </Dialogo>
  );
}

type ItemCatalogo = {
  id: number;
  nombre: string;
  extra?: ReactNode;
};

function BloqueCatalogo({
  titulo,
  etiquetaSelector,
  items,
  opciones,
  puedeEditar,
  ocupado,
  copiarTexto,
  alta,
  onAlta,
  onAnadir,
  onQuitar,
  onCopiar,
}: {
  titulo: string;
  etiquetaSelector: string;
  items: ItemCatalogo[];
  opciones: (OpcionCatalogo | OpcionRac)[];
  puedeEditar: boolean;
  ocupado: boolean;
  copiarTexto?: boolean;
  /** El catálogo del bloque, para el «+» (alta rápida); solo con permiso para editar. */
  alta: ClaveEditable;
  onAlta: (clave: ClaveEditable) => void;
  onAnadir: (idCatalogo: number) => void;
  onQuitar: (item: ItemCatalogo) => void;
  onCopiar?: (texto: string) => void;
}) {
  const opcionesCombo = useMemo(
    () =>
      opciones.map((op) => ({
        id: op.id,
        texto: "correo" in op && op.correo ? `${op.nombre} (${op.correo})` : op.nombre,
      })),
    [opciones],
  );
  return (
    <section className="fi-grupo fe-bloque">
      <h2>
        {titulo} <span className="num fi-n">{items.length}</span>
      </h2>
      {puedeEditar && (
        <div className="fe-alta-inline">
          <ComboAnadir
            etiqueta={etiquetaSelector}
            opciones={opcionesCombo}
            ocupado={ocupado}
            onElegir={onAnadir}
          />
          <button
            type="button"
            className="btn mini"
            disabled={ocupado}
            aria-label={ETIQUETA_ALTA[alta]}
            title={ETIQUETA_ALTA[alta]}
            onClick={() => onAlta(alta)}
          >
            +
          </button>
        </div>
      )}
      {items.length === 0 ? (
        <p className="nul">Ninguno</p>
      ) : (
        <ul className="fe-lista">
          {items.map((item) => (
            <li key={item.id} className="fe-item">
              <span className="fe-item-txt">
                {item.nombre}
                {item.extra}
              </span>
              {(copiarTexto || puedeEditar) && (
                <span className="fe-item-acts">
                  {copiarTexto && onCopiar && (
                    <button
                      type="button"
                      className="btn mini"
                      aria-label={`Copiar ${item.nombre}`}
                      onClick={() => onCopiar(item.nombre)}
                    >
                      Copiar
                    </button>
                  )}
                  {puedeEditar && (
                    <button
                      type="button"
                      className="btn mini"
                      disabled={ocupado}
                      aria-label={`Quitar ${item.nombre}`}
                      onClick={() => onQuitar(item)}
                    >
                      Quitar
                    </button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type FormAnualidad = {
  anio: string;
  biiva: string;
  biipsi: string;
  biigic: string;
  biexenta: string;
};

const ANUALIDAD_VACIA: FormAnualidad = {
  anio: "",
  biiva: "",
  biipsi: "",
  biigic: "",
  biexenta: "",
};

export function FichaEntidades({ ficha }: { ficha: Ficha }) {
  const { detalle, anualidades, responsablesCalidad, responsablesSeguridad } = ficha.entidades;
  const cliente = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const modo = me.data?.suplantacion?.modo;
  const puedeEditar = !!me.data && esTramitador(me.data.perfil) && modo !== "ver";
  const actuando = modo === "actuar";

  const opciones = useQuery({
    queryKey: ["entidades-opciones", ficha.id],
    queryFn: () => fetchOpcionesEntidades(ficha.id),
    enabled: puedeEditar,
    staleTime: 60_000,
  });

  const edicion = useQuery({
    queryKey: ["edicion", ficha.id],
    queryFn: () => fetchEdicion(ficha.id),
    enabled: puedeEditar,
    staleTime: 60_000,
  });

  const base = useId();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<Confirmacion | null>(null);
  const [confirmandoPrincipal, setConfirmandoPrincipal] = useState<ConfirmacionPrincipal | null>(
    null,
  );
  const [alta, setAlta] = useState<ClaveEditable | null>(null);
  const [altaTecnico, setAltaTecnico] = useState(false);

  // Estado del formulario de alta de responsable
  const [idUsuario, setIdUsuario] = useState("");
  const [esPreventa, setEsPreventa] = useState(false);
  const [esJefeProyecto, setEsJefeProyecto] = useState(false);
  const [correoSiempre, setCorreoSiempre] = useState(false);
  // Id de la relación del responsable que se edita en el formulario (quien ya lo era al elegirlo); null = alta.
  const [editandoRel, setEditandoRel] = useState<number | null>(null);

  const limpiarFormularioResponsable = () => {
    setIdUsuario("");
    setEsPreventa(false);
    setEsJefeProyecto(false);
    setCorreoSiempre(false);
    setEditandoRel(null);
  };

  // Estado del formulario de alta de anualidad
  const [formAnio, setFormAnio] = useState<FormAnualidad>(ANUALIDAD_VACIA);

  // biome-ignore lint/correctness/useExhaustiveDependencies: solo importa el cambio de expediente
  useEffect(() => {
    setError(null);
    setAviso(null);
    setConfirmando(null);
    setConfirmandoPrincipal(null);
    setAlta(null);
    setAltaTecnico(false);
    limpiarFormularioResponsable();
    setFormAnio(ANUALIDAD_VACIA);
  }, [ficha.id]);

  const refrescarFicha = async () => {
    await Promise.all([
      cliente.invalidateQueries({ queryKey: ["ficha"] }),
      cliente.invalidateQueries({ queryKey: ["edicion", ficha.id] }),
    ]);
  };

  const escribir = async (
    operacion: () => Promise<void>,
    mensaje: string,
    despues?: () => void,
  ) => {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      await operacion();
      await refrescarFicha();
      despues?.();
      setAviso(mensaje);
    } catch (fallo) {
      setError(textoError(fallo));
    } finally {
      setOcupado(false);
    }
  };

  const escribirConConfirmacionPrincipal = async (
    operacion: (confirmarCambio: boolean) => Promise<void>,
    mensajeExito: string,
    despues?: () => void,
  ) => {
    setOcupado(true);
    setError(null);
    setAviso(null);
    try {
      await operacion(false);
      await refrescarFicha();
      despues?.();
      setAviso(mensajeExito);
    } catch (fallo) {
      const conf = confirmacionCambioPrincipal(fallo);
      if (conf) {
        setConfirmandoPrincipal({
          mensaje: conf.error,
          ejecutar: () => operacion(true),
          mensajeExito,
          despues,
        });
      } else {
        setError(textoError(fallo));
      }
    } finally {
      setOcupado(false);
    }
  };

  const confirmarPrincipal = () => {
    const accion = confirmandoPrincipal;
    if (!accion) return;
    setConfirmandoPrincipal(null);
    void escribir(accion.ejecutar, accion.mensajeExito, accion.despues);
  };

  const copiar = async (texto: string, etiqueta: string) => {
    setError(null);
    try {
      await navigator.clipboard.writeText(texto);
      setAviso(`${etiqueta} copiado al portapapeles.`);
    } catch {
      setError("No se ha podido copiar al portapapeles.");
    }
  };

  /** Elegir en un combo: si la fila ya está enlazada se avisa y no se llama al endpoint (L14); si no, se añade. */
  const anadirAlElegir = (
    familia: FamiliaCombo,
    idCatalogo: number,
    operacion: () => Promise<void>,
    añadida: string,
    yaEstaba: string,
  ) => {
    if (!yaEstabaAnadida(detalle, familia, idCatalogo)) {
      void escribir(operacion, añadida);
      return;
    }
    setError(null);
    setAviso(yaEstaba);
  };

  const confirmar = () => {
    const accion = confirmando;
    if (!accion) return;
    setConfirmando(null);
    void escribir(accion.ejecutar, accion.mensajeExito);
  };

  /** Como el Access: quien ya es responsable abre su edición con sus valores; no se escribe hasta guardar. */
  const abrirEdicion = (existente: (typeof detalle.responsables)[number]) => {
    setError(null);
    setEditandoRel(existente.id);
    setEsPreventa(existente.esPreventa);
    setEsJefeProyecto(existente.jefeProyecto);
    setCorreoSiempre(existente.avisos);
    setAviso(
      `«${existente.nombre}» ya es responsable: se abre su edición. Cambie las casillas y pulse «Guardar responsable».`,
    );
  };

  const enviarResponsable = (evento: FormEvent) => {
    evento.preventDefault();
    const uid = Number(idUsuario);
    if (!Number.isInteger(uid) || uid <= 0) {
      setError(MENSAJES_ENTIDADES_FICHA.usuarioNoIndicado);
      return;
    }
    const existente = editandoRel === null ? responsableExistente(detalle.responsables, uid) : null;
    if (existente) {
      abrirEdicion(existente);
      return;
    }
    if (editandoRel !== null) {
      void escribir(
        () =>
          editarResponsable(
            ficha.id,
            editandoRel,
            { esPreventa, esJefeProyecto, correoSiempre },
            actuando,
          ),
        "Responsable actualizado.",
        limpiarFormularioResponsable,
      );
      return;
    }
    void escribir(
      () =>
        anadirResponsable(
          ficha.id,
          { idUsuario: uid, esPreventa, esJefeProyecto, correoSiempre },
          actuando,
        ),
      "Responsable añadido.",
      limpiarFormularioResponsable,
    );
  };

  const enviarAnualidad = (evento: FormEvent) => {
    evento.preventDefault();
    // Como el Access (`IsNumeric(m_Año)`): cualquier año numérico vale y, si falta o no lo es, su mensaje.
    const anio = anioNumerico(formAnio.anio);
    if (anio === null) {
      setError(MENSAJES_ENTIDADES_FICHA.anioObligatorio);
      return;
    }
    if (anio < ANIO_MIN || anio > ANIO_MAX) {
      setError(MENSAJES_ENTIDADES_FICHA.anioNoValido);
      return;
    }
    const biiva = parseImporte(formAnio.biiva);
    const biipsi = parseImporte(formAnio.biipsi);
    const biigic = parseImporte(formAnio.biigic);
    const biexenta = parseImporte(formAnio.biexenta);
    if (
      biiva === undefined ||
      biipsi === undefined ||
      biigic === undefined ||
      biexenta === undefined
    ) {
      setError(`Alguno de los importes ${FORMATO_IMPORTE}`);
      return;
    }
    const cuerpo: AltaAnualidad = { anio, biiva, biipsi, biigic, biexenta };
    void escribir(
      () => anadirAnualidad(ficha.id, cuerpo, actuando),
      "Anualidad guardada.",
      () => {
        setFormAnio({
          anio: String(anio + 1),
          biiva: "",
          biipsi: "",
          biigic: "",
          biexenta: "",
        });
      },
    );
  };

  // Los `m_Form<X>_Alta`: recargan el combo, eligen la fila nueva y llaman a `ComandoAlta<X>_Click`, que la enlaza
  // al expediente (`Form_FormExpedienteEntidades.cls:1318-1990`); aquí con el mismo endpoint que al elegir en el combo.
  const enlazarNueva = (clave: ClaveEditable, fila: RespuestaEntidad) => {
    const enlace: Partial<Record<ClaveEditable, () => Promise<void>>> = {
      pecal: () => anadirPecal(ficha.id, fila.id, actuando),
      cpv: () => anadirCpv(ficha.id, fila.id, actuando),
      lugares: () => anadirLugar(ficha.id, fila.id, actuando),
      comerciales: () => anadirComercial(ficha.id, fila.id, actuando),
      racs: () => anadirRac(ficha.id, fila.id, actuando),
    };
    const operacion = enlace[clave];
    if (!operacion) return;
    // PECAL es femenino en el legacy («Esa PECAL»).
    const f = clave === "pecal";
    const singular = NOMBRE_SINGULAR[clave];
    const mensaje = `${singular.charAt(0).toUpperCase()}${singular.slice(1)} «${fila.nombre}» ${f ? "dada" : "dado"} de alta y ${f ? "añadida" : "añadido"} al expediente.`;
    void escribir(async () => {
      await cliente.invalidateQueries({ queryKey: ["entidades-opciones", ficha.id] });
      await operacion();
    }, mensaje);
  };

  // `m_FormAltaUsuario_Alta`: recarga el combo de responsables y abre el editor del responsable con el usuario nuevo
  // (`Form_FormExpedienteEntidades.cls:1167-1190`); aquí, el formulario de alta de responsable con esa persona elegida.
  const usuarioTecnicoAlta = (idNuevo: number) => {
    setAltaTecnico(false);
    void (async () => {
      await cliente.invalidateQueries({ queryKey: ["entidades-opciones", ficha.id] });
      setError(null);
      setIdUsuario(String(idNuevo));
      // `AbrirEditorResponsable`: si ya es responsable abre su edición; si no, el alta con esa persona elegida.
      const yaEs = responsableExistente(detalle.responsables, idNuevo);
      if (yaEs) abrirEdicion(yaEs);
      else
        setAviso("Usuario técnico registrado. Marque sus opciones y pulse «Añadir responsable».");
    })();
  };

  const ops = opciones.data;

  return (
    <div className="fe-wrap">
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

      <div className="fi-entidades">
        <BloqueCatalogo
          titulo="PECAL"
          alta="pecal"
          onAlta={setAlta}
          etiquetaSelector="Añadir PECAL"
          items={detalle.pecal}
          opciones={ops?.pecal ?? []}
          puedeEditar={puedeEditar}
          ocupado={ocupado}
          onAnadir={(idPecal) =>
            anadirAlElegir(
              "pecal",
              idPecal,
              () => anadirPecal(ficha.id, idPecal, actuando),
              "PECAL añadida.",
              "PECAL ya estaba añadida.",
            )
          }
          onQuitar={(item) =>
            setConfirmando({
              titulo: "¿Quitar PECAL?",
              descripcion: `Se quitará «${item.nombre}» de este expediente.`,
              ejecutar: () => quitarPecal(ficha.id, item.id, actuando),
              mensajeExito: "PECAL quitada.",
            })
          }
        />

        <BloqueCatalogo
          titulo="CPV"
          alta="cpv"
          onAlta={setAlta}
          etiquetaSelector="Añadir CPV"
          items={detalle.cpvs}
          opciones={ops?.cpvs ?? []}
          puedeEditar={puedeEditar}
          ocupado={ocupado}
          copiarTexto
          onCopiar={(texto) => void copiar(texto, "CPV")}
          onAnadir={(idCpv) =>
            anadirAlElegir(
              "cpvs",
              idCpv,
              () => anadirCpv(ficha.id, idCpv, actuando),
              "CPV añadido.",
              "CPV ya estaba añadido.",
            )
          }
          onQuitar={(item) =>
            setConfirmando({
              titulo: "¿Quitar CPV?",
              descripcion: `Se quitará «${item.nombre}» de este expediente.`,
              ejecutar: () => quitarCpv(ficha.id, item.id, actuando),
              mensajeExito: "CPV quitado.",
            })
          }
        />

        <BloqueCatalogo
          titulo="Lugares de ejecución"
          alta="lugares"
          onAlta={setAlta}
          etiquetaSelector="Añadir lugar de ejecución"
          items={detalle.lugares}
          opciones={ops?.lugares ?? []}
          puedeEditar={puedeEditar}
          ocupado={ocupado}
          copiarTexto
          onCopiar={(texto) => void copiar(texto, "Lugar de ejecución")}
          onAnadir={(idLugar) =>
            anadirAlElegir(
              "lugares",
              idLugar,
              () => anadirLugar(ficha.id, idLugar, actuando),
              "Lugar de ejecución añadido.",
              "Lugar de ejecución ya estaba añadido.",
            )
          }
          onQuitar={(item) =>
            setConfirmando({
              titulo: "¿Quitar lugar de ejecución?",
              descripcion: `Se quitará «${item.nombre}» de este expediente.`,
              ejecutar: () => quitarLugar(ficha.id, item.id, actuando),
              mensajeExito: "Lugar de ejecución quitado.",
            })
          }
        />

        <BloqueCatalogo
          titulo="Comerciales"
          alta="comerciales"
          onAlta={setAlta}
          etiquetaSelector="Añadir comercial"
          items={detalle.comerciales}
          opciones={ops?.comerciales ?? []}
          puedeEditar={puedeEditar}
          ocupado={ocupado}
          onAnadir={(idComercial) =>
            anadirAlElegir(
              "comerciales",
              idComercial,
              () => anadirComercial(ficha.id, idComercial, actuando),
              "Comercial añadido.",
              "Comercial ya estaba añadido.",
            )
          }
          onQuitar={(item) =>
            setConfirmando({
              titulo: "¿Quitar comercial?",
              descripcion: `Se quitará «${item.nombre}» de este expediente.`,
              ejecutar: () => quitarComercial(ficha.id, item.id, actuando),
              mensajeExito: "Comercial quitado.",
            })
          }
        />

        <BloqueCatalogo
          titulo="RAC"
          alta="racs"
          onAlta={setAlta}
          etiquetaSelector="Añadir RAC"
          items={detalle.racs.map((r) => ({
            id: r.id,
            nombre: r.nombre,
            extra: r.correo ? <span className="sub"> · {r.correo}</span> : undefined,
          }))}
          opciones={ops?.racs ?? []}
          puedeEditar={puedeEditar}
          ocupado={ocupado}
          onAnadir={(idRac) =>
            anadirAlElegir(
              "racs",
              idRac,
              () => anadirRac(ficha.id, idRac, actuando),
              "RAC añadido.",
              "RAC ya estaba añadido.",
            )
          }
          onQuitar={(item) =>
            setConfirmando({
              titulo: "¿Quitar RAC?",
              descripcion: `Se quitará «${item.nombre}» de este expediente.`,
              ejecutar: () => quitarRac(ficha.id, item.id, actuando),
              mensajeExito: "RAC quitado.",
            })
          }
        />

        <section className="fi-grupo ancho">
          <h2>
            Responsables <span className="num fi-n">{detalle.responsables.length}</span>
          </h2>
          {puedeEditar && (
            <form className="fe-resp-alta" onSubmit={enviarResponsable} noValidate>
              <div className="fld fe-resp-sel">
                <label htmlFor={`${base}-resp-usuario`}>Persona</label>
                <div className="fe-resp-persona">
                  <select
                    id={`${base}-resp-usuario`}
                    value={idUsuario}
                    disabled={ocupado || !ops || editandoRel !== null}
                    onChange={(e) => {
                      setError(null);
                      setIdUsuario(e.target.value);
                    }}
                  >
                    <option value="">Seleccionar…</option>
                    {(ops?.usuarios ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nombre}
                      </option>
                    ))}
                  </select>
                  {/* Da un permiso: no se ofrece mientras se actúa como otra persona. */}
                  {!actuando && (
                    <button
                      type="button"
                      className="btn mini"
                      disabled={ocupado}
                      aria-label="Nuevo técnico"
                      title="Dar de alta un usuario nuevo"
                      onClick={() => setAltaTecnico(true)}
                    >
                      +
                    </button>
                  )}
                </div>
              </div>
              <label className="fe-check">
                <input
                  type="checkbox"
                  checked={esPreventa}
                  disabled={ocupado}
                  onChange={(e) => setEsPreventa(e.target.checked)}
                />
                Preventa
              </label>
              <label className="fe-check">
                <input
                  type="checkbox"
                  checked={esJefeProyecto}
                  disabled={ocupado}
                  onChange={(e) => setEsJefeProyecto(e.target.checked)}
                />
                Jefe de proyecto
              </label>
              <label className="fe-check">
                <input
                  type="checkbox"
                  checked={correoSiempre}
                  disabled={ocupado}
                  onChange={(e) => setCorreoSiempre(e.target.checked)}
                />
                Avisos por correo
              </label>
              <button type="submit" className="btn pri" disabled={ocupado}>
                {editandoRel === null ? "Añadir responsable" : "Guardar responsable"}
              </button>
              {editandoRel !== null && (
                <button
                  type="button"
                  className="btn"
                  disabled={ocupado}
                  onClick={limpiarFormularioResponsable}
                >
                  Cancelar
                </button>
              )}
            </form>
          )}
          {detalle.responsables.length === 0 ? (
            <p className="nul">Ninguno</p>
          ) : (
            <table className="fi-tabla">
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">Preventa</th>
                  <th scope="col">Jefe de proyecto</th>
                  <th scope="col">Avisos por correo</th>
                  {puedeEditar && (
                    <th scope="col">
                      <span className="sr">Acciones</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {detalle.responsables.map((r) => (
                  <tr key={r.id}>
                    <td>{r.nombre}</td>
                    <td>
                      {puedeEditar ? (
                        <input
                          type="checkbox"
                          checked={r.esPreventa}
                          disabled={ocupado}
                          aria-label={`Preventa para ${r.nombre}`}
                          onChange={(e) =>
                            void escribir(
                              () =>
                                editarResponsable(
                                  ficha.id,
                                  r.id,
                                  { esPreventa: e.target.checked },
                                  actuando,
                                ),
                              "Responsable actualizado.",
                            )
                          }
                        />
                      ) : r.esPreventa ? (
                        "Sí"
                      ) : (
                        "No"
                      )}
                    </td>
                    <td>
                      {puedeEditar ? (
                        <input
                          type="checkbox"
                          checked={r.jefeProyecto}
                          disabled={ocupado}
                          aria-label={`Jefe de proyecto para ${r.nombre}`}
                          onChange={(e) =>
                            void escribir(
                              () =>
                                editarResponsable(
                                  ficha.id,
                                  r.id,
                                  { esJefeProyecto: e.target.checked },
                                  actuando,
                                ),
                              "Responsable actualizado.",
                            )
                          }
                        />
                      ) : r.jefeProyecto ? (
                        "Sí"
                      ) : (
                        "No"
                      )}
                    </td>
                    <td>
                      {puedeEditar ? (
                        <input
                          type="checkbox"
                          checked={r.avisos}
                          disabled={ocupado}
                          aria-label={`Avisos por correo para ${r.nombre}`}
                          onChange={(e) =>
                            void escribir(
                              () =>
                                editarResponsable(
                                  ficha.id,
                                  r.id,
                                  { correoSiempre: e.target.checked },
                                  actuando,
                                ),
                              "Responsable actualizado.",
                            )
                          }
                        />
                      ) : r.avisos ? (
                        "Sí"
                      ) : (
                        "No"
                      )}
                    </td>
                    {puedeEditar && (
                      <td className="r">
                        <button
                          type="button"
                          className="btn mini"
                          disabled={ocupado}
                          aria-label={`Quitar a ${r.nombre}`}
                          onClick={() =>
                            setConfirmando({
                              titulo: "¿Quitar responsable?",
                              descripcion: `Se quitará a «${r.nombre}» de los responsables de este expediente.`,
                              ejecutar: () => quitarResponsable(ficha.id, r.id, actuando),
                              mensajeExito: "Responsable quitado.",
                            })
                          }
                        >
                          Quitar
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <BloqueRespCalidadSeguridad
          titulo="Responsables de calidad"
          etiqueta="calidad"
          filas={responsablesCalidad}
          opciones={edicion.data?.calidad ?? []}
          opcionesListas={!!edicion.data}
          puedeEditar={puedeEditar}
          ocupado={ocupado}
          resetKey={ficha.id}
          onLimpiarError={() => setError(null)}
          onErrorValidacion={setError}
          onAnadir={(uid, esPrincipal, limpiar) =>
            void escribirConConfirmacionPrincipal(
              (confirmarCambio) =>
                anadirResponsableCalidadSeguridad(
                  ficha.id,
                  "calidad",
                  {
                    idUsuario: uid,
                    ...(esPrincipal !== undefined && { esPrincipal }),
                    ...(confirmarCambio && { confirmarCambioPrincipal: true }),
                  },
                  actuando,
                ),
              "Responsable de calidad añadido.",
              limpiar,
            )
          }
          onHacerPrincipal={(fila) =>
            void escribirConConfirmacionPrincipal(
              (confirmarCambio) =>
                promoverResponsablePrincipal(
                  ficha.id,
                  "calidad",
                  fila.id,
                  confirmarCambio,
                  actuando,
                ),
              "Responsable principal de calidad actualizado.",
            )
          }
          onQuitar={(fila) =>
            setConfirmando({
              titulo: "¿Quitar responsable de calidad?",
              descripcion: `Se quitará a «${fila.nombre}» de los responsables de calidad de este expediente.`,
              ejecutar: () =>
                quitarResponsableCalidadSeguridad(ficha.id, "calidad", fila.id, actuando),
              mensajeExito: "Responsable de calidad quitado.",
            })
          }
        />

        <BloqueRespCalidadSeguridad
          titulo="Responsables de seguridad"
          etiqueta="seguridad"
          filas={responsablesSeguridad}
          opciones={edicion.data?.seguridad ?? []}
          opcionesListas={!!edicion.data}
          puedeEditar={puedeEditar}
          ocupado={ocupado}
          resetKey={ficha.id}
          onLimpiarError={() => setError(null)}
          onErrorValidacion={setError}
          onAnadir={(uid, esPrincipal, limpiar) =>
            void escribirConConfirmacionPrincipal(
              (confirmarCambio) =>
                anadirResponsableCalidadSeguridad(
                  ficha.id,
                  "seguridad",
                  {
                    idUsuario: uid,
                    ...(esPrincipal !== undefined && { esPrincipal }),
                    ...(confirmarCambio && { confirmarCambioPrincipal: true }),
                  },
                  actuando,
                ),
              "Responsable de seguridad añadido.",
              limpiar,
            )
          }
          onHacerPrincipal={(fila) =>
            void escribirConConfirmacionPrincipal(
              (confirmarCambio) =>
                promoverResponsablePrincipal(
                  ficha.id,
                  "seguridad",
                  fila.id,
                  confirmarCambio,
                  actuando,
                ),
              "Responsable principal de seguridad actualizado.",
            )
          }
          onQuitar={(fila) =>
            setConfirmando({
              titulo: "¿Quitar responsable de seguridad?",
              descripcion: `Se quitará a «${fila.nombre}» de los responsables de seguridad de este expediente.`,
              ejecutar: () =>
                quitarResponsableCalidadSeguridad(ficha.id, "seguridad", fila.id, actuando),
              mensajeExito: "Responsable de seguridad quitado.",
            })
          }
        />

        <section className="fi-grupo ancho">
          <h2>
            Anualidades <span className="num fi-n">{anualidades.length}</span>
          </h2>
          {puedeEditar && (
            <form className="fe-anual-alta" onSubmit={enviarAnualidad} noValidate>
              <div className="fld fe-anual-anio">
                <label htmlFor={`${base}-anio`}>Año</label>
                <input
                  id={`${base}-anio`}
                  type="text"
                  inputMode="numeric"
                  value={formAnio.anio}
                  disabled={ocupado}
                  onChange={(e) => {
                    setError(null);
                    setFormAnio((f) => ({ ...f, anio: e.target.value }));
                  }}
                />
              </div>
              <div className="fld">
                <label htmlFor={`${base}-biiva`}>BI IVA (€)</label>
                <input
                  id={`${base}-biiva`}
                  type="text"
                  inputMode="decimal"
                  value={formAnio.biiva}
                  disabled={ocupado}
                  onChange={(e) => {
                    setError(null);
                    setFormAnio((f) => ({ ...f, biiva: e.target.value }));
                  }}
                />
              </div>
              <div className="fld">
                <label htmlFor={`${base}-biipsi`}>BI IPSI (€)</label>
                <input
                  id={`${base}-biipsi`}
                  type="text"
                  inputMode="decimal"
                  value={formAnio.biipsi}
                  disabled={ocupado}
                  onChange={(e) => {
                    setError(null);
                    setFormAnio((f) => ({ ...f, biipsi: e.target.value }));
                  }}
                />
              </div>
              <div className="fld">
                <label htmlFor={`${base}-biigic`}>BI IGIC (€)</label>
                <input
                  id={`${base}-biigic`}
                  type="text"
                  inputMode="decimal"
                  value={formAnio.biigic}
                  disabled={ocupado}
                  onChange={(e) => {
                    setError(null);
                    setFormAnio((f) => ({ ...f, biigic: e.target.value }));
                  }}
                />
              </div>
              <div className="fld">
                <label htmlFor={`${base}-biexenta`}>BI exenta (€)</label>
                <input
                  id={`${base}-biexenta`}
                  type="text"
                  inputMode="decimal"
                  value={formAnio.biexenta}
                  disabled={ocupado}
                  onChange={(e) => {
                    setError(null);
                    setFormAnio((f) => ({ ...f, biexenta: e.target.value }));
                  }}
                />
              </div>
              <div className="fld fe-anual-btn">
                <button type="submit" className="btn pri" disabled={ocupado}>
                  Añadir anualidad
                </button>
              </div>
            </form>
          )}
          {anualidades.length === 0 ? (
            <p className="nul">Ninguna</p>
          ) : (
            <table className="fi-tabla">
              <thead>
                <tr>
                  <th scope="col">Año</th>
                  <th scope="col" className="r">
                    BI IVA
                  </th>
                  <th scope="col" className="r">
                    BI IPSI
                  </th>
                  <th scope="col" className="r">
                    BI IGIC
                  </th>
                  <th scope="col" className="r">
                    BI exenta
                  </th>
                  <th scope="col" className="r">
                    Presupuesto
                  </th>
                  {puedeEditar && (
                    <th scope="col">
                      <span className="sr">Acciones</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {anualidades.map((a, i) => (
                  // El año puede repetirse o faltar en el legacy: la posición es la única clave segura.
                  // biome-ignore lint/suspicious/noArrayIndexKey: lista que puede tener años repetidos o nulos del legacy
                  <tr key={i}>
                    <td className="num">{a.anio ?? <Vacio />}</td>
                    <td className="r num">{importe(a.biiva)}</td>
                    <td className="r num">{importe(a.biipsi)}</td>
                    <td className="r num">{importe(a.biigic)}</td>
                    <td className="r num">{importe(a.biexenta)}</td>
                    <td className="r num">
                      <b>{euros(a.presupuesto)}</b>
                    </td>
                    {puedeEditar && (
                      <td className="r">
                        {a.anio !== null && (
                          <button
                            type="button"
                            className="btn mini"
                            disabled={ocupado}
                            aria-label={`Quitar la anualidad ${a.anio}`}
                            onClick={() => {
                              const anio = a.anio as number;
                              setConfirmando({
                                titulo: `¿Quitar la anualidad ${anio}?`,
                                descripcion: `Se eliminará la anualidad del año ${anio} de este expediente.`,
                                ejecutar: () => quitarAnualidad(ficha.id, anio, actuando),
                                mensajeExito: "Anualidad quitada.",
                              });
                            }}
                          >
                            Quitar
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {alta && puedeEditar && (
        <AltaRapida
          clave={alta}
          actuando={actuando}
          onCerrar={() => setAlta(null)}
          onCreada={(fila) => enlazarNueva(alta, fila)}
        />
      )}

      {altaTecnico && puedeEditar && !actuando && (
        <AltaTecnico onAlta={usuarioTecnicoAlta} onCerrar={() => setAltaTecnico(false)} />
      )}

      {confirmando && (
        <ConfirmarQuitar
          confirmacion={confirmando}
          ocupado={ocupado}
          onConfirmar={confirmar}
          onCancelar={() => setConfirmando(null)}
        />
      )}

      {confirmandoPrincipal && (
        <ConfirmarCambioPrincipal
          confirmacion={confirmandoPrincipal}
          ocupado={ocupado}
          onConfirmar={confirmarPrincipal}
          onCancelar={() => setConfirmandoPrincipal(null)}
        />
      )}
    </div>
  );
}
