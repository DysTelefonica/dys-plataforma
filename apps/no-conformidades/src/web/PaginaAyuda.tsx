import { CentroAyuda } from "@dys/ui/CentroAyuda";
import { useLocation } from "react-router";
import type { Me } from "../shared/me";
import {
  ARTICULOS_NO_CONFORMIDADES,
  NOVEDADES_NO_CONFORMIDADES,
  soporteNoConformidades,
} from "./ayuda/catalogo";
import { Pendientes } from "./pendientes/Pendientes";

const ROLES: Record<Me["rol"], string> = {
  administrador: "Administrador",
  calidad: "Calidad",
  tecnico: "Técnico",
};

export function PaginaAyuda({ me }: { me: Me }) {
  const location = useLocation();
  const estado = location.state as { desde?: unknown } | null;
  const rutaOrigen = typeof estado?.desde === "string" ? estado.desde : undefined;

  return (
    <>
      <CentroAyuda
        aplicacion="No Conformidades"
        articulos={ARTICULOS_NO_CONFORMIDADES}
        novedades={NOVEDADES_NO_CONFORMIDADES}
        soporte={soporteNoConformidades(me.tablero)}
        rol={me.rol}
        etiquetaRol={ROLES[me.rol]}
        rutaOrigen={rutaOrigen}
      />
      <Pendientes etiqueta="Otra ayuda" lugar="ayuda" rol={me.rol} />
    </>
  );
}
