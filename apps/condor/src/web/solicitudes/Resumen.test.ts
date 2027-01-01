import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Requisito } from "../../shared/requisitos";
import type { ResumenSolicitud } from "../../shared/solicitud";
import { Requisitos } from "./Requisitos";
import { AvisoRechazada, EstadoActual, Resumen } from "./Resumen";

const RESUMEN: ResumenSolicitud = {
  id: 1,
  codigo: "PC-2026-0001",
  tipo: "PC",
  tipoNombre: "Propuesta de Cambio",
  estado: "REGISTRO",
  descripcionEstado: "Descripción de prueba.",
  avisoEstado: null,
  fechaCreacion: "2026-11-20T09:05:00",
  creadaPor: "Persona Prueba02",
  decisionCalidad: null,
  motivoRechazo: null,
  verCambiosRechazo: false,
  ncAsociada: { id: 41, codigo: "NC-2026-0041" },
  codigoExpediente: "EXP-2026-0001",
  nemotecnico: "NEMO-PRUEBA",
  contratistas: ["SUM-A", "SUM-B"],
  subsuministradores: ["SUB-C"],
  responsableTecnico: "Persona Prueba03",
  responsableCalidad: "Persona Prueba04",
  rechazada: false,
  rechazo: null,
  idPeticion: null,
};

const texto = (html: string) => html.replace(/<[^>]+>/g, "");
const campos = (cambios: Partial<ResumenSolicitud> = {}) => {
  const html = renderToStaticMarkup(
    createElement(Resumen, { resumen: { ...RESUMEN, ...cambios }, tiempoCiclo: "1d 2m" }),
  );
  return [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/gs)].map(([, nombre, valor = ""]) => [
    nombre,
    texto(valor),
  ]);
};
const estado = (cambios: Partial<ResumenSolicitud>) =>
  renderToStaticMarkup(createElement(EstadoActual, { resumen: { ...RESUMEN, ...cambios } }));
const aviso = (cambios: Partial<ResumenSolicitud>) =>
  renderToStaticMarkup(createElement(AvisoRechazada, { resumen: { ...RESUMEN, ...cambios } }));

it("enseña los campos del resumen, con sus nombres y en su orden", () => {
  expect(campos({ decisionCalidad: "PENDIENTE" })).toEqual([
    ["Tipo", "Propuesta de Cambio"],
    ["F. Solicitud", "20/11/2026"],
    ["Decisión Calidad", "PENDIENTE"],
    ["NC Asociada", "NC-2026-0041"],
    ["Expediente", "NEMO-PRUEBA (EXP-2026-0001)"],
    ["Contratista", "SUM-A | SUM-B"],
    ["Sub-suministradores", "SUB-C"],
    ["Resp. Técnico", "Persona Prueba03"],
    ["Técnico Calidad", "Persona Prueba04"],
    ["Creado por", "Persona Prueba02 el 20/11/2026 09:05"],
    ["Tiempo de Ciclo", "1d 2m"],
  ]);
});

it("pone «N/A» en lo que falta, y la decisión de Calidad solo sale si la hay", () => {
  const vacio = campos({
    ncAsociada: null,
    nemotecnico: null,
    codigoExpediente: " ",
    contratistas: [],
    subsuministradores: [],
    responsableTecnico: null,
    responsableCalidad: "",
    creadaPor: "",
  });
  expect(vacio).toEqual([
    ["Tipo", "Propuesta de Cambio"],
    ["F. Solicitud", "20/11/2026"],
    ["NC Asociada", "N/A"],
    ["Expediente", "N/A (N/A)"],
    ["Contratista", "N/A"],
    ["Sub-suministradores", "N/A"],
    ["Resp. Técnico", "N/A"],
    ["Técnico Calidad", "N/A"],
    ["Creado por", "N/A el 20/11/2026 09:05"],
    ["Tiempo de Ciclo", "1d 2m"],
  ]);
});

it("una no conformidad que no se encuentra enseña su número", () => {
  expect(campos({ ncAsociada: { id: 77, codigo: null } })).toContainEqual([
    "NC Asociada",
    "ID: 77 (No encontrada)",
  ]);
});

it("el aviso de rechazada lleva fecha, persona y motivo, o solo el aviso si no quedó registro", () => {
  const rechazo = { fecha: "2026-12-28T09:00:00", usuario: "Persona Prueba02", motivo: "<b>x</b>" };
  expect(aviso({})).toBe("");
  expect(texto(aviso({ rechazada: true }))).toBe(
    "La solicitud está rechazada: solo se puede consultar.",
  );
  expect(texto(aviso({ rechazada: true, rechazo }))).toBe(
    "La solicitud está rechazada: solo se puede consultar.Rechazada el 28/12/2026 por Persona Prueba02. Motivo: &lt;b&gt;x&lt;/b&gt;",
  );
});

it("el estado lleva su descripción, su recuadro y el motivo del rechazo de Calidad", () => {
  expect(texto(estado({ descripcionEstado: null }))).toBe("N/A");
  const conAviso = { titulo: "Estado:", texto: "Esperando cambios del técnico" };
  expect(texto(estado({ avisoEstado: conAviso, motivoRechazo: "Línea 1\nLínea 2" }))).toBe(
    "Descripción de prueba.Estado: Esperando cambios del técnicoMotivo de rechazo: Línea 1\nLínea 2",
  );
  expect(texto(estado({ motivoRechazo: "" }))).toContain("Motivo de rechazo: N/A");
});

it("cada requisito dice con palabras cómo está, y sin ninguno lo explica", () => {
  const pintar = (requisitos: Requisito[]) =>
    texto(renderToStaticMarkup(createElement(Requisitos, { requisitos })));
  expect(
    pintar([
      { clave: "a", texto: "Uno", estado: "cumplido" },
      { clave: "b", texto: "Dos", estado: "pendiente" },
      { clave: "c", texto: "Tres", estado: "manual" },
    ]),
  ).toBe("Uno CumplidoDos PendienteTres Manual");
  expect(pintar([])).toBe("No hay requisitos que mostrar en este estado.");
});
