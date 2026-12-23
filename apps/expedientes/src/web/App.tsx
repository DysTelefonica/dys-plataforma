import { useQuery } from "@tanstack/react-query";
import { Route, Routes } from "react-router";
import { AltaExpediente } from "./AltaExpediente";
import { fetchMe } from "./api";
import { Bandeja } from "./Bandeja";
import { Busqueda } from "./Busqueda";
import { BusquedaTecnica } from "./BusquedaTecnica";
import { Catalogo } from "./Catalogo";
import { CatalogoResultados } from "./CatalogoResultados";
import { Entidades } from "./Entidades";
import { Expediente } from "./Expediente";
import { GestorE2e } from "./GestorE2e";
import { Home } from "./Home";
import { InformeTarea } from "./InformeTarea";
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
        <Route path="/bandeja" element={<Bandeja me={datos} />} />
        <Route path="/catalogo" element={<Catalogo me={datos} />} />
        <Route path="/catalogo/resultados" element={<CatalogoResultados me={datos} />} />
        <Route path="/e2e" element={<GestorE2e me={datos} />} />
        <Route path="/tareas/:tipo/informe" element={<InformeTarea me={datos} />} />
        <Route path="/entidades" element={<Entidades me={datos} />} />
        <Route path="/entidades/:clave" element={<Entidades me={datos} />} />
        <Route path="/expedientes" element={<Busqueda me={datos} />} />
        <Route path="/expedientes/tecnico" element={<BusquedaTecnica me={datos} />} />
        <Route path="/expedientes/nuevo" element={<AltaExpediente me={datos} />} />
        <Route path="/expedientes/:id" element={<Expediente />} />
        <Route path="*" element={<Home me={datos} />} />
      </Routes>
    </Layout>
  );
}
