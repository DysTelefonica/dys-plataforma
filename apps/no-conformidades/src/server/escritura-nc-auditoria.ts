import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql, type Transaction } from "kysely";
import { z } from "zod";
import { TIPOS_NC, TITULOS_TIPO, type TipoNcAuditoria } from "../shared/auditorias.js";
import {
  altaNcAuditoriaSchema,
  type CampoNcAuditoria,
  type EdicionNcAuditoria,
  edicionNcAuditoriaSchema,
  MENSAJES_NC_AUDITORIA,
  type NcAuditoriaCreada,
  type NumeroRepetido,
  type OpcionesAltaNcAuditoria,
  type RechazoNcAuditoria,
  type ValoresNcAuditoria,
} from "../shared/escritura-nc-auditoria.js";
import { idSchema } from "../shared/nc-proyecto.js";
import { rutasAcciones } from "./acciones-proyecto.js";
import { SIN_BASE as SIN_BASE_ALTA } from "./alta-proyecto.js";
import { rutasBorradoAcciones } from "./borrado-acciones-proyecto.js";
import { cambiarNc, guardada, NC_AUDITORIA } from "./clase-nc.js";
import { rutaControlEficacia } from "./control-eficacia.js";
import {
  type ColumnasNc,
  columnasDelPlan,
  columnasDelPlanEditado,
  DATOS_NO_VALIDOS,
  leerDeCalidad,
  planVaciado,
} from "./datos-proyecto.js";
import type { Database } from "./db.js";
import { rutasDocumentos } from "./documentos-proyecto.js";
import {
  APERTURA_TARDIA,
  BORRADA,
  CON_RESULTADO,
  conflicto,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_BASE,
  SIN_CAMBIOS,
  SOLO_CALIDAD,
  siNo,
} from "./edicion-proyecto.js";
import { enTransaccion, guardarEstado } from "./escritura.js";
import { calculoAuditoria } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { AUDITORIA } from "./ficha-auditoria.js";
import { ID_NO_VALIDO, NO_EXISTE, NOMBRE, texto } from "./ficha-comun.js";
import { type CambiarCarpeta, cambiandoCarpeta } from "./fichero-auditoria.js";
import type { Carpeta } from "./fichero-proyecto.js";
import {
  anotarHistorial,
  type FilaNcAuditoria,
  leerNcAuditoriaBloqueada,
  textoHistorialNcAuditoria,
} from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { dia } from "./nc-proyecto.js";
import { rutasNotaBorrado } from "./notas-borrado-proyecto.js";
import { rutasTareas } from "./tareas-proyecto.js";

/*
 * Lo que se escribe en una no conformidad de auditoría: su alta y la edición de sus datos generales. La nota, el borrado,
 * el control de eficacia, las acciones, las tareas y los documentos son los de proyecto. Las citas `fichero:línea` son del
 * código del Access; «OP» es NCaUDITORIAOperaciones.cls y «AG», Form_FormNCAuditoriaGeneral.cls.
 */

const RAIZ = "/api/nc-auditoria";
const RUTA_ALTA = "/api/auditorias/:id/nc";
const RUTA_OPCIONES = `${RAIZ}/alta/opciones`;
const RUTA_EDICION = `${RAIZ}/:id/edicion`;
const TABLA = "noconformidades_legacy.tbnoconformidadesauditoria";
const MUY_LARGO = "No puede pasar de 255 caracteres";
/** `mostrado`, el que se había ofrecido antes, si ya no es el siguiente. */
const repetida = (cual: string, numero: string, mostrado?: string): NumeroRepetido => ({
  error: `Ya existe la ${cual} en esta auditoría${mostrado ? ` y el siguiente número libre ya no es el ${mostrado}` : ""}. No se ha guardado nada.`,
  codigo: "numero-repetido",
  numero,
});

/** Otra tiene ya el mismo número en esa auditoría y ese tipo: se empieza de nuevo. */
const NUMERACION = ["tbnoconformidadesauditoria_numeracion"];
const CAMPOS = altaNcAuditoriaSchema.keyof().options;
const DEL_CONTROL: CampoNcAuditoria[] = [
  "requiereControlEficacia",
  "fechaPrevistaControlEficacia",
  "controlEficacia",
];

/** El mismo punto de la norma, aunque cambien las mayúsculas o lleve espacios de más. */
const sinEspacios = (punto: RawBuilder<unknown>) =>
  sql`regexp_replace(trim(${punto}), '\\s+', ' ', 'g')`;
const mismoPunto = (punto: RawBuilder<unknown>) => sql`lower(${sinEspacios(punto)})`;

/** Las listas del formulario (AG:223-240). */
async function leerOpciones(db: Kysely<Database>): Promise<OpcionesAltaNcAuditoria> {
  const [puntos, responsables] = await Promise.all([
    // constructor.bas:6343-6380 y FuncionesGenerales.bas:2861-2882: sin repetir y sin vacíos.
    sql<{
      v: string;
    }>`SELECT min(${sinEspacios(sql`puntonorma`)}) AS v FROM noconformidades_legacy.tbauxpuntonorma
      WHERE trim(puntonorma) <> '' GROUP BY ${mismoPunto(sql`puntonorma`)} ORDER BY v`.execute(db),
    // Los de Calidad, por su nombre (FuncionesGenerales.bas:2830-2850).
    leerDeCalidad(db),
  ]);
  return {
    // El Access enseña el código en la lista; el nombre, en los títulos (NCAuditoria.cls:88-93).
    tipos: TIPOS_NC.map((valor) => ({ valor, nombre: TITULOS_TIPO[valor] })),
    puntosNorma: puntos.rows.map((p) => p.v),
    responsables: responsables.rows,
  };
}

/** Lo que se compara y se guarda: cada campo leído como en el alta o, si así no vale, tal cual. */
function leer(peticion: Record<string, unknown>): ValoresNcAuditoria {
  const leidos = CAMPOS.map((c) => {
    const { data } = altaNcAuditoriaSchema.shape[c].safeParse(peticion[c]);
    return [c, data ?? peticion[c] ?? ""];
  });
  const valores = Object.fromEntries(leidos) as ValoresNcAuditoria;
  // Solo cuenta con «No»: la ficha tampoco enseña el que haya quedado de antes.
  if (valores.requiereAccion !== "No") valores.motivoNoAccion = "";
  return valores;
}

/** Todo lo que falta o no vale (OP:29-83 y modFichaNCGeneral.bas:26-30). */
function comprobar(peticion: Record<string, unknown>): RechazoNcAuditoria["campos"] {
  const campos: RechazoNcAuditoria["campos"] = {};
  for (const { path, code, message } of altaNcAuditoriaSchema.safeParse(peticion).error?.issues ??
    []) {
    const campo = path[0] as CampoNcAuditoria;
    const suyo = code === "too_big" ? MUY_LARGO : MENSAJES_NC_AUDITORIA[campo];
    campos[campo] ??= code === "custom" ? message : suyo;
  }
  return campos;
}

const noValida = (campos: RechazoNcAuditoria["campos"]): Respuesta => {
  const cuerpo: RechazoNcAuditoria = { error: DATOS_NO_VALIDOS, campos };
  return { estado: 400, cuerpo };
};

/** OP:145-238. Las fechas de cierre, el estado y `cerrada` los pone `guardarEstado`. */
const columnasDe = (v: ValoresNcAuditoria, plan: ColumnasNc): ColumnasNc => ({
  tipo: v.tipo,
  requiereaccioncorrectiva: v.requiereAccion,
  // Al pasar a «Sí», el Access no toca el que había (OP:193-195).
  ...(v.requiereAccion === "No" && { motivonoaccioncorrectiva: v.motivoNoAccion }),
  descripcion: v.descripcion,
  causaraiz: v.causa,
  puntonorma: v.puntoNorma,
  responsableimplantacion: v.responsable,
  fechaapertura: v.fechaApertura,
  ...plan,
});

/**
 * El siguiente al mayor de esa auditoría y ese tipo, también entre las borradas (Auditoria.cls:28-58). Con la auditoría
 * ya bloqueada: quien da de alta y quien cambia de tipo pasan de uno en uno. En el Access, después del alta no cambia
 * (OP:125-130); aquí, solo si al cambiar de tipo el suyo ya lo tiene otra y se confirma.
 */
async function siguienteNumero(
  trx: Transaction<Database>,
  auditoria: number,
  tipo: string,
): Promise<string> {
  const { rows } = await sql<{ numero: string }>`
    SELECT (coalesce(max(n.numero::int), 0) + 1)::text AS numero
    FROM noconformidades_legacy.tbnoconformidadesauditoria n
    WHERE n.idauditoria = ${auditoria} AND lower(n.tipo) = lower(${tipo}::text)
      AND n.numero ~ '^[0-9]{1,9}$'`.execute(trx);
  if (!rows[0]) throw new Error("No se ha podido calcular el número");
  return rows[0].numero;
}

/** Otra de ese tipo, aunque esté borrada, tiene ya el número de `nc` en su auditoría. El Access deja las dos. */
async function numeroRepetido(
  trx: Transaction<Database>,
  nc: FilaNcAuditoria,
  tipo: string,
): Promise<boolean> {
  const { rows } = await sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidadesauditoria
    WHERE idauditoria = ${nc.idauditoria} AND lower(tipo) = lower(${tipo}::text)
      AND numero = ${nc.numero} AND id <> ${nc.id}`.execute(trx);
  return rows.length > 0;
}

/**
 * Añade el punto de la norma si no está (FuncionesGenerales.bas:2957-2981). La clave de la
 * tabla distingue hasta las mayúsculas: el bloqueo hace que dos personas a la vez no lo repitan. Va lo último: nadie que lo tenga
 * espera a otro.
 */
async function registrarPuntoNorma(trx: Transaction<Database>, punto: string): Promise<void> {
  await sql`SELECT pg_advisory_xact_lock(
    hashtextextended('tbauxpuntonorma:' || ${mismoPunto(sql`${punto}::text`)}, 0))`.execute(trx);
  await sql`INSERT INTO noconformidades_legacy.tbauxpuntonorma (puntonorma)
    SELECT ${punto}::text WHERE NOT EXISTS (
      SELECT 1 FROM noconformidades_legacy.tbauxpuntonorma p
      WHERE ${mismoPunto(sql`p.puntonorma`)} = ${mismoPunto(sql`${punto}::text`)})
    ON CONFLICT DO NOTHING`.execute(trx);
}

const crear = (
  db: Kysely<Database>,
  auditoria: number,
  peticion: Record<string, unknown>,
  persona: number,
): Promise<Respuesta> =>
  enTransaccion(db, NUMERACION, async (trx) => {
    const { rows } = await sql`SELECT 1 FROM noconformidades_legacy.tbauditorias
      WHERE idauditoria = ${auditoria} FOR UPDATE`.execute(trx);
    if (rows.length === 0) return rechazo(404, NO_EXISTE);
    const campos = comprobar(peticion);
    if (Object.keys(campos).length > 0) return noValida(campos);

    const valores = leer(peticion);
    const { tipo, puntoNorma } = valores;
    const numero = await siguienteNumero(trx, auditoria, tipo);
    const nueva = await trx
      .withTables<{ [TABLA]: ColumnasNc }>()
      .insertInto(TABLA)
      .values({
        idauditoria: auditoria,
        numero,
        borrado: 0,
        ...columnasDe(valores, columnasDelPlan(valores)),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const id = Number(nueva.id);
    await guardarEstado(trx, id, hoyEnMadrid(), AUDITORIA, calculoAuditoria);
    const nc = await leerNcAuditoriaBloqueada(trx, id);
    if (!nc) throw new Error("Falta la no conformidad recién creada");
    const linea = textoHistorialNcAuditoria(null, nc);
    const entrada = { persona, de: "idnc", id, linea, log: AUDITORIA.log } as const;
    await anotarHistorial(trx, { ...entrada, titulo: "Alta de NC" });
    // Con «Sí», el Access guarda aparte el control, aunque esté vacío, y repite el texto del alta (OP:254-256 y 566).
    if (valores.requiereControlEficacia === "Sí") {
      await anotarHistorial(trx, { ...entrada, titulo: "Registrar Control de Eficacia" });
    }
    await registrarPuntoNorma(trx, puntoNorma);
    const cuerpo: NcAuditoriaCreada = { id, numero, tipo };
    return { estado: 201, cuerpo };
  });

type NcEditable = EdicionNcAuditoria & {
  borrada: boolean;
  cierrePrevisto: string | null;
  /** El control de eficacia ya tiene resultado. */
  conResultado: boolean;
};

async function leerEditable(db: Kysely<Database>, id: number): Promise<NcEditable | undefined> {
  const { rows } = await sql<NcEditable>`
    SELECT ${NOMBRE} AS auditoria, ${texto(sql`n.numero`)} AS numero, n.borrado <> 0 AS borrada,
      -- El Access lo recalcula y lo guarda al abrir la ficha (AG:374).
      ${dia(sql`calculo.fprevcierre`)} AS "cierrePrevisto", ${CON_RESULTADO} AS "conResultado",
      json_build_object(
        'tipo', ${texto(sql`n.tipo`)},
        'requiereAccion', ${siNo(sql`n.requiereaccioncorrectiva`)},
        'motivoNoAccion', CASE WHEN lower(n.requiereaccioncorrectiva) = 'no'
          THEN ${texto(sql`n.motivonoaccioncorrectiva`)} ELSE '' END,
        'descripcion', ${texto(sql`n.descripcion`)},
        'causa', ${texto(sql`n.causaraiz`)},
        'puntoNorma', ${texto(sql`n.puntonorma`)},
        'responsable', ${texto(sql`n.responsableimplantacion`)},
        'requiereControlEficacia', ${siNo(sql`n.requierecontroleficacia`)},
        'motivoNoRequiereControlEficacia', ${texto(sql`n.motivonorequierecontroleficacia`)},
        'fechaPrevistaControlEficacia', ${texto(dia(sql`n.fechaprevistacontroleficacia`))},
        'controlEficacia', ${texto(sql`n.controleficacia`)},
        'fechaApertura', ${texto(dia(sql`n.fechaapertura`))}) AS valores
    FROM noconformidades_legacy.tbnoconformidadesauditoria n
    JOIN ${calculoAuditoria(hoyEnMadrid())} ON calculo.id = n.id
    LEFT JOIN noconformidades_legacy.tbauditorias au ON au.idauditoria = n.idauditoria
    WHERE n.id = ${id}`.execute(db);
  return rows[0];
}

const editar = (
  db: Kysely<Database>,
  id: number,
  peticionBase: Record<string, unknown>,
  peticion: Record<string, unknown>,
  /** El número que se ha confirmado. */
  confirmado: string | undefined,
  persona: number,
  cambiarCarpeta: CambiarCarpeta,
): Promise<Respuesta> =>
  enTransaccion(db, NUMERACION, async (trx) => {
    const [base, valores] = [leer(peticionBase), leer(peticion)];
    const cambia = (campo: CampoNcAuditoria) => valores[campo] !== base[campo];
    // La auditoría, siempre antes que la NC: si no, podría esperar a quien le espera a ella.
    if (cambia("tipo")) await NC_AUDITORIA.documentos.bloquear(trx, id);
    const antes = await leerNcAuditoriaBloqueada(trx, id);
    // Después de bloquearla: ya no la cambia nadie más.
    const nc = antes && (await leerEditable(trx, id));
    if (!antes || !nc) return rechazo(404, NO_EXISTE);
    if (nc.borrada) return rechazo(409, BORRADA);

    const { log } = AUDITORIA;
    const actuales = leer(nc.valores);
    if (CAMPOS.some((c) => base[c] !== actuales[c])) {
      const ahora = { valores: nc.valores };
      return { estado: 409, cuerpo: await conflicto(trx, id, ahora, "idnc", undefined, log) };
    }
    if (!CAMPOS.some(cambia)) return rechazo(409, SIN_CAMBIOS);

    const campos = comprobar(peticion);
    // Uno antiguo que ya no se ofrece vale si no se cambia.
    if (!cambia("tipo") && valores.tipo !== "") delete campos.tipo;
    // OP:81-86: siempre, aunque la fecha no se cambie. Sin acciones, la prevista es la apertura que tenía.
    if (!campos.fechaApertura && nc.cierrePrevisto && valores.fechaApertura > nc.cierrePrevisto) {
      campos.fechaApertura = APERTURA_TARDIA;
    }
    if (nc.conResultado && valores.requiereControlEficacia === "Sí") {
      Object.assign(campos, planVaciado(actuales, valores));
    }
    if (Object.keys(campos).length > 0) return noValida(campos);

    // Si ya no choca, conserva el suyo aunque se hubiera confirmado otro.
    let nuevo: string | undefined;
    if (cambia("tipo") && (await numeroRepetido(trx, antes, valores.tipo))) {
      nuevo = await siguienteNumero(trx, Number(antes.idauditoria), valores.tipo);
      if (nuevo !== confirmado) {
        const titulo = TITULOS_TIPO[valores.tipo as TipoNcAuditoria].toLowerCase();
        return { estado: 409, cuerpo: repetida(`${titulo} ${nc.numero}`, nuevo, confirmado) };
      }
    }

    // Lo que no se ha cambiado se queda como está, con los saltos y espacios que tuviera.
    const guardados = { ...valores };
    for (const c of CAMPOS) if (!cambia(c)) guardados[c] = nc.valores[c];
    const plan = columnasDelPlanEditado(guardados, cambia("requiereControlEficacia"));
    const fila = { ...columnasDe(guardados, plan), ...(nuevo !== undefined && { numero: nuevo }) };
    const guardar = () => cambiarNc(trx, NC_AUDITORIA, id, fila);
    const despues = await (nuevo === undefined ? guardar() : cambiarCarpeta(trx, id, guardar));
    const entrada = { persona, de: "idnc", id, log } as const;
    const linea = NC_AUDITORIA.textoHistorial(antes, despues);
    await anotarHistorial(trx, { ...entrada, titulo: "Edición de NC de Auditoría", linea });
    // OP:254-256 y 895-903. El Access lo anota con el texto de un alta (OP:566).
    if (valores.requiereControlEficacia === "Sí" && DEL_CONTROL.some(cambia)) {
      const titulo = "Registrar Control de Eficacia";
      const linea = NC_AUDITORIA.textoHistorial(null, despues);
      await anotarHistorial(trx, { ...entrada, titulo, linea });
    }
    await registrarPuntoNorma(trx, valores.puntoNorma);
    return guardada(NC_AUDITORIA, antes, despues);
  });

export function registrarEscrituraNcAuditoria(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  carpeta?: Carpeta,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    rutasNotaBorrado(rutas, db, RAIZ, NC_AUDITORIA);
    rutaControlEficacia(rutas, db, RAIZ, NC_AUDITORIA);
    rutasAcciones(rutas, db, RAIZ, NC_AUDITORIA);
    rutasBorradoAcciones(rutas, db, RAIZ, NC_AUDITORIA, carpeta);
    // Cada una en su contexto: las dos admiten formularios, y la carpeta que falta solo cierra los documentos.
    rutas.register(async (deTareas) => rutasTareas(deTareas, db, RAIZ, NC_AUDITORIA, carpeta));
    rutas.register(async (deDocumentos) =>
      rutasDocumentos(deDocumentos, db, RAIZ, NC_AUDITORIA, carpeta),
    );

    rutas.get(RUTA_OPCIONES, async (_request, reply) =>
      db ? leerOpciones(db) : reply.code(503).send({ error: SIN_BASE_ALTA }),
    );

    rutas.post(RUTA_ALTA, async ({ identidad, params, body }, reply) => {
      if (!db) return reply.code(503).send({ error: SIN_BASE_ALTA });
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      // Lo que no es un objeto es un alta vacía.
      const peticion = z.looseObject({}).catch({}).parse(body);
      const { estado, cuerpo } = await crear(db, id.data, peticion, firmante(identidad));
      return reply.code(estado).send(cuerpo);
    });

    rutas.get(RUTA_EDICION, async ({ params }, reply): Promise<EdicionNcAuditoria> => {
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const nc = await leerEditable(db, id.data);
      if (!nc) return reply.code(404).send({ error: NO_EXISTE });
      const { auditoria, numero, valores } = nc;
      return { auditoria, numero, valores };
    });

    rutas.put(`${RAIZ}/:id`, async ({ identidad, params, body, log }, reply) => {
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const peticion = edicionNcAuditoriaSchema.safeParse(body);
      if (!peticion.success) return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
      const { base, valores, numero } = peticion.data;
      const persona = firmante(identidad);
      const { estado, cuerpo } = await cambiandoCarpeta(carpeta, db, log, (cambiarCarpeta) =>
        editar(db, id.data, base, valores, numero, persona, cambiarCarpeta),
      );
      return reply.code(estado).send(cuerpo);
    });
  });
}
