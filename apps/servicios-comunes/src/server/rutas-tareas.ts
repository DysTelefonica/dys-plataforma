import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, sql } from "kysely";
import { buscarPaso, type Paso, type Via } from "../shared/pasos.js";
import {
  altaTareaSchema,
  type Columna,
  comentarioSchema,
  completarVinculoSchema,
  consultaListaSchema,
  consultaVinculosSchema,
  descartarSchema,
  ETIQUETA_COLUMNA,
  editarTareaSchema,
  fechasSchema,
  fichaSchema,
  moverSchema,
  NOMBRE_PERSONA_MAX,
  personasTareaSchema,
  planificarSchema,
  quitarVinculoSchema,
  RESULTADOS_FICHA,
  type ResultadoFicha,
  recolocarSchema,
  repositorioSchema,
  vincularSchema,
} from "../shared/tablero.js";
import {
  crearConfirmacion,
  type DatosEnviarFicha,
  type DatosRecolocarResolucion,
} from "./confirmaciones.js";
import type { Database } from "./db.js";
import { responderError } from "./errores.js";
import { diaMadrid } from "./fechas.js";
import { type Actor, actorDeMaquina, actorDePersona } from "./reglas.js";
import { registrarInforme } from "./rutas-informe.js";
import { registrarPantallazos } from "./rutas-pantallazos.js";
import {
  ABIERTA_A_MAQUINAS,
  actorDe,
  anotar,
  auditar,
  buscarCobertura,
  CUERPO_GRANDE,
  cargarTarea,
  detalleDe,
  escribir,
  exigir,
  exigirEdicion,
  exigirFicha,
  exigirGlobal,
  type FilaTarea,
  listar,
  NO_EXISTE,
  parsear,
  Rechazo,
  rondaAbierta,
  rondaActual,
  type Tablero,
  type Trx,
  tocar,
} from "./tablero.js";

/** La ficha tiene su propia regla de suplantación (403 en todo modo): el hook global de app la consulta. */
export const RUTA_FICHA = "/api/tareas/:id/ficha";

const NO_APLICACION = "La aplicación no existe.";
const SIN_DETALLE = "La operación no es posible en el estado actual de la tarea.";

/** Una máquina sin `leer`: puede escribir, pero no ve el contenido ni el estado de las tareas. */
const sinLeer = (request: FastifyRequest): boolean =>
  request.maquina !== null && !request.maquina.alcances.includes("leer");
const SIN_PR = "Hace falta al menos una PR vinculada para pasar a prueba.";
const SIN_PR_PARA_APROBAR =
  "No se puede aprobar: la ronda que se prueba no tiene ninguna PR registrada. La administración tiene que registrarla, en el detalle de la tarea, con «Añadir issue o PR…». Hasta entonces usted puede rechazarla si algo no funciona.";
const SIN_RONDA_ABIERTA = "La tarea no tiene una ronda abierta.";

/** Lo que falta para el paso normal y no se exige al recolocar: se avisa. */
const AVISO = {
  fecha: "La tarea no tiene fecha prevista.",
  issue: "La ronda en curso no tiene ninguna issue vinculada.",
  pr: "La ronda en curso no tiene ninguna PR vinculada.",
  sinDireccion:
    "La aplicación no tiene configurada la dirección de su versión: no se guarda la versión probada.",
  sinVersion: "No se pudo leer la versión desplegada: no se guarda la versión probada.",
  fichaAprobada: "La última ronda no tiene ficha de prueba aprobada.",
  ficha: "La última ronda no tiene ficha de prueba.",
};

/** Solo se añaden y quitan vínculos mientras la ronda está abierta: en desarrollo y en prueba. */
const COLUMNAS_CON_VINCULOS: readonly Columna[] = ["desarrollo", "prueba"];

const textoVinculo = (tipo: "issue" | "pr", repositorio: string, numero: number) =>
  `${tipo === "issue" ? "Issue" : "PR"} ${repositorio}#${numero}`;

/** El vínculo ya está en la ronda: dentro de ella no se repite. */
const vinculoEnRonda = (
  trx: Trx,
  tareaId: number,
  ronda: number,
  v: { tipo: "issue" | "pr"; repositorio: string; numero: number },
) =>
  trx
    .selectFrom("desarrollo.vinculos")
    .select("id")
    .where("tarea_id", "=", tareaId)
    .where("ronda", "=", ronda)
    .where("tipo", "=", v.tipo)
    .where("repositorio", "=", v.repositorio)
    .where("numero", "=", v.numero)
    .executeTakeFirst();

const contarVinculos = async (
  db: Kysely<Database> | Trx,
  tareaId: number,
  ronda: number,
  tipo: "issue" | "pr",
) =>
  Number(
    (
      await db
        .selectFrom("desarrollo.vinculos")
        .select(sql<number>`count(*)::int`.as("n"))
        .where("tarea_id", "=", tareaId)
        .where("ronda", "=", ronda)
        .where("tipo", "=", tipo)
        .executeTakeFirstOrThrow()
    ).n,
  );
const contarPrs = (db: Kysely<Database> | Trx, tareaId: number, ronda: number) =>
  contarVinculos(db, tareaId, ronda, "pr");

/** Los textos que se pueden editar: su campo, cómo se nombra en una frase y cómo se rotula lo de antes en el historial. */
const CAMPOS_EDITABLES = [
  { campo: "titulo", nombre: "el título", rotulo: "Título anterior" },
  { campo: "descripcion", nombre: "la descripción", rotulo: "Descripción anterior" },
  { campo: "pantalla", nombre: "la pantalla", rotulo: "Pantalla anterior" },
] as const;

/** «el título», «el título y la pantalla», «el título, la descripción y la pantalla». */
const enumerar = (nombres: readonly string[]): string =>
  nombres.length < 2
    ? nombres.join("")
    : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;

/** Los nombres de una lista, para el historial: «Ana, Luis» o «nadie». */
const listaDe = (nombres: readonly string[]): string =>
  nombres.length > 0 ? nombres.join(", ") : "nadie";

/** El nombre de la identidad como solicitante: cabe en los 100 caracteres de un nombre de persona. */
const nombreDePersona = (nombre: string): string =>
  [...nombre].slice(0, NOMBRE_PERSONA_MAX).join("");

const idDe = (request: FastifyRequest): number => {
  const id = (request.params as { id?: string }).id ?? "";
  if (!/^\d{1,9}$/.test(id)) throw new Rechazo(404, NO_EXISTE);
  return Number(id);
};

/** Un paso entre columnas que la tabla de reglas no permite es un 409 sin cambios. */
function exigirPaso(via: Via, de: Columna, a: Columna): Paso {
  const paso = buscarPaso(via, de, a);
  if (!paso) {
    throw new Rechazo(
      409,
      `No se puede pasar de «${ETIQUETA_COLUMNA[de]}» a «${ETIQUETA_COLUMNA[a]}».`,
    );
  }
  return paso;
}

const etiquetaColumna = (c: Columna) => `«${ETIQUETA_COLUMNA[c]}»`;

function comprobarRecolocar(
  tarea: Pick<FilaTarea, "columna">,
  cuerpo: { de: Columna; a: Columna },
): void {
  if (tarea.columna !== cuerpo.de) {
    throw new Rechazo(
      409,
      `La tarea ya no está en ${etiquetaColumna(cuerpo.de)}: está en ${etiquetaColumna(tarea.columna)}.`,
    );
  }
  if (tarea.columna === cuerpo.a) {
    throw new Rechazo(409, `La tarea ya está en ${etiquetaColumna(cuerpo.a)}.`);
  }
}

/** Aplica el movimiento libre dentro de una transacción con la fila de la tarea bloqueada. */
export async function aplicarRecolocar(
  trx: Trx,
  id: number,
  actor: Actor,
  tarea: FilaTarea,
  cuerpo: { de: Columna; a: Columna; motivo?: string },
  momento: Date,
  direccion: string | undefined,
  version: string | null,
): Promise<{ avisos: string[]; auditoria: Record<string, string | number | boolean> }> {
  const destino = cuerpo.a;
  comprobarRecolocar(tarea, cuerpo);
  const avisos: string[] = [];
  const ultima = await rondaActual(trx, id);
  let ronda = rondaAbierta(ultima) ? ultima : undefined;
  if (COLUMNAS_CON_VINCULOS.includes(destino) && !ronda) {
    const numero = (ultima?.numero ?? 0) + 1;
    await trx.insertInto("desarrollo.rondas").values({ tarea_id: id, numero }).execute();
    ronda = await rondaActual(trx, id);
  }
  const numeroRonda = COLUMNAS_CON_VINCULOS.includes(destino) ? ronda?.numero : undefined;

  if (destino === "planificada" && tarea.fecha_prevista === null) avisos.push(AVISO.fecha);
  if (destino === "desarrollo" && numeroRonda !== undefined) {
    if ((await contarVinculos(trx, id, numeroRonda, "issue")) === 0) avisos.push(AVISO.issue);
  }
  if (destino === "prueba" && numeroRonda !== undefined) {
    if ((await contarPrs(trx, id, numeroRonda)) === 0) avisos.push(AVISO.pr);
    if (!direccion) avisos.push(AVISO.sinDireccion);
    else if (!version) avisos.push(AVISO.sinVersion);
  }
  const sinFicha = destino === "aprobada" && ultima?.ficha_resultado !== "aprobada";
  if (sinFicha) avisos.push(AVISO.fichaAprobada);
  if (destino === "rechazada" && (!ultima || ultima.ficha_resultado === null)) {
    avisos.push(AVISO.ficha);
  }

  const cambios: { columna: Columna; fecha_realizacion?: string } = { columna: destino };
  if (destino === "prueba") {
    cambios.fecha_realizacion = tarea.fecha_realizacion ?? diaMadrid(momento);
    // También si no se pudo leer: la de una entrada anterior no es la que se va a probar ahora.
    await trx
      .updateTable("desarrollo.rondas")
      .set({ version_desplegada: version })
      .where("tarea_id", "=", id)
      .where("numero", "=", numeroRonda as number)
      .execute();
  }
  // Al sacarla de desarrollo y prueba, la ronda abierta se cierra sin ficha y conserva todo lo suyo.
  if (!COLUMNAS_CON_VINCULOS.includes(destino) && ronda) {
    await trx
      .updateTable("desarrollo.rondas")
      .set({
        cerrada_en: momento,
        cerrada_motivo: `Cerrada al mover la tarea a ${etiquetaColumna(destino)}.${cuerpo.motivo ? ` Motivo: ${cuerpo.motivo}` : ""}`,
      })
      .where("tarea_id", "=", id)
      .where("numero", "=", ronda.numero)
      .execute();
  }
  await tocar(trx, id, momento, cambios);
  await anotar(trx, id, actor, momento, {
    tipo: "recolocar",
    de: tarea.columna,
    a: destino,
    ...(numeroRonda !== undefined && { ronda: numeroRonda }),
    texto: [
      ...(sinFicha ? ["Aprobada por administración, sin ficha."] : []),
      ...(avisos.length > 0 ? [`Avisos: ${avisos.join(" ")}`] : []),
      ...(cuerpo.motivo ? [`Motivo: ${cuerpo.motivo}`] : []),
    ].join(" "),
  });
  return { avisos, auditoria: { de: tarea.columna, a: destino, avisos: avisos.length } };
}

async function comprobarFicha(
  trx: Trx,
  id: number,
  actor: Actor,
  tarea: FilaTarea,
  cuerpo: DatosEnviarFicha,
) {
  // Con la fila bloqueada: la tarea y la persona pueden haber cambiado desde la primera comprobación.
  exigirFicha(actor, tarea);
  exigirPaso("ficha", tarea.columna, cuerpo.resultado);
  if (cuerpo.resultado === "rechazada" && !cuerpo.mal) {
    throw new Rechazo(422, "Indica qué está mal para rechazar la tarea.");
  }
  const ronda = await rondaActual(trx, id);
  // Quien prueba decide sobre la ronda que tenía delante, no sobre otra que haya empezado después.
  if (ronda && ronda.numero !== cuerpo.ronda) {
    throw new Rechazo(
      409,
      `La ficha es de la ronda ${cuerpo.ronda} y la tarea está ahora en la ronda ${ronda.numero}.`,
    );
  }
  if (!ronda || ronda.ficha_resultado !== null) {
    throw new Rechazo(409, "La ronda ya tiene su ficha de prueba.");
  }
  if (ronda.cerrada_en !== null) {
    throw new Rechazo(409, "La ronda está cerrada: ya no admite ficha de prueba.");
  }
  // Antes de guardar nada: aprobar exige una PR vigente en la ronda que se prueba (también a la administración).
  if (cuerpo.resultado === "aprobada" && (await contarPrs(trx, id, ronda.numero)) === 0) {
    throw new Rechazo(422, SIN_PR_PARA_APROBAR);
  }
  return ronda;
}

/** Aplica la ficha de prueba dentro de una transacción con la fila de la tarea bloqueada. */
export async function aplicarFicha(
  trx: Trx,
  id: number,
  actor: Actor,
  tarea: FilaTarea,
  cuerpo: DatosEnviarFicha,
  momento: Date,
  version: string | null,
): Promise<Record<string, string | number | boolean>> {
  const ronda = await comprobarFicha(trx, id, actor, tarea, cuerpo);
  await trx
    .updateTable("desarrollo.rondas")
    .set({
      ficha_resultado: cuerpo.resultado,
      ficha_probado: cuerpo.probado,
      ficha_mal: cuerpo.mal ?? "",
      ficha_version: version,
      ficha_autor: actor.nombre,
      ficha_en: momento,
    })
    .where("tarea_id", "=", id)
    .where("numero", "=", ronda.numero)
    .execute();
  await tocar(trx, id, momento, { columna: cuerpo.resultado });
  await anotar(trx, id, actor, momento, {
    tipo: "ficha",
    de: tarea.columna,
    a: cuerpo.resultado,
    ronda: ronda.numero,
  });
  return {
    de: tarea.columna,
    a: cuerpo.resultado,
    ronda: ronda.numero,
    version_cambiada: version !== null && version !== ronda.version_desplegada,
  };
}

export async function registrarTablero(t: Tablero): Promise<void> {
  await t.app.register(async (sub: FastifyInstance) => {
    sub.decorateRequest("actor", null);

    // Sin papel (ni administrador general ni tramitador de alguna aplicación), toda la API es 403.
    sub.addHook("onRequest", async (request) => {
      const identidad = request.identidad;
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const actor = request.maquina
        ? actorDeMaquina(request.maquina, t.aplicaciones)
        : actorDePersona(identidad, t.aplicaciones);
      if (!actor.tienePapel) throw new Rechazo(403, "No tienes acceso al tablero.");
      request.actor = actor;
    });

    // La IA no firma por nadie: el autor siempre es el del cliente, así que el que mande se ignora.
    sub.addHook("preValidation", async (request) => {
      const cuerpo = request.body;
      if (
        request.maquina &&
        cuerpo !== null &&
        typeof cuerpo === "object" &&
        !Buffer.isBuffer(cuerpo)
      ) {
        delete (cuerpo as Record<string, unknown>).autor;
      }
    });

    // Sin `leer`, una escritura que sale bien solo devuelve su identificador, no el contenido de la tarea.
    sub.addHook("preSerialization", async (request, reply, payload) => {
      if (!sinLeer(request) || request.method === "GET" || reply.statusCode >= 300) return payload;
      if (payload === null || typeof payload !== "object") return payload;
      const { id, codigo } = payload as { id?: unknown; codigo?: unknown };
      return { id, ...(codigo !== undefined && { codigo }) };
    });

    sub.setErrorHandler((error, request, reply) => {
      if (error instanceof Rechazo) {
        // Sin `leer`, un conflicto no cuenta en qué estado está la tarea.
        const mensaje =
          sinLeer(request) && (error.estado === 409 || error.estado === 422)
            ? SIN_DETALLE
            : error.message;
        return reply.code(error.estado).send({ error: mensaje });
      }
      const codigo = (error as { code?: string }).code;
      if (codigo === "FST_ERR_CTP_BODY_TOO_LARGE") {
        // Solo una imagen se explica como pantallazo; el resto de cuerpos, con el mensaje genérico.
        const esImagen = (request.headers["content-type"] ?? "").toLowerCase().startsWith("image/");
        return reply
          .code(413)
          .send({ error: esImagen ? "El pantallazo supera el máximo permitido." : CUERPO_GRANDE });
      }
      if (codigo === "FST_ERR_CTP_INVALID_MEDIA_TYPE") {
        return reply.code(415).send({ error: "Tipo de contenido no admitido." });
      }
      const estado = (error as { statusCode?: number }).statusCode;
      if (estado !== undefined && estado >= 400 && estado < 500) {
        return reply.code(estado).send({ error: "Petición no válida." });
      }
      return responderError(error, reply);
    });

    /** Carga la tarea (404 si no la ve) y exige el permiso de la acción (403): antes de mirar su estado. */
    async function preparar(request: FastifyRequest, accion: Parameters<typeof exigir>[1]) {
      const actor = actorDe(request);
      exigirGlobal(actor, accion);
      const id = idDe(request);
      const tarea = await cargarTarea(t.db, actor, id);
      exigir(actor, accion, tarea.aplicacion);
      if (accion === "enviarFicha") exigirFicha(actor, tarea);
      if (accion === "editar") exigirEdicion(actor, tarea);
      return { id, actor, tarea };
    }

    const repositorioPorDefecto = (clave: string): string => {
      const aplicacion = t.aplicaciones.find((a) => a.clave === clave);
      if (!aplicacion)
        throw new Rechazo(
          409,
          "La aplicación ya no está configurada: la tarea solo se puede leer.",
        );
      return repositorioSchema.parse(aplicacion.repositorio);
    };

    sub.get("/api/tareas", ABIERTA_A_MAQUINAS, async (request) => {
      const actor = actorDe(request);
      exigirGlobal(actor, "ver");
      const consulta = parsear(consultaListaSchema, request.query);
      if (consulta.aplicacion && !actor.puede("ver", consulta.aplicacion)) {
        throw new Rechazo(404, NO_APLICACION);
      }
      return listar(t, actor, {
        aplicacion: consulta.aplicacion,
        columnas: consulta.columna,
        sinPr: consulta.sinPr === "true",
        solicitante: consulta.solicitante,
        resolutor: consulta.resolutor,
      });
    });

    sub.get("/api/tareas/:id", ABIERTA_A_MAQUINAS, async (request) => {
      const actor = actorDe(request);
      exigirGlobal(actor, "ver");
      const id = idDe(request);
      await cargarTarea(t.db, actor, id);
      return detalleDe(t, t.db, id, actor);
    });

    sub.post("/api/tareas", ABIERTA_A_MAQUINAS, async (request, reply) => {
      const actor = actorDe(request);
      exigirGlobal(actor, "crear");
      const cuerpo = parsear(altaTareaSchema, request.body);
      // El nombre de una IA no es el de quien pide el cambio: tiene que decir quién lo pide.
      if (actor.esMaquina && cuerpo.solicitantes === undefined) {
        throw new Rechazo(400, "Petición no válida: solicitantes.");
      }
      if (
        !t.aplicaciones.some((a) => a.clave === cuerpo.aplicacion) ||
        !actor.puede("crear", cuerpo.aplicacion)
      ) {
        throw new Rechazo(404, NO_APLICACION);
      }
      const momento = t.ahora();
      const { id, detalle } = await t.db.transaction().execute(async (trx) => {
        const { id } = await trx
          .insertInto("desarrollo.tareas")
          .values({
            aplicacion: cuerpo.aplicacion,
            titulo: cuerpo.titulo,
            descripcion: cuerpo.descripcion,
            autor: actor.nombre,
            // Solo las personas: una máquina no tiene cuenta de persona y su ficha la envía la administración.
            autor_id: actor.esMaquina ? null : actor.id,
            solicitantes: cuerpo.solicitantes ?? [nombreDePersona(actor.nombre)],
            pantalla: cuerpo.pantalla,
            columna: "backlog",
            creada_en: momento,
            actualizada_en: momento,
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        await anotar(trx, id, actor, momento, { tipo: "alta", a: "backlog" });
        return { id, detalle: await detalleDe(t, trx, id, actor) };
      });
      auditar(t, actor, "tarea.alta", id, { aplicacion: cuerpo.aplicacion });
      return reply.code(201).send(detalle);
    });

    sub.post("/api/tareas/:id/planificar", ABIERTA_A_MAQUINAS, async (request) => {
      const { id, actor } = await preparar(request, "planificar");
      const cuerpo = parsear(planificarSchema, request.body);
      return escribir(t, request, id, "tarea.planificar", async (trx, tarea, momento) => {
        exigirPaso("planificar", tarea.columna, "planificada");
        await tocar(trx, id, momento, {
          columna: "planificada",
          fecha_prevista: cuerpo.fechaPrevista,
        });
        await anotar(trx, id, actor, momento, {
          tipo: "planificar",
          de: tarea.columna,
          a: "planificada",
          texto: `Fecha prevista: ${cuerpo.fechaPrevista}. Motivo: ${cuerpo.motivo}`,
        });
        return { de: tarea.columna, a: "planificada" };
      });
    });

    sub.post("/api/tareas/:id/descartar", ABIERTA_A_MAQUINAS, async (request) => {
      const { id, actor } = await preparar(request, "descartar");
      const cuerpo = parsear(descartarSchema, request.body);
      return escribir(t, request, id, "tarea.descartar", async (trx, tarea, momento) => {
        exigirPaso("descartar", tarea.columna, "descartada");
        await tocar(trx, id, momento, { columna: "descartada" });
        await anotar(trx, id, actor, momento, {
          tipo: "descartar",
          de: tarea.columna,
          a: "descartada",
          texto: cuerpo.motivo,
        });
        return { de: tarea.columna, a: "descartada" };
      });
    });

    sub.put("/api/tareas/:id/fechas", ABIERTA_A_MAQUINAS, async (request) => {
      const { id, actor } = await preparar(request, "fechas");
      const cuerpo = parsear(fechasSchema, request.body);
      return escribir(t, request, id, "tarea.fechas", async (trx, _tarea, momento) => {
        const cambios: { fecha_prevista?: string | null; fecha_realizacion?: string | null } = {};
        const texto: string[] = [];
        if (cuerpo.fechaPrevista !== undefined) {
          cambios.fecha_prevista = cuerpo.fechaPrevista;
          texto.push(`Fecha prevista: ${cuerpo.fechaPrevista ?? "sin fecha"}.`);
        }
        if (cuerpo.fechaRealizacion !== undefined) {
          cambios.fecha_realizacion = cuerpo.fechaRealizacion;
          texto.push(`Fecha de realización: ${cuerpo.fechaRealizacion ?? "sin fecha"}.`);
        }
        await tocar(trx, id, momento, cambios);
        await anotar(trx, id, actor, momento, {
          tipo: "fechas",
          texto: `${texto.join(" ")} Motivo: ${cuerpo.motivo}`,
        });
        return {};
      });
    });

    /**
     * Edita el título, la descripción y la pantalla. `antes` es lo que vio quien edita: si otra persona ha cambiado alguno de
     * esos textos, 409 y no se pisa nada (un comentario o un pantallazo añadidos no cuentan). El movimiento guarda, rotulado y
     * entero, lo de antes de cada texto que cambia.
     */
    sub.put("/api/tareas/:id", { config: { maquina: false } }, async (request) => {
      const { id, actor } = await preparar(request, "editar");
      const cuerpo = parsear(editarTareaSchema, request.body);
      return escribir(t, request, id, "tarea.editar", async (trx, tarea, momento) => {
        // Con la fila bloqueada: la columna y la persona pueden haber cambiado desde la primera comprobación.
        exigirEdicion(actor, tarea);
        const actual = await trx
          .selectFrom("desarrollo.tareas")
          .select(["titulo", "descripcion", "pantalla"])
          .where("id", "=", id)
          .executeTakeFirstOrThrow();
        const ajenos = CAMPOS_EDITABLES.filter((c) => actual[c.campo] !== cuerpo.antes[c.campo]);
        if (ajenos.length > 0) {
          throw new Rechazo(
            409,
            `Otra persona ha cambiado ${enumerar(ajenos.map((c) => c.nombre))} mientras usted editaba. Vuelva a abrir la edición para ver el texto actual.`,
          );
        }
        const cambiados = CAMPOS_EDITABLES.filter((c) => actual[c.campo] !== cuerpo[c.campo]);
        await tocar(
          trx,
          id,
          momento,
          Object.fromEntries(cambiados.map((c) => [c.campo, cuerpo[c.campo]])),
        );
        await anotar(trx, id, actor, momento, {
          tipo: "editar",
          texto: cambiados.map((c) => `${c.rotulo}: ${actual[c.campo] || "(vacía)"}`).join("\n"),
        });
        // La auditoría no lleva textos: solo cuáles han cambiado.
        return Object.fromEntries(CAMPOS_EDITABLES.map((c) => [c.campo, cambiados.includes(c)]));
      });
    });

    /** Cambia quién pide y quién resuelve: cada lista enviada sustituye a la anterior; la que no viene no cambia. */
    sub.put("/api/tareas/:id/personas", ABIERTA_A_MAQUINAS, async (request) => {
      const cuerpo = parsear(personasTareaSchema, request.body);
      if (cuerpo.solicitantes !== undefined) exigirGlobal(actorDe(request), "solicitantes");
      const { id, actor, tarea: previa } = await preparar(request, "personas");
      if (cuerpo.solicitantes !== undefined) exigir(actor, "solicitantes", previa.aplicacion);
      return escribir(t, request, id, "tarea.personas", async (trx, _tarea, momento) => {
        const antes = await trx
          .selectFrom("desarrollo.tareas")
          .select(["solicitantes", "resolutores"])
          .where("id", "=", id)
          .executeTakeFirstOrThrow();
        const cambios: { solicitantes?: string[]; resolutores?: string[] } = {};
        const texto: string[] = [];
        if (cuerpo.solicitantes !== undefined) {
          cambios.solicitantes = cuerpo.solicitantes;
          texto.push(
            `Solicitantes: ${listaDe(antes.solicitantes)} → ${listaDe(cuerpo.solicitantes)}.`,
          );
        }
        if (cuerpo.resolutores !== undefined) {
          cambios.resolutores = cuerpo.resolutores;
          texto.push(
            `Resolutores: ${listaDe(antes.resolutores)} → ${listaDe(cuerpo.resolutores)}.`,
          );
        }
        await tocar(trx, id, momento, cambios);
        await anotar(trx, id, actor, momento, { tipo: "personas", texto: texto.join(" ") });
        // La auditoría no lleva nombres de personas: solo qué listas han cambiado.
        return {
          solicitantes: cuerpo.solicitantes !== undefined,
          resolutores: cuerpo.resolutores !== undefined,
        };
      });
    });

    // Del código a la tarea: qué tareas y rondas cubre una issue o PR (solo las de las aplicaciones de la persona).
    sub.get("/api/vinculos", ABIERTA_A_MAQUINAS, async (request) => {
      const actor = actorDe(request);
      exigirGlobal(actor, "ver");
      return buscarCobertura(t, actor, parsear(consultaVinculosSchema, request.query));
    });

    /**
     * Añade una issue o PR a la ronda en curso. La primera issue de una ronda (desde «Planificadas» o
     * «Rechazadas») da, en la misma transacción, el paso a «En desarrollo» y abre la ronda.
     */
    sub.post("/api/tareas/:id/vinculos", ABIERTA_A_MAQUINAS, async (request, reply) => {
      const cuerpo = parsear(vincularSchema, request.body);
      if (cuerpo.ronda !== undefined) exigirGlobal(actorDe(request), "vincularCerrada");
      const { id, actor, tarea: previa } = await preparar(request, "vincular");
      const repositorio = cuerpo.repositorio ?? repositorioPorDefecto(previa.aplicacion);
      const { ronda: rondaCerrada, motivo } = cuerpo;
      // Añadir a una ronda cerrada es solo de una persona administradora general: una máquina, con el alcance
      // que tenga, recibe 403 antes de mirar nada más.
      if (rondaCerrada !== undefined) {
        exigir(actor, "vincularCerrada", previa.aplicacion);
      }
      const detalle = await escribir(
        t,
        request,
        id,
        rondaCerrada === undefined ? "tarea.vincular" : "tarea.vincular_tarde",
        async (trx, tarea, momento) => {
          if (rondaCerrada !== undefined && motivo !== undefined) {
            // Solo AÑADE: la ronda y la tarea quedan como estaban; no abre ronda ni mueve la columna.
            const objetivo = await trx
              .selectFrom("desarrollo.rondas")
              .select(["ficha_resultado", "cerrada_en"])
              .where("tarea_id", "=", id)
              .where("numero", "=", rondaCerrada)
              .executeTakeFirst();
            if (!objetivo) throw new Rechazo(404, "La ronda no existe.");
            if (rondaAbierta(objetivo)) {
              throw new Rechazo(
                409,
                `La ronda ${rondaCerrada} sigue abierta: vincula sin indicar la ronda.`,
              );
            }
            if (await vinculoEnRonda(trx, id, rondaCerrada, { ...cuerpo, repositorio })) {
              throw new Rechazo(409, "Ya está vinculado en esta ronda.");
            }
            await trx
              .insertInto("desarrollo.vinculos")
              .values({
                tarea_id: id,
                ronda: rondaCerrada,
                tipo: cuerpo.tipo,
                repositorio,
                numero: cuerpo.numero,
                autor: actor.nombre,
                creado_en: momento,
                motivo_tarde: motivo,
                commit: cuerpo.commit ?? null,
                fecha_union: cuerpo.fechaUnion ? new Date(cuerpo.fechaUnion) : null,
              })
              .execute();
            await tocar(trx, id, momento);
            await anotar(trx, id, actor, momento, {
              tipo: "vincular_tarde",
              ronda: rondaCerrada,
              texto: `${textoVinculo(cuerpo.tipo, repositorio, cuerpo.numero)}. Motivo: ${motivo}`,
            });
            return { ronda: rondaCerrada, tipo: cuerpo.tipo };
          }
          const rondas = await trx
            .selectFrom("desarrollo.rondas")
            .select("numero")
            .where("tarea_id", "=", id)
            .execute();
          let numeroRonda = Math.max(0, ...rondas.map((r) => r.numero));
          const abreRonda = tarea.columna === "planificada" || tarea.columna === "rechazada";
          if (abreRonda) {
            if (cuerpo.tipo !== "issue") {
              throw new Rechazo(409, "La ronda empieza con una issue: vincula primero una issue.");
            }
            exigirPaso("issue", tarea.columna, "desarrollo");
            const usada = await trx
              .selectFrom("desarrollo.vinculos")
              .select("id")
              .where("tarea_id", "=", id)
              .where("tipo", "=", "issue")
              .where("repositorio", "=", repositorio)
              .where("numero", "=", cuerpo.numero)
              .executeTakeFirst();
            if (usada)
              throw new Rechazo(422, "Esa issue ya se usó en una ronda anterior de la tarea.");
            numeroRonda += 1;
            await trx
              .insertInto("desarrollo.rondas")
              .values({ tarea_id: id, numero: numeroRonda })
              .execute();
            await tocar(trx, id, momento, { columna: "desarrollo" });
          } else if (!COLUMNAS_CON_VINCULOS.includes(tarea.columna)) {
            throw new Rechazo(
              409,
              `En «${ETIQUETA_COLUMNA[tarea.columna]}» no se pueden vincular issues ni PR.`,
            );
          } else {
            if (!rondaAbierta(await rondaActual(trx, id))) {
              throw new Rechazo(409, SIN_RONDA_ABIERTA);
            }
            await tocar(trx, id, momento);
          }
          const existente = await vinculoEnRonda(trx, id, numeroRonda, { ...cuerpo, repositorio });
          if (existente) throw new Rechazo(409, "Ya está vinculado en esta ronda.");
          await trx
            .insertInto("desarrollo.vinculos")
            .values({
              tarea_id: id,
              ronda: numeroRonda,
              tipo: cuerpo.tipo,
              repositorio,
              numero: cuerpo.numero,
              autor: actor.nombre,
              creado_en: momento,
              commit: cuerpo.commit ?? null,
              fecha_union: cuerpo.fechaUnion ? new Date(cuerpo.fechaUnion) : null,
            })
            .execute();
          await anotar(trx, id, actor, momento, {
            tipo: "vincular",
            ...(abreRonda && { de: tarea.columna, a: "desarrollo" as const }),
            ronda: numeroRonda,
            texto: textoVinculo(cuerpo.tipo, repositorio, cuerpo.numero),
          });
          return {
            ronda: numeroRonda,
            tipo: cuerpo.tipo,
            ...(abreRonda && { de: tarea.columna, a: "desarrollo" }),
          };
        },
      );
      return reply.code(201).send(detalle);
    });

    /** Completa el commit y/o la fecha de unión de una PR ya vinculada en la ronda abierta. */
    sub.patch("/api/tareas/:id/vinculos/:vid", ABIERTA_A_MAQUINAS, async (request) => {
      const { id } = await preparar(request, "vincular");
      const vid = (request.params as { vid: string }).vid;
      const cuerpo = parsear(completarVinculoSchema, request.body);
      return escribir(t, request, id, "tarea.completar_vinculo", async (trx, tarea, momento) => {
        const vinculo = /^\d{1,9}$/.test(vid)
          ? await trx
              .selectFrom("desarrollo.vinculos")
              .selectAll()
              .where("tarea_id", "=", id)
              .where("id", "=", Number(vid))
              .executeTakeFirst()
          : undefined;
        if (!vinculo) throw new Rechazo(404, "El vínculo no existe.");
        if (vinculo.tipo !== "pr") {
          throw new Rechazo(422, "Solo las PR admiten commit y fecha de unión.");
        }
        const ronda = await rondaActual(trx, id);
        if (
          !COLUMNAS_CON_VINCULOS.includes(tarea.columna) ||
          !ronda ||
          !rondaAbierta(ronda) ||
          ronda.numero !== vinculo.ronda
        ) {
          throw new Rechazo(409, "La ronda está cerrada: sus vínculos ya no se pueden modificar.");
        }
        const nuevoCommit = cuerpo.commit ?? vinculo.commit;
        const nuevaFecha =
          cuerpo.fechaUnion !== undefined ? new Date(cuerpo.fechaUnion) : vinculo.fecha_union;
        const cambioCommit = nuevoCommit !== vinculo.commit;
        const cambioFecha =
          (nuevaFecha?.getTime() ?? null) !== (vinculo.fecha_union?.getTime() ?? null);
        if (cambioCommit || cambioFecha) {
          await trx
            .updateTable("desarrollo.vinculos")
            .set({
              ...(cuerpo.commit !== undefined && { commit: nuevoCommit }),
              ...(cuerpo.fechaUnion !== undefined && { fecha_union: nuevaFecha }),
            })
            .where("id", "=", vinculo.id)
            .execute();
          await tocar(trx, id, momento);
        }
        return { ronda: vinculo.ronda, modificado: cambioCommit || cambioFecha };
      });
    });

    /** Consulta solo el commit desplegado de una aplicación; nunca expone su dirección `healthz`. */
    sub.get("/api/aplicaciones/:clave/version", ABIERTA_A_MAQUINAS, async (request, reply) => {
      const actor = actorDe(request);
      exigirGlobal(actor, "ver");
      const clave = (request.params as { clave?: string }).clave ?? "";
      const aplicacion = t.aplicaciones.find((a) => a.clave === clave);
      if (!aplicacion || !actor.puede("ver", clave)) {
        throw new Rechazo(404, NO_APLICACION);
      }
      const commit = aplicacion.healthz ? await t.leerVersion(aplicacion.healthz) : null;
      reply.header("cache-control", "no-store");
      return { aplicacion: aplicacion.clave, commit };
    });

    /** Quita un vínculo de la ronda en curso, con motivo; la ronda no se queda sin issue (ni sin PR en prueba). */
    sub.post("/api/tareas/:id/vinculos/:vid/quitar", ABIERTA_A_MAQUINAS, async (request) => {
      const { id, actor } = await preparar(request, "vincular");
      const vid = (request.params as { vid: string }).vid;
      const cuerpo = parsear(quitarVinculoSchema, request.body);
      return escribir(t, request, id, "tarea.desvincular", async (trx, tarea, momento) => {
        const vinculo = /^\d{1,9}$/.test(vid)
          ? await trx
              .selectFrom("desarrollo.vinculos")
              .selectAll()
              .where("tarea_id", "=", id)
              .where("id", "=", Number(vid))
              .executeTakeFirst()
          : undefined;
        if (!vinculo) throw new Rechazo(404, "El vínculo no existe.");
        const ronda = await rondaActual(trx, id);
        if (
          !COLUMNAS_CON_VINCULOS.includes(tarea.columna) ||
          !ronda ||
          !rondaAbierta(ronda) ||
          ronda.numero !== vinculo.ronda
        ) {
          throw new Rechazo(409, "La ronda está cerrada: sus vínculos ya no se pueden quitar.");
        }
        const { n } = await trx
          .selectFrom("desarrollo.vinculos")
          .select(sql<number>`count(*)::int`.as("n"))
          .where("tarea_id", "=", id)
          .where("ronda", "=", vinculo.ronda)
          .where("tipo", "=", vinculo.tipo)
          .executeTakeFirstOrThrow();
        if (n <= 1 && vinculo.tipo === "issue") {
          throw new Rechazo(422, "La ronda no se puede quedar sin issue.");
        }
        if (n <= 1 && tarea.columna === "prueba") {
          throw new Rechazo(422, "La tarea está en prueba: la ronda no se puede quedar sin PR.");
        }
        await trx.deleteFrom("desarrollo.vinculos").where("id", "=", vinculo.id).execute();
        await tocar(trx, id, momento);
        await anotar(trx, id, actor, momento, {
          tipo: "desvincular",
          ronda: vinculo.ronda,
          texto: `${textoVinculo(vinculo.tipo, vinculo.repositorio, vinculo.numero)}. Motivo: ${cuerpo.motivo}`,
        });
        return { ronda: vinculo.ronda, tipo: vinculo.tipo };
      });
    });

    // La llamada HTTP a la aplicación evaluada va fuera de la transacción; la columna se reconfirma con el bloqueo.
    sub.post("/api/tareas/:id/mover", ABIERTA_A_MAQUINAS, async (request) => {
      const { id, actor, tarea: previa } = await preparar(request, "mover");
      const cuerpo = parsear(moverSchema, request.body);
      exigirPaso("mover", previa.columna, cuerpo.a);
      const aplicacion = t.aplicaciones.find((a) => a.clave === previa.aplicacion);
      if (!aplicacion) {
        throw new Rechazo(
          409,
          "La aplicación ya no está configurada: la tarea solo se puede leer.",
        );
      }
      const antes = await rondaActual(t.db, id);
      if (!antes || !rondaAbierta(antes) || (await contarPrs(t.db, id, antes.numero)) === 0) {
        throw new Rechazo(422, SIN_PR);
      }
      if (!aplicacion.healthz) {
        throw new Rechazo(422, "La aplicación no tiene configurada la dirección de su versión.");
      }
      const version = await t.leerVersion(aplicacion.healthz);
      if (!version) {
        throw new Rechazo(422, "No se pudo leer la versión desplegada de la aplicación.");
      }
      return escribir(t, request, id, "tarea.prueba", async (trx, tarea, momento) => {
        exigirPaso("mover", tarea.columna, "prueba");
        const ronda = await rondaActual(trx, id);
        if (!ronda || !rondaAbierta(ronda) || ronda.numero !== antes.numero) {
          throw new Rechazo(409, "La tarea ha cambiado; vuelve a intentarlo.");
        }
        if ((await contarPrs(trx, id, ronda.numero)) === 0) throw new Rechazo(422, SIN_PR);
        await trx
          .updateTable("desarrollo.rondas")
          .set({ version_desplegada: version })
          .where("tarea_id", "=", id)
          .where("numero", "=", ronda.numero)
          .execute();
        await tocar(trx, id, momento, {
          columna: "prueba",
          fecha_realizacion: tarea.fecha_realizacion ?? diaMadrid(momento),
        });
        await anotar(trx, id, actor, momento, {
          tipo: "paso",
          de: tarea.columna,
          a: "prueba",
          ronda: ronda.numero,
          texto: `Versión probada: ${version}`,
        });
        return { de: tarea.columna, a: "prueba", ronda: ronda.numero };
      });
    });

    /**
     * La administración general, en nombre propio, mueve la tarea a cualquier otra columna: no se exige nada del paso
     * normal, se avisa de lo que falta. Desarrollo y prueba siempre tienen una ronda abierta (se abre una si no la hay) y
     * al salir de ellas la ronda se cierra sin ficha; no se borra nada.
     */
    sub.post(
      "/api/tareas/:id/recolocar",
      { config: { maquina: false } },
      async (request, reply) => {
        const { id, actor, tarea: previa } = await preparar(request, "recolocar");
        const cuerpo = parsear(recolocarSchema, request.body);
        const destino = cuerpo.a;
        const token = request.identidad?.token;
        if (token && (RESULTADOS_FICHA as readonly string[]).includes(destino)) {
          const datos: DatosRecolocarResolucion = {
            de: cuerpo.de,
            a: destino as ResultadoFicha,
            ...(cuerpo.motivo !== undefined && { motivo: cuerpo.motivo }),
          };
          return crearConfirmacion(
            t,
            request,
            reply,
            id,
            token,
            { orden: "recolocar-a-resolucion", datos },
            async (_trx, tarea) => {
              comprobarRecolocar(tarea, datos);
            },
          );
        }
        const direccion =
          destino === "prueba"
            ? t.aplicaciones.find((x) => x.clave === previa.aplicacion)?.healthz
            : undefined;
        const version = direccion ? await t.leerVersion(direccion) : null;
        let avisos: string[] = [];
        const detalle = await escribir(
          t,
          request,
          id,
          "tarea.recolocar",
          async (trx, tarea, momento) => {
            const resultado = await aplicarRecolocar(
              trx,
              id,
              actor,
              tarea,
              cuerpo,
              momento,
              direccion,
              version,
            );
            avisos = resultado.avisos;
            return resultado.auditoria;
          },
        );
        return { ...detalle, avisos };
      },
    );

    // Solo personas: la ruta no admite máquinas y, aparte, el papel de una máquina nunca lo permite.
    sub.post(RUTA_FICHA, { config: { maquina: false } }, async (request, reply) => {
      const { id, actor, tarea: previa } = await preparar(request, "enviarFicha");
      const cuerpo = parsear(fichaSchema, request.body);
      exigirPaso("ficha", previa.columna, cuerpo.resultado);
      if (cuerpo.resultado === "rechazada" && !cuerpo.mal) {
        throw new Rechazo(422, "Indica qué está mal para rechazar la tarea.");
      }
      const token = request.identidad?.token;
      if (token) {
        const datos: DatosEnviarFicha = {
          ronda: cuerpo.ronda,
          resultado: cuerpo.resultado,
          probado: cuerpo.probado,
          ...(cuerpo.mal !== undefined && { mal: cuerpo.mal }),
        };
        return crearConfirmacion(
          t,
          request,
          reply,
          id,
          token,
          { orden: "enviar-ficha", datos },
          async (trx, tarea) => {
            await comprobarFicha(trx, id, actor, tarea, datos);
          },
        );
      }
      const direccion = t.aplicaciones.find((a) => a.clave === previa.aplicacion)?.healthz;
      const version = direccion ? await t.leerVersion(direccion) : null;
      return escribir(t, request, id, "tarea.ficha", (trx, tarea, momento) =>
        aplicarFicha(trx, id, actor, tarea, cuerpo, momento, version),
      );
    });

    sub.post("/api/tareas/:id/comentarios", ABIERTA_A_MAQUINAS, async (request, reply) => {
      const { id, actor } = await preparar(request, "comentar");
      const cuerpo = parsear(comentarioSchema, request.body);
      const detalle = await escribir(
        t,
        request,
        id,
        "tarea.comentario",
        async (trx, _t, momento) => {
          await tocar(trx, id, momento);
          await anotar(trx, id, actor, momento, { tipo: "comentario", texto: cuerpo.texto });
          return {};
        },
      );
      return reply.code(201).send(detalle);
    });

    registrarInforme(t, sub);
    registrarPantallazos(t, sub, preparar);
  });
}
