import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@dys/ui/variables.css";
import { App } from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Falta #root");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
