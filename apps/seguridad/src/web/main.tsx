import { iniciarTema } from "@dys/ui/tema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import "@dys/ui/variables.css";
import "@dys/ui/comun.css";
import { App } from "./App";
import { CLAVE_RECUENTO_INALCANZABLES } from "./api";
import "./styles.css";

iniciarTema();

const root = document.getElementById("root");
if (!root) throw new Error("Falta #root");

const cliente = new QueryClient({
  // Refetch on tab focus (explicit user gesture), never on reconnect (would silently extend session).
  defaultOptions: {
    queries: { retry: false, staleTime: 15_000, refetchOnReconnect: false },
    // Without connection a save fails and says so, instead of waiting in silence.
    mutations: { networkMode: "always" },
  },
});
// Checking the whole storage is slow: its count is kept ten minutes, whichever page brings it.
cliente.setQueryDefaults(CLAVE_RECUENTO_INALCANZABLES, {
  staleTime: 10 * 60_000,
  gcTime: 10 * 60_000,
});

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
