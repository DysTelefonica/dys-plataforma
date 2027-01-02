import { Navigate } from "react-router";
import type { Me } from "../shared/me";
import { seccionesPara } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";

/** The page of a menu entry: still without screens, it lists what it will have. */
export function PaginaSeccion({ ruta, rol }: { ruta: string; rol: Me["rol"] }) {
  const seccion = seccionesPara(rol).find((s) => s.ruta === ruta);
  if (!seccion) return <Navigate to="/" replace />;

  return (
    <>
      <h1>{seccion.titulo}</h1>
      <p className="intro">{seccion.descripcion}</p>
      <p className="note blu">
        Nada de esta pantalla funciona todavía: se muestra para saber qué tendrá.
      </p>
      <Pendientes ruta={ruta} rol={rol} />
    </>
  );
}
