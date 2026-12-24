import { describe, expect, it } from "vitest";
import { ImagenRota, limpiarImagen } from "../src/server/imagen.js";
import {
  ADOBE,
  bloquePng,
  bloquesDe,
  COMENTARIO,
  exifConGps,
  FIRMA_PNG,
  ICC,
  JFIF,
  jpeg,
  marcadoresJpeg,
  nucleoJpeg,
  pixelesPng,
  png,
  segmentoJpeg,
  XMP,
} from "./imagenes-ayudas.js";

const limpiarPng = (c: Buffer) => limpiarImagen(c, "image/png");
const limpiarJpeg = (c: Buffer) => limpiarImagen(c, "image/jpeg");
const texto = (t: string) => Buffer.from(t, "latin1");

describe("PNG", () => {
  it("una imagen sin metadatos queda idéntica byte a byte", () => {
    const original = png();
    expect(limpiarPng(original).equals(original)).toBe(true);
  });

  it("quita texto, EXIF, fecha y cualquier bloque que no esté en la lista, y deja los píxeles iguales", () => {
    const original = png({
      antes: [
        bloquePng("gAMA", Buffer.from([0, 1, 0x86, 0xa0])),
        bloquePng("pHYs", Buffer.from([0, 0, 0x0e, 0xc4, 0, 0, 0x0e, 0xc4, 1])),
        bloquePng("tEXt", texto("Author\0Persona Prueba01")),
        bloquePng("iTXt", texto("XML:com.adobe.xmp\0\0\0\0\0<x/>")),
        bloquePng("eXIf", exifConGps()),
        bloquePng("tIME", Buffer.from([7, 234, 12, 24, 10, 0, 0])),
        bloquePng("zTXt", texto("Comment\0\0xx")),
        bloquePng("prVt", texto("privado")),
      ],
      despues: [bloquePng("tEXt", texto("Software\0Editor"))],
    });
    const limpio = limpiarPng(original);
    expect(bloquesDe(limpio).map(([t]) => t)).toEqual(["IHDR", "gAMA", "pHYs", "IDAT", "IEND"]);
    expect(limpio.includes(texto("Persona Prueba01"))).toBe(false);
    expect(limpio.includes(texto("Software"))).toBe(false);
    expect(pixelesPng(limpio).equals(pixelesPng(original))).toBe(true);
    expect(limpio.length).toBeLessThan(original.length);
  });

  it("conserva solo los bloques de la lista, en su orden", () => {
    const todos = ["PLTE", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "pHYs"];
    const original = png({ antes: todos.map((t) => bloquePng(t, Buffer.alloc(3, 1))) });
    expect(bloquesDe(limpiarPng(original)).map(([t]) => t)).toEqual([
      "IHDR",
      ...todos,
      "IDAT",
      "IEND",
    ]);
  });

  it("descarta lo que haya detrás de IEND, como una página HTML", () => {
    const original = png({ cola: texto("<html><script>alert(1)</script></html>") });
    const limpio = limpiarPng(original);
    expect(limpio.includes(texto("<html>"))).toBe(false);
    expect(limpio.subarray(-12).equals(bloquePng("IEND"))).toBe(true);
    expect(pixelesPng(limpio).equals(pixelesPng(original))).toBe(true);
  });

  it.each([
    ["truncado antes de IEND", (p: Buffer) => p.subarray(0, p.length - 20)],
    ["truncado en mitad de la firma de un bloque", (p: Buffer) => p.subarray(0, 14)],
    ["solo la firma", () => FIRMA_PNG],
    ["sin IEND", (p: Buffer) => p.subarray(0, p.length - 12)],
    [
      "con un CRC erróneo",
      (p: Buffer) => {
        const c = Buffer.from(p);
        c[c.length - 20] = (c[c.length - 20] as number) ^ 0xff; // dentro de IDAT
        return c;
      },
    ],
    [
      "con un CRC erróneo en un bloque que se descartaría",
      () => {
        const t = bloquePng("tEXt", texto("a\0b"));
        t[t.length - 1] = (t[t.length - 1] as number) ^ 1;
        return png({ antes: [t] });
      },
    ],
    [
      "con la longitud de un bloque mayor que el fichero",
      () => {
        const t = bloquePng("tEXt", texto("a\0b"));
        t.writeUInt32BE(0x7fffffff, 0);
        return png({ antes: [t] });
      },
    ],
    [
      "con una longitud de 4 GB",
      () => {
        const t = bloquePng("tEXt", texto("a\0b"));
        t.writeUInt32BE(0xffffffff, 0);
        return png({ antes: [t] });
      },
    ],
    [
      "con una longitud que se sale por poco",
      () => {
        const t = bloquePng("IDAT", Buffer.alloc(4));
        t.writeUInt32BE(5, 0);
        return Buffer.concat([FIRMA_PNG, t]);
      },
    ],
    [
      "sin IHDR al principio",
      () => Buffer.concat([FIRMA_PNG, bloquePng("IDAT", Buffer.alloc(3)), bloquePng("IEND")]),
    ],
    ["sin datos de imagen", () => Buffer.concat([png().subarray(0, 8 + 25), bloquePng("IEND")])],
    [
      "con un bloque de nombre no válido",
      () => png({ antes: [bloquePng("t\u0001XT", Buffer.alloc(1))] }),
    ],
  ])("un PNG %s se rechaza con un mensaje claro", (_caso, construir) => {
    const entrada = construir(png());
    const probar = () => limpiarPng(entrada);
    expect(probar).toThrow(ImagenRota);
    expect(probar).toThrow(/^El pantallazo PNG está dañado y no se puede guardar: .+\.$/);
  });
});

describe("JPEG", () => {
  it("una imagen sin metadatos queda idéntica byte a byte", () => {
    const original = jpeg();
    expect(limpiarJpeg(original).equals(original)).toBe(true);
  });

  it("quita EXIF con GPS, XMP, comentarios y el resto de APPn, y conserva JFIF, ICC y Adobe", () => {
    const original = jpeg({
      cabecera: [
        JFIF,
        exifConGps(),
        XMP,
        segmentoJpeg(0xe5, texto("Photoshop 3.0\0datos")),
        ICC,
        COMENTARIO,
        ADOBE,
        segmentoJpeg(0xed, texto("Meta")),
      ],
    });
    const limpio = limpiarJpeg(original);
    expect(marcadoresJpeg(limpio)).toEqual([0xe0, 0xe2, 0xee, 0xdb, 0xc0, 0xc4, 0xda]);
    for (const rastro of ["Exif", "xmpmeta", "Photoshop", "herramienta", "II*"]) {
      expect(limpio.includes(texto(rastro))).toBe(false);
    }
    expect(nucleoJpeg(limpio).equals(nucleoJpeg(original))).toBe(true);
  });

  it("quita las miniaturas de JFXX y los APP2 que no son un perfil de color", () => {
    const jfxx = segmentoJpeg(0xe0, Buffer.concat([texto("JFXX\0"), Buffer.alloc(8, 9)]));
    const mpf = segmentoJpeg(0xe2, Buffer.concat([texto("MPF\0"), Buffer.alloc(8, 9)]));
    const limpio = limpiarJpeg(jpeg({ cabecera: [JFIF, jfxx, mpf] }));
    expect(marcadoresJpeg(limpio)).toEqual([0xe0, 0xdb, 0xc0, 0xc4, 0xda]);
  });

  it("descarta lo que haya detrás de EOI, como una página HTML", () => {
    const original = jpeg({ cola: texto("<html><script>alert(1)</script></html>") });
    const limpio = limpiarJpeg(original);
    expect(limpio.includes(texto("<html>"))).toBe(false);
    expect(limpio.subarray(-2).equals(Buffer.from([0xff, 0xd9]))).toBe(true);
    expect(nucleoJpeg(limpio).equals(nucleoJpeg(original))).toBe(true);
  });

  it("un JPEG de varios barridos (progresivo) sigue completo y válido", () => {
    const original = jpeg({ variosBarridos: true, cabecera: [JFIF, COMENTARIO] });
    const limpio = limpiarJpeg(original);
    expect(marcadoresJpeg(limpio)).toEqual([0xe0, 0xdb, 0xc0, 0xc4, 0xda, 0xc4, 0xda]);
    expect(nucleoJpeg(limpio).equals(nucleoJpeg(original))).toBe(true);
  });

  it("un 0xFF00 y un reinicio dentro de los datos no se toman por marcadores", () => {
    const original = jpeg({ cabecera: [JFIF, XMP] });
    expect(
      limpiarJpeg(original).includes(Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56])),
    ).toBe(true);
  });

  it.each([2, 3, 5, 6, 8])(
    "si la orientación es %i, la conserva en un EXIF mínimo sin GPS ni nada más",
    (orientacion) => {
      const original = jpeg({ cabecera: [JFIF, exifConGps(orientacion), COMENTARIO] });
      const limpio = limpiarJpeg(original);
      expect(marcadoresJpeg(limpio)).toEqual([0xe0, 0xe1, 0xdb, 0xc0, 0xc4, 0xda]);
      const exif = limpio.subarray(limpio.indexOf(Buffer.from([0xff, 0xe1])));
      expect(exif.readUInt16BE(2)).toBe(34);
      expect(exif.subarray(4, 10).toString("latin1")).toBe("Exif\0\0");
      // El único campo es la orientación (0x0112, SHORT, 1 valor).
      expect(exif.readUInt16BE(18)).toBe(1);
      expect(exif.readUInt16BE(20)).toBe(0x0112);
      expect(exif.readUInt16BE(22)).toBe(3);
      expect(exif.readUInt16BE(28)).toBe(orientacion);
      expect(nucleoJpeg(limpio).equals(nucleoJpeg(original))).toBe(true);
    },
  );

  it("sin JFIF, el EXIF mínimo va justo después de la marca inicial", () => {
    const limpio = limpiarJpeg(jpeg({ cabecera: [exifConGps(6)] }));
    expect(marcadoresJpeg(limpio)).toEqual([0xe1, 0xdb, 0xc0, 0xc4, 0xda]);
  });

  it("con orientación normal (1) o sin ella, no queda EXIF", () => {
    expect(marcadoresJpeg(limpiarJpeg(jpeg({ cabecera: [JFIF, exifConGps(1)] })))).not.toContain(
      0xe1,
    );
    expect(marcadoresJpeg(limpiarJpeg(jpeg({ cabecera: [JFIF, exifConGps()] })))).not.toContain(
      0xe1,
    );
  });

  it("un EXIF que no se entiende se descarta sin tumbar la imagen", () => {
    const roto = segmentoJpeg(
      0xe1,
      Buffer.concat([texto("Exif\0\0"), texto("II*\0"), Buffer.from([0xff, 0xff, 0xff, 0x7f])]),
    );
    const limpio = limpiarJpeg(jpeg({ cabecera: [JFIF, roto] }));
    expect(marcadoresJpeg(limpio)).toEqual([0xe0, 0xdb, 0xc0, 0xc4, 0xda]);
  });

  it.each([
    ["sin marca final", () => jpeg({ sinFin: true })],
    ["truncado en mitad de un bloque", () => jpeg().subarray(0, 30)],
    ["truncado en los datos", () => jpeg().subarray(0, jpeg().length - 8)],
    ["solo la marca inicial", () => Buffer.from([0xff, 0xd8])],
    [
      "con la longitud de un bloque mayor que el fichero",
      () => jpeg({ cabecera: [Buffer.from([0xff, 0xe1, 0xff, 0xff, 1, 2])] }),
    ],
    [
      "con una longitud de bloque menor que 2",
      () => jpeg({ cabecera: [Buffer.from([0xff, 0xe1, 0x00, 0x01])] }),
    ],
    [
      "con una longitud de bloque que se sale por poco",
      () => jpeg({ cabecera: [Buffer.from([0xff, 0xfe, 0x00, 0x09, 1, 2, 3])] }),
    ],
    [
      "con un byte suelto donde debía haber un marcador",
      () => jpeg({ cabecera: [Buffer.from([0x41])] }),
    ],
    ["sin datos de imagen", () => Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
    [
      "con datos antes de la cabecera de imagen",
      () =>
        Buffer.concat([
          Buffer.from([0xff, 0xd8]),
          segmentoJpeg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
          Buffer.from([1, 2, 0xff, 0xd9]),
        ]),
    ],
  ])("un JPEG %s se rechaza con un mensaje claro", (_caso, construir) => {
    const entrada = construir();
    const probar = () => limpiarJpeg(entrada);
    expect(probar).toThrow(ImagenRota);
    expect(probar).toThrow(/^El pantallazo JPEG está dañado y no se puede guardar: .+\.$/);
  });
});
