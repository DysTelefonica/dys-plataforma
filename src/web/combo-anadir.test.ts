import { describe, expect, it } from "vitest";
import { type EstadoCombo, filtrarOpciones, pulsar, yaEstabaAnadida } from "./combo-anadir";

const OPCIONES = [
  { id: 1, texto: "Persona Prueba23" },
  { id: 2, texto: "UAT sel uno" },
  { id: 3, texto: "UAT sel dos" },
  { id: 4, texto: "Zona norte (zona@ejemplo.invalid)" },
];
const CERRADO: EstadoCombo = { abierto: false, activa: -1 };

describe("filtrarOpciones", () => {
  it("sin texto devuelve todas, en su orden", () => {
    expect(filtrarOpciones(OPCIONES, "")).toEqual(OPCIONES);
    expect(filtrarOpciones(OPCIONES, "   ")).toEqual(OPCIONES);
  });

  it("filtra por contiene, sin distinguir mayúsculas ni tildes", () => {
    expect(filtrarOpciones(OPCIONES, "angel").map((o) => o.id)).toEqual([1]);
    expect(filtrarOpciones(OPCIONES, "PÉREZ").map((o) => o.id)).toEqual([1]);
    expect(filtrarOpciones(OPCIONES, "sel").map((o) => o.id)).toEqual([2, 3]);
    expect(filtrarOpciones(OPCIONES, "ejemplo.invalid").map((o) => o.id)).toEqual([4]);
  });

  it("recorta el texto escrito", () => {
    expect(filtrarOpciones(OPCIONES, "  uno ").map((o) => o.id)).toEqual([2]);
  });

  it("sin coincidencias devuelve una lista vacía", () => {
    expect(filtrarOpciones(OPCIONES, "zzz")).toEqual([]);
    expect(filtrarOpciones([], "a")).toEqual([]);
  });
});

describe("pulsar: el teclado recorre las opciones sin elegir (AfterUpdate: solo al confirmar)", () => {
  it("ArrowDown con la lista cerrada la abre en la primera opción y no elige", () => {
    expect(pulsar(CERRADO, "ArrowDown", 4)).toEqual({
      estado: { abierto: true, activa: 0 },
      elegir: null,
      consumida: true,
    });
  });

  it("ArrowUp con la lista cerrada la abre en la última opción y no elige", () => {
    expect(pulsar(CERRADO, "ArrowUp", 4)).toEqual({
      estado: { abierto: true, activa: 3 },
      elegir: null,
      consumida: true,
    });
  });

  it("las flechas avanzan y retroceden sin salirse de la lista y nunca eligen", () => {
    let estado: EstadoCombo = CERRADO;
    const teclas = [
      ...Array(6).fill("ArrowDown"),
      ...Array(6).fill("ArrowUp"),
      "Home",
      "End",
      "PageDown",
    ];
    for (const tecla of teclas) {
      const r = pulsar(estado, tecla, 4);
      expect(r.elegir).toBeNull();
      expect(r.estado.activa).toBeGreaterThanOrEqual(-1);
      expect(r.estado.activa).toBeLessThan(4);
      estado = r.estado;
    }
  });

  it("ArrowDown avanza una a una hasta la última y ahí se queda", () => {
    const activas: number[] = [];
    let estado: EstadoCombo = CERRADO;
    for (let i = 0; i < 6; i++) {
      estado = pulsar(estado, "ArrowDown", 4).estado;
      activas.push(estado.activa);
    }
    expect(activas).toEqual([0, 1, 2, 3, 3, 3]);
  });

  it("ArrowUp retrocede hasta la primera y ahí se queda", () => {
    let estado: EstadoCombo = { abierto: true, activa: 2 };
    const activas: number[] = [];
    for (let i = 0; i < 4; i++) {
      estado = pulsar(estado, "ArrowUp", 4).estado;
      activas.push(estado.activa);
    }
    expect(activas).toEqual([1, 0, 0, 0]);
  });

  it("sin opciones las flechas no abren nada ni eligen", () => {
    expect(pulsar(CERRADO, "ArrowDown", 0)).toEqual({
      estado: { abierto: false, activa: -1 },
      elegir: null,
      consumida: true,
    });
  });
});

describe("pulsar: confirmar", () => {
  it("Intro con una opción activa la elige y cierra la lista", () => {
    expect(pulsar({ abierto: true, activa: 2 }, "Enter", 4)).toEqual({
      estado: { abierto: false, activa: -1 },
      elegir: 2,
      consumida: true,
    });
  });

  it("Intro sin opción activa no elige nada si hay varias coincidencias", () => {
    const r = pulsar({ abierto: true, activa: -1 }, "Enter", 3);
    expect(r.elegir).toBeNull();
  });

  it("Intro sin opción activa elige la única coincidencia del texto escrito", () => {
    const r = pulsar({ abierto: true, activa: -1 }, "Enter", 1);
    expect(r.elegir).toBe(0);
    expect(r.estado).toEqual({ abierto: false, activa: -1 });
  });

  it("Intro sin lista abierta o sin coincidencias no elige ni consume la tecla", () => {
    expect(pulsar(CERRADO, "Enter", 4)).toEqual({
      estado: CERRADO,
      elegir: null,
      consumida: false,
    });
    expect(pulsar({ abierto: true, activa: -1 }, "Enter", 0).elegir).toBeNull();
  });
});

describe("pulsar: cerrar sin elegir", () => {
  it("Escape cierra la lista y no elige aunque haya una opción activa", () => {
    expect(pulsar({ abierto: true, activa: 1 }, "Escape", 4)).toEqual({
      estado: { abierto: false, activa: -1 },
      elegir: null,
      consumida: true,
    });
  });

  it("Escape con la lista cerrada no hace nada y deja pasar la tecla", () => {
    expect(pulsar(CERRADO, "Escape", 4)).toEqual({
      estado: CERRADO,
      elegir: null,
      consumida: false,
    });
  });

  it("Tab cierra la lista, no elige y deja pasar la tecla", () => {
    expect(pulsar({ abierto: true, activa: 1 }, "Tab", 4)).toEqual({
      estado: { abierto: false, activa: -1 },
      elegir: null,
      consumida: false,
    });
  });

  it("las demás teclas no cambian nada", () => {
    for (const tecla of ["a", " ", "Backspace", "ArrowLeft", "Shift"]) {
      const estado = { abierto: true, activa: 1 };
      expect(pulsar(estado, tecla, 4)).toEqual({ estado, elegir: null, consumida: false });
    }
  });
});

describe("yaEstabaAnadida", () => {
  const detalle = {
    pecal: [{ id: 1, catalogoId: 11 }],
    cpvs: [{ id: 2, catalogoId: 21 }],
    lugares: [{ id: 3, catalogoId: 31 }],
    comerciales: [{ id: 4, catalogoId: 41 }],
    racs: [{ id: 5, catalogoId: 51 }],
  };

  it.each([
    ["pecal", 11],
    ["cpvs", 21],
    ["lugares", 31],
    ["comerciales", 41],
    ["racs", 51],
  ] as const)("%s: una fila ya enlazada al expediente ya estaba añadida", (familia, id) => {
    expect(yaEstabaAnadida(detalle, familia, id)).toBe(true);
  });

  it.each([
    ["pecal", 21],
    ["cpvs", 31],
    ["lugares", 41],
    ["comerciales", 51],
    ["racs", 11],
  ] as const)("%s: una fila enlazada solo en otra familia no ya estaba añadida", (familia, id) => {
    expect(yaEstabaAnadida(detalle, familia, id)).toBe(false);
  });

  it("compara con el id del catálogo, no con el id del enlace", () => {
    expect(yaEstabaAnadida(detalle, "pecal", 1)).toBe(false);
  });

  it("sin filas enlazadas ninguna ya estaba añadida", () => {
    const vacio = { pecal: [], cpvs: [], lugares: [], comerciales: [], racs: [] };
    expect(yaEstabaAnadida(vacio, "pecal", 11)).toBe(false);
  });
});
