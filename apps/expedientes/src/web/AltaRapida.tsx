import type { ClaveEditable, RespuestaEntidad } from "../shared/entidades";
import { crearEntidad } from "./api";
import { FormularioEntidad } from "./EntidadesEdicion";

/** El nombre accesible del botón «+» de cada catálogo (con su género). */
export const ETIQUETA_ALTA: Record<ClaveEditable, string> = {
  comerciales: "Nuevo comercial",
  cpv: "Nuevo CPV",
  ejercitos: "Nuevo ejército",
  grados: "Nuevo grado de clasificación",
  lugares: "Nuevo lugar de ejecución",
  oficinas: "Nueva oficina de programa",
  organos: "Nuevo órgano de contratación",
  pecal: "Nueva PECAL",
  racs: "Nuevo RAC",
};

/*
 * Ventana del «+» de los combos de la ficha (`ComandoNuevaClasificacion_Click` y compañeros: abren el formulario
 * de alta del catálogo, `Form_FormExpedienteGeneral.cls:40-160` y `Form_FormExpedienteEntidades.cls:1080-1290`).
 * Es el mismo formulario y la misma llamada que el alta del Gestor de entidades, así que los rechazos (nombre
 * vacío o repetido…) llegan con su mensaje del legacy dentro de la ventana, que se queda abierta sin escribir
 * nada. Cuando el alta se guarda se cierra la ventana y se avisa a quien la abrió (`RaiseEvent Alta`) para que
 * recargue su combo y elija la fila nueva; lo que haga a partir de ahí es cosa suya.
 */
export function AltaRapida({
  clave,
  actuando,
  onCreada,
  onCerrar,
}: {
  clave: ClaveEditable;
  actuando: boolean;
  onCreada: (fila: RespuestaEntidad) => void;
  onCerrar: () => void;
}) {
  return (
    <FormularioEntidad
      clave={clave}
      fila={null}
      onCerrar={onCerrar}
      onGuardar={async (cuerpo) => {
        const fila = await crearEntidad(clave, cuerpo, actuando);
        onCerrar();
        onCreada(fila);
        return fila;
      }}
    />
  );
}
