import { iniciarTema } from "@dys/ui/tema";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "@dys/ui/variables.css";
import "@dys/ui/comun.css";
import { App } from "./App";
import "./styles.css";

iniciarTema();

const queryClient = new QueryClient({
  // Sin red, lo que escribe falla al momento: en pausa, se enviaría solo al volver la conexión, sin que la persona lo
  // supiera.
  defaultOptions: { mutations: { networkMode: "always" } },
});
const root = document.getElementById("root");
if (!root) throw new Error("Falta #root");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
