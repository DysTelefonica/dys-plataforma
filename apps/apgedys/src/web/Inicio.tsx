import type { Me } from "../shared/me";

export function Inicio({ me }: { me: Me }) {
  return (
    <>
      <h1>Inicio</h1>
      <p className="intro">
        Bienvenido a APGEDYS, {me.nombre}. Esta aplicación unifica la gestión técnica y económica en
        una sola interfaz web.
      </p>
      <p className="note blu" role="status">
        <b>Fase 1 (solo lectura):</b> los tableros, buscadores y fichas de trabajo de los ámbitos
        técnico y económico se incorporarán en las siguientes entregas.
      </p>
    </>
  );
}
