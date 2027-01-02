import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Contexto, PENDIENTES, pendientesDe, rotulo } from "../src/web/pendientes/lista.js";

type Paridad = { funciones: Record<string, { comportamientos: Record<string, object> }> };

const paridad: Paridad = JSON.parse(
  readFileSync(new URL("../paridad.json", import.meta.url), "utf8"),
);
const ids = Object.keys(paridad.funciones);
const falta = (id: string) =>
  Object.values(paridad.funciones[id]?.comportamientos ?? {}).some((c) => "pendiente" in c);
const anunciadas = new Set<string>(PENDIENTES.flatMap((p) => p.con));

describe("la lista de pendientes y paridad.json", () => {
  it("tiene todas las capacidades a las que les falta algo", () => {
    expect(ids.filter((id) => falta(id) && !anunciadas.has(id))).toEqual([]);
  });

  it("no anuncia una capacidad ya hecha ni una que no existe", () => {
    expect([...anunciadas].filter((id) => !ids.includes(id) || !falta(id))).toEqual([]);
  });

  it("no repite ninguna clave", () => {
    const claves = PENDIENTES.map((p) => p.clave);
    expect(new Set(claves).size).toBe(claves.length);
  });
});

const claves = (contexto: Contexto) => pendientesDe(contexto).map((p) => p.clave);
const fase = (estado: number, rol: Contexto["rol"], conMotivo = false) =>
  claves({ lugar: "fase", rol, estado, conMotivo });

/** `GenerarHTML_VisualizadorDeEstado` (`WorkflowServicio.cls:150-390` at 26be0a2). */
describe("acciones de cada fase, según el perfil", () => {
  it.each([
    [1, ["avanzar"], []],
    [2, ["avanzar"], []],
    [3, ["avanzar-desarrollo", "deshacer-fase"], ["avanzar-desarrollo"]],
    [4, ["aceptar-tecnica", "devolver-tecnica", "deshacer-fase"], []],
    [5, ["exportar-borrador", "enviar-rac", "deshacer-fase"], []],
    [
      6,
      ["aprobar-rac", "comentarios-rac", "importar-rac", "deshacer-revision"],
      ["aprobar-rac", "comentarios-rac", "importar-rac", "deshacer-revision"],
    ],
    [7, ["generar-pdf", "adjuntar-firmado", "deshacer-fase"], ["generar-pdf", "adjuntar-firmado"]],
    [8, ["reabrir"], []],
    [9, [], []],
  ])("en el estado %i", (estado, gestion, tecnico) => {
    expect(fase(estado, "calidad")).toEqual(gestion);
    expect(fase(estado, "administrador")).toEqual(gestion);
    expect(fase(estado, "tecnico")).toEqual(tecnico);
  });

  it("corregir el motivo solo tras un rechazo de Calidad, y no el Técnico", () => {
    expect(fase(3, "calidad", true)).toContain("corregir-motivo");
    expect(fase(3, "calidad")).not.toContain("corregir-motivo");
    expect(fase(3, "tecnico", true)).not.toContain("corregir-motivo");
  });

  it("sin saber la fase, enseña todas las del perfil", () => {
    const todas = claves({ lugar: "fase", rol: "calidad", estado: null });
    expect(todas).toContain("avanzar");
    expect(todas).toContain("adjuntar-firmado");
  });
});

describe("rótulos como en el Access", () => {
  const rotulos = (estado: number, siguiente?: string) =>
    pendientesDe({ lugar: "fase", rol: "calidad", estado }).map((p) => rotulo(p, siguiente));

  it("avanzar dice a qué fase, si se sabe", () => {
    expect(rotulos(1, "REGISTRO")).toEqual(["Avanzar a 'REGISTRO'"]);
    expect(rotulos(1)).toEqual(["Avanzar a la fase siguiente"]);
  });

  it("los botones de cada fase", () => {
    expect(rotulos(4)).toEqual([
      "Aceptar y Avanzar",
      "Rechazar (Devolver a Técnico)",
      "RESET FASE",
    ]);
    expect(rotulos(6)).toEqual([
      "Aprobado sin comentarios",
      "Revisado con comentarios",
      "Importar Word con comentarios RAC",
      "RESET FASE",
    ]);
    expect(rotulos(7)).toEqual([
      "Generar PDF firma",
      "Adjuntar PDF firmado (Aprobar)",
      "RESET FASE",
    ]);
  });

  it("en la fase, solo las de deshacer son destructivas", () => {
    const peligrosas = PENDIENTES.filter((p) => p.peligro && p.lugares.includes("fase"));
    expect(peligrosas.map((p) => p.clave)).toEqual([
      "deshacer-fase",
      "deshacer-revision",
      "reabrir",
    ]);
  });
});

describe("acciones de la solicitud y de sus adjuntos", () => {
  const ficha = (estado: number, rol: Contexto["rol"]) => claves({ lugar: "ficha", rol, estado });

  it("editar, rechazar, deshacer el rechazo y eliminar", () => {
    expect(ficha(1, "calidad")).toEqual(["editar-pre-registro", "rechazar"]);
    expect(ficha(5, "calidad")).toEqual(["rechazar"]);
    expect(ficha(9, "calidad")).toEqual(["deshacer-rechazo"]);
    expect(ficha(8, "administrador")).toEqual(["rechazar"]);
    expect(ficha(9, "administrador")).toEqual(["deshacer-rechazo", "eliminar"]);
    expect(ficha(4, "administrador")).toContain("eliminar");
    expect(ficha(1, "tecnico")).toEqual([]);
  });

  it("los adjuntos no se cambian en una rechazada ni los cambia el Técnico", () => {
    const adjuntos = (estado: number, rol: Contexto["rol"]) =>
      claves({ lugar: "adjuntos", rol, estado });
    expect(adjuntos(4, "calidad")).toEqual(["anadir-adjunto", "eliminar-adjunto"]);
    expect(adjuntos(9, "calidad")).toEqual([]);
    expect(adjuntos(4, "tecnico")).toEqual([]);
  });
});

describe("peticiones, datos y entradas", () => {
  it("la petición: el alta de la solicitud solo si está aprobada y sin solicitud", () => {
    const peticion = (altaPosible: boolean, rol: Contexto["rol"] = "calidad") =>
      claves({ lugar: "peticion", rol, altaPosible });
    expect(peticion(false)).toEqual([
      "editar-peticion",
      "eliminar-peticion",
      "sustituir-documento",
      "vincular-solicitud",
      "quitar-solicitud",
    ]);
    expect(peticion(true)).toContain("alta-desde-peticion");
    expect(peticion(true, "tecnico")).toEqual([]);
  });

  it("cada bloque se puede guardar; cargar y restaurar, solo donde el Access lo tiene", () => {
    const bloque = (pestana: Contexto["pestana"]) =>
      pendientesDe({ lugar: "bloque", rol: "tecnico", tipo: "CD_CA", pestana }).map(
        (p) => p.con[0],
      );
    expect(bloque("general")).toEqual(["CON-039", "CON-077", "CON-078"]);
    expect(bloque("detalle")).toEqual(["CON-040"]);
    expect(bloque("aprobacion")).toEqual(["CON-042", "CON-077", "CON-078"]);
    expect(bloque("autoridad")).toEqual(["CON-044"]);
  });

  it("«No aprobado» se guarda con la decisión final de su tipo", () => {
    const decision = (tipo: Contexto["tipo"]) =>
      pendientesDe({ lugar: "bloque", tipo, pestana: "autoridad" }).flatMap((p) => p.con);
    expect(decision("PC")).toEqual(["CON-029", "CON-105"]);
    expect(decision("PC_SUB")).toEqual(["CON-037", "CON-106"]);
    expect(decision("CD_CA")).toEqual(["CON-044", "CON-107"]);
    expect(decision("CD_CA_SUB")).toEqual(["CON-051", "CON-108"]);
  });

  it("los correos, según lo que se puede hacer en cada fase", () => {
    const correos = (estado: number) => claves({ lugar: "correos", rol: "tecnico", estado });
    expect(correos(1)).toEqual(["correo-fase", "correo-rechazo", "correo-eliminar"]);
    expect(correos(4)).toEqual([
      "correo-fase",
      "correo-deshacer",
      "correo-rechazo",
      "correo-eliminar",
    ]);
    expect(correos(8)).toEqual(["correo-deshacer", "correo-rechazo"]);
    expect(correos(9)).toEqual(["correo-eliminar"]);
  });

  it("el Técnico no ve «Nueva solicitud» en ningún sitio", () => {
    for (const lugar of ["menu", "inicio", "solicitudes", "peticiones"] as const) {
      expect(claves({ lugar, rol: "tecnico" })).toEqual([]);
    }
  });
});
