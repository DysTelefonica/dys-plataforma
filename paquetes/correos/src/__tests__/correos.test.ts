import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ahoraEnMadrid, destinatarios, encolar, leerAjustesCorreo, unaVez } from "../index.js";

describe("configuración", () => {
  it.each([undefined, "", "Reales", "si", "prueba"])("con %o, en pruebas", (valor) => {
    expect(leerAjustesCorreo({ CORREO_DESTINATARIOS: valor })).toEqual({
      copiaOculta: "",
      errores: "",
      enPruebas: true,
    });
  });
  it("con «reales», a sus destinatarios; los espacios de los lados no cuentan", () => {
    expect(
      leerAjustesCorreo({
        CORREO_DESTINATARIOS: " reales ",
        CORREO_COPIA_OCULTA: " oculta@ejemplo.invalid ",
        CORREO_ERRORES: "errores@ejemplo.invalid",
      }),
    ).toEqual({
      copiaOculta: "oculta@ejemplo.invalid",
      errores: "errores@ejemplo.invalid",
      enPruebas: false,
    });
  });
});

it("en pruebas, solo a quien lo provoca y sin copia", () => {
  expect(destinatarios({ enPruebas: true }, "a", "b", "yo")).toEqual({ para: "yo", copia: "" });
  expect(destinatarios({ enPruebas: false }, "a", "b", "yo")).toEqual({ para: "a", copia: "b" });
});

/** Una base que no habla con nadie: solo guarda la consulta que se le pide. */
function baseDePrueba(consultas: { sql: string; parameters: readonly unknown[] }[]) {
  return new Kysely<unknown>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (k) => new PostgresIntrospector(k),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    log: ({ query }) => {
      consultas.push(query);
    },
  });
}

it("añade una fila y no la lee: sin destinatario, NULL; el asunto, hasta 255", async () => {
  const consultas: { sql: string; parameters: readonly unknown[] }[] = [];
  const db = baseDePrueba(consultas);
  await encolar(db, {
    aplicacion: "Prueba",
    originador: "prueba01",
    para: "a@ejemplo.invalid",
    copia: "",
    oculta: "",
    asunto: "x".repeat(300),
    cuerpo: "Cuerpo",
    momento: "2026-12-28 10:00:00",
  });
  expect(consultas).toHaveLength(1);
  expect(consultas[0]?.sql).toMatch(/^insert into "correos_legacy"\."tbcorreosenviados" /);
  expect(consultas[0]?.sql).not.toMatch(/returning/i);
  expect(consultas[0]?.parameters).toEqual([
    "Prueba",
    "prueba01",
    "a@ejemplo.invalid",
    null,
    null,
    "x".repeat(255),
    "Cuerpo",
    0,
    "2026-12-28 10:00:00",
  ]);
});

describe("adjunto y edición", () => {
  const correo = {
    aplicacion: "Prueba",
    originador: "prueba01",
    para: "a@ejemplo.invalid",
    copia: "",
    oculta: "",
    asunto: "Asunto",
    cuerpo: "Cuerpo",
    momento: "2026-12-28 10:00:00",
  };

  it("sin ellos, la fila es la de siempre: no se nombran `urladjunto` ni `idedicion`", async () => {
    const consultas: { sql: string; parameters: readonly unknown[] }[] = [];
    await encolar(baseDePrueba(consultas), correo);
    expect(consultas[0]?.sql).not.toMatch(/urladjunto|idedicion/i);
    expect(consultas[0]?.parameters).toEqual([
      "Prueba",
      "prueba01",
      "a@ejemplo.invalid",
      null,
      null,
      "Asunto",
      "Cuerpo",
      0,
      "2026-12-28 10:00:00",
    ]);
  });

  it("con ellos, van a `urladjunto` e `idedicion`, y sigue sin leerse la fila", async () => {
    const consultas: { sql: string; parameters: readonly unknown[] }[] = [];
    await encolar(baseDePrueba(consultas), {
      ...correo,
      urlAdjunto: "https://ejemplo.invalid/informe.pdf",
      idEdicion: 42,
    });
    expect(consultas[0]?.sql).toMatch(/"urladjunto"/);
    expect(consultas[0]?.sql).toMatch(/"idedicion"/);
    expect(consultas[0]?.sql).not.toMatch(/returning/i);
    expect(consultas[0]?.parameters).toEqual([
      "Prueba",
      "prueba01",
      "a@ejemplo.invalid",
      null,
      null,
      "Asunto",
      "Cuerpo",
      0,
      "2026-12-28 10:00:00",
      "https://ejemplo.invalid/informe.pdf",
      42,
    ]);
  });

  it("en NULL, también se nombran: un adjunto que se quita deja la columna vacía", async () => {
    const consultas: { sql: string; parameters: readonly unknown[] }[] = [];
    await encolar(baseDePrueba(consultas), { ...correo, urlAdjunto: null, idEdicion: null });
    expect(consultas[0]?.sql).toMatch(/"urladjunto"/);
    expect(consultas[0]?.sql).toMatch(/"idedicion"/);
    expect(consultas[0]?.parameters.slice(-2)).toEqual([null, null]);
  });
});

describe("una vez", () => {
  it("la misma clave, a la vez o después, se encola una vez; otra clave, otra", async () => {
    const encolarla = vi.fn(async () => undefined);
    const una = unaVez();
    await Promise.all([una("a", encolarla), una("a", encolarla)]);
    await una("a", encolarla);
    expect(encolarla).toHaveBeenCalledTimes(1);
    await una("b", encolarla);
    expect(encolarla).toHaveBeenCalledTimes(2);
  });
  it("si falla, lo dice y se puede repetir", async () => {
    const encolarla = vi.fn(async () => undefined).mockRejectedValueOnce(new Error("sin base"));
    const una = unaVez();
    await expect(una("a", encolarla)).rejects.toThrow("sin base");
    await una("a", encolarla);
    expect(encolarla).toHaveBeenCalledTimes(2);
  });
  it("pasado el máximo, olvida la más antigua", async () => {
    const encolarla = vi.fn(async () => undefined);
    const una = unaVez(2);
    for (const clave of ["a", "b", "c", "c", "a"]) await una(clave, encolarla);
    expect(encolarla).toHaveBeenCalledTimes(4);
  });
});

describe("ahora en Madrid", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it.each([
    ["2026-12-28T09:05:07Z", "2026-12-28 10:05:07"],
    ["2026-07-15T09:05:07Z", "2026-07-15 11:05:07"],
    ["2026-12-28T23:30:00Z", "2026-12-29 00:30:00"],
    ["2026-06-30T22:00:00Z", "2026-07-01 00:00:00"],
  ])("%s es %s: AAAA-MM-DD HH:MM:SS, con el horario de verano", (instante, esperado) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(instante));
    expect(ahoraEnMadrid()).toBe(esperado);
  });
});
