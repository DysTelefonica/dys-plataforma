import type { ConfirmacionPendiente, PropsCampana } from "@dys/ui/Campana";
import type { ServiciosComunes } from "@dys/ui/servicios-comunes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Me } from "../shared/auth";
import { fetchAvisos, marcarAvisoLeido } from "./api";
import {
  type AccionConfirmacion,
  consultaDeConfirmaciones,
  mensajeErrorConfirmacion,
  resolverConfirmacion,
} from "./confirmaciones";

/** Los avisos y las confirmaciones pendientes para la campana de la cabecera. */
export function useAvisos(me: Me, servicios: ServiciosComunes): PropsCampana {
  const queryClient = useQueryClient();
  const suplantando = me.suplantacion !== null;
  const [errorConfirmacion, setErrorConfirmacion] = useState<string | null>(null);

  // Al cambiar de persona o entrar/salir de suplantación, se descarta cualquier error previo.
  const contexto = `${me.usuario.id}:${suplantando ? "1" : "0"}`;
  const [contextoPrevio, setContextoPrevio] = useState(contexto);
  if (contexto !== contextoPrevio) {
    setContextoPrevio(contexto);
    if (errorConfirmacion !== null) setErrorConfirmacion(null);
  }

  const { data } = useQuery({
    queryKey: ["avisos"],
    queryFn: fetchAvisos,
    refetchInterval: 60_000,
  });
  const leer = useMutation({
    mutationFn: marcarAvisoLeido,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["avisos"] }),
  });

  const confirmacionesQuery = useQuery(consultaDeConfirmaciones(me, servicios));
  const resolver = useMutation({
    mutationFn: ({ item, accion }: { item: ConfirmacionPendiente; accion: AccionConfirmacion }) =>
      resolverConfirmacion(item, accion),
    onMutate: () => {
      setErrorConfirmacion(null);
    },
    onSuccess: () => {
      setErrorConfirmacion(null);
      void queryClient.invalidateQueries({ queryKey: ["confirmaciones"] });
      void queryClient.invalidateQueries({ queryKey: ["avisos"] });
    },
    onError: (error, { accion }) => {
      setErrorConfirmacion(mensajeErrorConfirmacion(error, accion));
      void queryClient.invalidateQueries({ queryKey: ["confirmaciones"] });
    },
  });

  return {
    datos: data,
    leyendo: leer.isPending,
    falla: leer.isError,
    onLeer: (id) => leer.mutate(id),
    confirmaciones: suplantando ? [] : (confirmacionesQuery.data ?? []),
    onConfirmar: (item) => resolver.mutate({ item, accion: "confirmar" }),
    onRechazar: (item) => resolver.mutate({ item, accion: "rechazar" }),
    resolviendoClave: resolver.isPending ? (resolver.variables?.item.clave ?? null) : null,
    errorConfirmacion,
  };
}
