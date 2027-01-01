import { type Kysely, sql } from "kysely";
import type { FichaAplicacion, ResumenAplicacion } from "../shared/aplicaciones.js";
import { sinEspacios } from "../shared/personas.js";
import { APLICACIONES_LEGACY, type AplicacionLegacy } from "./aplicaciones-legacy.js";
import type { Database } from "./db.js";
import { esSi } from "./permisos-legacy.js";

/** El orden alfabético español: sin distinguir mayúsculas ni acentos y con la eñe tras la ene. */
const ORDEN_ESPANOL = new Intl.Collator("es");

const indicador = (valor: string | null): boolean | null =>
  sinEspacios(valor) === null ? null : esSi(valor);

/**
 * Las aplicaciones del catálogo del legacy, por nombre. Solo lee y pide cada columna por su nombre: nunca la
 * contraseña de la aplicación.
 */
export async function listaAplicaciones(db: Kysely<Database>): Promise<ResumenAplicacion[]> {
  const { rows } = await sql<{
    idaplicacion: number;
    nombreaplicacion: string;
    nombrecorto: string;
    tituloaplicacion: string | null;
  }>`SELECT idaplicacion, nombreaplicacion, nombrecorto, tituloaplicacion
    FROM lanzadera_legacy.tbaplicaciones`.execute(db);
  return rows
    .map((f) => ({
      id: f.idaplicacion,
      nombre: f.nombreaplicacion.trim(),
      nombreCorto: f.nombrecorto.trim(),
      titulo: sinEspacios(f.tituloaplicacion),
    }))
    .sort((a, b) => ORDEN_ESPANOL.compare(a.nombre, b.nombre) || a.id - b.id);
}

/** Las aplicaciones del fichero que no tienen fila en `tbaplicaciones`: la web no las crea ni las ofrece. */
export async function aplicacionesSinFila(db: Kysely<Database>): Promise<AplicacionLegacy[]> {
  const { rows } = await sql<{ idaplicacion: number }>`
    SELECT idaplicacion FROM lanzadera_legacy.tbaplicaciones`.execute(db);
  const conFila = new Set(rows.map((f) => f.idaplicacion));
  return APLICACIONES_LEGACY.filter((a) => !conFila.has(a.idaplicacion));
}

/** La réplica de esta instalación es de una versión anterior y no tiene las columnas de la ficha. */
export class DatosAplicacionesAntiguos extends Error {}

/**
 * Los datos de una aplicación, con cada columna pedida por su nombre (nunca la contraseña); `null`: no existe. Con
 * `bloquear`, deja la fila bloqueada hasta el final de la transacción.
 */
export async function fichaAplicacion(
  db: Kysely<Database>,
  id: number,
  bloquear = false,
): Promise<FichaAplicacion | null> {
  const { rows } = await sql<{
    idaplicacion: number;
    nombreaplicacion: string;
    nombrecorto: string;
    nombreejecutable: string | null;
    nombrearchivodatos: string | null;
    nombrecarpeta: string | null;
    nombrefuncionpublicacion: string | null;
    nombrecarpetatemporal: string | null;
    tituloaplicacion: string | null;
    nombreiconoparaarbol: string | null;
    nombreicono: string | null;
    nombreiconolanzadera: string | null;
    ejecucionenoficina: string | null;
    nombrecarpetadocumentacion: string | null;
    nombredirectorioiconos: string | null;
    nombredirectorioayuda: string | null;
    nombredirectoriorecursos: string | null;
    urldirectorioiconoaplicacion: string | null;
    enpruebas: string | null;
    coniconoenlanzadera: string | null;
    comando: string | null;
  }>`SELECT idaplicacion, nombreaplicacion, nombrecorto, nombreejecutable, nombrearchivodatos,
           nombrecarpeta, nombrefuncionpublicacion, nombrecarpetatemporal, tituloaplicacion,
           nombreiconoparaarbol, nombreicono, nombreiconolanzadera, ejecucionenoficina,
           nombrecarpetadocumentacion, nombredirectorioiconos, nombredirectorioayuda,
           nombredirectoriorecursos, urldirectorioiconoaplicacion, enpruebas, coniconoenlanzadera,
           comando
    FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${id}
    ${bloquear ? sql`FOR UPDATE` : sql``}`
    .execute(db)
    .catch((error: unknown) => {
      // 42703: columna inexistente. Solo lee: no se intenta arreglar nada.
      if ((error as { code?: string }).code === "42703") throw new DatosAplicacionesAntiguos();
      throw error;
    });
  const f = rows[0];
  if (!f) return null;
  return {
    id: f.idaplicacion,
    nombre: f.nombreaplicacion.trim(),
    nombreCorto: f.nombrecorto.trim(),
    titulo: sinEspacios(f.tituloaplicacion),
    ejecutable: sinEspacios(f.nombreejecutable),
    archivoDatos: sinEspacios(f.nombrearchivodatos),
    carpeta: sinEspacios(f.nombrecarpeta),
    carpetaTemporal: sinEspacios(f.nombrecarpetatemporal),
    carpetaDocumentacion: sinEspacios(f.nombrecarpetadocumentacion),
    directorioIconos: sinEspacios(f.nombredirectorioiconos),
    directorioAyuda: sinEspacios(f.nombredirectorioayuda),
    directorioRecursos: sinEspacios(f.nombredirectoriorecursos),
    urlDirectorioIconos: sinEspacios(f.urldirectorioiconoaplicacion),
    iconoArbol: sinEspacios(f.nombreiconoparaarbol),
    icono: sinEspacios(f.nombreicono),
    iconoLanzadera: sinEspacios(f.nombreiconolanzadera),
    comando: sinEspacios(f.comando),
    funcionPublicacion: sinEspacios(f.nombrefuncionpublicacion),
    enPruebas: indicador(f.enpruebas),
    enOficina: indicador(f.ejecucionenoficina),
    conIconoEnLanzadera: indicador(f.coniconoenlanzadera),
  };
}
