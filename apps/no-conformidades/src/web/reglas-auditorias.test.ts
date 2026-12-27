import { describe, expect, it } from "vitest";
import type { Auditorias } from "../shared/auditorias";
import {
  avisoDocumentos,
  comprobarAuditoria,
  descripcionAuditoria,
  loHecho,
  preguntaAuditoria,
  valoresAuditoria,
} from "./reglas-auditorias";

const AUDITORIA: Auditorias["items"][number] = {
  id: 2,
  nombre: "2026_Externa",
  tipo: "Externa",
  inicio: "2026-11-16",
  fin: "2026-11-20",
  noConformidades: 0,
  documentos: [{ id: 7, titulo: "Plan", archivo: "AU_w7.pdf" }],
};
const VALORES = { tipo: "Externa", fechaInicio: "2026-11-16", fechaFin: "2026-11-20" };

describe("una auditoría", () => {
  it("se abre con lo guardado, y lo que falta va vacío", () => {
    expect(valoresAuditoria(AUDITORIA)).toEqual(VALORES);
    expect(valoresAuditoria({ ...AUDITORIA, tipo: "", inicio: null, fin: null })).toEqual({
      tipo: "",
      fechaInicio: "",
      fechaFin: "",
    });
  });

  it("dice a la vez todo lo que falta, y que el inicio no puede ser posterior al fin", () => {
    expect(comprobarAuditoria({ tipo: "", fechaInicio: "", fechaFin: "" })).toEqual({
      tipo: "Elija el tipo",
      fechaInicio: "Ponga la fecha de inicio",
      fechaFin: "Ponga la fecha final",
    });
    expect(comprobarAuditoria({ ...VALORES, tipo: "", fechaInicio: "2026-11-21" })).toEqual({
      tipo: "Elija el tipo",
      fechaInicio: "No puede ser posterior a la fecha final",
    });
    expect(comprobarAuditoria({ ...VALORES, fechaInicio: VALORES.fechaFin })).toEqual({});
  });

  it("con documentos, dice por qué no cambian ni el año ni el tipo", () => {
    expect(avisoDocumentos(AUDITORIA)).toBe(
      "Tiene documentos guardados con el nombre actual. No se puede cambiar el año ni el tipo. Las fechas sí, dentro de 2026.",
    );
    expect(avisoDocumentos({ ...AUDITORIA, documentos: [] })).toBeUndefined();
    expect(avisoDocumentos(undefined)).toBeUndefined();
  });

  it("antes de eliminarla, cuántos documentos se van con ella", () => {
    expect(preguntaAuditoria(0)).toBe("No se puede deshacer.");
    expect(preguntaAuditoria(1)).toBe(
      "Se elimina también su documento, salvo el fichero que use otro. No se puede deshacer.",
    );
    expect(preguntaAuditoria(3)).toBe(
      "Se eliminan también sus 3 documentos, salvo los ficheros que use otro. No se puede deshacer.",
    );
  });

  it("al grabarla, su nombre y el que tenía si ha cambiado", () => {
    expect(loHecho("2026_Externa")).toEqual({
      hecho: "Auditoría 2026_Externa creada.",
      ademas: "Ya puede añadir sus documentos y sus no conformidades desde la lista.",
    });
    expect(loHecho("2026_Externa", "2026_Externa")).toEqual({
      hecho: "Auditoría 2026_Externa grabada.",
      ademas: undefined,
    });
    expect(loHecho("2025_Externa", "2026_Externa").ademas).toBe("Antes se llamaba 2026_Externa.");
  });

  it("se describe con su tipo y sus fechas, si las tiene", () => {
    expect(descripcionAuditoria(AUDITORIA)).toBe("Auditoría externa, del 16/11/2026 al 20/11/2026");
    expect(descripcionAuditoria({ ...AUDITORIA, tipo: "", inicio: null })).toBe("Auditoría");
  });
});
