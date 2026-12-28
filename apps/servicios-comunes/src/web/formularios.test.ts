import { describe, expect, it } from "vitest";
import {
  validarCambioFecha,
  validarComentario,
  validarEdicion,
  validarEnlace,
  validarEnlaceOlvidado,
  validarFicha,
  validarMotivo,
  validarMotivoOpcional,
  validarNuevaTarea,
  validarPlanificar,
} from "./formularios";

describe("editar la propuesta", () => {
  it("limpia los espacios y deja la pantalla vacía si se quiere", () => {
    expect(validarEdicion({ titulo: " T ", descripcion: " D ", pantalla: "  " })).toEqual({
      ok: true,
      valor: { titulo: "T", descripcion: "D", pantalla: "" },
    });
  });

  it("pide título y descripción, respeta los máximos de crear y rechaza lo que el servidor rechaza", () => {
    const r = validarEdicion({ titulo: "", descripcion: " ", pantalla: "p".repeat(201) });
    expect(r).toMatchObject({ ok: false, primero: "titulo" });
    expect(!r.ok && r.errores).toEqual({
      titulo: "Escriba un título.",
      descripcion: "Escriba la descripción.",
      pantalla: "La pantalla admite como máximo 200 caracteres.",
    });
    const largo = validarEdicion({
      titulo: "t".repeat(201),
      descripcion: "d".repeat(5001),
      pantalla: "",
    });
    expect(!largo.ok && largo.errores).toEqual({
      titulo: "El título admite como máximo 200 caracteres.",
      descripcion: "La descripción admite como máximo 5000 caracteres.",
    });
    const invisible = validarEdicion({
      titulo: "a\u202Eb",
      descripcion: "d",
      pantalla: "p\u200Bq",
    });
    expect(!invisible.ok && invisible.errores).toEqual({
      titulo: "Hay un carácter que no se puede guardar. Quítelo e inténtelo de nuevo.",
      pantalla: "Hay un carácter que no se puede guardar. Quítelo e inténtelo de nuevo.",
    });
  });
});

describe("ficha de prueba", () => {
  it("no hay resultado preseleccionado: sin elegir es un error", () => {
    const r = validarFicha({ resultado: "", probado: "Lo probé", mal: "" });
    expect(r).toMatchObject({ ok: false, primero: "resultado" });
  });

  it("exige qué se ha probado", () => {
    const r = validarFicha({ resultado: "aprobada", probado: "  ", mal: "" });
    expect(r).toEqual({
      ok: false,
      errores: { probado: "Cuente qué ha probado." },
      primero: "probado",
    });
  });

  it("rechazar exige explicar qué está mal; aprobar no", () => {
    expect(validarFicha({ resultado: "rechazada", probado: "x", mal: "" })).toMatchObject({
      ok: false,
      primero: "mal",
    });
    expect(validarFicha({ resultado: "aprobada", probado: "x", mal: "" }).ok).toBe(true);
  });

  it("limpia los espacios y respeta el máximo", () => {
    expect(validarFicha({ resultado: "rechazada", probado: " a ", mal: " b " })).toEqual({
      ok: true,
      valor: { resultado: "rechazada", probado: "a", mal: "b" },
    });
    expect(validarFicha({ resultado: "aprobada", probado: "a".repeat(5001), mal: "" }).ok).toBe(
      false,
    );
  });
});

describe("nueva tarea", () => {
  it("pide aplicación, solicitante, título y descripción, en ese orden", () => {
    const r = validarNuevaTarea({ aplicacion: "", titulo: "", descripcion: "", solicitantes: [] });
    expect(r).toMatchObject({ ok: false, primero: "aplicacion" });
    expect(!r.ok && Object.keys(r.errores).sort()).toEqual([
      "aplicacion",
      "descripcion",
      "solicitantes",
      "titulo",
    ]);
  });

  it("acepta una tarea completa y limpia los espacios", () => {
    expect(
      validarNuevaTarea({
        aplicacion: "alfa",
        titulo: " T ",
        descripcion: " D ",
        solicitantes: ["Persona Prueba01"],
      }),
    ).toEqual({
      ok: true,
      valor: {
        aplicacion: "alfa",
        titulo: "T",
        descripcion: "D",
        solicitantes: ["Persona Prueba01"],
      },
    });
  });

  it("rechaza un título de más de 200 caracteres y los caracteres de control", () => {
    expect(
      validarNuevaTarea({
        aplicacion: "a",
        titulo: "t".repeat(201),
        descripcion: "d",
        solicitantes: ["x"],
      }).ok,
    ).toBe(false);
    expect(
      validarNuevaTarea({
        aplicacion: "a",
        titulo: "t\u0000",
        descripcion: "d",
        solicitantes: ["x"],
      }).ok,
    ).toBe(false);
    expect(
      validarNuevaTarea({
        aplicacion: "a",
        titulo: "t",
        descripcion: "uno\ndos\ttres",
        solicitantes: ["x"],
      }).ok,
    ).toBe(true);
  });
});

describe("fechas, motivos y comentarios", () => {
  it("planificar pide fecha válida y motivo", () => {
    expect(validarPlanificar({ fecha: "", motivo: "" })).toMatchObject({
      ok: false,
      primero: "fecha",
    });
    expect(validarPlanificar({ fecha: "2027-02-30", motivo: "x" })).toMatchObject({
      ok: false,
      errores: { fecha: "La fecha no es válida." },
    });
    expect(validarPlanificar({ fecha: "2027-01-20", motivo: "Carga de enero" }).ok).toBe(true);
  });

  it("todo cambio de fecha necesita motivo", () => {
    expect(validarCambioFecha({ fecha: "2027-01-20", motivo: " " })).toEqual({
      ok: false,
      errores: { motivo: "Todo cambio de fecha necesita un motivo." },
      primero: "motivo",
    });
  });

  it("quitar un enlace exige motivo", () => {
    expect(validarMotivo("", "Quitar un enlace exige un motivo.")).toMatchObject({ ok: false });
    expect(validarMotivo(" Era otra ", "x")).toEqual({ ok: true, valor: "Era otra" });
  });

  it("el motivo del movimiento libre puede ir vacío, pero escrito tiene los mismos límites", () => {
    expect(validarMotivoOpcional("  ")).toEqual({ ok: true, valor: "" });
    expect(validarMotivoOpcional(" Error de alta ")).toEqual({ ok: true, valor: "Error de alta" });
    expect(validarMotivoOpcional("x".repeat(1001))).toMatchObject({ ok: false, primero: "motivo" });
  });

  it("el comentario no puede ir vacío", () => {
    expect(validarComentario("  ")).toMatchObject({ ok: false, primero: "texto" });
    expect(validarComentario(" Hola ")).toEqual({ ok: true, valor: "Hola" });
  });
});

describe("enlace de issue o PR", () => {
  it("el repositorio es opcional; si se da, va en minúsculas", () => {
    expect(validarEnlace({ tipo: "pr", repositorio: "", numero: "530" })).toEqual({
      ok: true,
      valor: { tipo: "pr", numero: 530 },
    });
    expect(validarEnlace({ tipo: "issue", repositorio: "Org/Repo", numero: "7" })).toEqual({
      ok: true,
      valor: { tipo: "issue", numero: 7, repositorio: "org/repo" },
    });
  });

  it("rechaza un repositorio sin barra y un número que no es entero positivo", () => {
    expect(validarEnlace({ tipo: "issue", repositorio: "repo", numero: "1" })).toMatchObject({
      ok: false,
      primero: "repositorio",
    });
    for (const n of ["", "0", "-3", "1.5", "abc", "99999999999"]) {
      expect(validarEnlace({ tipo: "pr", repositorio: "", numero: n })).toMatchObject({
        ok: false,
        primero: "numero",
      });
    }
  });
});

describe("enlace olvidado en una ronda cerrada", () => {
  it("lleva la ronda y un motivo obligatorio, además del número y el repositorio opcional", () => {
    expect(
      validarEnlaceOlvidado(
        { tipo: "pr", repositorio: "Org/Repo", numero: "530", motivo: "  Se olvidó al abrirla. " },
        2,
      ),
    ).toEqual({
      ok: true,
      valor: {
        tipo: "pr",
        numero: 530,
        repositorio: "org/repo",
        ronda: 2,
        motivo: "Se olvidó al abrirla.",
      },
    });
  });

  it("sin motivo no se envía; el motivo es lo primero que se corrige si el resto va bien", () => {
    const r = validarEnlaceOlvidado({ tipo: "pr", repositorio: "", numero: "5", motivo: "  " }, 1);
    expect(r).toEqual({
      ok: false,
      errores: { motivo: "Explique por qué faltaba este enlace." },
      primero: "motivo",
    });
  });

  it("también valida el número y el repositorio, y el orden de los errores es el del formulario", () => {
    const r = validarEnlaceOlvidado(
      { tipo: "issue", repositorio: "mal", numero: "x", motivo: "" },
      1,
    );
    expect(r).toMatchObject({ ok: false, primero: "repositorio" });
    expect(r.ok ? [] : Object.keys(r.errores)).toEqual(["repositorio", "numero", "motivo"]);
  });
});

describe("texto que finge otro texto", () => {
  it.each(["a\u202Eb", "a\u2066b", "a\u200Bb", "a\uFEFFb", "a\u200Db"])(
    "el título, el comentario y el motivo con un carácter invisible (%j) se rechazan antes de enviarlos",
    (texto) => {
      expect(validarComentario(texto)).toMatchObject({ ok: false, primero: "texto" });
      expect(validarMotivo(texto, "x")).toMatchObject({ ok: false, primero: "motivo" });
      expect(
        validarNuevaTarea({
          aplicacion: "alfa",
          titulo: texto,
          descripcion: "Algo",
          solicitantes: ["Ana"],
        }),
      ).toMatchObject({ ok: false });
    },
  );

  it("las tildes, la eñe y los emojis unidos se admiten", () => {
    expect(validarComentario("¿Cómo está el año? 👩\u200D💻")).toMatchObject({ ok: true });
  });
});
