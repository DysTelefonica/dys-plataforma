import { useQuery } from "@tanstack/react-query";
import { fetchMe } from "./api";
import { Home } from "./Home";
import { Login } from "./Login";

export function App() {
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });

  if (me.isPending) return <p className="sr">Cargando…</p>;
  if (me.isError) return <p className="cargando">Servidor no disponible</p>;
  return me.data ? <Home me={me.data} /> : <Login />;
}
