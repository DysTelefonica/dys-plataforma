import { iniciarTema } from "@dys/ui/tema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@dys/ui/variables.css";
import "@dys/ui/comun.css";
import { App } from "./App";
import { aplicacionDeLaDireccion } from "./aplicacionElegida";
import { leerRuta } from "./catalogo-ruta";
import { esRutaAyuda } from "./rutas";
import "./styles.css";

iniciarTema();

const root = document.getElementById("root");
if (!root) throw new Error("Falta #root");

const cliente = new QueryClient({
  // Al volver a la pestaña sí se recarga: es un gesto de la persona. Al volver la red, no: alargaría su sesión sola.
  defaultOptions: {
    queries: { retry: false, staleTime: 15_000, refetchOnReconnect: false },
    // Sin red, lo que escribe falla al momento: en pausa, se enviaría solo al volver la conexión, sin que la persona lo
    // supiera.
    mutations: { networkMode: "always" },
  },
});

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={cliente}>
      <App
        catalogo={leerRuta(window.location.pathname)}
        aplicacion={aplicacionDeLaDireccion(window.location.pathname)}
        ayuda={esRutaAyuda(window.location.pathname)}
      />
    </QueryClientProvider>
  </StrictMode>,
);
