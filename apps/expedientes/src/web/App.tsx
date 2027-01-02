import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useState } from "react";
import { Route, Routes } from "react-router";
import { AltaExpediente } from "./AltaExpediente";
import { AvisoSesion, SinEntrar } from "./AvisoSesion";
import { fetchMe, vigilarRechazos } from "./api";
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
import { PaginaPantalla } from "./PaginaPantalla";
import { Personas } from "./Personas";

const PaginaAyuda = lazy(() =>
  import("./PaginaAyuda").then((modulo) => ({ default: modulo.PaginaAyuda })),
);

export function App() {
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });

  const queryClient = useQueryClient();
  const porLanzadera = me.data?.porLanzadera ?? false;
  const [caducada, setCaducada] = useState(false);

  // Con el pase, la sesión y la suplantación cambian fuera de esta página: se nota en un rechazo.
  useEffect(() => {
    if (!porLanzadera) return;
    return vigilarRechazos((status, escritura) => {
      if (status === 401) setCaducada(true);
      // Solo escrituras: un 403 del propio `/api/me` lo volvería a pedir sin fin.
      if (escritura && (status === 403 || status === 428))
        void queryClient.invalidateQueries({ queryKey: ["me"] });
    });
  }, [porLanzadera, queryClient]);

  if (me.isPending) return <p className="sr">Cargando…</p>;
  // Si ya se había entrado, un fallo al volver a preguntar no cierra la pantalla: puede haber algo sin guardar.
  if (me.isError && !me.data) return <SinEntrar error={me.error} />;
  if (!me.data) return <Login />;
  const datos = me.data;
  return (
    <Layout me={datos}>
      <Routes>
        {!porLanzadera && <Route path="/admin/personas" element={<Personas me={datos} />} />}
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
        <Route path="/expedientes/:id" element={<Expediente me={datos} />} />
        <Route path="/pantallas/:clave" element={<PaginaPantalla me={datos} />} />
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
      {porLanzadera && <AvisoSesion usuario={datos.usuario} caducada={caducada} />}
    </Layout>
  );
}
