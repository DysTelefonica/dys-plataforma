import { useNavigate } from "react-router";
import type { ResumenSalida, SuplantacionActiva } from "../shared/suplantacion";
import { mmss } from "./Banner";
import { Dialogo } from "./Dialogo";

export type Salida =
  | { tipo: "salida"; resumen: ResumenSalida }
  | { tipo: "caducada"; suplantacion: SuplantacionActiva };

/** Resumen al terminar la sesión: por decisión propia («Salir») o porque se agotó el tiempo. */
export function DialogoSalida({ salida, onCerrar }: { salida: Salida; onCerrar: () => void }) {
  const navigate = useNavigate();
  const resumen = salida.tipo === "salida" ? salida.resumen : null;
  const actor = resumen?.actor ?? (salida.tipo === "caducada" ? salida.suplantacion.actor : null);
  const sujeto =
    resumen?.sujeto ?? (salida.tipo === "caducada" ? salida.suplantacion.sujeto : null);
  const motivo = resumen?.motivo ?? (salida.tipo === "caducada" ? salida.suplantacion.motivo : "");
  const primero = sujeto?.nombre.split(" ")[0];

  function ir(ruta: string) {
    onCerrar();
    navigate(ruta);
  }

  return (
    <Dialogo
      icono="check"
      titulo={resumen ? `Has salido de la vista de ${primero}` : "Sesión terminada"}
      descripcion={
        resumen
          ? "La sesión ha terminado y queda en el historial."
          : "Se ha agotado el tiempo: la sesión ha terminado y queda en el historial."
      }
      onCerrar={onCerrar}
    >
      <div className="db">
        <dl className="kv">
          <dt>Persona</dt>
          <dd>{sujeto?.nombre}</dd>
          <dt>Actor real</dt>
          <dd>{actor?.nombre}</dd>
          <dt>Motivo</dt>
          <dd>{motivo}</dd>
          {resumen && (
            <>
              <dt>Duración</dt>
              <dd className="num">{mmss(resumen.duracionSegundos)}</dd>
              <dt>Aplicaciones abiertas</dt>
              <dd>
                {resumen.aplicacionesAbiertas.length > 0
                  ? resumen.aplicacionesAbiertas.map((a) => a.nombre).join(", ")
                  : "Ninguna"}
              </dd>
              <dt>Escrituras hechas</dt>
              <dd className="num">{resumen.escrituras}</dd>
            </>
          )}
          <dt>Registro</dt>
          <dd>Guardado en el historial de suplantaciones</dd>
        </dl>
        <div className="acts">
          <button className="btn pri" type="button" onClick={() => ir("/admin/personas")}>
            Volver a las personas
          </button>
          <button className="btn" type="button" onClick={() => ir("/admin/suplantaciones")}>
            Ver el historial
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
