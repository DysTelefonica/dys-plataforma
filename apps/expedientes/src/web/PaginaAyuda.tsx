import { CentroAyuda } from "@dys/ui/CentroAyuda";
import { consultarTablero } from "@dys/ui/servicios-comunes";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router";
import type { Me } from "../shared/auth";
import {
  ARTICULOS_EXPEDIENTES,
  ETIQUETAS_ROL,
  NOVEDADES_EXPEDIENTES,
  rolDeAyuda,
  soporteExpedientes,
} from "./ayuda/catalogo";

export function PaginaAyuda({ me }: { me: Me }) {
  const location = useLocation();
  const estado = location.state as { desde?: unknown } | null;
  const rutaOrigen = typeof estado?.desde === "string" ? estado.desde : undefined;
  const rol = rolDeAyuda(me);
  const { data: tablero = false } = useQuery({
    queryKey: ["tablero", me.usuario.id],
    queryFn: () => consultarTablero("expedientes"),
    enabled: me.porLanzadera,
    retry: false,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
  });

  return (
    <CentroAyuda
      aplicacion="Expedientes"
      articulos={ARTICULOS_EXPEDIENTES}
      novedades={NOVEDADES_EXPEDIENTES}
      soporte={soporteExpedientes(tablero)}
      rol={rol}
      etiquetaRol={ETIQUETAS_ROL[rol]}
      rutaOrigen={rutaOrigen}
    />
  );
}
