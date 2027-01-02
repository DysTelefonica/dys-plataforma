import { TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";
import type { Requisito } from "../../shared/requisitos";

/** The mark is a shape and the word is always there, for who cannot see it. */
const ESTADOS: Record<Requisito["estado"], { nombre: string; trazo: string }> = {
  cumplido: { nombre: "Cumplido", trazo: TRAZOS_COMUNES.check },
  pendiente: { nombre: "Pendiente", trazo: TRAZOS_COMUNES.x },
};

/** `GenerarChecklistHTML` (`WorkflowServicio.cls:3511` at 26be0a2). */
export function Requisitos({ requisitos }: { requisitos: Requisito[] }) {
  return (
    <ul className="sol-requisitos">
      {requisitos.map(({ clave, texto, estado }) => (
        <li key={clave} className={estado}>
          <Trazo d={ESTADOS[estado].trazo} tam="sm" />
          <span>{texto}</span> <span className="sr">{ESTADOS[estado].nombre}</span>
        </li>
      ))}
    </ul>
  );
}
