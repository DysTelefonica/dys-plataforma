import { describe, expect, it } from "vitest";
import {
  cuerpoHito,
  HITO_VACIO,
  hitosConFecha,
  horaDelInstante,
  instanteDelDia,
} from "./ficha-hitos";

describe("cuerpoHito", () => {
  it("convierte el importe escrito a mano y deja el resto tal cual", () => {
    expect(
      cuerpoHito({
        descripcion: "Entrega",
        fecha: "2026-05-04",
        finGarantia: "2028-05-04",
        importe: "1.234,50",
      }),
    ).toEqual({
      cuerpo: {
        descripcion: "Entrega",
        fecha: "2026-05-04",
        finGarantia: "2028-05-04",
        importe: 1234.5,
      },
    });
  });

  it("un importe vacío es «sin importe»; las reglas obligatorias las decide el servidor", () => {
    expect(cuerpoHito(HITO_VACIO)).toEqual({
      cuerpo: { descripcion: "", fecha: "", finGarantia: "", importe: null },
    });
  });

  it("el punto separa millares: «1.234» es 1234", () => {
    expect(cuerpoHito({ ...HITO_VACIO, importe: "1.234" })).toMatchObject({
      cuerpo: { importe: 1234 },
    });
  });

  it.each(["mucho", "1234.56"])(
    "el importe «%s» no se envía y se explica el formato",
    (importe) => {
      expect(cuerpoHito({ ...HITO_VACIO, importe })).toEqual({
        error:
          "El importe no es válido. Use el punto solo para los millares y la coma para los decimales, como en 1.234,56.",
      });
    },
  );
});

describe("hitosConFecha", () => {
  it("cuenta los hitos con exactamente el mismo valor de FechaHito, hora incluida", () => {
    const hitos = [
      { instante: "2026-01-01T00:00:00" },
      { instante: "2026-01-01T00:00:00" },
      { instante: "2026-01-01T10:30:00" },
      { instante: null },
    ];
    expect(hitosConFecha(hitos, "2026-01-01T00:00:00")).toBe(2);
    expect(hitosConFecha(hitos, "2026-01-01T10:30:00")).toBe(1);
    expect(hitosConFecha(hitos, "2026-02-02T00:00:00")).toBe(0);
  });

  it("el alta de un día sobrescribe el valor a medianoche", () => {
    expect(instanteDelDia("2026-05-04")).toBe("2026-05-04T00:00:00");
  });
});

describe("horaDelInstante", () => {
  it("devuelve la hora salvo a medianoche", () => {
    expect(horaDelInstante("2026-09-09T10:30:00")).toBe("10:30:00");
    expect(horaDelInstante("2026-09-09T00:00:00")).toBeNull();
  });
});
