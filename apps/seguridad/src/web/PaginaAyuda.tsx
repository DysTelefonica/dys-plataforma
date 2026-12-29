import { CentroAyuda } from "@dys/ui/CentroAyuda";
import { useLocation } from "react-router";
import type { Me } from "../shared/me";
import { ARTICULOS_SEGURIDAD, NOVEDADES_SEGURIDAD, soporteSeguridad } from "./ayuda/catalogo";

const ROLES: Record<Me["rol"], string> = {
  administrador: "Administrador",
  miembro: "Miembro de Seguridad",
};

export function PaginaAyuda({ me }: { me: Me }) {
  const location = useLocation();
  const estado = location.state as { desde?: unknown } | null;
  const rutaOrigen = typeof estado?.desde === "string" ? estado.desde : undefined;

  return (
    <CentroAyuda
      aplicacion="Seguridad"
      articulos={ARTICULOS_SEGURIDAD}
      novedades={NOVEDADES_SEGURIDAD}
      soporte={soporteSeguridad(me.tablero)}
      rol={me.rol}
      etiquetaRol={ROLES[me.rol]}
      rutaOrigen={rutaOrigen}
    />
  );
}
