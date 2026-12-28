import { describe, expect, it } from "vitest";
import type { Movimiento } from "../shared/tablero";
import { describirMovimiento } from "./historial";

const mov = (extra: Partial<Movimiento>): Movimiento => ({
  id: 1,
  momento: "2026-12-24T10:00:00.000Z",
  autor: "Persona Prueba01",
  actor: null,
  tipo: "alta",
  de: null,
  a: null,
  ronda: null,
  texto: "",
  ...extra,
});

describe("describirMovimiento", () => {
  it("describe el alta, el descarte y la ficha", () => {
    expect(describirMovimiento(mov({}))).toBe("Creó la tarea en «Propuestas».");
    expect(describirMovimiento(mov({ tipo: "descartar", texto: "Ya existe" }))).toBe(
      "Descartó la tarea. Motivo: Ya existe",
    );
    expect(describirMovimiento(mov({ tipo: "ficha", a: "rechazada", ronda: 2 }))).toBe(
      "Envió la ficha (ronda 2): rechazada.",
    );
  });

  it("una edición dice qué había antes, con los saltos de línea y el texto entero", () => {
    const texto = "Título anterior: Uno\nDescripción anterior: Línea 1\nLínea 2 <b>no es HTML</b>";
    expect(describirMovimiento(mov({ tipo: "editar", texto }))).toBe(
      `Editó la propuesta. Lo que había antes:\n${texto}`,
    );
  });

  it("el vínculo que abre la ronda dice también el paso", () => {
    expect(
      describirMovimiento(
        mov({
          tipo: "vincular",
          texto: "Issue org/repo#5",
          de: "planificada",
          a: "desarrollo",
          ronda: 1,
        }),
      ),
    ).toBe("Vinculó Issue org/repo#5 (ronda 1). Pasó a «En desarrollo».");
  });

  it("un vínculo añadido con la ronda cerrada lo dice y lleva su motivo", () => {
    expect(
      describirMovimiento(
        mov({ tipo: "vincular_tarde", ronda: 1, texto: "PR org/repo#9. Motivo: Se olvidó." }),
      ),
    ).toBe("Añadió, con la ronda 1 ya cerrada, PR org/repo#9. Motivo: Se olvidó.");
  });

  it("un pantallazo retirado dice de dónde y por qué, sin más datos del fichero", () => {
    expect(
      describirMovimiento(
        mov({ tipo: "retirar_pantallazo", ronda: null, texto: "Motivo: Era otra pantalla." }),
      ),
    ).toBe("Retiró un pantallazo de la propuesta. Motivo: Era otra pantalla.");
    expect(
      describirMovimiento(
        mov({ tipo: "retirar_pantallazo", ronda: 2, texto: "Motivo: Era otra pantalla." }),
      ),
    ).toBe("Retiró un pantallazo de la ronda 2. Motivo: Era otra pantalla.");
  });

  it("un salto de la administración dice de dónde a dónde, la ronda y lo que avisó", () => {
    expect(
      describirMovimiento(
        mov({
          tipo: "recolocar",
          de: "backlog",
          a: "aprobada",
          texto: "Aprobada por administración, sin ficha. Motivo: Urgente.",
        }),
      ),
    ).toBe(
      "La administración movió la tarea de «Propuestas» a «Aprobadas». Aprobada por administración, sin ficha. Motivo: Urgente.",
    );
    expect(
      describirMovimiento(mov({ tipo: "recolocar", de: "aprobada", a: "desarrollo", ronda: 2 })),
    ).toBe("La administración movió la tarea de «Aprobadas» a «En desarrollo» (ronda 2).");
  });

  it("no interpreta el texto de la persona: lo deja tal cual", () => {
    const hostil = "<img src=x onerror=alert(1)>";
    expect(describirMovimiento(mov({ tipo: "descartar", texto: hostil }))).toContain(hostil);
  });
});
