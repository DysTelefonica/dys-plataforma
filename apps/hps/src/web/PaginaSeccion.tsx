import type { Me } from "../shared/me";
import { Apartados } from "./pendientes/Pendientes";
import { SECCIONES_HPS, SECCIONES_SOLICITUDES } from "./secciones";

/** The screen of a menu entry that the web does not have yet: what it will let a person do. */
export function PaginaSeccion({ ruta, me }: { ruta: string; me: Me }) {
  const entrada = [...SECCIONES_HPS, ...SECCIONES_SOLICITUDES].find((e) => e.ruta === ruta);
  if (!entrada?.pagina) return null;
  return (
    <>
      <h1>{entrada.nombre}</h1>
      <p className="intro">{entrada.descripcion}</p>
      <p className="note blu">
        Esta pantalla todavía no está disponible. Estas son las acciones que tendrá.
      </p>
      <Apartados lugar={entrada.pagina} rol={me.rol} />
    </>
  );
}
