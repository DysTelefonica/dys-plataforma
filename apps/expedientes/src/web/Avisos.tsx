import { Campana } from "@dys/ui/Campana";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchAvisos, marcarAvisoLeido } from "./api";

/** La campana de la cabecera con los avisos de esta aplicación. */
export function Avisos() {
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
  return (
    <Campana
      datos={data}
      leyendo={leer.isPending}
      falla={leer.isError}
      onLeer={(id) => leer.mutate(id)}
    />
  );
}
