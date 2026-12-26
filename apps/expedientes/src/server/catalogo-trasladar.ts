import { open, unlink } from "node:fs/promises";
import type { Kysely } from "kysely";
import type { Decision } from "../shared/catalogo.js";
import { ErrorRespaldo, FORMATO_RESPALDO } from "./catalogo-respaldo.js";
import type { Database } from "./db.js";

/** Los identificadores provisionales de las cuentas de prueba (900001 a 900999) no pertenecen a nadie en el servicio de identidad. */
const PROVISIONAL_DESDE = 900001;
const PROVISIONAL_HASTA = 900999;

/** El fichero que importa `servicios-comunes`: una entrada por persona con alguna respuesta vigente o un cierre. */
export type RespuestasTrasladadas = {
  formato: typeof FORMATO_RESPALDO;
  aplicacion: "expedientes";
  exportadoEn: string;
  personas: {
    usuario: number;
    nombre: string;
    email: string;
    idLanzadera: string | null;
    terminado: { version: string; en: string } | null;
    respuestas: {
      funcionId: string;
      decision: Decision | null;
      comentario: string;
      version: string;
      actualizadaEn: string;
    }[];
  }[];
};

export type PersonaSinIdentificador = { usuario: number; motivo: string };

export type LecturaTraslado = {
  fichero: RespuestasTrasladadas;
  respuestas: number;
  cierres: number;
  /** Personas que no se pueden trasladar; si hay alguna, no se escribe nada. */
  sinIdentificador: PersonaSinIdentificador[];
};

function motivoSinIdentificador(id: number | null): string | undefined {
  if (id === null) return "sin identificador de la Lanzadera";
  if (id >= PROVISIONAL_DESDE && id <= PROVISIONAL_HASTA) {
    return "identificador provisional de una cuenta de prueba";
  }
  return undefined;
}

/**
 * Lee las respuestas vigentes (no las anteriores que guarda el historial) y los cierres en una sola transacción
 * de solo lectura, para que unas y otros sean del mismo momento. Nunca escribe en la base.
 */
export async function leerParaTrasladar(
  db: Kysely<Database>,
  ahora = new Date(),
): Promise<LecturaTraslado> {
  const { respuestas, cierres, usuarios } = await db
    .transaction()
    .setIsolationLevel("repeatable read")
    .setAccessMode("read only")
    .execute(async (trx) => {
      const respuestas = await trx
        .selectFrom("expedientes.catalogo_respuestas")
        .selectAll()
        .orderBy("usuario_id")
        .orderBy("funcion_id")
        .execute();
      const cierres = await trx
        .selectFrom("expedientes.catalogo_cierres")
        .selectAll()
        .orderBy("usuario_id")
        .execute();
      const ids = [...new Set([...respuestas, ...cierres].map((f) => f.usuario_id))];
      const usuarios =
        ids.length === 0
          ? []
          : await trx
              .selectFrom("expedientes.usuarios")
              .select(["id", "nombre", "email", "id_lanzadera"])
              .where("id", "in", ids)
              .orderBy("id")
              .execute();
      return { respuestas, cierres, usuarios };
    });

  const personas: RespuestasTrasladadas["personas"] = [];
  const sinIdentificador: PersonaSinIdentificador[] = [];
  for (const u of usuarios) {
    const motivo = motivoSinIdentificador(u.id_lanzadera);
    if (motivo) sinIdentificador.push({ usuario: u.id, motivo });
    const cierre = cierres.find((c) => c.usuario_id === u.id);
    personas.push({
      usuario: u.id,
      nombre: u.nombre,
      email: u.email,
      idLanzadera: u.id_lanzadera === null ? null : String(u.id_lanzadera),
      terminado: cierre ? { version: cierre.version, en: cierre.terminado_en.toISOString() } : null,
      respuestas: respuestas
        .filter((r) => r.usuario_id === u.id)
        .map((r) => ({
          funcionId: r.funcion_id,
          decision: r.decision,
          comentario: r.comentario,
          version: r.version,
          actualizadaEn: r.actualizada_en.toISOString(),
        })),
    });
  }
  return {
    fichero: {
      formato: FORMATO_RESPALDO,
      aplicacion: "expedientes",
      exportadoEn: ahora.toISOString(),
      personas,
    },
    respuestas: respuestas.length,
    cierres: cierres.length,
    sinIdentificador,
  };
}

/**
 * Escribe el fichero sin pisar nada: lo crea de forma exclusiva y con permiso 0600. Si falla a medias, borra solo
 * el fichero que ha creado esta ejecución. Los mensajes no incluyen el error original.
 */
export async function escribirTraslado(
  ruta: string,
  fichero: RespuestasTrasladadas,
): Promise<void> {
  let destino: Awaited<ReturnType<typeof open>>;
  try {
    destino = await open(ruta, "wx", 0o600);
  } catch (error) {
    if ((error as { code?: unknown }).code === "EEXIST") {
      throw new ErrorRespaldo("El fichero de destino ya existe; no se ha escrito nada.");
    }
    throw new ErrorRespaldo("No se ha podido crear el fichero de destino; no se ha escrito nada.");
  }
  try {
    await destino.writeFile(`${JSON.stringify(fichero, null, 2)}\n`);
    await destino.close();
  } catch {
    await destino.close().catch(() => undefined);
    const borrado = await unlink(ruta).then(
      () => true,
      () => false,
    );
    throw new ErrorRespaldo(
      borrado
        ? "No se ha podido escribir el fichero; se ha borrado el fichero creado por esta orden."
        : "No se ha podido escribir el fichero y no se ha podido borrar el que ha creado esta orden; no lo uses.",
    );
  }
}
