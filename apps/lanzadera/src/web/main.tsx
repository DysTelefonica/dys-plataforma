import { iniciarTema } from "@dys/ui/tema";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import "@dys/ui/variables.css";
import "@dys/ui/comun.css";
import { Acceso } from "./Acceso";
import { App } from "./App";
import { esSinSesion } from "./api";
import "./styles.css";

// Si la sesión caduca con la página abierta, se vuelve a preguntar quién es: el acceso sale encima de la página y, al
// entrar, se sigue donde se estaba.
const alFallar = (error: unknown) => {
  if (esSinSesion(error)) void queryClient.invalidateQueries({ queryKey: ["me"] });
};
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: alFallar }),
  mutationCache: new MutationCache({ onError: alFallar }),
  defaultOptions: {
    queries: { retry: (fallos, error) => !esSinSesion(error) && fallos < 3 },
    // Sin red, lo que escribe falla al momento: en pausa, se enviaría solo al volver la conexión, sin que la persona lo
    // supiera.
    mutations: { networkMode: "always" },
  },
});
const root = document.getElementById("root");
if (!root) throw new Error("Falta #root");

// Aplica el tema guardado o del sistema de forma síncrona antes de pintar (sin script inline por CSP).
iniciarTema();

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/acceso" element={<Acceso />} />
          <Route path="*" element={<App />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
