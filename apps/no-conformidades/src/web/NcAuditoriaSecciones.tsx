import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { CampoNcAuditoria, ValoresNcAuditoria } from "../shared/escritura-nc-auditoria";
import type { Datos } from "./alta";
import { fetchOpcionesAltaNc } from "./api-auditorias";
import { type Ajeno, Campo, ListaOTexto, SiNo } from "./NuevaCampos";
import { ETIQUETAS_NC, elegirAccion, type ListasNc } from "./reglas-nc-auditoria";

/** Lo que se elige en los formularios de una no conformidad de auditoría y en sus acciones. */
export const useOpcionesAltaNc = (enabled = true) =>
  useQuery({
    queryKey: ["opciones-alta-auditoria"],
    queryFn: ({ signal }) => fetchOpcionesAltaNc(signal),
    enabled,
  });

/** Un aviso que cambia con lo que se elige: también lo dicen los lectores de pantalla. */
const Aviso = ({ texto }: { texto: string | undefined }) => (
  <p className={texto ? "pendiente" : "sr"} role="status">
    {texto}
  </p>
);

/** Los datos generales de una no conformidad de auditoría: los del alta y los de la edición. */
export function SeccionesNc({
  datos,
  poner,
  listas,
  auditoria,
  ayudaTipo,
  tipoFijo,
  avisoNumero,
  avisoCierre,
  ajenos = {},
}: {
  datos: Datos<ValoresNcAuditoria>;
  poner: (cambios: Partial<ValoresNcAuditoria>) => void;
  listas: ListasNc;
  /** De qué auditoría es: se elige o se lee. */
  auditoria: ReactNode;
  ayudaTipo: string;
  tipoFijo?: boolean;
  avisoNumero?: string | undefined;
  avisoCierre: string | undefined;
  ajenos?: Partial<Record<CampoNcAuditoria, Ajeno>>;
}) {
  const { valores } = datos;
  const sinAccion = valores.requiereAccion === "No";
  /** Lo que se había contestado antes de decir que no requiere acciones. */
  const [control, setControl] = useState(valores.requiereControlEficacia);
  const campo = (c: CampoNcAuditoria) => ({
    ...datos,
    poner,
    campo: c,
    etiqueta: ETIQUETAS_NC[c],
    ajeno: ajenos[c],
  });
  const obligatorio = (c: CampoNcAuditoria) => ({ ...campo(c), obligatorio: true as const });
  return (
    <>
      <section className="card panel" aria-labelledby="alta-que">
        <h2 id="alta-que">Qué se ha encontrado</h2>
        <div className="columnas">
          {auditoria}
          <div>
            <Campo
              {...obligatorio("tipo")}
              opciones={listas.tipo}
              ayuda={ayudaTipo}
              fijo={tipoFijo}
            />
            <Aviso texto={avisoNumero} />
          </div>
        </div>
        <Campo {...obligatorio("descripcion")} tipo="lineas" />
        <Campo {...obligatorio("causa")} tipo="lineas" />
        <div className="columnas">
          <ListaOTexto
            {...obligatorio("puntoNorma")}
            opciones={listas.puntoNorma}
            otro="Otro: escribirlo"
            etiquetaOtro="Punto de la norma nuevo"
            ayudaOtro="Se añade a la lista para las siguientes."
          />
          <ListaOTexto
            {...obligatorio("responsable")}
            opciones={listas.responsable}
            otro="Otra persona: escribir su nombre"
            etiquetaOtro="Nombre del responsable"
          />
          <Campo {...obligatorio("fechaApertura")} tipo="date" />
        </div>
      </section>
      <section className="card panel" aria-labelledby="alta-acciones">
        <h2 id="alta-acciones">Acciones correctivas</h2>
        <SiNo
          {...campo("requiereAccion")}
          pregunta={ETIQUETAS_NC.requiereAccion}
          obligatorio
          elegir={(a) => {
            if (a === valores.requiereAccion) return;
            if (a === "No") setControl(valores.requiereControlEficacia);
            poner(elegirAccion(a, a === "No" ? "" : control));
          }}
        />
        <Aviso texto={avisoCierre} />
        {sinAccion && <Campo {...obligatorio("motivoNoAccion")} tipo="lineas" />}
      </section>
      <section className="card panel" aria-labelledby="alta-control">
        <h2 id="alta-control">Control de eficacia</h2>
        <SiNo
          {...campo("requiereControlEficacia")}
          pregunta={ETIQUETAS_NC.requiereControlEficacia}
          obligatorio
          soloNo={sinAccion}
          ayuda={
            sinAccion
              ? "Si no requiere acciones correctivas, tampoco requiere control de eficacia."
              : undefined
          }
          elegir={(a) => poner({ requiereControlEficacia: a })}
        />
        {valores.requiereControlEficacia === "Sí" && (
          <div className="columnas">
            <Campo {...campo("fechaPrevistaControlEficacia")} tipo="date" />
            <Campo
              {...campo("controlEficacia")}
              ayuda="Detalle la forma de comprobarlo. Puede dejarlo para más adelante."
              tipo="lineas"
            />
          </div>
        )}
        {valores.requiereControlEficacia === "No" && (
          <Campo {...obligatorio("motivoNoRequiereControlEficacia")} tipo="lineas" />
        )}
      </section>
    </>
  );
}
