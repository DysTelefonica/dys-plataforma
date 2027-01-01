import { expect, it } from "vitest";
import { conservarPrevision } from "../shared/control-eficacia";

const BASE = {
  fechaPrevista: "2026-05-01",
  control: "Revisar",
  fecha: "2026-05-02",
  resultado: "Bien",
  conforme: "Sí",
};

it("vaciar la previsión la conserva y quita el resultado, también si solo quedan espacios", () => {
  for (const control of ["", "  \n "]) {
    expect(conservarPrevision(BASE, { ...BASE, fechaPrevista: "", control })).toEqual({
      ...BASE,
      fecha: "",
      resultado: "",
      conforme: "",
    });
  }
  const conTexto = { ...BASE, fechaPrevista: "", control: "Otra" };
  expect(conservarPrevision(BASE, conTexto)).toBe(conTexto);
});
