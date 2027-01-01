import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { ErrorAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { sql } from "kysely";
import {
  consultaPantallazoSchema,
  PANTALLAZO_MAX_BYTES,
  PANTALLAZO_RETIRADO,
  PANTALLAZOS_MAX,
  type RondaPantallazo,
  retirarPantallazoSchema,
  TIPOS_PANTALLAZO,
  type TipoPantallazo,
} from "../shared/tablero.js";
import { crearConfirmacion } from "./confirmaciones.js";
import { ImagenRota, limpiarImagen } from "./imagen.js";
import type { Accion, Actor } from "./reglas.js";
import {
  ABIERTA_A_MAQUINAS,
  anotar,
  escribir,
  type FilaTarea,
  parsear,
  Rechazo,
  rondaActual,
  type Tablero,
  type Trx,
  tocar,
} from "./tablero.js";

type Preparar = (
  request: FastifyRequest,
  accion: Accion,
) => Promise<{ id: number; actor: Actor; tarea: FilaTarea }>;

const SIN_ALMACEN = "El almacén de pantallazos no está configurado.";
const SOLO_IMAGENES = "Solo se admiten pantallazos PNG o JPEG.";
const NO_PANTALLAZO = "El pantallazo no existe.";
const NO_LEIDO = "No se ha podido leer el pantallazo. Inténtalo más tarde.";
const YA_RETIRADO = "El pantallazo ya está retirado.";
const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const JPEG = Buffer.from("ffd8ff", "hex");

/** El tipo real de una imagen, por su contenido: la cabecera `Content-Type` no cuenta. */
function tipoPorContenido(contenido: Buffer): TipoPantallazo | undefined {
  if (contenido.subarray(0, PNG.length).equals(PNG)) return "image/png";
  if (contenido.subarray(0, JPEG.length).equals(JPEG)) return "image/jpeg";
  return undefined;
}

/** La imagen sin metadatos; una estructura rota es un 415 con el motivo. */
function limpiar(contenido: Buffer, tipo: TipoPantallazo): Buffer {
  try {
    return limpiarImagen(contenido, tipo);
  } catch (error) {
    if (error instanceof ImagenRota) throw new Rechazo(415, error.message);
    throw error;
  }
}

async function comprobarRetirarPantallazo(t: Tablero, trx: Trx, id: number, pid: number) {
  const { almacen } = t;
  if (!almacen) throw new Rechazo(503, SIN_ALMACEN);
  const fila = await trx
    .selectFrom("desarrollo.pantallazos")
    .select(["ronda", "clave", "retirado_en"])
    .where("tarea_id", "=", id)
    .where("id", "=", pid)
    .executeTakeFirst();
  if (!fila) throw new Rechazo(404, NO_PANTALLAZO);
  if (fila.retirado_en) throw new Rechazo(409, YA_RETIRADO);
  return { almacen, fila };
}

/** Retira un pantallazo dentro de una transacción con la fila de la tarea bloqueada. */
export async function aplicarRetirarPantallazo(
  t: Tablero,
  trx: Trx,
  id: number,
  pid: number,
  actor: Actor,
  motivo: string,
  momento: Date,
  alBorrar: () => void,
): Promise<Record<string, string | number | boolean>> {
  const { almacen, fila } = await comprobarRetirarPantallazo(t, trx, id, pid);
  await trx
    .updateTable("desarrollo.pantallazos")
    .set({ retirado_en: momento })
    .where("id", "=", pid)
    .execute();
  await tocar(trx, id, momento);
  await anotar(trx, id, actor, momento, {
    tipo: "retirar_pantallazo",
    ...(fila.ronda !== null && { ronda: fila.ronda }),
    texto: `Motivo: ${motivo}`,
  });
  // Lo último: si el borrado falla, todo lo anterior se deshace y el pantallazo sigue sirviéndose. Si la
  // base falla al confirmar, repetir la petición lo termina, porque borrar lo que no está no falla.
  await almacen.borrar(fila.clave).catch((error: unknown) => {
    if (error instanceof ErrorAlmacenAnexos && error.causa === "raiz-inexistente") {
      throw new Rechazo(503, SIN_ALMACEN);
    }
    throw error;
  });
  alBorrar();
  return { pantallazo: pid, ronda: fila.ronda ?? "propuesta" };
}

export function registrarPantallazos(t: Tablero, sub: FastifyInstance, preparar: Preparar): void {
  // Como mucho 5 MB por imagen: el cuerpo se carga entero para comprobar su firma antes de guardar nada.
  sub.addContentTypeParser(
    [...TIPOS_PANTALLAZO],
    { parseAs: "buffer", bodyLimit: PANTALLAZO_MAX_BYTES },
    (_request, cuerpo, hecho) => hecho(null, cuerpo),
  );

  sub.post("/api/tareas/:id/pantallazos", ABIERTA_A_MAQUINAS, async (request, reply) => {
    const { id, actor } = await preparar(request, "subirPantallazo");
    const { ronda: esperada } = parsear(consultaPantallazoSchema, request.query);
    // Los tipos de medios no distinguen mayúsculas.
    const declarado = (request.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
    const cuerpo = request.body;
    // Otros tipos con parser propio de Fastify (texto, JSON) llegan aquí sin ser un búfer de imagen.
    if (!(TIPOS_PANTALLAZO as readonly (string | undefined)[]).includes(declarado)) {
      throw new Rechazo(415, SOLO_IMAGENES);
    }
    if (!Buffer.isBuffer(cuerpo) || cuerpo.length === 0) {
      throw new Rechazo(400, "El pantallazo está vacío.");
    }
    const tipo = tipoPorContenido(cuerpo);
    if (!tipo || tipo !== declarado) throw new Rechazo(415, SOLO_IMAGENES);
    // Lo que se guarda y se cuenta son los bytes ya sin metadatos.
    const imagen = limpiar(cuerpo, tipo);
    const { almacen } = t;
    if (!almacen) throw new Rechazo(503, SIN_ALMACEN);

    const clave = `desarrollo/${id}/${randomUUID()}`;
    let guardado = false;
    let pantallazoId = 0;
    try {
      await escribir(t, request, id, "tarea.pantallazo", async (trx, tarea, momento) => {
        // En prueba, el pantallazo es de la ronda en curso; en las demás columnas abiertas, de la propuesta.
        if (tarea.columna === "aprobada" || tarea.columna === "descartada") {
          throw new Rechazo(409, "La tarea está cerrada: ya no admite pantallazos.");
        }
        const ronda = tarea.columna === "prueba" ? (await rondaActual(trx, id))?.numero : null;
        if (ronda === undefined) throw new Rechazo(409, "La tarea no tiene ronda en curso.");
        if (esperada !== undefined && esperada !== (ronda ?? "propuesta")) {
          const nombre = (r: RondaPantallazo) =>
            r === "propuesta" ? "la propuesta" : `la ronda ${r}`;
          throw new Rechazo(
            409,
            `El pantallazo es de ${nombre(esperada)} y la tarea admite ahora los de ${nombre(ronda ?? "propuesta")}.`,
          );
        }
        // La fila de la tarea ya está bloqueada: dos subidas a la vez no pueden pasar del límite.
        const { n } = await trx
          .selectFrom("desarrollo.pantallazos")
          .select(sql<number>`count(*)::int`.as("n"))
          .where("tarea_id", "=", id)
          .where("retirado_en", "is", null)
          .where(ronda === null ? sql<boolean>`ronda is null` : sql<boolean>`ronda = ${ronda}`)
          .executeTakeFirstOrThrow();
        if (n >= PANTALLAZOS_MAX) {
          throw new Rechazo(
            409,
            `${ronda === null ? "La propuesta" : "La ronda"} ya tiene ${PANTALLAZOS_MAX} pantallazos, que es el máximo.`,
          );
        }
        // El fichero primero, la fila después: nunca hay una fila sin su fichero.
        await almacen
          .guardar(clave, Readable.from(imagen), { maxBytes: PANTALLAZO_MAX_BYTES })
          .catch((error: unknown) => {
            if (error instanceof ErrorAlmacenAnexos && error.causa === "raiz-inexistente") {
              throw new Rechazo(503, SIN_ALMACEN);
            }
            throw error;
          });
        guardado = true;
        pantallazoId = (
          await trx
            .insertInto("desarrollo.pantallazos")
            .values({
              tarea_id: id,
              ronda,
              tipo,
              bytes: imagen.length,
              clave,
              autor: actor.nombre,
              subido_en: momento,
            })
            .returning("id")
            .executeTakeFirstOrThrow()
        ).id;
        await tocar(trx, id, momento);
        await anotar(trx, id, actor, momento, {
          tipo: "pantallazo",
          ...(ronda !== null && { ronda }),
        });
        return { ronda: ronda ?? "propuesta", pantallazo: pantallazoId };
      });
    } catch (error) {
      // Si la base no llegó a confirmar, el fichero guardado se retira: no queda ninguno huérfano.
      if (guardado) {
        await almacen.borrar(clave).catch((e: unknown) => {
          request.log.error(
            { err: e, event_code: "pantallazo_huerfano" },
            "No se pudo retirar un pantallazo no confirmado; queda huérfano",
          );
        });
      }
      throw error;
    }
    return reply.code(201).send({ id: pantallazoId });
  });

  sub.get("/api/tareas/:id/pantallazos/:pid", ABIERTA_A_MAQUINAS, async (request, reply) => {
    const { id } = await preparar(request, "ver");
    const pid = (request.params as { pid: string }).pid;
    const fila = /^\d{1,9}$/.test(pid)
      ? await t.db
          .selectFrom("desarrollo.pantallazos")
          .select(["tipo", "clave", "retirado_en"])
          .where("tarea_id", "=", id)
          .where("id", "=", Number(pid))
          .executeTakeFirst()
      : undefined;
    if (!fila) throw new Rechazo(404, NO_PANTALLAZO);
    // Retirado: su fichero ya no existe; ni se mira el almacén.
    if (fila.retirado_en) throw new Rechazo(404, PANTALLAZO_RETIRADO);
    if (!t.almacen) throw new Rechazo(503, SIN_ALMACEN);
    const leido = await t.almacen.leer(fila.clave).catch((error: unknown) => {
      if (error instanceof ErrorAlmacenAnexos && error.causa === "no-existe") {
        throw new Rechazo(404, NO_PANTALLAZO);
      }
      if (error instanceof ErrorAlmacenAnexos && error.causa === "raiz-inexistente") {
        throw new Rechazo(503, SIN_ALMACEN);
      }
      if (error instanceof ErrorAlmacenAnexos && error.causa === "error-lectura") {
        request.log.error({ err: error }, "No se pudo leer un pantallazo");
        throw new Rechazo(502, NO_LEIDO);
      }
      throw error;
    });
    return reply
      .header("content-type", fila.tipo)
      .header("cache-control", "private, no-store")
      .header("x-content-type-options", "nosniff")
      .header("content-length", leido.bytes)
      .send(leido.flujo);
  });

  // Solo la administración general, en nombre propio: una máquina recibe 403, sean cuales sean sus alcances.
  const soloPersonas = { config: { maquina: false } };
  sub.post("/api/tareas/:id/pantallazos/:pid/retirar", soloPersonas, async (request, reply) => {
    const { id, actor } = await preparar(request, "retirarPantallazo");
    const { motivo } = parsear(retirarPantallazoSchema, request.body);
    const pid = (request.params as { pid: string }).pid;
    if (!t.almacen) throw new Rechazo(503, SIN_ALMACEN);
    if (!/^\d{1,9}$/.test(pid)) throw new Rechazo(404, NO_PANTALLAZO);
    const pidNum = Number(pid);
    const token = request.identidad?.token;
    if (token) {
      return crearConfirmacion(
        t,
        request,
        reply,
        id,
        token,
        { orden: "retirar-pantallazo", datos: { pantallazoId: pidNum, motivo } },
        async (trx) => {
          await comprobarRetirarPantallazo(t, trx, id, pidNum);
        },
      );
    }
    let borrado = false;
    return escribir(t, request, id, "tarea.retirar_pantallazo", (trx, _tarea, momento) =>
      aplicarRetirarPantallazo(t, trx, id, pidNum, actor, motivo, momento, () => {
        borrado = true;
      }),
    ).catch((error: unknown) => {
      if (borrado) {
        request.log.error(
          { err: error, event_code: "pantallazo_sin_marcar", tarea: id, pantallazo: pidNum },
          "Pantallazo borrado sin quedar como retirado; repetir la retirada lo termina",
        );
      }
      throw error;
    });
  });
}
