import { crc32, deflateSync, inflateSync } from "node:zlib";

/*
 * Imágenes de prueba construidas a mano, con la estructura real de un PNG y de un JPEG. No hay decodificador de
 * imágenes en el proyecto: los píxeles de un PNG se comparan descomprimiendo sus bloques IDAT (zlib) y los de un
 * JPEG, byte a byte en sus tablas y datos codificados (la limpieza nunca los toca).
 */

export const FIRMA_PNG = Buffer.from("89504e470d0a1a0a", "hex");

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

/** Un bloque PNG completo: longitud, tipo, datos y CRC. */
export function bloquePng(tipo: string, datos: Buffer = Buffer.alloc(0)): Buffer {
  const cuerpo = Buffer.concat([Buffer.from(tipo, "latin1"), datos]);
  return Buffer.concat([u32(datos.length), cuerpo, u32(crc32(cuerpo))]);
}

export type OpcionesPng = {
  ancho?: number;
  alto?: number;
  /** Bloques que se insertan entre IHDR y IDAT. */
  antes?: Buffer[];
  /** Bloques que se insertan entre IDAT e IEND. */
  despues?: Buffer[];
  /** Bytes que se añaden tras IEND. */
  cola?: Buffer;
};

/** Los píxeles de una imagen de prueba: un degradado reconocible, RGB de 8 bits. */
export function filasPng(ancho: number, alto: number): Buffer {
  const filas: Buffer[] = [];
  for (let y = 0; y < alto; y++) {
    const fila = Buffer.alloc(1 + ancho * 3);
    for (let x = 0; x < ancho; x++) {
      fila[1 + x * 3] = (x * 40 + y) & 255;
      fila[2 + x * 3] = (y * 50 + x) & 255;
      fila[3 + x * 3] = (x * y + 7) & 255;
    }
    filas.push(fila);
  }
  return Buffer.concat(filas);
}

export function png({
  ancho = 6,
  alto = 5,
  antes = [],
  despues = [],
  cola,
}: OpcionesPng = {}): Buffer {
  const ihdr = Buffer.concat([u32(ancho), u32(alto), Buffer.from([8, 2, 0, 0, 0])]);
  return Buffer.concat([
    FIRMA_PNG,
    bloquePng("IHDR", ihdr),
    ...antes,
    bloquePng("IDAT", deflateSync(filasPng(ancho, alto))),
    ...despues,
    bloquePng("IEND"),
    ...(cola ? [cola] : []),
  ]);
}

/** Los bloques de un PNG, en orden: `[tipo, datos]`. */
export function bloquesDe(contenido: Buffer): [string, Buffer][] {
  const bloques: [string, Buffer][] = [];
  let pos = FIRMA_PNG.length;
  while (pos + 12 <= contenido.length) {
    const largo = contenido.readUInt32BE(pos);
    bloques.push([
      contenido.toString("latin1", pos + 4, pos + 8),
      contenido.subarray(pos + 8, pos + 8 + largo),
    ]);
    pos += 12 + largo;
  }
  return bloques;
}

/** Los píxeles (bytes de filas ya descomprimidos) de un PNG: lo que cualquier decodificador sacaría. */
export const pixelesPng = (contenido: Buffer): Buffer =>
  inflateSync(
    Buffer.concat(
      bloquesDe(contenido)
        .filter(([t]) => t === "IDAT")
        .map(([, d]) => d),
    ),
  );

// ---- JPEG ---------------------------------------------------------------------------------------------------

/** Un segmento JPEG con longitud: `FF marcador longitud datos`. */
export function segmentoJpeg(marcador: number, datos: Buffer): Buffer {
  const largo = Buffer.alloc(2);
  largo.writeUInt16BE(datos.length + 2);
  return Buffer.concat([Buffer.from([0xff, marcador]), largo, datos]);
}

const texto = (t: string) => Buffer.from(t, "latin1");

export const JFIF = segmentoJpeg(
  0xe0,
  Buffer.concat([texto("JFIF\0"), Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0])]),
);
export const ICC = segmentoJpeg(
  0xe2,
  Buffer.concat([texto("ICC_PROFILE\0"), Buffer.from([1, 1, 9, 9, 9])]),
);
export const ADOBE = segmentoJpeg(
  0xee,
  Buffer.concat([texto("Adobe"), Buffer.from([0, 100, 0, 0, 0, 0, 1])]),
);
export const COMENTARIO = segmentoJpeg(0xfe, texto("hecho con una herramienta"));

/** Un APP1 Exif con un GPS inventado y, si se pide, la orientación (en little endian). */
export function exifConGps(orientacion?: number): Buffer {
  const entradas = [
    ...(orientacion ? [[0x0112, 3, 1, orientacion]] : []),
    [0x8825, 4, 1, 0], // puntero al IFD de GPS (su valor se rellena al final)
  ];
  const ifd = Buffer.alloc(2 + entradas.length * 12 + 4);
  ifd.writeUInt16LE(entradas.length, 0);
  const gps = ifd.length + 8;
  entradas.forEach(([etiqueta, tipo, cuenta, valor], i) => {
    const o = 2 + i * 12;
    ifd.writeUInt16LE(etiqueta as number, o);
    ifd.writeUInt16LE(tipo as number, o + 2);
    ifd.writeUInt32LE(cuenta as number, o + 4);
    if (tipo === 3) ifd.writeUInt16LE(valor as number, o + 8);
    else ifd.writeUInt32LE(etiqueta === 0x8825 ? gps : (valor as number), o + 8);
  });
  const ifdGps = Buffer.concat([
    Buffer.from([1, 0, 1, 0, 2, 0, 2, 0, 0, 0, 78, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  ]);
  const tiff = Buffer.concat([texto("II"), Buffer.from([0x2a, 0, 8, 0, 0, 0]), ifd, ifdGps]);
  return segmentoJpeg(0xe1, Buffer.concat([texto("Exif\0\0"), tiff]));
}

export const XMP = segmentoJpeg(
  0xe1,
  Buffer.concat([texto("http://ns.example.com/xap/1.0/\0"), texto("<x:xmpmeta>autor</x:xmpmeta>")]),
);

const TABLAS = Buffer.concat([
  segmentoJpeg(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 3)])),
  segmentoJpeg(0xc0, Buffer.from([8, 0, 8, 0, 8, 1, 1, 0x11, 0])),
  segmentoJpeg(
    0xc4,
    Buffer.concat([
      Buffer.from([0x00]),
      Buffer.from([0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0]),
      Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    ]),
  ),
]);
const BARRIDO = segmentoJpeg(0xda, Buffer.from([1, 1, 0, 0, 63, 0]));
/** Datos codificados con un 0xFF00 de relleno y un reinicio, que no son marcadores. */
const DATOS = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0x00, 0x78]);

export type OpcionesJpeg = {
  /** Segmentos entre SOI y las tablas. */
  cabecera?: Buffer[];
  /** Dos barridos (como un JPEG progresivo), con una tabla entre ambos. */
  variosBarridos?: boolean;
  cola?: Buffer;
  /** Sin marca final (EOI). */
  sinFin?: boolean;
};

export function jpeg({
  cabecera = [JFIF],
  variosBarridos,
  cola,
  sinFin,
}: OpcionesJpeg = {}): Buffer {
  const segundo = Buffer.concat([
    TABLAS.subarray(TABLAS.length - 33),
    BARRIDO,
    Buffer.from([0x9a, 0xbc, 0xff, 0x00]),
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...cabecera,
    TABLAS,
    BARRIDO,
    DATOS,
    ...(variosBarridos ? [segundo] : []),
    ...(sinFin ? [] : [Buffer.from([0xff, 0xd9])]),
    ...(cola ? [cola] : []),
  ]);
}

/** Todo lo que no es una cabecera de metadatos: tablas, barridos y datos codificados, hasta el final de la imagen. */
export function nucleoJpeg(contenido: Buffer): Buffer {
  const inicio = contenido.indexOf(Buffer.from([0xff, 0xdb]));
  const fin = contenido.indexOf(Buffer.from([0xff, 0xd9]), inicio);
  return contenido.subarray(inicio, fin + 2);
}

/** Los marcadores de los segmentos con longitud, en orden (sin entrar en los datos codificados). */
export function marcadoresJpeg(contenido: Buffer): number[] {
  const marcadores: number[] = [];
  let pos = 2;
  while (pos + 4 <= contenido.length) {
    const m = contenido[pos + 1] as number;
    if (contenido[pos] !== 0xff) break;
    if (m === 0xd9) break;
    marcadores.push(m);
    pos += 2 + contenido.readUInt16BE(pos + 2);
    if (m === 0xda) {
      // Los datos codificados siguen hasta un marcador de verdad (ni FF00 ni un reinicio).
      const relleno = (i: number) => {
        const n = contenido[i + 1] as number;
        return n === 0 || (n >= 0xd0 && n <= 0xd7);
      };
      while (pos < contenido.length && !(contenido[pos] === 0xff && !relleno(pos))) pos++;
    }
  }
  return marcadores;
}
