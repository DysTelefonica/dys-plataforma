import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  type CampoControl,
  conservarPrevision,
  controlEficaciaSchema,
  MENSAJES_CONTROL,
  type RechazoControl,
  type ValoresControl,
} from "../shared/control-eficacia.js";
import { idSchema } from "../shared/nc-proyecto.js";
import { textoEscrito } from "../shared/texto.js";
import { type ClaseNc, cambiarNc, type FilaComun, guardada, NC_PROYECTO } from "./clase-nc.js";
import { confirmadoEn, impedida } from "./confirmar.js";
import { type ColumnasNc, DATOS_NO_VALIDOS } from "./datos-proyecto.js";
import type { Database } from "./db.js";
import {
  conflicto,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_CAMBIOS,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { enTransaccion } from "./escritura.js";
import { hoyEnMadrid } from "./fechas.js";
import { ID_NO_VALIDO, NO_EXISTE, type Origen } from "./ficha-comun.js";
import { anotarHistorial } from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";

/*
 * El control de eficacia de una no conformidad: su plan y su resultado. Las citas `fichero:línea` son del código del
 * Access: «OP» es NCProyectoOperaciones.cls y «CE», modFichaNCCE.bas. NCaUDITORIAOperaciones.cls:492-689 hace lo mismo
 * con las de auditoría.
 */

const SIN_BASE =
  "El control de eficacia no está disponible: esta instalación no tiene base de datos.";
const NO_REQUIERE = "Tiene marcado que no requiere control de eficacia. Se cambia en «General».";
const SIN_INDICAR = "No tiene indicado si requiere control de eficacia. Se cambia en «General».";
const SE_CONSERVA = "La previsión se conserva.";
const FUTURA = "No puede ser posterior a hoy";
const CON_TAREAS = "No puede ser conforme mientras queden tareas sin terminar";

const DEL_PLAN: CampoControl[] = ["fechaPrevista", "control"];
const DEL_RESULTADO: CampoControl[] = ["fecha", "resultado", "conforme"];
const CAMPOS = [...DEL_PLAN, ...DEL_RESULTADO];

const valoresDe = (nc: FilaComun): ValoresControl => ({
  fechaPrevista: String(nc.fechaprevistacontroleficacia ?? ""),
  control: String(nc.controleficacia ?? ""),
  fecha: String(nc.fechacontroleficacia ?? ""),
  resultado: String(nc.resultadocontroleficacia ?? ""),
  conforme: String(nc.conformecontroleficacia ?? ""),
});

const columnasDe = (v: ValoresControl): ColumnasNc => ({
  fechaprevistacontroleficacia: v.fechaPrevista || null,
  controleficacia: v.control || null,
  fechacontroleficacia: v.fecha || null,
  resultadocontroleficacia: v.resultado || null,
  conformecontroleficacia: v.conforme || null,
});

/** Por qué no se puede cambiar, sea lo que sea lo que se pida, además de por estar borrada. */
function impedimento(nc: FilaComun, { sinControl }: ClaseNc): string | undefined {
  const motivo = sinControl(nc);
  if (motivo) return motivo;
  // El Access lo pasa a «Sí» sin decirlo (OP:1060).
  const requiere = String(nc.requierecontroleficacia ?? "").toLowerCase();
  if (requiere === "sí") return undefined;
  return requiere === "no" ? NO_REQUIERE : SIN_INDICAR;
}

/** Hay acciones, todas tienen tareas y todas las tareas están terminadas (OP:1237-1250). */
async function tareasTerminadas(
  trx: Transaction<Database>,
  { acciones, tareas, clave }: Origen,
  id: number,
): Promise<boolean> {
  const tabla = (nombre: string) => sql.table(`noconformidades_legacy.${nombre}`);
  const { rows } = await sql<{ terminadas: boolean }>`
    -- Una acción sin tareas da una fila sin fecha.
    SELECT coalesce(bool_and(t.fechafinreal IS NOT NULL), false) AS terminadas
    FROM ${tabla(acciones)} a
    LEFT JOIN ${tabla(tareas)} t USING (idaccioncorrectiva)
    WHERE ${sql.ref(`a.${clave}`)} = ${id}`.execute(trx);
  return rows[0]?.terminadas ?? false;
}

const esFecha = (valor: string) => z.iso.date().safeParse(valor).success;

/** Todo lo que falta o no vale (OP:1216-1250 y CE:80-85). `cambia` dice si un campo no es el que había. */
function comprobar(
  valores: ValoresControl,
  cambia: (campo: CampoControl) => boolean,
  hoy: string,
  terminadas: boolean,
): RechazoControl["campos"] {
  const { fechaPrevista, fecha, conforme } = valores;
  const conResultado = DEL_RESULTADO.some((campo) => valores[campo]);
  const campos: RechazoControl["campos"] = {};
  const rechazar = (campo: CampoControl, mensaje = MENSAJES_CONTROL[campo]) => {
    campos[campo] = mensaje;
  };
  for (const campo of CAMPOS) if (conResultado && !valores[campo]) rechazar(campo);
  if (fechaPrevista && !esFecha(fechaPrevista)) rechazar("fechaPrevista");
  if (fecha && !esFecha(fecha)) rechazar("fecha");
  else if (fecha > hoy) rechazar("fecha", FUTURA);
  if (conforme && conforme !== "Sí" && conforme !== "No") rechazar("conforme");
  // Cambiar solo el plan no cierra nada, y también se puede desde los datos generales.
  if (conforme === "Sí" && !terminadas && DEL_RESULTADO.some(cambia)) {
    rechazar("conforme", CON_TAREAS);
  }
  return campos;
}

async function guardar(
  db: Kysely<Database>,
  clase: ClaseNc,
  id: number,
  base: ValoresControl,
  pedidos: ValoresControl,
  persona: number,
  confirmado: string,
): Promise<Respuesta> {
  return enTransaccion(db, [], async (trx) => {
    const { origen } = clase;
    const antes = await clase.leer(trx, id);
    if (!antes) return rechazo(404, NO_EXISTE);
    const rechazada = impedida(clase, antes, "control", impedimento(antes, clase), confirmado);
    if (rechazada) return rechazada;

    const actuales = valoresDe(antes);
    if (CAMPOS.some((c) => base[c] !== textoEscrito.parse(actuales[c]))) {
      const ahora = { valores: actuales };
      const cuerpo = await conflicto(trx, id, ahora, "idnc", undefined, origen.log);
      return { estado: 409, cuerpo };
    }
    // CE:123-131 y 171-179.
    const valores = conservarPrevision(base, pedidos);
    const cambia = (campo: CampoControl) => valores[campo] !== base[campo];
    if (!CAMPOS.some(cambia)) {
      return rechazo(409, valores === pedidos ? SIN_CAMBIOS : `${SIN_CAMBIOS} ${SE_CONSERVA}`);
    }

    const terminadas = await tareasTerminadas(trx, origen, id);
    const campos = comprobar(valores, cambia, hoyEnMadrid(), terminadas);
    if (Object.keys(campos).length > 0) {
      const cuerpo: RechazoControl = { error: DATOS_NO_VALIDOS, campos };
      return { estado: 400, cuerpo };
    }
    // Lo que no se ha cambiado se queda como está, con los saltos y espacios que tuviera.
    const fila = columnasDe({
      ...valores,
      ...(!cambia("control") && { control: actuales.control }),
      ...(!cambia("resultado") && { resultado: actuales.resultado }),
    });
    const despues = await cambiarNc(trx, clase, id, fila);

    // CE:117-139: primero el plan y después el resultado. Las tres se anotan sin la NC de antes, con el texto de un alta
    // (OP:1101, 1274 y 1331), y el Access ya tiene en ella los cinco valores nuevos al anotar la primera.
    const titulos: string[] = [];
    if (DEL_PLAN.some(cambia)) titulos.push("Registrar Control de Eficacia");
    if (DEL_RESULTADO.some(cambia)) {
      titulos.push(
        valores.fecha
          ? "Registrar Resultado de Control de Eficacia"
          : "Registrar Eliminación de Resultado de Control de Eficacia",
      );
    }
    const linea = clase.textoHistorial(null, despues);
    for (const titulo of titulos) {
      await anotarHistorial(trx, { persona, de: "idnc", id, titulo, linea, log: origen.log });
    }
    return guardada(clase, antes, despues);
  });
}

/** `rutas`: un contexto donde ya se comprueba el permiso. `raiz`: de dónde cuelga, `/api/nc-<clase>`. */
export function rutaControlEficacia(
  rutas: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string,
  clase: ClaseNc,
): void {
  rutas.put(`${raiz}/:id/control-eficacia`, async ({ identidad, params, body, headers }, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BASE });
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const id = idSchema.safeParse((params as { id: string }).id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const peticion = controlEficaciaSchema.safeParse(body);
    if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
    const { base, valores } = peticion.data;
    const persona = firmante(identidad);
    const si = confirmadoEn(headers);
    const { estado, cuerpo } = await guardar(db, clase, id.data, base, valores, persona, si);
    return reply.code(estado).send(cuerpo);
  });
}

export function registrarControlEficacia(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para esta ruta y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });
    rutaControlEficacia(rutas, db, "/api/nc-proyecto", NC_PROYECTO);
  });
}
