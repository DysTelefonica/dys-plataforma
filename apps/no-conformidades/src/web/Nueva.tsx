import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useBlocker, useNavigate } from "react-router";
import {
  type AltaProyecto,
  DETECTADO_POR,
  ENTIDADES_RESPONSABLES,
  type ExpedienteElegible,
  type OpcionesAlta,
  type PersonaElegible,
  textoDetectadoPor,
} from "../shared/alta-proyecto";
import type { Me } from "../shared/me";
import {
  CAMPOS_ALTA,
  type CambioControl,
  cambiarAlta,
  cambioDeControl,
  cambiosDeExpediente,
  comprobarAlta,
  type DatosAlta,
  type ErroresAlta,
  type ValoresAlta,
  valoresIniciales,
} from "./alta";
import { crearNcProyecto, ErrorApi, fetchOpcionesAlta } from "./api";
import { Dialogo } from "./Dialogo";
import { iguales } from "./definir-busqueda";
import { Campo, RequiereControl, Resumen } from "./NuevaCampos";
import { NuevaExpediente } from "./NuevaExpediente";
import { SesionCaducada } from "./SesionCaducada";

const personas = (xs: PersonaElegible[]) => xs.map((p) => ({ valor: p.valor, texto: p.nombre }));
/** Se guarda con la errata del Access, y se enseña bien escrito. */
const DETECTADO = DETECTADO_POR.map((valor) => ({
  valor,
  texto: textoDetectadoPor(valor),
}));

/** Lo que cuenta o enseña las no conformidades de proyecto: con una nueva, hay que pedirlo otra vez. */
const LISTAS = [
  "nc-proyecto",
  "opciones-nc",
  "seguimiento",
  "seguimiento-filtros",
  "inicio",
  "contador",
];

/** Por qué no se ha grabado, cuando no es por un campo. */
export function Fallo({ error }: { error: unknown }) {
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  if (estado === 401) return <SesionCaducada />;
  return (
    <p className="note red" role="alert">
      <b>{texto ?? "No ha llegado la respuesta del servidor."}</b>
      {!texto &&
        " Lo que ha escrito sigue aquí. Antes de grabar otra vez, compruebe en otra pestaña que la no conformidad no se ha creado."}
    </p>
  );
}

function Formulario({ me, opciones }: { me: Me; opciones: OpcionesAlta }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const [inicial] = useState(valoresIniciales);
  const [datos, setDatos] = useState<DatosAlta>({ valores: inicial, errores: {} });
  const [expediente, setExpediente] = useState<ExpedienteElegible>();
  const [cambio, setCambio] = useState<CambioControl>();
  const [fallo, setFallo] = useState<unknown>();
  const [rechazos, setRechazos] = useState(0);
  const aviso = useRef<HTMLDivElement>(null);
  /** Se sabe antes de volver a pintar: un doble clic no graba dos veces, y al terminar se sale sin preguntar. */
  const envio = useRef<"enviando" | "grabado">(undefined);
  const { mutate, isPending, isSuccess } = useMutation({
    mutationFn: (alta: AltaProyecto) => crearNcProyecto(me, alta),
    // Sin red, que falle y se diga, en vez de enviarlo solo cuando vuelva.
    networkMode: "always",
    onSuccess: () => {
      for (const clave of LISTAS) void cliente.invalidateQueries({ queryKey: [clave] });
    },
  });

  const { valores, errores } = datos;
  const viendo = me.suplantacion?.modo === "ver";
  const sucio = CAMPOS_ALTA.some((c) => valores[c] !== inicial[c]);
  const poner = (cambios: Partial<ValoresAlta>) => setDatos((d) => cambiarAlta(d, cambios));

  const salida = useBlocker(
    ({ currentLocation, nextLocation }) =>
      sucio && envio.current !== "grabado" && currentLocation.pathname !== nextLocation.pathname,
  );
  // Mientras graba no se sale: la no conformidad se crearía igual y nadie lo diría. Con la respuesta se abre o se dice.
  const retenida = salida.state === "blocked" && isPending;
  useEffect(() => {
    if (retenida) salida.reset?.();
  }, [retenida, salida]);
  useEffect(() => {
    if (!sucio) return;
    // Al cerrar o recargar pregunta el navegador, con su propio texto.
    const preguntar = (e: BeforeUnloadEvent) => {
      if (envio.current !== "grabado") e.preventDefault();
    };
    window.addEventListener("beforeunload", preguntar);
    return () => window.removeEventListener("beforeunload", preguntar);
  }, [sucio]);

  useEffect(() => {
    if (rechazos > 0) aviso.current?.focus();
  }, [rechazos]);
  const rechazar = (campos: ErroresAlta, error?: unknown) => {
    setDatos((d) => ({ ...d, errores: campos }));
    setFallo(error);
    setRechazos((veces) => veces + 1);
  };

  const grabar = () => {
    if (viendo || envio.current) return;
    const { alta, errores: faltan } = comprobarAlta(valores);
    if (!alta) {
      rechazar(faltan);
      return;
    }
    envio.current = "enviando";
    mutate(alta, {
      onSuccess: ({ id, codigo }) => {
        envio.current = "grabado";
        const hecho = `Registro correcto de la NC de Proyecto ${codigo}`;
        void navegar(`/proyecto/${id}`, { replace: true, state: { hecho } });
      },
      onError: (error) => {
        envio.current = undefined;
        const campos = (error instanceof ErrorApi && error.campos) || {};
        rechazar(campos, Object.keys(campos).length > 0 ? undefined : error);
      },
    });
  };

  const elegirControl = (a: CambioControl["a"]) => {
    const nuevo = cambioDeControl(valores, a);
    if (nuevo.pregunta) setCambio(nuevo);
    else poner(nuevo.cambios);
  };

  const campo = { ...datos, poner };
  const requiere = valores.requiereControlEficacia;
  const delExpediente = "Lo pone el expediente. Se puede cambiar.";
  return (
    <form className="alta" noValidate onSubmit={(e) => e.preventDefault()}>
      {(fallo !== undefined || Object.keys(errores).length > 0) && (
        <div ref={aviso} tabIndex={-1}>
          {fallo !== undefined ? <Fallo error={fallo} /> : <Resumen {...datos} />}
        </div>
      )}
      <NuevaExpediente
        calidad={opciones.calidad}
        elegido={expediente}
        errores={errores}
        alElegir={(elegido) => {
          setExpediente(elegido);
          poner(cambiosDeExpediente(elegido, opciones.calidad));
        }}
      />
      <section className="card panel" aria-labelledby="alta-que">
        <h2 id="alta-que">Qué ha pasado</h2>
        <Campo {...campo} campo="descripcion" etiqueta="Descripción" tipo="lineas" obligatorio />
        <Campo
          {...campo}
          campo="causa"
          etiqueta="Causa raíz y análisis"
          tipo="lineas"
          obligatorio
        />
        <div className="columnas">
          <Campo
            {...campo}
            campo="idTipo"
            etiqueta="Tipología"
            opciones={opciones.tipos.map((t) => ({ valor: t.id, texto: t.nombre }))}
            obligatorio
          />
          <Campo
            {...campo}
            campo="fechaApertura"
            etiqueta="Fecha de apertura"
            tipo="date"
            obligatorio
          />
          <Campo
            {...campo}
            campo="detectadoPor"
            etiqueta="Detectado por"
            opciones={DETECTADO}
            obligatorio
          />
          <Campo
            {...campo}
            campo="entidadResponsable"
            etiqueta="Entidad responsable"
            opciones={iguales(ENTIDADES_RESPONSABLES)}
            obligatorio
          />
        </div>
      </section>
      <section className="card panel" aria-labelledby="alta-responsables">
        <h2 id="alta-responsables">Responsables</h2>
        <div className="columnas">
          <Campo
            {...campo}
            campo="responsableCalidad"
            etiqueta="Responsable de Calidad"
            ayuda={delExpediente}
            opciones={personas(opciones.calidad)}
            obligatorio
          />
          <Campo
            {...campo}
            campo="jefeProyecto"
            etiqueta="Jefe de proyecto"
            ayuda={delExpediente}
            falta={
              expediente !== undefined &&
              !valores.jefeProyecto &&
              "Falta, pero se puede grabar sin él."
            }
            opciones={personas(opciones.jefes)}
          />
        </div>
      </section>
      <section className="card panel" aria-labelledby="alta-control">
        <h2 id="alta-control">Control de eficacia</h2>
        <RequiereControl {...datos} elegir={elegirControl} />
        {requiere === "Sí" && (
          <div className="columnas">
            <Campo
              {...campo}
              campo="fechaPrevistaControlEficacia"
              etiqueta="Fecha prevista del control de eficacia"
              tipo="date"
            />
            <Campo
              {...campo}
              campo="controlEficacia"
              etiqueta="Control de eficacia"
              ayuda="Detalle la forma de comprobarlo. Puede dejarlo para más adelante."
              tipo="lineas"
            />
          </div>
        )}
        {requiere === "No" && (
          <Campo
            {...campo}
            campo="motivoNoRequiereControlEficacia"
            etiqueta="Motivo de que no lo requiera"
            tipo="lineas"
            obligatorio
          />
        )}
      </section>
      <section className="card panel" aria-labelledby="alta-otros">
        <h2 id="alta-otros">Otros datos</h2>
        <div className="datos">
          <Campo {...campo} campo="vehiculo" etiqueta="Vehículo" />
          <Campo {...campo} campo="concesion" etiqueta="Condor" />
          <p>
            <b>Riesgos asociados:</b> Próximamente
          </p>
        </div>
      </section>
      <div className="card barra">
        <p className="sub" id="alta-barra">
          {viendo
            ? "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar."
            : "Nace en estado «Registrada». Después se añaden acciones, notas y documentos."}
        </p>
        <button
          type="button"
          className="btn"
          disabled={isPending || isSuccess}
          onClick={() => void navegar("/proyecto")}
        >
          Cancelar
        </button>
        <button
          type="button"
          className={viendo ? "btn" : "btn pri"}
          disabled={isPending || isSuccess}
          aria-disabled={viendo || undefined}
          aria-describedby="alta-barra"
          onClick={grabar}
        >
          {isPending ? "Grabando…" : "Grabar"}
        </button>
      </div>
      {cambio?.pregunta && (
        <Dialogo
          titulo={`¿Cambiar a «${cambio.a}»?`}
          texto={cambio.pregunta}
          si="Continuar"
          no="Dejarlo como está"
          onSi={() => {
            poner(cambio.cambios);
            setCambio(undefined);
          }}
          onNo={() => setCambio(undefined)}
        />
      )}
      {salida.state === "blocked" && !isPending && (
        <Dialogo
          titulo="Hay cambios sin grabar"
          texto="Si sale ahora, se pierde lo que ha escrito."
          si="Salir sin grabar"
          no="Seguir aquí"
          onSi={salida.proceed}
          onNo={salida.reset}
        />
      )}
    </form>
  );
}

/** «Nueva no conformidad» de proyecto. */
export function Nueva({ me, caducada }: { me: Me; caducada: boolean }) {
  const { data, error, refetch } = useQuery({
    queryKey: ["opciones-alta"],
    queryFn: ({ signal }) => fetchOpcionesAlta(signal),
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  return (
    <>
      <div className="ph">
        <div>
          <p className="sub">No conformidades de proyecto</p>
          <h1>Alta de no conformidad de proyecto</h1>
          <p className="sub">
            Los datos con <span className="req-m">*</span> son obligatorios. El código se pone solo
            al grabar.
          </p>
        </div>
      </div>
      {caducada || estado === 401 ? (
        <SesionCaducada />
      ) : (
        error &&
        !data && (
          <p className="note red" role="alert">
            <b>{texto ?? "No se ha podido preparar el alta."}</b>{" "}
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          </p>
        )
      )}
      {data ? (
        <Formulario me={me} opciones={data} />
      ) : (
        !error && !caducada && <p role="status">Cargando…</p>
      )}
    </>
  );
}
