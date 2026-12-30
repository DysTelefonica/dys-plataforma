import { CentroAyuda } from "@dys/ui/CentroAyuda";
import { useLocation } from "react-router";
import type { Me } from "../shared/me";
import { ARTICULOS_CONDOR, NOVEDADES_CONDOR, soporteCondor } from "./ayuda/catalogo";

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
      aplicacion="Condor"
      articulos={ARTICULOS_CONDOR}
      novedades={NOVEDADES_CONDOR}
      soporte={soporteCondor(me.tablero)}
      rol={me.rol}
      etiquetaRol={ROLES[me.rol]}
      rutaOrigen={rutaOrigen}
    />
  );
}
