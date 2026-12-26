import type { PropsCampana } from "@dys/ui/Campana";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchAvisos, marcarAvisoLeido } from "./api";

/** Los avisos de esta aplicación, para la campana de la cabecera. */
export function useAvisos(): PropsCampana {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["avisos"],
    queryFn: fetchAvisos,
    refetchInterval: 60_000,
  });
  const leer = useMutation({
    mutationFn: marcarAvisoLeido,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["avisos"] }),
  });
  return {
    datos: data,
    leyendo: leer.isPending,
    falla: leer.isError,
    onLeer: (id) => leer.mutate(id),
  };
}
