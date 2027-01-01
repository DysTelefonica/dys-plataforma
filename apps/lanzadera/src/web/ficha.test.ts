import { describe, expect, it } from "vitest";
import type { FichaPersona } from "../shared/personas";
import { fechaLegible, filasDeFicha, permisosLegibles, SIN_DATOS } from "./ficha";

const ficha: FichaPersona = {
  nombre: "Persona Prueba25",
  correo: "p25@ejemplo.invalid",
  matricula: "M-0001",
  telefono: "900 000 001",
  movil: null,
  usuarioRed: "uprueba25",
  administrador: false,
  activado: true,
  nuncaCaduca: false,
  fechaAlta: "2029-05-03",
  fechaBaja: null,
  fechaBloqueo: null,
  responsable: "Persona Prueba01",
};

describe("fechaLegible", () => {
  it("pasa de año-mes-día a día/mes/año sin cambiar de día por la zona horaria", () => {
    expect(fechaLegible("2029-05-03")).toBe("03/05/2029");
    expect(fechaLegible("2029-12-31")).toBe("31/12/2029");
  });
});

describe("filasDeFicha", () => {
  it("lleva los trece datos pedidos, en orden, y ninguna mecánica propia de Access", () => {
    expect(filasDeFicha(ficha).map((f) => f.etiqueta)).toEqual([
      "Nombre",
      "Correo electrónico",
      "Matrícula",
      "Teléfono",
      "Móvil",
      "Usuario de red",
      "Administrador global",
      "Activado",
      "Contraseña: nunca caduca",
      "Fecha de alta",
      "Fecha de baja",
      "Fecha de bloqueo",
      "Responsable",
    ]);
  });

  it("los valores vacíos salen como «Sin datos»", () => {
    const filas = Object.fromEntries(filasDeFicha(ficha).map((f) => [f.etiqueta, f.valor]));
    expect(filas.Móvil).toBe("Sin datos");
    expect(filas["Fecha de baja"]).toBe(SIN_DATOS);
    expect(filas["Fecha de bloqueo"]).toBe("Sin datos");
  });

  it("los datos presentes salen tal cual, con «Sí» y «No» y las fechas legibles", () => {
    const filas = Object.fromEntries(filasDeFicha(ficha).map((f) => [f.etiqueta, f.valor]));
    expect(filas).toMatchObject({
      Nombre: "Persona Prueba25",
      "Correo electrónico": "p25@ejemplo.invalid",
      Matrícula: "M-0001",
      "Usuario de red": "uprueba25",
      "Administrador global": "No",
      Activado: "Sí",
      "Contraseña: nunca caduca": "No",
      "Fecha de alta": "03/05/2029",
      Responsable: "Persona Prueba01",
    });
    const baja = Object.fromEntries(
      filasDeFicha({
        ...ficha,
        activado: false,
        nuncaCaduca: true,
        administrador: true,
        fechaBaja: "2029-06-01",
      }).map((f) => [f.etiqueta, f.valor]),
    );
    expect(baja).toMatchObject({
      "Administrador global": "Sí",
      Activado: "No",
      "Contraseña: nunca caduca": "Sí",
      "Fecha de baja": "01/06/2029",
    });
  });
});

describe("caducidad de la contraseña de la web", () => {
  const texto = (diasContrasena: number | null | undefined, propia: boolean) =>
    filasDeFicha({ ...ficha, diasContrasena }, propia).find(
      (f) => f.etiqueta === "Caducidad de la contraseña",
    )?.valor;
  const SUYA = "contraseña de la Lanzadera web";
  const DE_OTRA = "contraseña de la Lanzadera web de esta persona";

  it.each([
    [30, `Faltan 30 días para que caduque su ${SUYA}.`],
    [1, `Falta 1 día para que caduque su ${SUYA}.`],
    [0, `Su ${SUYA} caduca hoy.`],
    [-1, `Su ${SUYA} caducó hace 1 día.`],
    [-12, `Su ${SUYA} caducó hace 12 días.`],
    [null, `Su ${SUYA} nunca caduca.`],
  ])("con %s días, de usted en la propia y en tercera persona en la ajena", (dias, propia) => {
    expect(texto(dias, true)).toBe(propia);
    const ajena = propia.replace(SUYA, DE_OTRA).replace("Su ", "La ").replace(" su ", " la ");
    expect(texto(dias, false)).toBe(ajena);
  });

  it("sin el dato no hay fila", () => {
    expect(texto(undefined, true)).toBeUndefined();
  });
});

describe("filasDeFicha de una persona bloqueada", () => {
  it("dice desde cuándo está bloqueada, sin quitar la fila de la fecha de bloqueo", () => {
    const filas = Object.fromEntries(
      filasDeFicha({ ...ficha, activado: false, fechaBloqueo: "2029-05-03" }).map((f) => [
        f.etiqueta,
        f.valor,
      ]),
    );
    expect(filas).toMatchObject({
      Activado: "Bloqueada desde el 03/05/2029",
      "Fecha de bloqueo": "03/05/2029",
    });
  });

  it("con fecha de baja, o sin fecha de bloqueo, sigue siendo «No»", () => {
    for (const cambios of [
      { activado: false, fechaBloqueo: "2029-05-03", fechaBaja: "2029-06-01" },
      { activado: false, fechaBloqueo: null },
    ]) {
      const filas = Object.fromEntries(
        filasDeFicha({ ...ficha, ...cambios }).map((f) => [f.etiqueta, f.valor]),
      );
      expect(filas.Activado).toBe("No");
    }
  });
});

describe("permisosLegibles", () => {
  const ninguno = {
    EsUsuarioAdministrador: false,
    EsUsuarioCalidad: false,
    EsUsuarioEconomia: false,
    EsUsuarioSecretaria: false,
    EsUsuarioTecnico: false,
    EsUsuarioSinAcceso: false,
    EsUsuarioCalidadAvisos: false,
  };

  it("sin fila de permisos o sin ninguno marcado dice que no hay", () => {
    expect(permisosLegibles(null)).toBe("Sin permisos");
    expect(permisosLegibles(ninguno)).toBe("Sin permisos");
  });

  it("nombra los marcados, en el orden de la pantalla de permisos", () => {
    expect(permisosLegibles({ ...ninguno, EsUsuarioTecnico: true, EsUsuarioCalidad: true })).toBe(
      "Calidad, Técnico",
    );
    // El permiso de una aplicación no se llama «Administrador»: eso es la persona administradora global.
    expect(
      permisosLegibles({ ...ninguno, EsUsuarioAdministrador: true, EsUsuarioTecnico: true }),
    ).toBe("Tramita todas las funciones, Técnico");
    expect(permisosLegibles({ ...ninguno, EsUsuarioSinAcceso: true })).toBe("Sin acceso");
  });
});
