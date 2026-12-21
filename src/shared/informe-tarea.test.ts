import { describe, expect, it } from "vitest";
import { diasParaElFin, diasParaElHito, fechaInforme } from "./informe-tarea.js";

const HOY = "2026-12-14";
const base = { fechafincontrato: "2026-12-20", garantiameses: 12, fechacertificacion: null };

describe("diasParaElFin (Expediente.DiasParaElFin, Expediente.cls:436-467)", () => {
  it("sin certificación cuenta hasta el fin de contrato", () => {
    expect(diasParaElFin(base, HOY)).toBe("6");
  });
  it("con certificación posterior al fin cuenta hasta la certificación", () => {
    expect(diasParaElFin({ ...base, fechacertificacion: "2026-12-30" }, HOY)).toBe("16");
  });
  it("con certificación anterior (o igual) al fin cuenta hasta el fin", () => {
    expect(diasParaElFin({ ...base, fechacertificacion: "2026-12-16" }, HOY)).toBe("6");
    expect(diasParaElFin({ ...base, fechacertificacion: "2026-12-20" }, HOY)).toBe("6");
  });
  it("es 0 el día del fin y negativo si ya pasó", () => {
    expect(diasParaElFin({ ...base, fechafincontrato: HOY }, HOY)).toBe("0");
    expect(diasParaElFin({ ...base, fechafincontrato: "2026-12-10" }, HOY)).toBe("-4");
  });
  it("queda vacío sin fecha de fin válida o sin meses de garantía numéricos", () => {
    expect(diasParaElFin({ ...base, fechafincontrato: null }, HOY)).toBe("");
    expect(diasParaElFin({ ...base, fechafincontrato: "2026-02-30" }, HOY)).toBe("");
    expect(diasParaElFin({ ...base, garantiameses: null }, HOY)).toBe("");
    expect(diasParaElFin({ ...base, garantiameses: "doce" }, HOY)).toBe("");
  });
  it("con 0 meses de garantía sí hay dato (IsNumeric)", () => {
    expect(diasParaElFin({ ...base, garantiameses: "0" }, HOY)).toBe("6");
  });
  it("cuenta días de calendario al cambiar de año", () => {
    expect(diasParaElFin({ ...base, fechafincontrato: "2027-01-02" }, HOY)).toBe("19");
  });
});

describe("diasParaElHito (ExpedienteHito.DiasParaElFin)", () => {
  it("cuenta hasta la fecha del hito, con o sin hora", () => {
    expect(diasParaElHito("2026-12-15", HOY)).toBe("1");
    expect(diasParaElHito("2026-12-14 10:30:00", HOY)).toBe("0");
  });
  it("sin fecha válida queda vacío", () => {
    expect(diasParaElHito(null, HOY)).toBe("");
    expect(diasParaElHito("", HOY)).toBe("");
  });
});

describe("fechaInforme", () => {
  it("da dd/mm/aaaa y deja en blanco lo que no es fecha", () => {
    expect(fechaInforme("2026-01-05")).toBe("05/01/2026");
    expect(fechaInforme("2026-01-05 10:00:00")).toBe("05/01/2026");
    expect(fechaInforme(null)).toBe("");
    expect(fechaInforme("")).toBe("");
    expect(fechaInforme("2026-13-01")).toBe("");
  });
});
