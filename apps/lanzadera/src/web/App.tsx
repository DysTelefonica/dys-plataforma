import { useQuery } from "@tanstack/react-query";
import { Route, Routes } from "react-router";
import { fetchMe } from "./api";
import { Historial } from "./Historial";
import { Home } from "./Home";
import { Layout } from "./Layout";
import { Login } from "./Login";
import { Personas } from "./Personas";

export function App() {
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });

  if (me.isPending) return <p className="sr">Cargando…</p>;
  if (me.isError) return <p className="cargando">Servidor no disponible</p>;
  if (!me.data) return <Login />;
  const datos = me.data;
  return (
    <Layout me={datos}>
      <Routes>
        <Route path="/admin/personas" element={<Personas me={datos} />} />
        <Route path="/admin/suplantaciones" element={<Historial me={datos} />} />
        <Route path="*" element={<Home me={datos} />} />
      </Routes>
    </Layout>
  );
}
