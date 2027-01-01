import type { Requisito } from "../../shared/requisitos";

const ESTADOS: Record<Requisito["estado"], { nombre: string; clase: string }> = {
  cumplido: { nombre: "Cumplido", clase: "b-grn" },
  pendiente: { nombre: "Pendiente", clase: "b-amb" },
  manual: { nombre: "Manual", clase: "b-gry" },
};

/** `GenerarChecklistHTML` (`WorkflowServicio.cls:3511` at 26be0a2), which has no third state for the manual ones. */
export function Requisitos({ requisitos }: { requisitos: Requisito[] }) {
  if (requisitos.length === 0) {
    return <p className="sub">No hay requisitos que mostrar en este estado.</p>;
  }
  return (
    <ul className="sol-requisitos">
      {requisitos.map(({ clave, texto, estado }) => (
        <li key={clave}>
          <span>{texto}</span>{" "}
          <span className={`badge ${ESTADOS[estado].clase}`}>{ESTADOS[estado].nombre}</span>
        </li>
      ))}
    </ul>
  );
}
