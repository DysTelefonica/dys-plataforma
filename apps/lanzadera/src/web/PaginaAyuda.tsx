import { CentroAyuda } from "@dys/ui/CentroAyuda";
import { useLocation } from "react-router";
import type { Me } from "../shared/auth";
import {
  ARTICULOS_LANZADERA,
  ETIQUETAS_ROL,
  NOVEDADES_LANZADERA,
  rolDeAyuda,
  soporteLanzadera,
} from "./ayuda/catalogo";

export function PaginaAyuda({ me }: { me: Me }) {
  const location = useLocation();
  const estado = location.state as { desde?: unknown } | null;
  const rutaOrigen = typeof estado?.desde === "string" ? estado.desde : undefined;
  const rol = rolDeAyuda(me);

  return (
    <CentroAyuda
      aplicacion="Lanzadera"
      articulos={ARTICULOS_LANZADERA}
      novedades={NOVEDADES_LANZADERA}
      soporte={soporteLanzadera()}
      rol={rol}
      etiquetaRol={ETIQUETAS_ROL[rol]}
      rutaOrigen={rutaOrigen}
    />
  );
}
