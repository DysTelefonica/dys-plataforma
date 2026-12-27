import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import { altaProyectoSchema, type CampoAlta, type RechazoAlta } from "../shared/alta-proyecto.js";
import {
  CAMPOS_VINCULADA,
  type Cambiada,
  type EdicionNc,
  edicionNcSchema,
  type NcGuardada,
  type ValoresNc,
} from "../shared/edicion-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import {
  type ColumnasNc,
  columnasDeLaOriginal,
  columnasPropias,
  comprobar,
  DATOS_NO_VALIDOS,
  elegido,
  leerExpedienteElegido,
  leerOpciones,
  TABLA,
} from "./datos-proyecto.js";
import type { Database } from "./db.js";
import { enTransaccion, guardarEstado } from "./escritura.js";
import { calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { ID_NO_VALIDO, NO_EXISTE, nombreDe, texto } from "./ficha-comun.js";
import {
  anotarHistorial,
  type EntradaHistorial,
  leerNcBloqueada,
  textoHistorialNc,
} from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { dia } from "./nc-proyecto.js";

/*
 * La edición de los datos generales de una no conformidad de proyecto. Las citas `fichero:línea` son del código del
 * Access y «OP» es NCProyectoOperaciones.cls. A diferencia de él, no copia en una vinculada los datos de su original.
 */

const RUTA = "/api/nc-proyecto/:id";
const RUTA_EDICION = "/api/nc-proyecto/:id/edicion";
export const SIN_BASE = "La edición no está disponible: esta instalación no tiene base de datos.";
export const SOLO_CALIDAD = "Solo Calidad y los administradores cambian no conformidades.";
export const PETICION_NO_VALIDA = "La petición no es válida.";
export const BORRADA = "Está borrada. Para cambiarla, primero hay que habilitarla.";
export const SIN_CAMBIOS = "No hay cambios que guardar.";

const CAMPOS = altaProyectoSchema.keyof().options;
/** Lo guardado en ellos vale, si no se cambia, aunque ya no se ofrezca o nunca haya estado en la lista. */
const DE_UNA_LISTA: CampoAlta[] = [
  "idTipo",
  "detectadoPor",
  "entidadResponsable",
  "responsableCalidad",
  "jefeProyecto",
];
const DEL_CONTROL: CampoAlta[] = [
  "requiereControlEficacia",
  "fechaPrevistaControlEficacia",
  "controlEficacia",
];

type NcEditable = Pick<EdicionNc, "codigo" | "vinculadaA" | "valores"> & {
  borrada: boolean;
  aperturaOriginal: string | null;
  cierrePrevisto: string | null;
  /** El control de eficacia ya tiene resultado. */
  conResultado: boolean;
};

/** «n» es la NC y «f», de donde salen los datos que una vinculada toma de su original, como en la ficha. */
async function leerEditable(db: Kysely<Database>, id: number): Promise<NcEditable | undefined> {
  const { rows } = await sql<NcEditable>`
    SELECT n.codigonoconformidad AS codigo, n.borrado <> 0 AS borrada,
      CASE WHEN o.idnoconformidad IS NOT NULL THEN json_build_object(
        'id', o.idnoconformidad, 'codigo', o.codigonoconformidad) END AS "vinculadaA",
      ${dia(sql`o.fechaapertura`)} AS "aperturaOriginal",
      -- El Access lo recalcula y lo guarda al abrir la ficha (Form_FormNCProyectoGeneral.cls:610).
      ${dia(sql`calculo.fprevcierre`)} AS "cierrePrevisto",
      (n.fechacontroleficacia IS NOT NULL OR coalesce(n.resultadocontroleficacia, '') <> ''
        OR coalesce(n.conformecontroleficacia, '') <> '') AS "conResultado",
      json_build_object(
        'idExpediente', n.idexpediente,
        'descripcion', ${texto(sql`n.descripcion`)},
        'causa', ${texto(sql`f.causayanalisraiz`)},
        'idTipo', f.idtipo,
        'fechaApertura', ${texto(dia(sql`n.fechaapertura`))},
        'detectadoPor', ${texto(sql`n.detectadopor`)},
        'entidadResponsable', ${texto(sql`f.entidadresponsable`)},
        'responsableCalidad', ${texto(sql`n.responsablecalidad`)},
        'jefeProyecto', ${texto(sql`n.responsabletelefonica`)},
        -- El Access no distingue mayúsculas al compararlo.
        'requiereControlEficacia', CASE lower(f.requierecontroleficacia)
          WHEN 'sí' THEN 'Sí' WHEN 'no' THEN 'No'
          ELSE ${texto(sql`f.requierecontroleficacia`)} END,
        'fechaPrevistaControlEficacia', ${texto(dia(sql`f.fechaprevistacontroleficacia`))},
        'controlEficacia', ${texto(sql`f.controleficacia`)},
        -- El motivo es siempre el suyo (Form_FormNCProyectoGeneral.cls:670-678).
        'motivoNoRequiereControlEficacia', ${texto(sql`n.motivonorequierecontroleficacia`)},
        'vehiculo', ${texto(sql`f.vehiculo`)},
        'concesion', ${texto(sql`n.codconcesionasociada`)}) AS valores
    FROM noconformidades_legacy.tbnoconformidades n
    LEFT JOIN noconformidades_legacy.tbnoconformidades o ON o.idnoconformidad = n.idncasociada
    JOIN noconformidades_legacy.tbnoconformidades f
      ON f.idnoconformidad = coalesce(o.idnoconformidad, n.idnoconformidad)
    JOIN ${calculoProyecto(hoyEnMadrid())} ON calculo.id = n.idnoconformidad
    WHERE n.idnoconformidad = ${id}`.execute(db);
  return rows[0];
}

/** Lo que se compara y se guarda de un campo: leído como en el alta o, si así no vale, tal cual. */
const leido = (valores: Record<string, unknown>, campo: CampoAlta) =>
  elegido(valores, campo) ?? valores[campo] ?? "";

const QUE = { idnc: "esta no conformidad", idac: "esta acción", idar: "esta tarea" };

/** El 409 de lo que ha cambiado otra persona, con lo que hay `ahora`; quién y cuándo, si se sabe. */
export const cambiada = <T extends object>(
  ahora: T,
  que: string,
  quien: string | null = null,
  cuando: string | null = null,
): Cambiada<T> => ({
  error: `No se ha grabado: ${quien ?? "otra persona"} ha cambiado ${que}.`,
  codigo: "cambiada",
  quien,
  cuando,
  ...ahora,
});

/**
 * El 409 de lo que ha cambiado otra persona: quién y cuándo, según lo último del histórico, y lo que hay `ahora`. `cual`
 * es el identificador en `de` o la condición que cumplen sus entradas, «l».
 */
export async function conflicto<T extends object>(
  db: Kysely<Database>,
  cual: number | RawBuilder<unknown>,
  ahora: T,
  de: EntradaHistorial["de"] = "idnc",
  que = QUE[de],
): Promise<Cambiada<T>> {
  const suyas = typeof cual === "number" ? sql`${sql.ref(`l.${de}`)} = ${cual}` : cual;
  const { rows } = await sql<{ quien: string | null; cuando: string | null }>`
    SELECT nullif(${nombreDe(sql`l.usuario`)}, '') AS quien,
      to_char(l.fecha, 'YYYY-MM-DD"T"HH24:MI:SS') AS cuando
    FROM noconformidades_legacy.tblog l WHERE ${suyas}
    ORDER BY l.fecha DESC NULLS LAST, l.idlog DESC LIMIT 1`.execute(db);
  const { quien, cuando } = rows[0] ?? { quien: null, cuando: null };
  return cambiada(ahora, que, quien, cuando);
}

/** Los que se escriben en varias líneas. */
const TEXTOS = [
  "descripcion",
  "causa",
  "motivoNoRequiereControlEficacia",
  "controlEficacia",
] as const;

/** La fila que se guarda, o todo lo que falta o no vale. `cambia` dice si un campo no es el que había. */
function preparar(
  { valores: actuales, vinculadaA, aperturaOriginal, cierrePrevisto, conResultado }: NcEditable,
  peticion: Record<string, unknown>,
  cambia: (campo: CampoAlta) => boolean,
  opciones: Awaited<ReturnType<typeof leerOpciones>>,
  expediente: Awaited<ReturnType<typeof leerExpedienteElegido>>,
): { fila: ColumnasNc } | { campos: RechazoAlta["campos"] } {
  const { campos, calidad, jefe } = comprobar(peticion, opciones, expediente);
  for (const campo of DE_UNA_LISTA) {
    if (!cambia(campo) && leido(peticion, campo) !== "") delete campos[campo];
  }
  // OP:222-229: siempre, aunque la fecha no se cambie.
  const apertura = elegido(peticion, "fechaApertura");
  if (apertura && cierrePrevisto && apertura > cierrePrevisto) {
    campos.fechaApertura =
      "La fecha de apertura no puede ser posterior a la fecha prevista de cierre";
  }
  if (vinculadaA) {
    // OP:234-260.
    if (apertura && cambia("fechaApertura") && aperturaOriginal && apertura < aperturaOriginal) {
      const original = aperturaOriginal.split("-").reverse().join("/");
      campos.fechaApertura = `No puede ser anterior a la de la original, ${original}`;
    }
    const suyos: CampoAlta[] = CAMPOS_VINCULADA;
    for (const campo of CAMPOS) if (!suyos.includes(campo)) delete campos[campo];
  } else if (conResultado && peticion.requiereControlEficacia === "Sí") {
    const vaciado = (campo: "fechaPrevistaControlEficacia" | "controlEficacia") =>
      actuales[campo] && leido(peticion, campo) === "";
    if (vaciado("fechaPrevistaControlEficacia")) {
      campos.fechaPrevistaControlEficacia = "Ponga la fecha prevista";
    }
    if (vaciado("controlEficacia")) campos.controlEficacia = "Escriba en qué consiste el control";
  }
  if (!expediente || Object.keys(campos).length > 0) return { campos };

  const cambiaExpediente = cambia("idExpediente");
  const valores = Object.fromEntries(CAMPOS.map((c) => [c, leido(peticion, c)])) as ValoresNc;
  // Lo que no se ha cambiado se queda como está, con los saltos y espacios que tuviera.
  for (const campo of TEXTOS) if (!cambia(campo)) valores[campo] = actuales[campo];
  if (calidad) valores.responsableCalidad = calidad.valor;
  if (jefe) valores.jefeProyecto = jefe.valor;
  if (vinculadaA) {
    // Form_FormNCProyectoGeneral.cls:59 y 980: solo lo cambia un expediente que tenga jefe de proyecto.
    valores.jefeProyecto =
      (cambiaExpediente && expediente.jefeProyecto?.valor) || actuales.jefeProyecto;
  }
  // OP:430-520.
  const fila: ColumnasNc = {
    ...columnasPropias(valores, expediente),
    // La mantiene Expedientes: el Access la escribe siempre.
    ...(cambiaExpediente && { juridicaexp: expediente.juridicas || null }),
  };
  if (vinculadaA) return { fila };
  Object.assign(fila, columnasDeLaOriginal(valores));
  if (valores.requiereControlEficacia === "No") {
    fila.fechacontroleficacia = null;
    fila.resultadocontroleficacia = null;
    fila.conformecontroleficacia = null;
  } else if (!cambia("requiereControlEficacia")) {
    // OP:503-513: el motivo solo se vacía al pasar a «Sí».
    delete fila.motivonorequierecontroleficacia;
  }
  return { fila };
}

export type Respuesta = { estado: number; cuerpo: object };
export const rechazo = (estado: number, error: string): Respuesta => ({
  estado,
  cuerpo: { error },
});

async function guardar(
  db: Kysely<Database>,
  id: number,
  base: Record<CampoAlta, unknown>,
  peticion: Record<string, unknown>,
  persona: number,
): Promise<Respuesta> {
  const [opciones, expediente] = await Promise.all([
    leerOpciones(db),
    leerExpedienteElegido(db, peticion),
  ]);
  return enTransaccion(db, [], async (trx) => {
    const antes = await leerNcBloqueada(trx, id);
    // Después de bloquearla: ya no la cambia nadie más.
    const nc = antes && (await leerEditable(trx, id));
    if (!antes || !nc) return rechazo(404, NO_EXISTE);
    if (nc.borrada) return rechazo(409, BORRADA);

    const comparados = nc.vinculadaA ? [...CAMPOS_VINCULADA, "jefeProyecto" as const] : CAMPOS;
    if (comparados.some((c) => leido(base, c) !== leido(nc.valores, c))) {
      return { estado: 409, cuerpo: await conflicto(trx, id, { valores: nc.valores }) };
    }
    const cambia = (campo: CampoAlta) => leido(peticion, campo) !== leido(base, campo);
    if (!(nc.vinculadaA ? CAMPOS_VINCULADA : CAMPOS).some(cambia)) return rechazo(409, SIN_CAMBIOS);

    const preparada = preparar(nc, peticion, cambia, opciones, expediente);
    if ("campos" in preparada) {
      return { estado: 400, cuerpo: { error: DATOS_NO_VALIDOS, campos: preparada.campos } };
    }
    await trx
      .withTables<{ [TABLA]: ColumnasNc }>()
      .updateTable(TABLA)
      .set(preparada.fila)
      .where("idnoconformidad", "=", id)
      .execute();
    await guardarEstado(trx, id, hoyEnMadrid());
    const despues = await leerNcBloqueada(trx, id);
    if (!despues) throw new Error("Falta la no conformidad recién cambiada");
    const entrada = { persona, de: "idnc", id } as const;
    const linea = textoHistorialNc(antes, despues);
    await anotarHistorial(trx, { ...entrada, titulo: "Edición de NC/Obs", linea });
    // OP:555-557 y 1540-1548. El Access lo anota con el texto de un alta (OP:1101).
    if (
      !nc.vinculadaA &&
      despues.requierecontroleficacia === "Sí" &&
      DEL_CONTROL.some((campo) => cambia(campo))
    ) {
      const titulo = "Registrar Control de Eficacia";
      await anotarHistorial(trx, { ...entrada, titulo, linea: textoHistorialNc(null, despues) });
    }
    const cuerpo: NcGuardada = {
      codigo: nc.codigo,
      estadoAntes: antes.estado as string | null,
      estado: despues.estado as string | null,
    };
    return { estado: 200, cuerpo };
  });
}

export function registrarEdicionProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      rutas.get(RUTA_EDICION, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      rutas.put(RUTA, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      return;
    }

    rutas.get(RUTA_EDICION, async ({ params }, reply): Promise<EdicionNc> => {
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const nc = await leerEditable(db, id.data);
      if (!nc) return reply.code(404).send({ error: NO_EXISTE });
      const { codigo, vinculadaA, valores } = nc;
      const expediente = (await leerExpedienteElegido(db, valores)) ?? null;
      return { codigo, vinculadaA, valores, expediente };
    });

    rutas.put(RUTA, async ({ identidad, params, body }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const peticion = edicionNcSchema.safeParse(body);
      if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
      const { base, valores } = peticion.data;
      const { estado, cuerpo } = await guardar(db, id.data, base, valores, firmante(identidad));
      return reply.code(estado).send(cuerpo);
    });
  });
}
