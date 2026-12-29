import { CentroAyuda } from "@dys/ui/CentroAyuda";
import { useLocation } from "react-router";
import type { Me } from "../shared/me";
import {
  ARTICULOS_GESTION_RIESGOS,
  NOVEDADES_GESTION_RIESGOS,
  soporteGestionRiesgos,
} from "./ayuda/catalogo";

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
    <CentroAyuda
      aplicacion="Gestión de Riesgos"
      articulos={ARTICULOS_GESTION_RIESGOS}
      novedades={NOVEDADES_GESTION_RIESGOS}
      soporte={soporteGestionRiesgos(me.tablero)}
      rol={me.rol}
      etiquetaRol={ROLES[me.rol]}
      rutaOrigen={rutaOrigen}
    />
  );
}
