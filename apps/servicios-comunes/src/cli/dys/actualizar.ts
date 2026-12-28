import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ErrorDys } from "./errores.js";
import { mismoSitio, reemplazar, sinInstalador } from "./instalar.js";
import { pedirPublico } from "./red.js";
import { compararVersion, partes } from "./servidor.js";
import { type EntornoDys, type Resultado, VERSION_DYS } from "./tipos.js";

/*
 * `dys actualizar`: pide `version.json` y `dys.cjs` bajo `/desarrollo/descargas/dys/` de la dirección en la que se
 * entró, sin token y sin seguir redirecciones. La huella (sha256) que da `version.json` solo detecta una descarga
 * dañada, no una suplantada: quien pueda cambiar el fichero puede cambiar también la huella. Si algo falla queda la
 * versión que había; el fichero se cambia de una vez, escribiéndolo al lado y renombrándolo encima (en Windows se
 * puede: Node ya leyó el programa que se está ejecutando).
 */

const RUTA = "/desarrollo/descargas/dys/";
const MAXIMO_PROGRAMA = 10 * 1024 * 1024;
const MAXIMO_VERSION = 64 * 1024;
const NO_CAMBIADO = "No se ha cambiado nada: sigue la versión que tenía.";

const versionSchema = z.object({
  version: z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/),
  fichero: z.literal("dys.cjs"),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/** Todo fallo de aquí sale con lo mismo al final: el fichero que había no se ha tocado. */
function sinCambios(e: unknown): never {
  if (e instanceof ErrorDys)
    throw new ErrorDys(
      e.clave,
      e.message,
      e.codigo,
      [...e.sugerencias, NO_CAMBIADO],
      e.siguiente,
      e.estado,
    );
  throw e;
}

/** La huella del fichero instalado; si no se puede leer, no coincide con ninguna. */
const huellaDe = async (fichero: string): Promise<string | undefined> => {
  const bytes = await readFile(fichero).catch(() => undefined);
  return bytes && createHash("sha256").update(bytes).digest("hex");
};

/** `dys` está instalado si el fichero que se ejecuta es el de la carpeta de instalación. */
export function comprobarInstalado(env: EntornoDys): void {
  if (!env.instalador) throw sinInstalador();
  if (!mismoSitio(env.programa, join(env.instalador.carpeta, "dys.cjs"))) {
    throw new ErrorDys(
      "no_instalado",
      "Este dys no está instalado: se está ejecutando desde otra carpeta, y `actualizar` no cambia ese fichero.",
      1,
      [
        "Instálelo primero: descargue dys.cjs de la Lanzadera y, desde la carpeta donde lo guardó, ejecute `node dys.cjs instalar`.",
        "No se ha cambiado nada.",
      ],
      ["node dys.cjs instalar"],
    );
  }
}

export async function actualizar(env: EntornoDys, direccion: string): Promise<Resultado> {
  try {
    return await actualizarSinCambios(env, direccion);
  } catch (e) {
    return sinCambios(e);
  }
}

async function actualizarSinCambios(env: EntornoDys, direccion: string): Promise<Resultado> {
  const noValida = (detalle: string) =>
    new ErrorDys(
      "descarga_no_valida",
      `La Lanzadera ha publicado algo que dys no entiende (${detalle}).`,
      1,
      ["Avise a quien opera la Lanzadera."],
    );
  const bytesVersion = await pedirPublico(env.fetch, new URL(`${direccion}${RUTA}version.json`), {
    maximo: MAXIMO_VERSION,
    sujeto: "version.json",
  });
  let crudo: unknown;
  try {
    crudo = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytesVersion));
  } catch {
    throw noValida("version.json no es JSON");
  }
  const p = versionSchema.safeParse(crudo);
  if (!p.success) throw noValida("version.json no tiene la forma esperada");
  const publicada = p.data;
  const mia = partes(VERSION_DYS) as [number, number, number];
  const suya = partes(publicada.version) as [number, number, number];
  const orden = compararVersion(suya, mia);
  if (orden === 0 && (await huellaDe(env.programa)) !== publicada.sha256) {
    return {
      datos: {
        actualizado: false,
        version: VERSION_DYS,
        disponible: publicada.version,
        mismoFichero: false,
      },
      texto: [
        `Su dys y el que ofrece la Lanzadera dicen ser la ${VERSION_DYS}, pero no son el mismo fichero.`,
        "Puede que se haya publicado un cambio sin subir la versión, o que su fichero esté dañado. Avise a quien opera la Lanzadera.",
        "Para poner el publicado, descargue dys.cjs de la Lanzadera y, desde la carpeta donde lo guarde, ejecute `node dys.cjs instalar`.",
        NO_CAMBIADO,
      ],
      siguiente: [],
      avisos: [],
    };
  }
  if (orden <= 0) {
    return {
      datos: { actualizado: false, version: VERSION_DYS, disponible: publicada.version },
      texto: [
        orden === 0
          ? `dys ya está al día (${VERSION_DYS}).`
          : `La Lanzadera ofrece la ${publicada.version}, anterior a la suya (${VERSION_DYS}): no se instala una versión anterior.`,
      ],
      siguiente: [],
      avisos: [],
    };
  }
  const programa = await pedirPublico(
    env.fetch,
    new URL(`${direccion}${RUTA}${publicada.fichero}`),
    {
      maximo: MAXIMO_PROGRAMA,
      sujeto: "dys.cjs",
    },
  );
  const huella = createHash("sha256").update(programa).digest("hex");
  if (huella !== publicada.sha256) {
    throw new ErrorDys(
      "huella_no_coincide",
      "El fichero descargado no coincide con la huella (sha256) que da la Lanzadera: la descarga está dañada, o se estaba publicando una versión nueva en ese momento.",
      1,
      ["Repita la orden. Si sigue igual, avise a quien opera la Lanzadera."],
    );
  }
  try {
    await reemplazar(env.programa, programa);
  } catch {
    throw new ErrorDys(
      "no_se_pudo_escribir",
      "No se ha podido escribir el dys nuevo junto al que hay.",
      1,
      [
        "Compruebe que ningún programa tiene abierta la carpeta de dys y que puede escribir en ella.",
      ],
    );
  }
  return {
    datos: { actualizado: true, de: VERSION_DYS, a: publicada.version, sha256: huella },
    texto: [
      `dys actualizado de la ${VERSION_DYS} a la ${publicada.version}.`,
      `Huella sha256 comprobada: ${huella}. La huella solo detecta una descarga dañada, no una suplantada.`,
    ],
    siguiente: ["dys --version"],
    avisos: [],
  };
}
