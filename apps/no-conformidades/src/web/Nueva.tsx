import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { AltaCreada, AltaProyecto, OpcionesAlta } from "../shared/alta-proyecto";
import type { Me } from "../shared/me";
import { cambiosDeExpediente, comprobarAlta, listas, valoresIniciales } from "./alta";
import { crearNcProyecto, fetchOpcionesAlta } from "./api";
import { Resumen } from "./NuevaCampos";
import { NuevaExpediente } from "./NuevaExpediente";
import { Barra, Fallo, Preparando } from "./NuevaMarco";
import { Secciones } from "./NuevaSecciones";
import { PreguntaAlSalir } from "./SinGrabar";
import { useFormulario } from "./useFormulario";

/** Lo que se elige en los formularios de una no conformidad de proyecto. */
export const useOpcionesAlta = (enabled = true) =>
  useQuery({
    queryKey: ["opciones-alta"],
    queryFn: ({ signal }) => fetchOpcionesAlta(signal),
    enabled,
  });

function Formulario({ me, opciones }: { me: Me; opciones: OpcionesAlta }) {
  const navegar = useNavigate();
  const [inicial] = useState(valoresIniciales);
  const formulario = useFormulario({
    me,
    inicial,
    comprobar: comprobarAlta,
    enviar: (alta: AltaProyecto) => crearNcProyecto(me, alta),
    alGrabar: ({ id, codigo }: AltaCreada) => {
      const hecho = `Registro correcto de la NC de Proyecto ${codigo}`;
      void navegar(`/proyecto/${id}`, { replace: true, state: { hecho, recienCreada: true } });
    },
  });
  const { datos, poner, fallo, aviso, expediente, setExpediente } = formulario;

  const grabar = () => {
    if (!formulario.puede()) return;
    const { alta, errores } = comprobarAlta(datos.valores);
    if (alta) formulario.grabar(alta);
    else formulario.rechazar(errores);
  };

  return (
    <form className="alta" noValidate onSubmit={(e) => e.preventDefault()}>
      {(fallo !== undefined || Object.keys(datos.errores).length > 0) && (
        <div ref={aviso} tabIndex={-1}>
          {fallo !== undefined ? <Fallo error={fallo} /> : <Resumen {...datos} />}
        </div>
      )}
      <NuevaExpediente
        calidad={opciones.calidad}
        elegido={expediente}
        errores={datos.errores}
        alElegir={(elegido) => {
          setExpediente(elegido);
          poner(cambiosDeExpediente(elegido, opciones.calidad));
        }}
      />
      <Secciones datos={datos} poner={poner} listas={listas(opciones)} expediente={expediente} />
      <Barra
        formulario={formulario}
        texto="Nace en estado «Registrada». Después se añaden acciones, notas y documentos."
        alCancelar={() => void navegar("/proyecto")}
        alGrabar={grabar}
      />
    </form>
  );
}

/** «Nueva no conformidad» de proyecto. */
export function Nueva({ me, caducada }: { me: Me; caducada: boolean }) {
  const opciones = useOpcionesAlta();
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
      <Preparando
        consultas={[opciones]}
        caducada={caducada}
        fallo="No se ha podido preparar el alta."
      />
      {opciones.data && (
        <PreguntaAlSalir>
          <Formulario me={me} opciones={opciones.data} />
        </PreguntaAlSalir>
      )}
    </>
  );
}
