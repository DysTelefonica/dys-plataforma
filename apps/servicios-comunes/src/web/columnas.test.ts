import { describe, expect, it } from "vitest";
import { COLUMNAS } from "../shared/tablero";
import { ETIQUETA_APROBADA_SIN_FICHA, ultimoRechazoVisible } from "./columnas";

describe("el último rechazo solo se enseña mientras importa", () => {
  it("en rechazadas, en desarrollo y en prueba; en el resto, no", () => {
    expect(COLUMNAS.filter(ultimoRechazoVisible)).toEqual(["desarrollo", "prueba", "rechazada"]);
  });
});

describe("etiqueta de lo aprobado sin ficha", () => {
  it("es la del servidor, con mayúscula inicial", () => {
    expect(ETIQUETA_APROBADA_SIN_FICHA).toBe("Aprobada por administración, sin ficha");
  });
});
