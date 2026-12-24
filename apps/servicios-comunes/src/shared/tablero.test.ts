import { describe, expect, it } from "vitest";
import {
  altaTareaSchema,
  COLUMNAS,
  codigoTarea,
  comentarioSchema,
  consultaVinculosSchema,
  descartarSchema,
  ETIQUETA_COLUMNA,
  fichaSchema,
  personasTareaSchema,
  quitarVinculoSchema,
  repositorioSchema,
  urlVinculo,
  vincularSchema,
} from "./tablero.js";

describe("tablero compartido", () => {
  it("las columnas van en orden y con sus etiquetas en castellano", () => {
    expect(COLUMNAS).toEqual([
      "backlog",
      "planificada",
      "desarrollo",
      "prueba",
      "rechazada",
      "aprobada",
      "descartada",
    ]);
    expect(COLUMNAS.map((c) => ETIQUETA_COLUMNA[c])).toEqual([
      "Propuestas",
      "Planificadas",
      "En desarrollo",
      "Para prueba",
      "Rechazadas",
      "Aprobadas",
      "Descartadas",
    ]);
  });

  it("el código de una tarea tiene cuatro cifras como mínimo", () => {
    expect(codigoTarea(1)).toBe("DES-0001");
    expect(codigoTarea(12345)).toBe("DES-12345");
  });

  it("los cuerpos son estrictos: un campo de más no se admite (ni el autor)", () => {
    const alta = { aplicacion: "alfa", titulo: "T", descripcion: "D" };
    expect(altaTareaSchema.safeParse(alta).success).toBe(true);
    expect(altaTareaSchema.safeParse({ ...alta, autor: "Otra" }).success).toBe(false);
    expect(fichaSchema.safeParse({ resultado: "aprobada", probado: "x", otro: 1 }).success).toBe(
      false,
    );
  });

  it("la clave de aplicación es solo un formato, no una lista", () => {
    expect(
      altaTareaSchema.safeParse({ aplicacion: "cualquier-otra", titulo: "T", descripcion: "D" })
        .success,
    ).toBe(true);
    expect(
      altaTareaSchema.safeParse({ aplicacion: "Mal Formada", titulo: "T", descripcion: "D" })
        .success,
    ).toBe(false);
  });

  it("el repositorio se normaliza a minúsculas y exige propietario/repo", () => {
    expect(repositorioSchema.parse(" Org-Ejemplo/Repo.Uno ")).toBe("org-ejemplo/repo.uno");
    for (const mal of ["repo", "a/b/c", "org /repo", "/repo", "org/"]) {
      expect(repositorioSchema.safeParse(mal).success, mal).toBe(false);
    }
  });

  it("un vínculo lleva tipo y número; el repositorio es opcional", () => {
    expect(vincularSchema.safeParse({ tipo: "pr", numero: 3 }).success).toBe(true);
    expect(
      vincularSchema.safeParse({ tipo: "pr", numero: 3, repositorio: "org/repo" }).success,
    ).toBe(true);
    expect(vincularSchema.safeParse({ tipo: "otro", numero: 3 }).success).toBe(false);
    expect(vincularSchema.safeParse({ tipo: "pr", numero: 0 }).success).toBe(false);
  });

  it("la consulta de cobertura convierte el número de texto", () => {
    expect(
      consultaVinculosSchema.parse({ repositorio: "Org/Repo", numero: "12", tipo: "issue" }),
    ).toEqual({
      repositorio: "org/repo",
      numero: 12,
      tipo: "issue",
    });
  });

  it("los enlaces de GitHub: issues y pull", () => {
    expect(urlVinculo("issue", "org/repo", 5)).toBe("https://github.com/org/repo/issues/5");
    expect(urlVinculo("pr", "org/repo", 5)).toBe("https://github.com/org/repo/pull/5");
  });
});

describe("texto que puede fingir otro texto", () => {
  const PELIGROSOS: [string, string][] = [
    ["inversión de derecha a izquierda (U+202E)", "Informe\u202Egpj.exe"],
    ["inicio de izquierda a derecha (U+202A)", "a\u202Ab"],
    ["inicio de derecha a izquierda (U+202B)", "a\u202Bb"],
    ["fin de dirección (U+202C)", "a\u202Cb"],
    ["forzar izquierda a derecha (U+202D)", "a\u202Db"],
    ["aislar (U+2066)", "a\u2066b"],
    ["aislar (U+2067)", "a\u2067b"],
    ["aislar (U+2068)", "a\u2068b"],
    ["fin de aislamiento (U+2069)", "a\u2069b"],
    ["marca de izquierda a derecha (U+200E)", "a\u200Eb"],
    ["marca de derecha a izquierda (U+200F)", "a\u200Fb"],
    ["marca de letra árabe (U+061C)", "a\u061Cb"],
    ["espacio de ancho cero (U+200B)", "adm\u200Bin"],
    ["no unión de ancho cero (U+200C)", "adm\u200Cin"],
    ["unión de palabras (U+2060)", "adm\u2060in"],
    ["marca de orden de bytes (U+FEFF)", "adm\uFEFFin"],
    ["unión de ancho cero entre letras (U+200D)", "adm\u200Din"],
    ["unión de ancho cero al principio", "\u200Dadmin"],
    ["unión de ancho cero al final", "admin\u200D"],
    ["unión de ancho cero tras un espacio", "admin \u200D👩"],
  ];

  it.each(PELIGROSOS)(
    "se rechaza %s en un título, un nombre, un motivo y un comentario",
    (_caso, texto) => {
      const alta = { aplicacion: "alfa", descripcion: "Una descripción." };
      expect(altaTareaSchema.safeParse({ ...alta, titulo: texto }).success).toBe(false);
      expect(
        altaTareaSchema.safeParse({ ...alta, titulo: "Título", descripcion: texto }).success,
      ).toBe(false);
      expect(
        altaTareaSchema.safeParse({ ...alta, titulo: "Título", solicitantes: [texto] }).success,
      ).toBe(false);
      expect(personasTareaSchema.safeParse({ resolutores: [texto] }).success).toBe(false);
      expect(descartarSchema.safeParse({ motivo: texto }).success).toBe(false);
      expect(quitarVinculoSchema.safeParse({ motivo: texto }).success).toBe(false);
      expect(comentarioSchema.safeParse({ texto }).success).toBe(false);
      expect(
        fichaSchema.safeParse({ resultado: "rechazada", probado: "Probado.", mal: texto }).success,
      ).toBe(false);
      expect(
        vincularSchema.safeParse({ tipo: "pr", numero: 3, ronda: 1, motivo: texto }).success,
      ).toBe(false);
    },
  );

  it.each([
    "Añadir el filtro «por año» al listado — ¿cómo? ¡ya!",
    "Cigüeña, pingüino, ÑANDÚ y camión (ñ, ü, á, é, í, ó, ú)",
    "Línea uno\nLínea dos\ttabulada\r\n",
    "Familia 👨\u200D👩\u200D👧\u200D👦 y programadora 👩🏽\u200D💻",
    "Corazón ❤️ y bandera 🇪🇸 y pulgar 👍🏽 y pareja 👩\u200D❤️\u200D👨",
    "Texto en árabe مرحبا y hebreo שלום sin marcas de dirección",
    "日本語 y 한국어 también",
  ])("se admite el texto legítimo %j", (texto) => {
    expect(comentarioSchema.safeParse({ texto }).success).toBe(true);
    expect(
      altaTareaSchema.safeParse({ aplicacion: "alfa", titulo: texto, descripcion: texto }).success,
    ).toBe(true);
  });
});
