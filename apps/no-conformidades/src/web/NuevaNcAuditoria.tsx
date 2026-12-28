import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { OpcionesNcAuditoria } from "../shared/auditorias";
import type {
  NcAuditoriaCreada,
  OpcionesAltaNcAuditoria,
  ValoresNcAuditoria,
} from "../shared/escritura-nc-auditoria";
import type { Me } from "../shared/me";
import { fetchOpcionesNcAuditoria } from "./api";
import { crearNcAuditoria } from "./api-auditorias";
import { conNombre } from "./definir-busqueda";
import type { EstadoHecho } from "./Hecho";
import { SeccionesNc, useOpcionesAltaNc } from "./NcAuditoriaSecciones";
import { Campo, Resumen } from "./NuevaCampos";
import { Barra, Fallo, Preparando } from "./NuevaMarco";
import {
  avisoCierre,
  CAMPOS_NC,
  comprobarAltaNc,
  esPuntoNuevo,
  listasNc,
  loCreado,
  type ValoresAltaNc,
  valoresInicialesNc,
} from "./reglas-nc-auditoria";
import { PreguntaAlSalir } from "./SinGrabar";
import { useFormulario } from "./useFormulario";

function Formulario({
  me,
  de,
  auditorias,
  opciones,
}: {
  me: Me;
  /** La auditoría desde la que se viene; "" si hay que elegirla. */
  de: string;
  auditorias: OpcionesNcAuditoria["auditorias"];
  opciones: OpcionesAltaNcAuditoria;
}) {
  const navegar = useNavigate();
  const [inicial] = useState(() => valoresInicialesNc(de));
  type Envio = { auditoria: string; alta: ValoresNcAuditoria };
  const formulario = useFormulario<ValoresAltaNc, Envio, NcAuditoriaCreada>({
    me,
    inicial,
    comprobar: comprobarAltaNc,
    enviar: ({ auditoria, alta }) => crearNcAuditoria(me, auditoria, alta),
    alGrabar: (creada) => {
      const { auditoria, ...valores } = datos.valores;
      const nombre = auditorias.find((a) => String(a.id) === auditoria)?.nombre ?? "";
      const nuevo = esPuntoNuevo(valores.puntoNorma, opciones.puntosNorma);
      const hecho: EstadoHecho = {
        ...loCreado(creada, nombre, valores, nuevo),
        recienCreada: true,
      };
      void navegar(`/nc-auditoria/${creada.id}`, { replace: true, state: hecho });
    },
  });
  const { datos, poner, fallo, aviso } = formulario;

  const grabar = () => {
    if (!formulario.puede()) return;
    const { alta, errores } = comprobarAltaNc(datos.valores);
    if (alta) formulario.grabar({ auditoria: datos.valores.auditoria, alta });
    else formulario.rechazar(errores);
  };

  return (
    <form className="alta" noValidate onSubmit={(e) => e.preventDefault()}>
      {(fallo !== undefined || Object.keys(datos.errores).length > 0) && (
        <div ref={aviso} tabIndex={-1}>
          {fallo !== undefined ? (
            <Fallo error={fallo} />
          ) : (
            <Resumen {...datos} de={["auditoria", ...CAMPOS_NC]} />
          )}
        </div>
      )}
      <SeccionesNc
        datos={datos}
        poner={poner}
        listas={listasNc(opciones)}
        auditoria={
          <Campo
            {...datos}
            poner={poner}
            campo="auditoria"
            etiqueta="Auditoría"
            opciones={conNombre(auditorias)}
            fijo={de !== ""}
            obligatorio
          />
        }
        ayudaTipo="El número será el siguiente de su tipo en esta auditoría."
        avisoCierre={avisoCierre("", datos.valores.requiereAccion, 0)}
      />
      <Barra
        formulario={formulario}
        texto="Después se añaden acciones, notas y documentos."
        alCancelar={() => void navegar("/auditorias")}
        alGrabar={grabar}
      />
    </form>
  );
}

/** «Nueva NC de auditoría». La auditoría va en la dirección si se viene de ella. */
export function NuevaNcAuditoria({ me, caducada }: { me: Me; caducada: boolean }) {
  const [params] = useSearchParams();
  const opciones = useOpcionesAltaNc();
  const listas = useQuery({
    queryKey: ["opciones-nc-auditoria"],
    queryFn: ({ signal }) => fetchOpcionesNcAuditoria(signal),
  });
  const pedida = params.get("auditoria");
  // Una que ya no existe hay que elegirla otra vez.
  const de = listas.data?.auditorias.some((a) => String(a.id) === pedida) ? (pedida ?? "") : "";
  return (
    <>
      <p>
        <Link to="/auditorias">Volver a las auditorías</Link>
      </p>
      <div className="ph">
        <div>
          <p className="sub">No conformidades de auditoría</p>
          <h1>Alta de no conformidad de auditoría</h1>
          <p className="sub">
            Los datos con <span className="req-m">*</span> son obligatorios. El número se pone solo
            al grabar.
          </p>
        </div>
      </div>
      <Preparando
        consultas={[opciones, listas]}
        caducada={caducada}
        fallo="No se ha podido preparar el alta."
      />
      {opciones.data && listas.data && (
        <PreguntaAlSalir>
          <Formulario
            me={me}
            de={de}
            auditorias={listas.data.auditorias}
            opciones={opciones.data}
          />
        </PreguntaAlSalir>
      )}
    </>
  );
}
