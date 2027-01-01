import { iniciarTema } from "@dys/ui/tema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import "@dys/ui/variables.css";
import "@dys/ui/comun.css";
import { App } from "./App";
import "./styles.css";

iniciarTema();

const root = document.getElementById("root");
if (!root) throw new Error("Falta #root");

const cliente = new QueryClient({
  // Al volver a la pestaña sí se recarga: es un gesto de la persona. Al volver la red, no: alargaría su sesión sola.
  defaultOptions: {
    queries: { retry: false, staleTime: 15_000, refetchOnReconnect: false },
    // Sin red, lo que escribe o descarga falla al momento: en pausa, se enviaría solo al volver la conexión, sin que la
    // persona lo supiera.
    mutations: { networkMode: "always" },
  },
});

// Las rutas están en `App`. Este tipo de enrutador es el que deja preguntar antes de salir de una pantalla.
const enrutador = createBrowserRouter([{ path: "*", element: <App /> }], {
  basename: import.meta.env.BASE_URL,
});

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={cliente}>
      <RouterProvider router={enrutador} />
    </QueryClientProvider>
  </StrictMode>,
);
