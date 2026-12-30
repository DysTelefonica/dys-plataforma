import { CentroAyuda } from "@dys/ui/CentroAyuda";
import { useLocation } from "react-router";
import type { Me } from "../shared/me";
import { ARTICULOS_HPS, NOVEDADES_HPS, soporteHps } from "./ayuda/catalogo";

const ROLES: Record<Me["rol"], string> = {
  administrador: "Administrador",
  calidad: "Calidad (solo lectura)",
};

export function PaginaAyuda({ me }: { me: Me }) {
  const location = useLocation();
  const estado = location.state as { desde?: unknown } | null;
  const rutaOrigen = typeof estado?.desde === "string" ? estado.desde : undefined;

  return (
    <CentroAyuda
      aplicacion="HPS"
      articulos={ARTICULOS_HPS}
      novedades={NOVEDADES_HPS}
      soporte={soporteHps(me.tablero)}
      rol={me.rol}
      etiquetaRol={ROLES[me.rol]}
      rutaOrigen={rutaOrigen}
    />
  );
}
