import { useState } from "react";
import type { CampoAlta, ExpedienteElegible } from "../shared/alta-proyecto";
import {
  type CambioControl,
  cambioDeControl,
  type DatosAlta,
  ETIQUETAS,
  type Listas,
  type ValoresAlta,
} from "./alta";
import { Dialogo } from "./Dialogo";
import { type Ajeno, Campo, RequiereControl } from "./NuevaCampos";
import { Pendientes } from "./pendientes/Pendientes";

const DEL_EXPEDIENTE = "Lo pone el expediente. Se puede cambiar.";
const PROPUESTO = "No tenía: se propone el del expediente.";

/** Los datos generales de una no conformidad, menos el expediente: los del alta y los de la edición. */
export function Secciones({
  datos,
  poner,
  listas,
  expediente,
  fijos = [],
  ajenos = {},
  conservaPlan = false,
  propuestos = [],
}: {
  datos: DatosAlta;
  poner: (cambios: Partial<ValoresAlta>) => void;
  listas: Listas;
  expediente: ExpedienteElegible | undefined;
  /** Los que se ven, pero no se cambian: los de la original de una vinculada. */
  fijos?: CampoAlta[];
  ajenos?: Partial<Record<CampoAlta, Ajeno>>;
  /** Con «No», el plan escrito solo se oculta: se pregunta al grabar. */
  conservaPlan?: boolean;
  /** Los que no tenían a nadie y llevan el del expediente. */
  propuestos?: CampoAlta[];
}) {
  const [cambio, setCambio] = useState<CambioControl>();
  const { valores } = datos;
  const requiere = valores.requiereControlEficacia;
  const elegirControl = (a: CambioControl["a"]) => {
    if (a === "No" && conservaPlan) {
      poner({ requiereControlEficacia: a });
      return;
    }
    const nuevo = cambioDeControl(valores, a);
    if (nuevo.pregunta) setCambio(nuevo);
    else poner(nuevo.cambios);
  };
  const campo = (c: CampoAlta) => ({
    ...datos,
    poner,
    campo: c,
    etiqueta: ETIQUETAS[c],
    opciones: listas[c],
    fijo: fijos.includes(c),
    ajeno: ajenos[c],
  });
  const obligatorio = (c: CampoAlta) => ({
    ...campo(c),
    obligatorio: fijos.includes(c) ? undefined : (true as const),
  });
  return (
    <>
      <section className="card panel" aria-labelledby="alta-que">
        <h2 id="alta-que">Qué ha pasado</h2>
        <Campo {...obligatorio("descripcion")} tipo="lineas" />
        <Campo {...obligatorio("causa")} tipo="lineas" />
        <div className="columnas">
          <Campo {...obligatorio("idTipo")} />
          <Campo {...obligatorio("fechaApertura")} tipo="date" />
          <Campo {...obligatorio("detectadoPor")} />
          <Campo {...obligatorio("entidadResponsable")} />
        </div>
      </section>
      <section className="card panel" aria-labelledby="alta-responsables">
        <h2 id="alta-responsables">Responsables</h2>
        <div className="columnas">
          <Campo
            {...obligatorio("responsableCalidad")}
            ayuda={
              propuestos.includes("responsableCalidad")
                ? `${PROPUESTO} Se puede cambiar.`
                : DEL_EXPEDIENTE
            }
          />
          <Campo
            {...campo("jefeProyecto")}
            ayuda={
              fijos.includes("jefeProyecto")
                ? "Sale del expediente: cambia al elegir otro."
                : propuestos.includes("jefeProyecto")
                  ? `${PROPUESTO} Se puede cambiar.`
                  : DEL_EXPEDIENTE
            }
            falta={
              expediente !== undefined &&
              !valores.jefeProyecto &&
              "Falta, pero se puede grabar sin él."
            }
          />
        </div>
      </section>
      <section className="card panel" aria-labelledby="alta-control">
        <h2 id="alta-control">Control de eficacia</h2>
        <RequiereControl
          {...datos}
          elegir={elegirControl}
          fijo={fijos.includes("requiereControlEficacia")}
          ajeno={ajenos.requiereControlEficacia}
        />
        {requiere === "Sí" && (
          <div className="columnas">
            <Campo {...campo("fechaPrevistaControlEficacia")} tipo="date" />
            <Campo
              {...campo("controlEficacia")}
              ayuda="Detalle la forma de comprobarlo. Puede dejarlo para más adelante."
              tipo="lineas"
            />
          </div>
        )}
        {requiere === "No" && (
          <Campo {...obligatorio("motivoNoRequiereControlEficacia")} tipo="lineas" />
        )}
      </section>
      <section className="card panel" aria-labelledby="alta-otros">
        <h2 id="alta-otros">Otros datos</h2>
        <div className="datos">
          <Campo {...campo("vehiculo")} />
          <Campo {...campo("concesion")} />
          <Pendientes etiqueta="Riesgos asociados" lugar="formulario-proyecto" />
        </div>
      </section>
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
    </>
  );
}
