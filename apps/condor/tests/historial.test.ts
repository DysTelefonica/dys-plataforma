import { afterEach, expect, it, vi } from "vitest";
import { ahoraEnMadrid, calcularHistorial, type DatosHistorial } from "../src/server/historial.js";

afterEach(() => vi.unstubAllEnvs());

const DIA = 24 * 60;

/** Solicitud created on December 1st at 09:00, seen on the 31st at 09:00; states 8 and 9 are final. */
const calcular = (cambios: Partial<DatosHistorial>, ahora = "2026-12-31T09:00:00") =>
  calcularHistorial(
    {
      fechaCreacion: "2026-12-01T09:00:00",
      idEstado: 1,
      estados: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => ({
        id,
        nombre: `Estado ${id}`,
        descripcion: null,
        esFinal: id >= 8,
        orden: id * 10,
      })),
      transiciones: [],
      numRechazos: 0,
      ultimaVueltaRac: null,
      rechazos: [],
      enviosRac: [],
      adjuntos: [],
      ...cambios,
    },
    ahora,
  );

const paso = (anterior: number, nuevo: number, fecha: string, usuario = "Persona Prueba09") => ({
  anterior,
  nuevo,
  fecha: `2026-12-${fecha}`,
  usuario,
});
const minutos = (cambios: Partial<DatosHistorial>) =>
  calcular(cambios).estados.map((e) => e.minutos);
const detalles = (cambios: Partial<DatosHistorial>) =>
  calcular(cambios).estados.map((e) => e.detalle);

it("[CON-009/tiempo-de-ciclo] llega al último cambio si el estado es final, y si no, hasta ahora", () => {
  const transiciones = [paso(1, 2, "02T09:00:00"), paso(2, 8, "04T10:30:00")];
  const cerrada = { minutos: 3 * DIA + 90, enCurso: false };
  expect(calcular({ idEstado: 8, transiciones }).tiempoCiclo).toEqual(cerrada);
  expect(calcular({ idEstado: 8 }).tiempoCiclo).toEqual({ minutos: 0, enCurso: false });
  const abierta = { minutos: 30 * DIA, enCurso: true };
  expect(calcular({ idEstado: 1, transiciones }).tiempoCiclo).toEqual(abierta);
  // State missing from the catalog.
  expect(calcular({ idEstado: 99 }).tiempoCiclo).toEqual(abierta);
});

it.each([
  ["2026-12-01T09:00:59", "2026-12-01T09:01:00", 1],
  ["2026-12-01T09:00:00", "2026-12-01T09:00:59", 0],
  ["2026-12-01T09:05:00", "2026-12-01T09:00:00", 0],
  // Clock changes in Madrid: one and three hours went by, but the Access counts two.
  ["2026-03-29T01:30:00", "2026-03-29T03:30:00", 120],
  ["2026-10-25T01:30:00", "2026-10-25T03:30:00", 120],
])(
  "cuenta los minutos del reloj, como el Access: de %s a %s, %i",
  (fechaCreacion, ahora, total) => {
    expect(calcular({ fechaCreacion }, ahora).tiempoCiclo.minutos).toBe(total);
  },
);

it("«ahora» es la hora de Madrid aunque el servidor tenga otra zona, también en los cambios de hora", () => {
  vi.stubEnv("TZ", "America/New_York");
  expect(new Date("2026-07-01T12:00:00Z").getHours()).toBe(8);
  expect(ahoraEnMadrid(new Date("2026-12-31T23:05:09Z"))).toBe("2027-01-01T00:05:09");
  expect(ahoraEnMadrid(new Date("2026-03-29T01:00:00Z"))).toBe("2026-03-29T03:00:00");
  expect(ahoraEnMadrid(new Date("2026-10-25T01:30:00Z"))).toBe("2026-10-25T02:30:00");
});

it("[CON-009/tiempo-por-estado] cada tramo cuenta para el estado que se deja y las visitas se suman", () => {
  const transiciones = [
    paso(1, 2, "02T09:00:00"),
    paso(2, 3, "02T09:00:40"),
    paso(3, 4, "05T09:00:00"),
    paso(4, 3, "06T09:00:00"),
    paso(3, 4, "08T09:00:00"),
  ];
  const abierta = [1, 0, 5, 24, 0, 0, 0, 0, 0].map((dias) => dias * DIA);
  expect(minutos({ idEstado: 4, transiciones })).toEqual(abierta);
  // In a final state the last stretch does not count.
  expect(minutos({ idEstado: 9, transiciones })[8]).toBe(0);
  // Without changes, and with one before the creation.
  expect(minutos({ idEstado: 2 })).toEqual([0, 30 * DIA, 0, 0, 0, 0, 0, 0, 0]);
  expect(minutos({ idEstado: 8, transiciones: [paso(1, 8, "01T08:00:00")] })[0]).toBe(0);
});

it("[CON-009/historial-de-estados] de cada estado anterior al actual da la última entrada, la última salida y quién lo cerró", () => {
  const transiciones = [
    paso(1, 3, "02T09:00:00"),
    paso(3, 4, "03T09:00:00", "Persona Prueba08"),
    paso(4, 3, "04T09:00:00"),
    paso(3, 4, "05T09:00:00", "Persona Prueba07"),
  ];
  const [primero, saltado, repetido, ...resto] = detalles({ idEstado: 4, transiciones });
  expect(primero).toMatchObject({ inicio: null, fin: "2026-12-02T09:00:00" });
  // The Access repeats here the dates of the previous state by mistake.
  expect(saltado).toMatchObject({ inicio: null, fin: null, cerradoPor: null });
  expect(repetido).toMatchObject({
    inicio: "2026-12-04T09:00:00",
    fin: "2026-12-05T09:00:00",
    cerradoPor: "Persona Prueba07",
  });
  expect(resto).toEqual(Array(6).fill(null));
});

it("[CON-009/historial-de-estados] una rechazada no da detalle de Aprobada", () => {
  expect(detalles({ idEstado: 9 }).map(Boolean).lastIndexOf(true)).toBe(6);
});

it("[CON-009/historial-de-estados] Rechazado no da detalle aunque el catálogo lo ordene antes", () => {
  const estados = [9, 1, 2].map((id, orden) => ({
    id,
    nombre: `Estado ${id}`,
    descripcion: null,
    esFinal: false,
    orden,
  }));
  expect(detalles({ idEstado: 2, estados }).map(Boolean)).toEqual([false, true, false]);
});

it("[CON-009/tiempo-por-estado] una rechazada y rehabilitada sigue abierta y cuenta lo que pasó en Rechazado", () => {
  const transiciones = [
    paso(1, 2, "02T09:00:00"),
    paso(2, 9, "05T09:00:00"),
    paso(9, 2, "10T09:00:00"),
  ];
  const { tiempoCiclo, estados } = calcular({ idEstado: 2, transiciones });
  expect(tiempoCiclo).toEqual({ minutos: 30 * DIA, enCurso: true });
  const dias = [1, 24, 0, 0, 0, 0, 0, 0, 5];
  expect(estados.map((e) => e.minutos)).toEqual(dias.map((n) => n * DIA));
  expect(estados.map((e) => e.detalle !== null)).toEqual([true, ...Array(8).fill(false)]);
});
