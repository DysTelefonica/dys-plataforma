import type { Catalogo } from "../src/shared/catalogo.js";

/** Un catálogo inventado de tres funciones. */
export const inventado = (app: string, extra: Partial<Catalogo> = {}): Catalogo => ({
  app,
  nombre: `Aplicación ${app}`,
  version: "2027-001",
  fecha: "2027-01-02",
  huella: "0".repeat(64),
  areas: [{ id: "general", nombre: "General" }],
  funciones: ["001", "002", "003"].map((n) => ({
    id: `INV-${n}`,
    area: "general",
    nombre: `Función ${n}`,
    descripcion: "Una descripción.",
    donde: "En el menú.",
    quien: "Todas las personas.",
    uso: "normal",
  })),
  ...extra,
});
