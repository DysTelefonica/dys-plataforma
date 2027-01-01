import { CentroAyuda } from "@dys/ui/CentroAyuda";
import { useLocation } from "react-router";
import type { Me } from "../shared/me";
import { ARTICULOS_APGEDYS, NOVEDADES_APGEDYS, soporteApgedys } from "./ayuda/catalogo";
import { ROLES_APGEDYS } from "./secciones";

export function PaginaAyuda({ me }: { me: Me }) {
  const location = useLocation();
  const estado = location.state as { desde?: unknown } | null;
  const rutaOrigen = typeof estado?.desde === "string" ? estado.desde : undefined;

  return (
    <CentroAyuda
      aplicacion="APGEDYS"
      articulos={ARTICULOS_APGEDYS}
      novedades={NOVEDADES_APGEDYS}
      soporte={soporteApgedys(me.tablero)}
      rol={me.rol}
      etiquetaRol={ROLES_APGEDYS[me.rol]}
      rutaOrigen={rutaOrigen}
    />
  );
}
