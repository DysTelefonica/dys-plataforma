import { type Kysely, sql } from "kysely";
import { z } from "zod";
import { decisionSchema } from "../shared/catalogo.js";
import { alSustituir, conservar, respuestaParaCambiar } from "./catalogo-historial.js";
import type { Database } from "./db.js";

/** Versión del formato del fichero de respaldo; cualquier otra se rechaza. */
export const FORMATO_RESPALDO = 1;

/** Fallo esperado (fichero o datos no válidos): el mensaje va dirigido a quien reinicia los datos. */
export class ErrorRespaldo extends Error {}

const fecha = z.iso.datetime();

const respaldoSchema = z.strictObject({
  formato: z.literal(FORMATO_RESPALDO),
  exportadoEn: fecha,
  respuestas: z.array(
    z.strictObject({
      email: z.string().min(1),
      funcionId: z.string().min(1),
      decision: decisionSchema.nullable(),
      comentario: z.string(),
      version: z.string().min(1),
      actualizadaEn: fecha,
    }),
  ),
  cierres: z.array(
    z.strictObject({
      email: z.string().min(1),
      version: z.string().min(1),
      terminadoEn: fecha,
    }),
  ),
});

export type Respaldo = z.infer<typeof respaldoSchema>;
/** Filas escritas por la importación y filas que se han conservado por ser más recientes o iguales que el respaldo. */
export type ResultadoImportacion = {
  respuestas: number;
  cierres: number;
  conservadasRespuestas: number;
  conservadasCierres: number;
};

/** Todas las respuestas y cierres del catálogo; cada persona se identifica por su correo, no por su id. */
export async function exportarCatalogo(
  db: Kysely<Database>,
  ahora = new Date(),
): Promise<Respaldo> {
  const respuestas = await db
    .selectFrom("expedientes.catalogo_respuestas as r")
    .innerJoin("expedientes.usuarios as u", "u.id", "r.usuario_id")
    .select([
      "u.email",
      "r.funcion_id",
      "r.decision",
      "r.comentario",
      "r.version",
      "r.actualizada_en",
    ])
    .orderBy("u.email")
    .orderBy("r.funcion_id")
    .execute();
  const cierres = await db
    .selectFrom("expedientes.catalogo_cierres as c")
    .innerJoin("expedientes.usuarios as u", "u.id", "c.usuario_id")
    .select(["u.email", "c.version", "c.terminado_en"])
    .orderBy("u.email")
    .execute();
  return {
    formato: FORMATO_RESPALDO,
    exportadoEn: ahora.toISOString(),
    respuestas: respuestas.map((r) => ({
      email: r.email,
      funcionId: r.funcion_id,
      decision: r.decision,
      comentario: r.comentario,
      version: r.version,
      actualizadaEn: r.actualizada_en.toISOString(),
    })),
    cierres: cierres.map((c) => ({
      email: c.email,
      version: c.version,
      terminadoEn: c.terminado_en.toISOString(),
    })),
  };
}

/** Valida el texto de un fichero de respaldo. */
export function leerRespaldo(texto: string): Respaldo {
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    throw new ErrorRespaldo("El fichero de respaldo no es un JSON válido; no se ha escrito nada.");
  }
  const version = (bruto as { formato?: unknown } | null)?.formato;
  if (typeof bruto === "object" && bruto !== null && version !== FORMATO_RESPALDO) {
    throw new ErrorRespaldo(
      `Versión de formato no admitida (se esperaba ${FORMATO_RESPALDO}); no se ha escrito nada.`,
    );
  }
  const r = respaldoSchema.safeParse(bruto);
  if (!r.success) {
    throw new ErrorRespaldo(
      "El fichero de respaldo no tiene el formato esperado; no se ha escrito nada.",
    );
  }
  return r.data;
}

/**
 * Restaura el respaldo en una sola transacción: asigna cada correo al id actual de su usuario y hace
 * upsert por la clave de cada tabla, de modo que repetirlo no duplica. Una fila ya guardada solo se sustituye
 * si es más antigua que la del respaldo: nunca se pisan datos más recientes. Lo que una respuesta sustituida decía
 * se conserva como al responder. Si algún correo no existe, no escribe nada.
 */
export async function importarCatalogo(
  db: Kysely<Database>,
  respaldo: Respaldo,
  ahora = new Date(),
): Promise<ResultadoImportacion> {
  return db.transaction().execute(async (trx) => {
    const usuarios = await trx.selectFrom("expedientes.usuarios").select(["id", "email"]).execute();
    const idPorCorreo = new Map(usuarios.map((u) => [u.email.toLowerCase(), u.id]));
    const correos = new Set(
      [...respaldo.respuestas, ...respaldo.cierres].map((f) => f.email.toLowerCase()),
    );
    const sinUsuario = [...correos].filter((c) => !idPorCorreo.has(c)).length;
    if (sinUsuario > 0) {
      throw new ErrorRespaldo(
        `${sinUsuario} persona(s) del respaldo no existen como usuarios en esta base; no se ha escrito nada.`,
      );
    }
    const id = (email: string) => idPorCorreo.get(email.toLowerCase()) as number;

    let respuestas = 0;
    for (const r of respaldo.respuestas) {
      const valores = {
        decision: r.decision,
        comentario: r.comentario,
        version: r.version,
        actualizada_en: new Date(r.actualizadaEn),
      };
      const usuario_id = id(r.email);
      const anterior = await respuestaParaCambiar(trx, usuario_id, r.funcionId);
      // Solo sustituye a una más antigua y que diga otra cosa; lo que sustituye se conserva con la misma regla que al responder.
      if (anterior) {
        if (anterior.actualizada_en >= valores.actualizada_en) continue;
        const que = alSustituir(anterior, r.decision, r.comentario, ahora);
        if (que === "igual") continue;
        if (que === "conservar") await conservar(trx, anterior, ahora);
      }
      await trx
        .insertInto("expedientes.catalogo_respuestas")
        .values({ usuario_id, funcion_id: r.funcionId, ...valores })
        .onConflict((oc) => oc.columns(["usuario_id", "funcion_id"]).doUpdateSet(valores))
        .execute();
      respuestas += 1;
    }
    let cierres = 0;
    for (const c of respaldo.cierres) {
      const valores = { version: c.version, terminado_en: new Date(c.terminadoEn) };
      const res = await trx
        .insertInto("expedientes.catalogo_cierres")
        .values({ usuario_id: id(c.email), ...valores })
        .onConflict((oc) =>
          oc
            .column("usuario_id")
            .doUpdateSet(valores)
            .where(sql<boolean>`catalogo_cierres.terminado_en < excluded.terminado_en`),
        )
        .executeTakeFirstOrThrow();
      cierres += Number(res.numInsertedOrUpdatedRows);
    }
    return {
      respuestas,
      cierres,
      conservadasRespuestas: respaldo.respuestas.length - respuestas,
      conservadasCierres: respaldo.cierres.length - cierres,
    };
  });
}
