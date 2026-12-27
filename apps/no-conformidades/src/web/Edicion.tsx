import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { CampoAlta, ExpedienteElegible, OpcionesAlta } from "../shared/alta-proyecto";
import { type EdicionNc, type NcGuardada, quienCambiaSchema } from "../shared/edicion-proyecto";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import {
  CAMPOS_ALTA,
  cambiosDeExpediente,
  type Errores,
  ETIQUETAS,
  type Listas,
  listas,
  nombreExpediente,
} from "./alta";
import { ErrorApi, fetchEdicionNc, guardarNcProyecto } from "./api";
import { Dialogo } from "./Dialogo";
import { fecha } from "./definir-busqueda";
import type { EstadoHecho } from "./Hecho";
import { useOpcionesAlta } from "./Nueva";
import { Lineas, Resumen } from "./NuevaCampos";
import { NuevaExpediente } from "./NuevaExpediente";
import { Barra, Fallo, Preparando } from "./NuevaMarco";
import { Secciones } from "./NuevaSecciones";
import {
  aFormulario,
  type Cambio,
  camposDe,
  comprobarEdicion,
  fusionar,
  hayCambios,
  type Partida,
  partir,
  pierdeControl,
  textoCierre,
  textoConflicto,
} from "./reglas-edicion";
import { SesionCaducada } from "./SesionCaducada";
import { type Formulario, useFormulario } from "./useFormulario";
import { type Traido, useTraerCambios } from "./useTraerCambios";

export const NoSeEdita = () => (
  <p className="note red">
    <b>Está borrada. Para cambiarla, primero hay que habilitarla.</b>
  </p>
);

/** Un valor guardado, como se lee en su control. */
function comoSeLee(
  campo: CampoAlta,
  valor: string,
  opciones: Listas,
  expediente: ExpedienteElegible | null,
): string {
  if (campo === "idExpediente") return expediente ? nombreExpediente(expediente) : valor;
  if (campo === "fechaApertura" || campo === "fechaPrevistaControlEficacia") return fecha(valor);
  return opciones[campo]?.find((o) => String(o.valor) === valor)?.texto ?? valor;
}

const corto = (texto: string) => (texto.length > 80 ? `${texto.slice(0, 80)}…` : texto);

/** Lo que ha pasado al traer los cambios de otra persona. */
export const CambiosTraidos = <C extends string>({
  quien,
  traidos,
  choques,
  etiquetas = ETIQUETAS as Record<string, string>,
}: Traido<C> & { etiquetas?: Record<string, string> }) => (
  <div className="note blu faltan" role="status">
    <b>Ya tiene los cambios de {quien}. Revise y vuelva a grabar.</b>
    {traidos.length + choques.length > 0 && (
      <ul>
        {traidos.map(({ campo, texto }) => (
          <li key={campo}>
            <b>{etiquetas[campo]}:</b>{" "}
            {texto ? `lo ha cambiado a «${corto(texto)}».` : "lo ha dejado vacío."} Usted no lo
            había tocado, así que se ha puesto ese valor.
          </li>
        ))}
        {choques.map((campo) => (
          <li key={campo}>
            <b>{etiquetas[campo]}:</b> lo han cambiado las dos personas. Se conserva lo de usted; lo
            otro está junto al campo.
          </li>
        ))}
      </ul>
    )}
  </div>
);

/** Otra persona la ha cambiado mientras tanto. */
export function Conflicto({
  error,
  trayendo,
  ocupado,
  falloAlTraer,
  alTraer,
}: {
  error: ErrorApi;
  trayendo: boolean;
  /** Se está grabando otra vez. */
  ocupado: boolean;
  falloAlTraer: unknown;
  alTraer: () => void;
}) {
  const { quien = null, cuando = null } = quienCambiaSchema.safeParse(error.cuerpo).data ?? {};
  return (
    <div className="note amb" role="alert">
      <b>{textoConflicto(quien, cuando)}</b>
      <span>
        Lo que ha escrito sigue aquí. Traiga los cambios de la otra persona, revíselos y vuelva a
        grabar.
      </span>
      <div>
        <button type="button" className="btn" disabled={trayendo || ocupado} onClick={alTraer}>
          {trayendo ? "Trayendo los cambios…" : "Traer los cambios y conservar lo mío"}
        </button>
      </div>
      {falloAlTraer instanceof ErrorApi && falloAlTraer.estado === 401 ? (
        <SesionCaducada />
      ) : (
        Boolean(falloAlTraer) && (
          <span>No se han podido traer los cambios. Vuelva a intentarlo.</span>
        )
      )}
    </div>
  );
}

/** Lo que ha pasado al grabar los datos generales, o al traer los cambios de otra persona. */
export function AvisosEdicion<C extends string>({
  formulario,
  cambios: { traer, traido },
  campos,
  etiquetas,
}: {
  formulario: Pick<Formulario<Record<C, string>>, "datos" | "fallo" | "aviso" | "ocupado">;
  cambios: {
    traer: { isPending: boolean; error: unknown; mutate: () => void };
    traido: Traido<C> | undefined;
  };
  /** En el orden en que se rellenan. */
  campos: C[];
  etiquetas: Record<C, string>;
}) {
  const { datos, fallo, aviso, ocupado } = formulario;
  const conErrores = Object.keys(datos.errores).length > 0;
  if (fallo === undefined && !conErrores && !traido) return null;
  return (
    <div ref={aviso} tabIndex={-1}>
      {fallo instanceof ErrorApi && fallo.codigo === "cambiada" ? (
        <Conflicto
          error={fallo}
          trayendo={traer.isPending}
          ocupado={ocupado}
          falloAlTraer={traer.error}
          alTraer={() => traer.mutate()}
        />
      ) : fallo !== undefined ? (
        <Fallo
          error={fallo}
          sinRespuesta="Vuelva a grabar: si ya se había guardado, se le avisará."
        />
      ) : conErrores ? (
        <Resumen {...datos} de={campos} />
      ) : (
        traido && <CambiosTraidos {...traido} etiquetas={etiquetas} />
      )}
    </div>
  );
}

/** Lo que ya faltaba al abrirla y sigue faltando: no es un error de quien edita. */
export function LoQueFaltaba<C extends string>({
  formulario: { datos, fallo },
  comprobar,
  campos,
}: {
  formulario: Pick<Formulario<Record<C, string>>, "datos" | "fallo">;
  comprobar: (valores: Record<C, string>) => { errores: Errores<Record<C, string>> };
  campos: C[];
}) {
  const [faltaban] = useState(() => comprobar(datos.valores).errores);
  if (fallo !== undefined || Object.keys(datos.errores).length > 0) return null;
  const siguen = comprobar(datos.valores).errores;
  const pendientes = Object.fromEntries(Object.entries(faltaban).filter(([c]) => c in siguen));
  if (Object.keys(pendientes).length === 0) return null;
  return (
    <section className="note blu faltan" aria-labelledby="edicion-faltan">
      <b id="edicion-faltan">A esta no conformidad le faltan datos que ahora son obligatorios:</b>
      <Lineas mensajes={pendientes as Record<string, string>} de={campos} />
    </section>
  );
}

/** La pregunta del Access antes de grabar «No» con algo del control de eficacia. */
export const PerderControl = ({
  ademas = "",
  onSi,
  onNo,
}: {
  ademas?: string;
  onSi: () => void;
  onNo: () => void;
}) => (
  <Dialogo
    titulo="Había un control de eficacia ya descrito"
    texto={`¿Desea guardar y perder ese dato?${ademas}`}
    si="Guardar y perderlo"
    no="No guardar"
    onSi={onSi}
    onNo={onNo}
  />
);

function FormularioEdicion({
  me,
  nc,
  edicion,
  opciones,
}: {
  me: Me;
  nc: FichaNc;
  edicion: EdicionNc;
  opciones: OpcionesAlta;
}) {
  const navegar = useNavigate();
  const { state } = useLocation();
  const { codigo, vinculadaA } = edicion;
  const vinculada = vinculadaA !== null;
  const [partida, setPartida] = useState(() =>
    partir(edicion.valores, edicion.expediente, opciones.calidad),
  );
  const { base, puesto } = partida;
  const comprobar = (valores: typeof puesto) => comprobarEdicion(valores, base, vinculada);
  const [pregunta, setPregunta] = useState<Cambio>();
  const formulario = useFormulario({
    me,
    inicial: puesto,
    expedienteInicial: edicion.expediente ?? undefined,
    comprobar,
    enviar: (cambio: Cambio) => guardarNcProyecto(me, nc.id, cambio),
    alGrabar: (guardada: NcGuardada) => {
      const hecho: EstadoHecho = {
        hecho: `Registro correcto de la NC de Proyecto ${guardada.codigo}`,
        ademas: textoCierre(guardada),
      };
      void navegar(`/proyecto/${nc.id}`, { replace: true, state: { ...state, ...hecho } });
    },
  });
  const { datos, poner, expediente, setExpediente } = formulario;
  const { valores, errores } = datos;

  const form = useRef<HTMLFormElement>(null);
  // El botón «Editar» desaparece: el foco pasa al formulario.
  useEffect(() => form.current?.focus({ preventScroll: true }), []);

  const cambios = useTraerCambios<CampoAlta, Partida>({
    partida,
    setPartida,
    formulario,
    pedir: async () => {
      const ahora = await fetchEdicionNc(nc.id);
      const guardado = aFormulario(ahora.valores);
      const deAhora = listas(opciones, guardado);
      return {
        partida: partir(ahora.valores, ahora.expediente, opciones.calidad),
        texto: (c) => comoSeLee(c, guardado[c], deAhora, ahora.expediente),
        alPoner: (c) => {
          if (c === "idExpediente") setExpediente(ahora.expediente ?? undefined);
        },
      };
    },
    guardado: (p) => aFormulario(p.base),
    fusionar,
    suyos: camposDe(vinculada),
  });
  const { ajenos } = cambios;

  const grabar = () => {
    if (!formulario.puede() || cambios.traer.isPending) return;
    if (!hayCambios(valores, base, vinculada)) {
      // Lo mismo que diría el servidor, sin preguntárselo.
      formulario.rechazar({}, new ErrorApi(409, undefined, "No hay cambios que guardar."));
      return;
    }
    const { cambio, errores: faltan } = comprobar(valores);
    if (!cambio) formulario.rechazar(faltan);
    else if (!vinculada && pierdeControl(valores, base, nc.eficacia)) setPregunta(cambio);
    else formulario.grabar(cambio);
  };

  const fijos = CAMPOS_ALTA.filter((c) => !camposDe(vinculada).includes(c));
  return (
    <form
      className="alta"
      noValidate
      ref={form}
      tabIndex={-1}
      aria-label={`Datos generales de ${codigo}`}
      onSubmit={(e) => e.preventDefault()}
    >
      <AvisosEdicion
        formulario={formulario}
        cambios={cambios}
        campos={CAMPOS_ALTA}
        etiquetas={ETIQUETAS}
      />
      {vinculadaA && (
        <div className="note blu">
          <b>
            Está vinculada a <Link to={`/proyecto/${vinculadaA.id}`}>{vinculadaA.codigo}</Link>.
          </b>
          <span>
            La causa raíz, la tipología, la entidad responsable, el control de eficacia y el
            vehículo son los de la original y se cambian allí.
          </span>
        </div>
      )}
      <LoQueFaltaba formulario={formulario} comprobar={comprobar} campos={CAMPOS_ALTA} />
      <NuevaExpediente
        calidad={opciones.calidad}
        elegido={expediente}
        errores={errores}
        cambiar={edicion.expediente !== null}
        ajeno={ajenos.idExpediente}
        alElegir={(elegido) => {
          setExpediente(elegido);
          poner(cambiosDeExpediente(elegido, opciones.calidad));
        }}
      />
      <Secciones
        datos={datos}
        poner={poner}
        listas={listas(opciones, aFormulario(base))}
        expediente={expediente}
        fijos={fijos}
        ajenos={ajenos}
        conservaPlan
        calidadPropuesta={
          !base.responsableCalidad &&
          puesto.responsableCalidad !== "" &&
          valores.responsableCalidad === puesto.responsableCalidad
        }
      />
      <Barra
        formulario={formulario}
        texto="El código, el estado y las fechas de cierre se calculan solos."
        alCancelar={() => void navegar(`/proyecto/${nc.id}`, { replace: true, state })}
        alGrabar={grabar}
      />
      {pregunta && (
        <PerderControl
          onSi={() => {
            setPregunta(undefined);
            formulario.grabar(pregunta);
          }}
          onNo={() => setPregunta(undefined)}
        />
      )}
    </form>
  );
}

/** El formulario de los datos generales, en la ficha. */
export function Edicion({ me, nc }: { me: Me; nc: FichaNc }) {
  const borrada = nc.estado === "BORRADA";
  const opciones = useOpcionesAlta();
  // Se pide cada vez que se abre y no se refresca sola: lo escrito parte de lo que se leyó.
  const edicion = useQuery({
    queryKey: ["edicion-nc", nc.id],
    queryFn: ({ signal }) => fetchEdicionNc(nc.id, signal),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    enabled: !borrada,
  });
  // Si la borran con el formulario abierto, lo escrito sigue ahí: al grabar lo dirá el servidor.
  if (borrada && !edicion.data) return <NoSeEdita />;
  return (
    <>
      <Preparando
        consultas={[edicion, opciones]}
        caducada={false}
        fallo="No se ha podido preparar la edición."
      />
      {edicion.data && opciones.data && (
        <FormularioEdicion me={me} nc={nc} edicion={edicion.data} opciones={opciones.data} />
      )}
    </>
  );
}
