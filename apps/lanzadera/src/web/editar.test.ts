import { describe, expect, it } from "vitest";
import {
  type DatosEditables,
  MENSAJE_MATRICULA_VACIADA,
  MENSAJE_USUARIO_RED_FIJO,
  MENSAJES_DATOS,
  normalizarDatos,
  validarCambios,
  validarDatos,
} from "../shared/personas";
import {
  avisosDeBaja,
  confirmaciones,
  cuerpoDeAlta,
  datosDe,
  formularioDe,
  formularioVacio,
  hayCambios,
} from "./editar";

const guardados: DatosEditables = {
  nombre: "Persona Prueba25",
  matricula: "M-0001",
  usuarioRed: "uprueba25",
  telefono: null,
  movil: null,
  responsable: "uprueba01",
  administrador: false,
  activado: true,
  nuncaCaduca: false,
};

describe("formularioDe y datosDe", () => {
  it("lo que se muestra sin valor es un campo vacío, y al enviarlo vuelve a ser sin valor", () => {
    const f = formularioDe(guardados);
    expect(f.telefono).toBe("");
    expect(datosDe(f)).toEqual(guardados);
  });

  it("recorta los textos y trata los vacíos como sin valor", () => {
    const f = {
      ...formularioDe(guardados),
      nombre: "  Persona Nueva ",
      telefono: "   ",
      movil: " 600 ",
    };
    expect(datosDe(f)).toEqual({
      ...guardados,
      nombre: "Persona Nueva",
      telefono: null,
      movil: "600",
    });
  });
});

describe("hayCambios", () => {
  it("no hay cambios con lo mismo, ni con otros espacios, ni con otras mayúsculas del responsable", () => {
    const f = formularioDe(guardados);
    expect(hayCambios(guardados, f)).toBe(false);
    expect(hayCambios(guardados, { ...f, nombre: ` ${f.nombre} `, movil: "  " })).toBe(false);
    expect(hayCambios(guardados, { ...f, responsable: "UPRUEBA01" })).toBe(false);
  });

  it("hay cambios con cualquier dato distinto, también administrador y activado", () => {
    const f = formularioDe(guardados);
    for (const cambio of [
      { nombre: "Otro nombre" },
      { matricula: "" },
      { telefono: "900" },
      { responsable: "" },
      { administrador: true },
      { activado: false },
      { nuncaCaduca: true },
    ]) {
      expect(hayCambios(guardados, { ...f, ...cambio }), JSON.stringify(cambio)).toBe(true);
    }
  });
});

describe("confirmaciones", () => {
  const f = formularioDe(guardados);
  it("no pide confirmar cambios que no son de nombre, administración ni activación", () => {
    expect(confirmaciones("Persona", guardados, { ...f, telefono: "900", movil: "600" })).toEqual(
      [],
    );
    // Solo cambian los espacios del nombre: no es otro nombre.
    expect(confirmaciones("Persona", guardados, { ...f, nombre: ` ${f.nombre} ` })).toEqual([]);
  });

  it("avisa de que otras aplicaciones no cambian el nombre ya guardado", () => {
    const frases = confirmaciones("Persona", guardados, { ...f, nombre: "Persona Otra" });
    expect(frases).toEqual([
      "Va a cambiar el nombre. Lo que otras aplicaciones ya hayan guardado con el nombre anterior no cambia.",
    ]);
  });

  it("dice qué podrá hacer o dejará de poder hacer, con el nombre de la persona", () => {
    const dar = confirmaciones("Persona Prueba25", guardados, { ...f, administrador: true });
    expect(dar).toHaveLength(1);
    expect(dar[0]).toContain("Persona Prueba25");
    expect(dar[0]).toContain("Podrá ver todas las aplicaciones");
    const quitar = confirmaciones("Persona Prueba25", { ...guardados, administrador: true }, f);
    expect(quitar[0]).toContain("Dejará de poder gestionar personas y permisos");
    const desactivar = confirmaciones("Persona Prueba25", guardados, { ...f, activado: false });
    expect(desactivar[0]).toContain("no podrá entrar en la Lanzadera");
    expect(desactivar[0]).toContain(
      "Mientras se siga usando la Lanzadera de Access, esta persona podría seguir entrando en ella desde algunos equipos",
    );
    const reactivar = confirmaciones("Persona Prueba25", { ...guardados, activado: false }, f);
    expect(reactivar[0]).toContain("Podrá volver a entrar");
    // El aviso de Access es solo de la desactivación.
    expect(reactivar[0]).not.toContain("Lanzadera de Access");
    expect(confirmaciones("Persona", guardados, { ...f, administrador: true })[0]).not.toContain(
      "Lanzadera de Access",
    );
  });

  it("con los dos cambios, una frase para cada uno", () => {
    expect(
      confirmaciones("Persona", guardados, { ...f, administrador: true, activado: false }),
    ).toHaveLength(2);
    expect(
      confirmaciones("Persona", guardados, { ...f, nombre: "Otra", administrador: true }),
    ).toHaveLength(2);
  });
});

describe("avisosDeBaja", () => {
  const CONSECUENCIAS =
    "Al reactivarla, la fecha de baja se quita: volverá a recibir los correos automáticos y a salir en las listas de responsables de las demás aplicaciones.";

  it("avisa de los correos y de las listas de responsables; si además está bloqueada, dice desde cuándo", () => {
    expect(avisosDeBaja({ fechaBaja: "2029-03-15", fechaBloqueo: null })).toEqual([CONSECUENCIAS]);
    expect(avisosDeBaja({ fechaBaja: "2029-03-15", fechaBloqueo: "2029-05-03" })).toEqual([
      "También está bloqueada desde el 03/05/2029: el bloqueo se quita a la vez.",
      CONSECUENCIAS,
    ]);
  });
});

describe("validarDatos", () => {
  const sinValor: DatosEditables = { ...guardados, matricula: null, usuarioRed: null };

  it("acepta los datos buenos y los vacíos opcionales", () => {
    expect(
      validarDatos(normalizarDatos({ ...guardados, telefono: "  ", movil: "" }), guardados),
    ).toEqual({});
    expect(validarDatos({ ...sinValor, usuarioRed: "unuevo", matricula: "M-9" }, sinValor)).toEqual(
      {},
    );
  });

  it("el usuario de red y la matrícula son obligatorios, también si ya estaban sin valor", () => {
    expect(validarDatos({ ...sinValor, telefono: "900" }, sinValor)).toEqual({
      usuarioRed: "El usuario de red es obligatorio.",
      matricula: "La matrícula es obligatoria.",
    });
    expect(validarDatos({ ...sinValor, matricula: "M-9" }, sinValor)).toEqual({
      usuarioRed: "El usuario de red es obligatorio.",
    });
    expect(validarDatos({ ...sinValor, usuarioRed: "unuevo" }, sinValor)).toEqual({
      matricula: "La matrícula es obligatoria.",
    });
  });

  it("no se exigen si lo único que cambia es desactivar; reactivar o cambiar algo más, sí", () => {
    const faltan = {
      usuarioRed: "El usuario de red es obligatorio.",
      matricula: "La matrícula es obligatoria.",
    };
    const inactiva = { ...sinValor, activado: false };
    expect(validarDatos(inactiva, sinValor)).toEqual({});
    expect(validarDatos({ ...inactiva, telefono: "900" }, sinValor)).toEqual(faltan);
    expect(validarDatos({ ...inactiva, administrador: true }, sinValor)).toEqual(faltan);
    expect(validarDatos(sinValor, inactiva)).toEqual(faltan);
  });

  it("en el alta no se exigen antes de enviar: el servidor sabe si la persona ya está en el legacy", () => {
    expect(validarCambios(sinValor, sinValor)).toEqual({});
    expect(validarCambios({ ...sinValor, movil: "6\u0007" }, sinValor)).toEqual({
      movil: MENSAJES_DATOS.movil,
    });
  });

  it("el nombre es obligatorio y se nombra el campo en cada rechazo", () => {
    expect(validarDatos(normalizarDatos({ ...guardados, nombre: "  " }), guardados)).toEqual({
      nombre: MENSAJES_DATOS.nombre,
    });
    expect(validarDatos({ ...guardados, telefono: "9\u0000" }, guardados)).toEqual({
      telefono: MENSAJES_DATOS.telefono,
    });
    expect(validarDatos({ ...guardados, movil: "x".repeat(256) }, guardados)).toEqual({
      movil: MENSAJES_DATOS.movil,
    });
    expect(validarDatos({ ...guardados, usuarioRed: "u".repeat(51) }, sinValor)).toEqual({
      usuarioRed: MENSAJES_DATOS.usuarioRed,
    });
  });

  it("los límites y los caracteres de control solo se comprueban en lo que cambia", () => {
    const viejo: DatosEditables = {
      ...guardados,
      usuarioRed: "u".repeat(60),
      movil: "6\u0007",
      matricula: "m".repeat(300),
    };
    expect(validarDatos(viejo, viejo)).toEqual({});
    expect(validarDatos({ ...viejo, telefono: "900" }, viejo)).toEqual({});
    expect(validarDatos({ ...viejo, movil: "5\u0008" }, viejo)).toEqual({
      movil: MENSAJES_DATOS.movil,
    });
    expect(validarDatos({ ...viejo, matricula: "m".repeat(301) }, viejo)).toEqual({
      matricula: MENSAJES_DATOS.matricula,
    });
    // El nombre sigue siendo obligatorio aunque no cambie.
    expect(validarDatos({ ...viejo, nombre: null }, { ...viejo, nombre: null })).toEqual({
      nombre: MENSAJES_DATOS.nombre,
    });
  });

  it("la matrícula no se vacía si tenía valor, y el usuario de red no se cambia ni se vacía si lo tenía", () => {
    expect(validarDatos({ ...guardados, matricula: null }, guardados)).toEqual({
      matricula: MENSAJE_MATRICULA_VACIADA,
    });
    expect(validarDatos({ ...guardados, matricula: "M-2" }, guardados)).toEqual({});
    for (const usuarioRed of [null, "otro", "UPRUEBA25"]) {
      expect(validarDatos({ ...guardados, usuarioRed }, guardados)).toEqual({
        usuarioRed: MENSAJE_USUARIO_RED_FIJO,
      });
    }
  });
});

describe("cuerpoDeAlta", () => {
  const ninguno = {
    EsUsuarioAdministrador: false,
    EsUsuarioCalidad: false,
    EsUsuarioEconomia: false,
    EsUsuarioSecretaria: false,
    EsUsuarioTecnico: false,
    EsUsuarioCalidadAvisos: false,
  };

  it("sin datos opcionales ni permisos solo lleva el correo y el nombre", () => {
    expect(
      cuerpoDeAlta("p@ejemplo.invalid", { ...formularioVacio, nombre: "Persona" }, {}),
    ).toEqual({
      correo: "p@ejemplo.invalid",
      nombre: "Persona",
    });
  });

  it("lleva los datos escritos, recortados, y solo los permisos de las aplicaciones con algo marcado", () => {
    const cuerpo = cuerpoDeAlta(
      "p@ejemplo.invalid",
      {
        ...formularioVacio,
        nombre: "Persona",
        matricula: " M-1 ",
        telefono: "   ",
        responsable: "uprueba01",
      },
      { 19: { ...ninguno, EsUsuarioTecnico: true }, 23: ninguno },
    );
    expect(cuerpo).toEqual({
      correo: "p@ejemplo.invalid",
      nombre: "Persona",
      matricula: "M-1",
      responsable: "uprueba01",
      permisos: [{ idAplicacion: 19, permisos: { ...ninguno, EsUsuarioTecnico: true } }],
    });
  });

  it("nunca lleva administración ni activación", () => {
    const cuerpo = cuerpoDeAlta("p@ejemplo.invalid", { ...formularioVacio, nombre: "P" }, {});
    expect(Object.keys(cuerpo)).not.toContain("administrador");
    expect(Object.keys(cuerpo)).not.toContain("activado");
  });
});
