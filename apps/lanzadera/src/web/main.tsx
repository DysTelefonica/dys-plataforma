import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import "@dys/ui/variables.css";
import { Acceso } from "./Acceso";
import { App } from "./App";
import { esSinSesion } from "./api";
import "./styles.css";

// Si la sesión caduca con la página abierta, se vuelve a preguntar quién es: sale el inicio de sesión en la misma
// dirección y, al entrar, se sigue en la página en la que se estaba.
const alFallar = (error: unknown) => {
  if (esSinSesion(error)) void queryClient.invalidateQueries({ queryKey: ["me"] });
};
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: alFallar }),
  mutationCache: new MutationCache({ onError: alFallar }),
  defaultOptions: { queries: { retry: (fallos, error) => !esSinSesion(error) && fallos < 3 } },
});
const root = document.getElementById("root");
if (!root) throw new Error("Falta #root");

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
