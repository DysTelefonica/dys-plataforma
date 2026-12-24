import { crc32 } from "node:zlib";
import type { TipoPantallazo } from "../shared/tablero.js";

/*
 * Limpieza de metadatos de una imagen subida. Nunca decodifica ni recomprime: copia, byte a byte, solo los
 * trozos de la lista blanca, así que los píxeles no se tocan. Una imagen con la estructura rota no se guarda
 * (`ImagenRota`): una cabecera correcta no basta para fiarse de lo que viene detrás.
 */

/** La imagen no tiene la estructura de un PNG o JPEG completo. El mensaje se muestra tal cual a quien sube. */
export class ImagenRota extends Error {}

const rota = (formato: string, detalle: string) =>
  new ImagenRota(`El pantallazo ${formato} está dañado y no se puede guardar: ${detalle}.`);

// ---- PNG ----------------------------------------------------------------------------------------------------

const FIRMA_PNG = Buffer.from("89504e470d0a1a0a", "hex");
/** Todo lo demás (texto, EXIF, tiempo, animación, datos privados) se descarta. */
const CHUNKS_PNG = new Set([
  "IHDR",
  "PLTE",
  "IDAT",
  "IEND",
  "tRNS",
  "gAMA",
  "cHRM",
  "sRGB",
  "iCCP",
  "sBIT",
  "pHYs",
]);

function limpiarPng(c: Buffer): Buffer {
  const partes = [c.subarray(0, FIRMA_PNG.length)];
  let pos = FIRMA_PNG.length;
  let hayCabecera = false;
  let hayDatos = false;
  for (;;) {
    if (pos + 12 > c.length) throw rota("PNG", "termina antes de su marca final (IEND)");
    const largo = c.readUInt32BE(pos);
    const tipo = c.toString("latin1", pos + 4, pos + 8);
    // La longitud declarada se comprueba contra lo que queda antes de usarla para nada.
    if (largo > 0x7fffffff || pos + 12 + largo > c.length) {
      throw rota("PNG", "un bloque declara más datos de los que hay");
    }
    if (!/^[A-Za-z]{4}$/.test(tipo)) throw rota("PNG", "un bloque tiene un nombre no válido");
    const fin = pos + 12 + largo;
    if (crc32(c.subarray(pos + 4, fin - 4)) !== c.readUInt32BE(fin - 4)) {
      throw rota("PNG", `el bloque ${tipo} no pasa su comprobación (CRC)`);
    }
    if (!hayCabecera) {
      if (tipo !== "IHDR" || largo !== 13) throw rota("PNG", "no empieza por su cabecera (IHDR)");
      hayCabecera = true;
    } else if (tipo === "IHDR") {
      throw rota("PNG", "tiene dos cabeceras (IHDR)");
    }
    if (tipo === "IDAT") hayDatos = true;
    if (CHUNKS_PNG.has(tipo)) partes.push(c.subarray(pos, fin));
    pos = fin;
    if (tipo === "IEND") {
      if (largo !== 0 || !hayDatos) throw rota("PNG", "no tiene datos de imagen (IDAT)");
      return Buffer.concat(partes);
    }
  }
}

// ---- JPEG ---------------------------------------------------------------------------------------------------

const ES_SOF = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
const EMPIEZA_POR = (cuerpo: Buffer, texto: string) =>
  cuerpo.length >= texto.length && cuerpo.toString("latin1", 0, texto.length) === texto;

/** La orientación (2 a 8) de un APP1 Exif, o `undefined` si no la lleva, vale 1 o el bloque no se entiende. */
function orientacionExif(cuerpo: Buffer): number | undefined {
  if (!EMPIEZA_POR(cuerpo, "Exif\0\0")) return undefined;
  const t = cuerpo.subarray(6);
  const marca = t.toString("latin1", 0, 2);
  if (t.length < 8 || (marca !== "II" && marca !== "MM")) return undefined;
  const le = marca === "II";
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  if (u16(2) !== 42) return undefined;
  const ifd = u32(4);
  if (ifd + 2 > t.length) return undefined;
  const n = u16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > t.length) return undefined;
    if (u16(e) !== 0x0112) continue;
    if (u16(e + 2) !== 3 || u32(e + 4) !== 1) return undefined;
    const valor = u16(e + 8);
    return valor >= 2 && valor <= 8 ? valor : undefined;
  }
  return undefined;
}

/** Un APP1 Exif con solo la orientación (34 bytes). */
const exifMinimo = (orientacion: number): Buffer =>
  Buffer.from([
    ...[0xff, 0xe1, 0x00, 0x22],
    ...Buffer.from("Exif\0\0", "latin1"),
    ...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08],
    ...[0x00, 0x01],
    ...[0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientacion, 0x00, 0x00],
    ...[0x00, 0x00, 0x00, 0x00],
  ]);

function limpiarJpeg(c: Buffer): Buffer {
  if (c[0] !== 0xff || c[1] !== 0xd8) throw rota("JPEG", "no empieza por su marca inicial");
  const partes: Buffer[] = [c.subarray(0, 2)];
  let jfifPrimero = false;
  let orientacion: number | undefined;
  let hayCabeceraDeImagen = false;
  let hayDatos = false;
  let pos = 2;
  for (;;) {
    if (c[pos] !== 0xff) {
      throw rota(
        "JPEG",
        pos >= c.length ? "termina antes de su marca final" : "estructura no válida",
      );
    }
    while (c[pos] === 0xff) pos++; // relleno entre marcadores
    const marcador = c[pos];
    if (marcador === undefined) throw rota("JPEG", "termina antes de su marca final");
    pos++;
    if (marcador === 0xd9) {
      if (!hayDatos) throw rota("JPEG", "no tiene datos de imagen");
      partes.push(Buffer.from([0xff, 0xd9]));
      break; // todo lo que haya detrás se descarta
    }
    // Sin longitud (inicio, reinicios, TEM) o reservado: no pueden aparecer fuera de los datos de un barrido.
    if (
      marcador === 0x00 ||
      marcador === 0x01 ||
      marcador === 0xd8 ||
      (marcador >= 0xd0 && marcador <= 0xd7)
    ) {
      throw rota("JPEG", "estructura no válida");
    }
    if (pos + 2 > c.length) throw rota("JPEG", "termina dentro de un bloque");
    const largo = c.readUInt16BE(pos);
    if (largo < 2 || pos + largo > c.length) {
      throw rota("JPEG", "un bloque declara más datos de los que hay");
    }
    const segmento = c.subarray(pos - 2, pos + largo);
    const cuerpo = c.subarray(pos + 2, pos + largo);
    pos += largo;

    if (marcador === 0xda) {
      if (!hayCabeceraDeImagen) throw rota("JPEG", "los datos van antes de la cabecera de imagen");
      hayDatos = true;
      // Datos del barrido: hasta el siguiente marcador real (no un 0xFF00 de relleno ni un reinicio).
      let fin = pos;
      while (fin < c.length) {
        if (c[fin] !== 0xff) {
          fin++;
          continue;
        }
        const siguiente = c[fin + 1];
        if (siguiente === undefined) throw rota("JPEG", "termina antes de su marca final");
        if (siguiente === 0x00 || (siguiente >= 0xd0 && siguiente <= 0xd7)) fin += 2;
        else if (siguiente === 0xff) fin++;
        else break;
      }
      partes.push(c.subarray(pos - largo - 2, fin));
      pos = fin;
      continue;
    }
    if (ES_SOF(marcador)) hayCabeceraDeImagen = true;

    if (marcador >= 0xe0 && marcador <= 0xef) {
      const conservar =
        (marcador === 0xe0 && EMPIEZA_POR(cuerpo, "JFIF\0")) ||
        (marcador === 0xe2 && EMPIEZA_POR(cuerpo, "ICC_PROFILE\0")) ||
        (marcador === 0xee && EMPIEZA_POR(cuerpo, "Adobe"));
      if (marcador === 0xe1 && orientacion === undefined) orientacion = orientacionExif(cuerpo);
      if (!conservar) continue;
      if (marcador === 0xe0 && partes.length === 1) jfifPrimero = true;
    } else if (marcador === 0xfe) {
      continue; // comentario
    }
    partes.push(segmento);
  }
  // La orientación va después de JFIF, si lo hay; sin ella, la foto saldría girada.
  if (orientacion !== undefined) partes.splice(jfifPrimero ? 2 : 1, 0, exifMinimo(orientacion));
  return Buffer.concat(partes);
}

/** La imagen sin metadatos. Lanza `ImagenRota` si su estructura no es la de un PNG o JPEG completo. */
export function limpiarImagen(contenido: Buffer, tipo: TipoPantallazo): Buffer {
  return tipo === "image/png" ? limpiarPng(contenido) : limpiarJpeg(contenido);
}
