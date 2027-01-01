import { expect, it } from "vitest";
import { duracion, fecha, fechaYHora } from "./formato";

it("las fechas salen como están guardadas, sin pasar por ninguna zona horaria", () => {
  expect(fecha("2026-03-29T02:30:00")).toBe("29/03/2026");
  expect(fecha("2026-12-31T23:59:59")).toBe("31/12/2026");
  expect(fechaYHora("2026-03-29T02:30:59")).toBe("29/03/2026 02:30");
});

it.each([
  [0, "0m"],
  [59, "59m"],
  [60, "1h 0m"],
  [1439, "23h 59m"],
  [1440, "1d 0m"],
  [1501, "1d 1h 1m"],
])("%i minutos se leen «%s»", (minutos, texto) => {
  expect(duracion(minutos)).toBe(texto);
});
