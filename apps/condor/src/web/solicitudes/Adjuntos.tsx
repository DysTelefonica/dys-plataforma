import type { AdjuntoSolicitud } from "../../shared/adjuntos";
import { rutaAdjunto } from "../api";
import { Descargar } from "../Descargar";
import { o } from "./formato";
import { libre, Tabla } from "./Historial";

/** `AdjuntosServicio.cls:405` at 26be0a2. */
function etapaDe({ etapa, etapaNombre }: AdjuntoSolicitud): string {
  const esNumero = etapa?.trim() && !Number.isNaN(Number(etapa));
  return etapaNombre ?? (esNumero ? `Estado ID ${etapa}` : o(etapa));
}

/** List of `frmGestionAdjuntos` (`frmGestionAdjuntos.cls:222` at 26be0a2), newest first. */
export function Adjuntos({ id, adjuntos }: { id: string; adjuntos: AdjuntoSolicitud[] }) {
  if (adjuntos.length === 0) return <p className="sub">No hay adjuntos.</p>;
  return (
    <Tabla
      nombre="Adjuntos"
      columnas={["Nombre", "Tipo", "Etapa", "Descripción"]}
      filas={adjuntos.map((a) => ({
        clave: a.id,
        celdas: [
          a.nombre.trim() ? (
            <Descargar key="nombre" ruta={rutaAdjunto(id, a.id)}>
              <span className="sr">Descargar </span>
              {libre(a.nombre)}
            </Descargar>
          ) : (
            "Sin nombre"
          ),
          o(a.tipo),
          etapaDe(a),
          libre(a.descripcion),
        ],
      }))}
    />
  );
}
