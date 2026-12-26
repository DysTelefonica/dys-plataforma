import { type Kysely, type Selectable, sql } from "kysely";
import { z } from "zod";
import { type Catalogo, COMENTARIO_MAX, decisionSchema } from "../shared/catalogo.js";
import type { CatalogoParticipantesTable, CatalogoRespuestasTable, Database } from "./db.js";

/**
 * Importación de las respuestas de un catálogo dadas en otra aplicación. Todo lo que se dice en los mensajes son
 * cuentas, números de `usuario` del fichero de origen, ids de función y motivos: nunca nombres, correos,
 * comentarios ni valores del fichero.
 */
export class ErrorImportacion extends Error {}

// Hasta el milisegundo, que es lo que se guarda: con más, lo guardado no sería idéntico a lo del fichero.
const fecha = z.iso.datetime({ offset: true }).refine((f) => !/\.\d{4}/.test(f));

const respuestaSchema = z.strictObject({
  funcionId: z.string().min(1),
  decision: decisionSchema.nullable(),
  comentario: z.string(),
  version: z.string().min(1),
  actualizadaEn: fecha,
});

const personaSchema = z.strictObject({
  /** Su número en la aplicación de origen. */
  usuario: z.number().int().positive(),
  nombre: z.string().min(1),
  email: z.string().min(1),
  idLanzadera: z.string().nullable(),
  terminado: z.strictObject({ version: z.string().min(1), en: fecha }).nullable(),
  respuestas: z.array(respuestaSchema),
});

/** El fichero de respuestas (`--respuestas`). */
export const respuestasSchema = z.strictObject({
  formato: z.literal(1),
  aplicacion: z.string().min(1),
  exportadoEn: fecha,
  personas: z.array(personaSchema),
});
export type FicheroRespuestas = z.infer<typeof respuestasSchema>;

/** El fichero de personas (`--personas`): los identificadores y correos que existen hoy en el servicio de identidad. */
export const personasSchema = z
  .strictObject({
    formato: z.literal(1),
    personas: z.array(z.strictObject({ id: z.string().min(1), email: z.string().min(1) })),
  })
  .superRefine((fichero, ctx) => {
    const vistos = new Set<string>();
    fichero.personas.forEach((p, i) => {
      if (vistos.has(p.id)) {
        ctx.addIssue({ code: "custom", path: ["personas", i, "id"], message: "id repetido" });
      }
      vistos.add(p.id);
    });
  });
export type FicheroPersonas = z.infer<typeof personasSchema>;

/** Interpreta el texto de un fichero. El mensaje dice cuál es y qué campos fallan, nunca sus valores. */
export function interpretarFichero<T>(texto: string, esquema: z.ZodType<T>, nombre: string): T {
  let datos: unknown;
  try {
    datos = JSON.parse(texto.replace(/^\uFEFF/, ""));
  } catch {
    throw new ErrorImportacion(`El fichero ${nombre} no es JSON válido.`);
  }
  const resultado = esquema.safeParse(datos);
  if (!resultado.success) {
    const campos = new Set(resultado.error.issues.map((i) => i.path.join(".") || "(raíz)"));
    throw new ErrorImportacion(
      `El fichero ${nombre} no cumple el formato: ${[...campos].slice(0, 10).join(", ")}.`,
    );
  }
  return resultado.data;
}

export type PersonaImportable = {
  usuario: number;
  /** El identificador de la persona en este servicio. */
  id: string;
  nombre: string;
  terminado: { version: string; en: Date } | null;
  respuestas: {
    funcionId: string;
    decision: z.infer<typeof decisionSchema> | null;
    comentario: string;
    version: string;
    actualizadaEn: Date;
  }[];
};
export type Plan = { aplicacion: string; personas: PersonaImportable[] };
export type Resumen = {
  personas: number;
  respuestas: number;
  cierres: number;
  yaEstaban: number;
};

// Los mismos caracteres de control que rechaza `guardarRespuestaSchema` (PostgreSQL rechaza el NUL).
const CONTROL = /[^\P{Cc}\t\n\r]/u;
const CANONICO = /^[1-9]\d*$/;
const normalizar = (correo: string) => correo.trim().toLowerCase();

function esProvisional(id: string): boolean {
  const n = BigInt(id);
  return n >= 900001n && n <= 900999n;
}

/**
 * Todo lo que se puede comprobar sin la base de datos. Falla con la lista completa de motivos; si todo está bien,
 * devuelve lo que hay que importar: solo las personas con respuestas o cierre, ya resueltas.
 */
export function prepararImportacion(
  catalogos: ReadonlyMap<string, Catalogo>,
  aplicacion: string,
  datos: FicheroRespuestas,
  actuales: FicheroPersonas,
): Plan {
  if (datos.aplicacion !== aplicacion) {
    throw new ErrorImportacion("La aplicación del fichero de respuestas no es la indicada.");
  }
  const catalogo = catalogos.get(aplicacion);
  if (!catalogo) throw new ErrorImportacion("No hay un catálogo cargado para esa aplicación.");
  const funciones = new Set(catalogo.funciones.map((f) => f.id));

  const errores: string[] = [];
  const usuarios = new Set<number>();
  for (const p of datos.personas) {
    if (usuarios.has(p.usuario)) errores.push(`usuario ${p.usuario}: número repetido`);
    usuarios.add(p.usuario);
    const vistas = new Set<string>();
    for (const r of p.respuestas) {
      if (!funciones.has(r.funcionId)) {
        // El id del fichero solo se nombra si es de este catálogo.
        errores.push(`usuario ${p.usuario}: una función no existe en el catálogo`);
        continue;
      }
      const donde = `usuario ${p.usuario}, función ${r.funcionId}`;
      if (vistas.has(r.funcionId)) errores.push(`${donde}: respuesta repetida`);
      vistas.add(r.funcionId);
      if (r.decision === null && r.comentario.trim() === "") {
        errores.push(`${donde}: sin decisión ni comentario`);
      }
      if (r.comentario.length > COMENTARIO_MAX)
        errores.push(`${donde}: comentario demasiado largo`);
      if (CONTROL.test(r.comentario)) {
        errores.push(`${donde}: comentario con caracteres de control`);
      }
    }
  }
  if (errores.length > 0) {
    throw new ErrorImportacion(`El fichero de respuestas no es válido:\n  ${errores.join("\n  ")}`);
  }

  const cuentan = datos.personas.filter((p) => p.respuestas.length > 0 || p.terminado !== null);
  const veces = new Map<string, number>();
  for (const p of cuentan) {
    if (p.idLanzadera !== null) veces.set(p.idLanzadera, (veces.get(p.idLanzadera) ?? 0) + 1);
  }
  const correos = new Map(actuales.personas.map((p) => [p.id, normalizar(p.email)]));
  const motivo = (p: FicheroRespuestas["personas"][number]): string | undefined => {
    const id = p.idLanzadera;
    if (id === null) return "sin identificador";
    if (!CANONICO.test(id)) return "identificador no canónico";
    if (esProvisional(id)) return "identificador provisional";
    if ((veces.get(id) ?? 0) > 1) return "identificador repetido en el fichero de respuestas";
    const correo = correos.get(id);
    if (correo === undefined) return "identificador inexistente en el servicio de identidad";
    if (correo !== normalizar(p.email)) return "correo distinto del del servicio de identidad";
    return undefined;
  };
  const sinResolver = cuentan.flatMap((p) => {
    const m = motivo(p);
    return m === undefined ? [] : [`usuario ${p.usuario}: ${m}`];
  });
  if (sinResolver.length > 0) {
    throw new ErrorImportacion(
      `No se importa nada. Personas sin resolver: ${sinResolver.length}\n  ${sinResolver.join("\n  ")}`,
    );
  }

  return {
    aplicacion,
    personas: cuentan.map((p) => ({
      usuario: p.usuario,
      id: p.idLanzadera as string,
      nombre: p.nombre,
      terminado: p.terminado && { version: p.terminado.version, en: new Date(p.terminado.en) },
      respuestas: p.respuestas.map((r) => ({
        funcionId: r.funcionId,
        decision: r.decision,
        comentario: r.comentario,
        version: r.version,
        actualizadaEn: new Date(r.actualizadaEn),
      })),
    })),
  };
}

type Estado = {
  participantes: Map<string, Selectable<CatalogoParticipantesTable>>;
  respuestas: Map<string, Selectable<CatalogoRespuestasTable>[]>;
};

async function leerEstado(
  db: Kysely<Database>,
  aplicacion: string,
  ids: string[],
): Promise<Estado> {
  const estado: Estado = { participantes: new Map(), respuestas: new Map() };
  if (ids.length === 0) return estado;
  const participantes = await db
    .selectFrom("desarrollo.catalogo_participantes")
    .selectAll()
    .where("aplicacion", "=", aplicacion)
    .where("usuario_id", "in", ids)
    .execute();
  const respuestas = await db
    .selectFrom("desarrollo.catalogo_respuestas")
    .selectAll()
    .where("aplicacion", "=", aplicacion)
    .where("usuario_id", "in", ids)
    .execute();
  for (const p of participantes) estado.participantes.set(p.usuario_id, p);
  for (const r of respuestas) {
    estado.respuestas.set(r.usuario_id, [...(estado.respuestas.get(r.usuario_id) ?? []), r]);
  }
  return estado;
}

/**
 * En qué se diferencia lo que hay en la base de lo que dice el fichero: «cierre» o el id de cada función cuya
 * respuesta falta o difiere en algún campo. Con `exacto` (lo recién escrito) se exige además el mismo nombre y
 * ninguna respuesta de más; si no, las de más no importan.
 */
function diferencias(
  p: PersonaImportable,
  participante: Selectable<CatalogoParticipantesTable>,
  respuestas: Selectable<CatalogoRespuestasTable>[],
  exacto: boolean,
): string[] {
  const fallos: string[] = [];
  const cierreIgual = p.terminado
    ? participante.terminado_en?.getTime() === p.terminado.en.getTime() &&
      participante.terminado_version === p.terminado.version
    : participante.terminado_en === null && participante.terminado_version === null;
  if (!cierreIgual) fallos.push("cierre");
  if (exacto && participante.nombre !== p.nombre) fallos.push("nombre");
  const guardadas = new Map(respuestas.map((r) => [r.funcion_id, r]));
  for (const r of p.respuestas) {
    const g = guardadas.get(r.funcionId);
    if (
      !g ||
      g.decision !== r.decision ||
      g.comentario !== r.comentario ||
      g.version !== r.version ||
      g.actualizada_en.getTime() !== r.actualizadaEn.getTime()
    ) {
      fallos.push(r.funcionId);
    }
  }
  if (exacto && respuestas.length !== p.respuestas.length) fallos.push("respuestas de más");
  return fallos;
}

/**
 * Una sola transacción: o entra todo o no entra nada, y nunca se modifica ni se quita lo que ya hay. Sin `aplicar`
 * hace todas las comprobaciones en una transacción de solo lectura.
 */
export async function ejecutarImportacion(
  db: Kysely<Database>,
  plan: Plan,
  aplicar: boolean,
): Promise<Resumen> {
  return db
    .transaction()
    .setAccessMode(aplicar ? "read write" : "read only")
    .execute(async (trx) => {
      // Todo guardado de una persona empieza por insertar o actualizar su fila de participante: con esta
      // cerradura ninguno se cuela entre lo que se lee y lo que se escribe.
      if (aplicar) {
        await sql`LOCK TABLE desarrollo.catalogo_participantes IN SHARE ROW EXCLUSIVE MODE`.execute(
          trx,
        );
      }
      const antes = await leerEstado(
        trx,
        plan.aplicacion,
        plan.personas.map((p) => p.id),
      );
      const nuevas: PersonaImportable[] = [];
      const distintas: string[] = [];
      for (const p of plan.personas) {
        const participante = antes.participantes.get(p.id);
        if (!participante) {
          nuevas.push(p);
          continue;
        }
        const fallos = diferencias(p, participante, antes.respuestas.get(p.id) ?? [], false);
        if (fallos.length > 0) distintas.push(`usuario ${p.usuario}: ${fallos.join(", ")}`);
      }
      if (distintas.length > 0) {
        throw new ErrorImportacion(
          `No se importa nada. Personas que ya participan y no coinciden con el fichero (falta o difiere):\n  ${distintas.join("\n  ")}`,
        );
      }
      const resumen: Resumen = {
        personas: nuevas.length,
        respuestas: nuevas.reduce((n, p) => n + p.respuestas.length, 0),
        cierres: nuevas.filter((p) => p.terminado).length,
        yaEstaban: plan.personas.length - nuevas.length,
      };
      if (!aplicar || nuevas.length === 0) return resumen;

      await trx
        .insertInto("desarrollo.catalogo_participantes")
        .values(
          nuevas.map((p) => ({
            aplicacion: plan.aplicacion,
            usuario_id: p.id,
            nombre: p.nombre,
            terminado_en: p.terminado?.en ?? null,
            terminado_version: p.terminado?.version ?? null,
          })),
        )
        .execute();
      for (const p of nuevas) {
        if (p.respuestas.length === 0) continue;
        await trx
          .insertInto("desarrollo.catalogo_respuestas")
          .values(
            p.respuestas.map((r) => ({
              aplicacion: plan.aplicacion,
              usuario_id: p.id,
              funcion_id: r.funcionId,
              decision: r.decision,
              comentario: r.comentario,
              version: r.version,
              actualizada_en: r.actualizadaEn,
            })),
          )
          .execute();
      }

      // Lo escrito se vuelve a leer y se compara campo a campo con el fichero antes de confirmar.
      const despues = await leerEstado(
        trx,
        plan.aplicacion,
        nuevas.map((p) => p.id),
      );
      const incoherentes = nuevas.flatMap((p) => {
        const participante = despues.participantes.get(p.id);
        const fallos = participante
          ? diferencias(p, participante, despues.respuestas.get(p.id) ?? [], true)
          : ["participante"];
        return fallos.length > 0 ? [`usuario ${p.usuario}: ${fallos.join(", ")}`] : [];
      });
      if (incoherentes.length > 0) {
        throw new ErrorImportacion(
          `No se importa nada: lo escrito no coincide con el fichero al volver a leerlo:\n  ${incoherentes.join("\n  ")}`,
        );
      }
      return resumen;
    });
}
