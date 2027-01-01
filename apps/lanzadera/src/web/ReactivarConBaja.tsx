import type { BajaVista } from "../shared/personas";
import { avisosDeBaja } from "./editar";
import { fechaLegible } from "./ficha";
import { Icon } from "./Icon";

/** Lo que se enseña al confirmar que se reactiva a quien tiene fecha de baja: la fecha y sus consecuencias. */
export function ReactivarConBaja({ baja }: { baja: BajaVista }) {
  return (
    <div className="db">
      <div className="note amb" role="alert">
        <Icon nombre="alert" />
        <div>
          <b>Tiene fecha de baja: {fechaLegible(baja.fechaBaja)}.</b>
          {avisosDeBaja(baja).map((aviso) => (
            <p key={aviso} style={{ marginTop: 6 }}>
              {aviso}
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
