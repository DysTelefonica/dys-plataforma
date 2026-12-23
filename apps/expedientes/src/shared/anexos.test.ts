import { describe, expect, it } from "vitest";
import {
  claveAnexo,
  EXTENSIONES_ANEXO,
  esEnlaceHttp,
  MAX_NOMBRE_ANEXO,
  MENSAJES_ANEXOS,
  motivoNombreAnexoNoValido,
  nombreAnexoNfc,
} from "./anexos.js";

describe("claveAnexo: ANEXOS/<idexpediente con 5 cifras>/<nombre>", () => {
  it('rellena el id con ceros hasta cinco cifras (Format(id, "00000"))', () => {
    expect(claveAnexo(7, "acta.pdf")).toBe("ANEXOS/00007/acta.pdf");
    expect(claveAnexo(1406, "acta.pdf")).toBe("ANEXOS/01406/acta.pdf");
  });
  it("límite: con cinco cifras o más no añade ceros ni recorta", () => {
    expect(claveAnexo(99999, "a.pdf")).toBe("ANEXOS/99999/a.pdf");
    expect(claveAnexo(123456, "a.pdf")).toBe("ANEXOS/123456/a.pdf");
  });
  it("normaliza el nombre a NFC: la forma descompuesta da la misma clave que la compuesta", () => {
    const nfd = "Informe an\u0303o\u0301.pdf";
    const nfc = "Informe a\u00f1o\u0301.pdf".normalize("NFC");
    expect(nombreAnexoNfc(nfd)).toBe(nfd.normalize("NFC"));
    expect(claveAnexo(5, nfd)).toBe(claveAnexo(5, nfc));
    expect(claveAnexo(5, nfd).normalize("NFC")).toBe(claveAnexo(5, nfd));
  });
  it("rechaza un id que no es un entero positivo", () => {
    expect(() => claveAnexo(0, "a.pdf")).toThrow();
    expect(() => claveAnexo(-1, "a.pdf")).toThrow();
    expect(() => claveAnexo(1.5, "a.pdf")).toThrow();
  });
});

describe("motivoNombreAnexoNoValido", () => {
  it("acepta nombres con tildes, espacios, guiones y la extensión en mayúsculas", () => {
    for (const n of [
      "Informe año ñandú.pdf",
      "a b-c_d (1).docx",
      "FOTO.JPG",
      "a.tar.zip",
      "ñ.PDF",
    ]) {
      expect(motivoNombreAnexoNoValido(n)).toBeNull();
    }
  });

  it.each(["\\", "/", ":", "*", "?", '"', "<", ">", "|"])(
    "rechaza el carácter prohibido en Windows %s",
    (c) => {
      expect(motivoNombreAnexoNoValido(`a${c}b.pdf`)).toBe(MENSAJES_ANEXOS.caracteres);
    },
  );
  it("rechaza los caracteres de control (incluido NUL)", () => {
    expect(motivoNombreAnexoNoValido("a\u0000b.pdf")).toBe(MENSAJES_ANEXOS.caracteres);
    expect(motivoNombreAnexoNoValido("a\tb.pdf")).toBe(MENSAJES_ANEXOS.caracteres);
    expect(motivoNombreAnexoNoValido("a\nb.pdf")).toBe(MENSAJES_ANEXOS.caracteres);
  });
  it("rechaza «..» en cualquier posición y rutas absolutas o con carpetas", () => {
    for (const n of ["..", "../a.pdf", "a..b.pdf", "..a.pdf", "a..pdf"]) {
      expect(motivoNombreAnexoNoValido(n)).not.toBeNull();
    }
    expect(motivoNombreAnexoNoValido("/etc/a.pdf")).toBe(MENSAJES_ANEXOS.caracteres);
    expect(motivoNombreAnexoNoValido("C:\\a.pdf")).toBe(MENSAJES_ANEXOS.caracteres);
    expect(motivoNombreAnexoNoValido("\\\\servidor\\a.pdf")).toBe(MENSAJES_ANEXOS.caracteres);
    expect(motivoNombreAnexoNoValido("a..b.pdf")).toBe(MENSAJES_ANEXOS.puntosSeguidos);
  });
  it("rechaza un nombre vacío, de solo espacios o sin nombre antes de la extensión", () => {
    expect(motivoNombreAnexoNoValido("")).toBe(MENSAJES_ANEXOS.vacio);
    expect(motivoNombreAnexoNoValido("   ")).toBe(MENSAJES_ANEXOS.vacio);
    expect(motivoNombreAnexoNoValido(".pdf")).toBe(MENSAJES_ANEXOS.vacio);
  });
  it("límite de 255 caracteres: 255 pasa, 256 no (contando la extensión)", () => {
    const ok = `${"a".repeat(MAX_NOMBRE_ANEXO - 4)}.pdf`;
    expect(ok).toHaveLength(255);
    expect(motivoNombreAnexoNoValido(ok)).toBeNull();
    expect(motivoNombreAnexoNoValido(`a${ok}`)).toBe(MENSAJES_ANEXOS.largo);
  });
  it("el límite se mide tras normalizar a NFC", () => {
    // 'n' + U+0303 (2 unidades) es 'ñ' (1) en NFC: 130 pares = 260 unidades en NFD, 130 en NFC.
    expect(motivoNombreAnexoNoValido(`${"n\u0303".repeat(130)}.pdf`)).toBeNull();
  });
  it("lista blanca de extensiones, sin distinguir mayúsculas", () => {
    for (const e of EXTENSIONES_ANEXO) {
      expect(motivoNombreAnexoNoValido(`a.${e}`)).toBeNull();
      expect(motivoNombreAnexoNoValido(`a.${e.toUpperCase()}`)).toBeNull();
    }
    for (const n of [
      "a.exe",
      "a.bat",
      "a.js",
      "a.html",
      "a.svg",
      "a.ps1",
      "a",
      "a.",
      "a.pdf ",
      "a.pdf.exe",
    ]) {
      expect(motivoNombreAnexoNoValido(n)).toBe(MENSAJES_ANEXOS.extension);
    }
  });
  it("sin duplicado sin distinguir mayúsculas ni forma Unicode en el mismo expediente", () => {
    const existentes = ["Acta.PDF", "otro.docx"];
    expect(motivoNombreAnexoNoValido("acta.pdf", existentes)).toBe(MENSAJES_ANEXOS.repetido);
    expect(motivoNombreAnexoNoValido("ACTA.pdf", existentes)).toBe(MENSAJES_ANEXOS.repetido);
    expect(motivoNombreAnexoNoValido("nuevo.pdf", existentes)).toBeNull();
    expect(motivoNombreAnexoNoValido("a\u00f1o.pdf", ["An\u0303o.PDF"])).toBe(
      MENSAJES_ANEXOS.repetido,
    );
    expect(motivoNombreAnexoNoValido("acta.pdf", [])).toBeNull();
  });
});

describe("esEnlaceHttp (acceso a SharePoint)", () => {
  it("acepta http y https con host", () => {
    for (const u of [
      "https://sharepoint.ejemplo.invalid/expedientes/2026/1",
      "http://sharepoint.ejemplo.invalid/a b?x=1#y",
      "HTTPS://ejemplo.invalid/",
    ]) {
      expect(esEnlaceHttp(u)).toBe(true);
    }
  });
  it("rechaza otros esquemas, rutas locales, texto y URL sin host", () => {
    for (const u of [
      "javascript:alert(1)",
      "file:///c:/a.txt",
      "ftp://ejemplo.invalid/a",
      "\\\\servidor\\carpeta",
      "C:\\carpeta",
      "sharepoint.ejemplo.invalid/a",
      "https://",
      "http:///a",
      "texto libre",
      "",
      " https://ejemplo.invalid",
    ]) {
      expect(esEnlaceHttp(u)).toBe(false);
    }
  });
});
