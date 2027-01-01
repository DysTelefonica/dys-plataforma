import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import {
  cuerpoHito,
  HITO_VACIO,
  hitosConFecha,
  hitosPorConfirmar,
  horaDelInstante,
  instanteDelDia,
  preguntaSustituir,
  seSustituyen,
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

describe("sustituir los hitos de una fecha", () => {
  const INSTANTE = "2026-01-01T00:00:00";
  const uno = { id: 1, descripcion: "Entrega", importe: null, finGarantia: "2028-01-01" };
  const dos = { id: 2, descripcion: null, importe: 0, finGarantia: null };

  it("lista los de la fecha exacta con lo que se confirma: id, descripción, importe y fin de garantía", () => {
    const conHora = { ...uno, id: 3, instante: "2026-01-01T10:30:00" };
    const deEseDia = [uno, dos].map((h) => ({ ...h, instante: INSTANTE }));
    expect(seSustituyen([...deEseDia, conHora], INSTANTE)).toEqual([uno, dos]);
  });

  it("reconoce el 409 que trae los hitos de ahora, también si ya no queda ninguno", () => {
    const rechazo = (status: number, cuerpo: Record<string, unknown> | null) =>
      hitosPorConfirmar(new ApiError(status, "Motivo", cuerpo));
    expect(rechazo(409, { error: "Motivo", hitos: [uno, dos] })).toEqual([uno, dos]);
    expect(rechazo(409, { error: "Motivo", hitos: [] })).toEqual([]);
    expect(rechazo(409, { error: "La fecha del hito es obligatoria" })).toBeNull();
    expect(rechazo(500, null)).toBeNull();
    expect(hitosPorConfirmar(new TypeError("sin red"))).toBeNull();
  });

  it("pregunta cuántos se sustituyen, avisa si han cambiado y, si ya no hay ninguno, si se guarda", () => {
    expect(preguntaSustituir("04/07/2025", 1, false).descripcion).toBe(
      "Ya hay un hito con esa fecha en este expediente. Se eliminará y se guardará el nuevo en su lugar.",
    );
    expect(preguntaSustituir("04/07/2025", 3, true)).toEqual({
      titulo: "¿Sustituir los hitos del 04/07/2025?",
      descripcion:
        "Los hitos de esa fecha han cambiado mientras confirmaba. Ya hay 3 hitos con esa fecha en este expediente. Se eliminarán y se guardará el nuevo en su lugar.",
      boton: "Sustituir",
    });
    expect(preguntaSustituir("04/07/2025", 0, true)).toEqual({
      titulo: "¿Guardar el hito del 04/07/2025?",
      descripcion:
        "Los hitos de esa fecha han cambiado mientras confirmaba. Ya no hay ninguno que sustituir: solo se guardará el nuevo.",
      boton: "Guardar",
    });
  });
});

describe("horaDelInstante", () => {
  it("devuelve la hora salvo a medianoche", () => {
    expect(horaDelInstante("2026-09-09T10:30:00")).toBe("10:30:00");
    expect(horaDelInstante("2026-09-09T00:00:00")).toBeNull();
  });
});
