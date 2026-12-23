import type { Me } from "../shared/auth";
import { Icon } from "./Icon";

/** En «Ver como» el servidor rechaza toda escritura; la interfaz lo deja ver en cada acción de escritura. */
export const enSoloLectura = (me: Me) => me.suplantacion?.modo === "ver";

export const explicacionBloqueo = (accion: string) =>
  `Bloqueado: estás en modo solo lectura («Ver como»). Las escrituras están bloqueadas, así que no puedes ${accion}.`;

/** Candado que marca una acción de escritura bloqueada. */
export function Candado() {
  return (
    <span className="wl" aria-hidden="true">
      <Icon nombre="lock" tam="sm" />
    </span>
  );
}
