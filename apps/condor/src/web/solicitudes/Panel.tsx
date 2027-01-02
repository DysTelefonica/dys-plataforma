import type { Me } from "../../shared/me";
import type { ResumenSolicitud } from "../../shared/solicitud";
import { pendientesDe } from "../pendientes/lista";
import { Pendientes } from "../pendientes/Pendientes";
import { o } from "./formato";

/** Parts of the record that the panel takes to. */
export type Destino = "resumen" | "tiempos" | "adjuntos" | "datos";

type Props = {
  resumen: ResumenSolicitud;
  rol: Me["rol"];
  estado: number | null;
  /** Without knowing the phase, no pending action is announced yet. */
  faseConocida: boolean;
  ir: (destino: Destino) => void;
};

/** Left panel of `frmGestionSolicitud` at 26be0a2, with its groups and its captions. */
export function Panel({ resumen, rol, estado, faseConocida, ir }: Props) {
  const boton = (destino: Destino, nombre: string) => (
    <button type="button" className="btn sm pri" onClick={() => ir(destino)}>
      {nombre}
    </button>
  );
  const ofrecidas = pendientesDe({ lugar: "ficha", rol, estado }).map((p) => p.clave);
  /** The four buttons of the Access are always there: greyed where they do not apply. */
  const accion = (clave: string, nombre: string) => {
    if (!faseConocida) return null;
    if (!ofrecidas.includes(clave)) {
      return (
        <button type="button" className="btn sm" aria-disabled="true">
          {nombre}
        </button>
      );
    }
    return (
      <Pendientes
        etiqueta={`Acciones de la solicitud: ${nombre}`}
        lugar="ficha"
        rol={rol}
        estado={estado}
        filtro={(p) => p.clave === clave}
      />
    );
  };

  return (
    <div className="sol-panel">
      <h3>Estado actual</h3>
      <p className="sol-estado">{o(resumen.estado, "Desconocido")}</p>
      <h3>Acciones de flujo</h3>
      {accion("editar-pre-registro", "Editar Pre-registro")}
      {boton("resumen", "Ver Ficha Resumen")}
      {boton("tiempos", "Ver Tiempos")}
      <h3>Datos y documentos</h3>
      {boton("adjuntos", "Visor de Adjuntos")}
      {boton("datos", "Ver Datos")}
      <h3>Cancelación</h3>
      {accion("rechazar", "Rechazar CONDOR")}
      {accion("deshacer-rechazo", "Deshacer rechazo")}
      <div className="sol-eliminar">{accion("eliminar", "Eliminar Solicitud")}</div>
    </div>
  );
}
