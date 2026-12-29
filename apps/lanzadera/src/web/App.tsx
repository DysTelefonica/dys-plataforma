import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Route, Routes } from "react-router";
import type { Me } from "../shared/auth";
import { Aplicaciones } from "./Aplicaciones";
import { fetchMe } from "./api";
import { Historial } from "./Historial";
import { Home } from "./Home";
import { Layout } from "./Layout";
import { Login } from "./Login";
import { Perfil } from "./Perfil";
import { Personas } from "./Personas";
import { SesionCaducada } from "./SesionCaducada";
import { Tokens } from "./Tokens";

const PaginaAyuda = lazy(() =>
  import("./PaginaAyuda").then((modulo) => ({ default: modulo.PaginaAyuda })),
);

export function App() {
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  // La última persona con sesión en esta página: si caduca, la página sigue montada debajo del acceso.
  const [ultima, setUltima] = useState<Me | null>(null);
  if (me.data && me.data !== ultima) setUltima(me.data);
  const datos = me.data ?? ultima;

  if (me.isPending) return <p className="sr">Cargando…</p>;
  // Un fallo pasajero del servidor tampoco quita la página.
  if (me.isError && !datos) return <p className="cargando">Servidor no disponible</p>;
  if (!datos) return <Login />;
  return (
    <Layout me={datos}>
      <Routes>
        <Route path="/admin/personas" element={<Personas me={datos} />} />
        <Route path="/admin/aplicaciones" element={<Aplicaciones me={datos} />} />
        <Route path="/perfil" element={<Perfil me={datos} />} />
        <Route path="/tokens" element={<Tokens me={datos} />} />
        <Route path="/admin/suplantaciones" element={<Historial me={datos} />} />
        <Route
          path="/ayuda"
          element={
            <Suspense fallback={<p role="status">Cargando ayuda…</p>}>
              <PaginaAyuda me={datos} />
            </Suspense>
          }
        />
        <Route path="*" element={<Home me={datos} />} />
      </Routes>
      {me.data === null && <SesionCaducada anterior={datos} />}
    </Layout>
  );
}
