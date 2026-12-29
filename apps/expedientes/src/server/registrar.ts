import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, type RawBuilder, sql, type Transaction } from "kysely";
import { motivoAccesoSharePointNoValido } from "../shared/anexos.js";
import {
  type ContextoMotivoNoOK,
  ErrorEstadoLegacy,
  esNumerico,
  estadoCalculado,
  estadoTexto,
  fechaFinGarantia,
  finGarantiaDelFormulario,
  motivoNoOK,
  normalizarCabecera,
  tipoCalculado,
  tipoCalculadoTexto,
  tipoInformeCalculado,
  type Valor,
} from "../shared/expediente-dominio.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import {
  agedysDe,
  type CuerpoRegistrar,
  MENSAJES_REGISTRAR,
  type RespuestaRegistrar,
  registrarSchema,
} from "../shared/registrar.js";
import { cargarCombos } from "./catalogo-combos.js";
import type { Database } from "./db.js";
import type { PuertoDependenciasExternas } from "./dependencias-externas/puerto.js";
import { sincronizarRespDesdeCabecera } from "./entidades-ficha.js";
import { errorDeConsulta } from "./expedientes.js";
import { hoyEnMadrid } from "./fechas.js";
import { type PuertoAvisoCambioE2E, usuarioDeAviso } from "./notificar-e2e.js";
import { sinEspacios } from "./texto.js";
import { registrarUltimoCambio } from "./ultimo-cambio.js";

/*
 * Registrar un expediente existente desde la ficha (pestañas General y Fechas). Calca
 *  - Form_FormExpediente.cls:55-100 (ComandoRegistrar_Click): «Ningún cambio que guardar» si
 *    HaHabidoCambios (:209-388) no ve ninguno; el permiso (EsAdministrador y modo edición, :119-134)
 *    es esTramitador aquí y «Ver como» es solo lectura;
 *  - ExpedienteOperaciones.cls:28-625 (Registrar), en este orden y en una transacción: POSTAGEDO,
 *    MotivoNoOK (:861-1100, en expediente-dominio.ts), ámbito HPS, ordinal, ESTADO, FechaFinGarantia,
 *    Tipo y TipoInforme (:68-94), UPDATE de TbExpedientes con cada valor vacío como NULL (:101-410)
 *    y COMMIT (:569); la web no escribe en la caché `tbexpedientesconentidades` (Opción B, SANEAMIENTO);
 *  - tras confirmar: NotifyChange a E2E (:578, no fatal, puerto notificar-e2e.ts), PintarTareas (:600)
 *    y RegistrarUltimoCambio (:603).
 * PintarTareas (`FUNCIONES UTILES.bas:3391-3500`) solo vacía las colecciones de tareas de la sesión de
 * Access y repinta el contador y la lista de `Form0BDOpciones` y `FormTareas`: no escribe ninguna
 * tabla. Las listas de tareas de la web son consultas (`tareas.ts`), así que no necesitan nada.
 *
 * Lo que Registrar escribe y esta operación no, porque la cabecera no lo edita y quedaría igual:
 * IDExpedientePadre y EsAM, EsLote, EsBasado, EsExpediente (:112-157, con valor vacío van a NULL, pero
 * tras MotivoNoOK las banderas son «Sí»/«No» y el padre es el guardado). AplicaTareaS4H solo se
 * escribe si tiene valor (:398-400), como el legacy.
 *
 * ContratistaPrincipal es la única columna que Registrar escribe sin «vacío = NULL»: se guarda tal como
 * llega en el DTO, incluida la cadena vacía (:402-406, comentario del operador 2026-10-16). El DTO la
 * carga con `Nz(campo, "")` (`constructor.getExpediente`), así que un NULL pasa a '' al guardar y
 * «Sí»/«No» no cambian (decisión de SANEAMIENTO).
 *
 * Concurrencia: el legacy no tiene control optimista (gana la última escritura); aquí solo se bloquea
 * la fila durante la transacción, sin comparar versiones.
 */

/** Una operación rechazada: deshace la transacción y responde con este estado. */
class Rechazo extends Error {
  constructor(
    readonly estado: 400 | 404 | 409,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

type Trx = Transaction<Database>;
type Fila = Record<string, string | number | null>;
/** La cabecera con los nombres de columna: `CabeceraExpediente` solo trae los campos que usan las reglas. */
type Cabecera = Record<string, Valor>;

const FECHAS = [
  "fechainiciolicitacion",
  "fechapreoferta",
  "fechaoferta",
  "fechadesestimada",
  "fechaperdida",
  "fechainiciocontrato",
  "fechafincontrato",
  "fechaadjudicacion",
  "fechafirmacontrato",
  "fechacertificacion",
] as const;

/** Los campos que `HaHabidoCambios` compara (`Form_FormExpediente.cls:209-388`). */
const COMPARADOS = [
  "ambito",
  "aplicaestado",
  "agedysaplica",
  "agedysgenerico",
  "hpsaplica",
  "codexp",
  "codexplargo",
  "importelicitacion",
  "importecontratacion",
  "titulo",
  "objetocontrato",
  "idgradoclasificacion",
  "nemotecnico",
  "ordinal",
  "idorganocontratacion",
  "idejercito",
  "idoficinaprograma",
  "idresponsablecalidad",
  "idresponsableseguridad",
  "cods4h",
  "npedido",
  "codproyecto",
  "codigoactividad",
  "accesosharepoint",
  "observaciones",
  "garantiameses",
  "fechafingarantia",
  "postagedo",
  "aplicatareas4h",
  ...FECHAS,
] as const;

const t = (v: Valor | undefined): string => (v === null || v === undefined ? "" : String(v));
/** `a <> b` con `Option Compare Database`: sin distinguir mayúsculas. */
const distinto = (a: Valor | undefined, b: Valor | undefined): boolean =>
  t(a).toLowerCase() !== t(b).toLowerCase();
/** Un valor vacío se guarda como NULL (`If .X <> "" Then … Else … = Null`). */
const nulo = <T extends string | number>(v: T | null | undefined): T | null =>
  v === null || v === undefined || v === "" ? null : v;

/** La cabecera guardada, con las fechas como `YYYY-MM-DD` (`CabeceraExpediente` solo usa el día). */
function cabeceraDe(f: Fila): Cabecera {
  const c: Cabecera = { ...f };
  for (const k of [...FECHAS, "fechafingarantia"] as const) {
    c[k] = f[k] === null ? null : String(f[k]).slice(0, 10);
  }
  return c;
}

/** El `UPDATE` de una fecha conserva la hora guardada si el día no cambia. */
const asignarFecha = (columna: string, dia: string | null): RawBuilder<unknown> => {
  const col = sql.ref(columna);
  return sql`${col} = CASE WHEN to_char(${col}, 'YYYY-MM-DD') IS NOT DISTINCT FROM ${dia}::text
    THEN ${col} ELSE ${dia}::timestamp END`;
};

/**
 * Lo que el formulario entrega tras recortar cada cuadro de texto de Access (solo los espacios del
 * principio y del final): se hace antes de comparar y de validar, así que un texto de solo espacios es
 * vacío (y va a NULL). Los números, los ids y los combos no son texto escrito y no cambian.
 */
export const recortado = (cuerpo: CuerpoRegistrar): CuerpoRegistrar =>
  Object.fromEntries(
    Object.entries(cuerpo).map(([k, v]) => [k, typeof v === "string" ? sinEspacios(v) : v]),
  ) as CuerpoRegistrar;

/**
 * Un expediente con el mismo valor (`getExpedientePorCampo`, `getExpediente`): sin distinguir
 * mayúsculas, con parámetros (el legacy concatena el valor en el SQL) y el primero por id. Cuáles
 * cuentan (solo los que cambian, o todos en un alta) lo decide `motivoNoOK`.
 */
export async function buscarDuplicados(
  trx: Trx,
  c: Cabecera,
): Promise<ContextoMotivoNoOK["duplicados"]> {
  const valor = (k: string): string | null => nulo(t(c[k]));
  const repetido = (k: string) =>
    sql<number | null>`(SELECT min(o.idexpediente) FROM expedientes_legacy.tbexpedientes o
      WHERE lower(o.${sql.ref(k)}) = lower(${valor(k)}::text))`;
  return (
    await sql<Record<string, number | null>>`SELECT
      ${repetido("titulo")} AS titulo, ${repetido("codexp")} AS codexp,
      ${repetido("codexplargo")} AS codexplargo, ${repetido("npedido")} AS npedido,
      ${repetido("nemotecnico")} AS nemotecnico, ${repetido("codproyecto")} AS codproyecto`.execute(
      trx,
    )
  ).rows[0] as ContextoMotivoNoOK["duplicados"];
}

const identidadDe = (request: FastifyRequest) => {
  if (!request.identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return request.identidad;
};

export function registrarRegistrar(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
  avisoE2E: PuertoAvisoCambioE2E,
  dependencias: PuertoDependenciasExternas,
): void {
  /** `Registrar` de un expediente existente, dentro de la transacción de quien llama. */
  async function aplicar(
    trx: Trx,
    id: number,
    cuerpoOriginal: CuerpoRegistrar,
  ): Promise<RespuestaRegistrar> {
    const cuerpo = recortado(cuerpoOriginal);
    const bloqueada = await sql<{ f: Fila }>`SELECT to_jsonb(e) AS f
      FROM expedientes_legacy.tbexpedientes e WHERE idexpediente = ${id} FOR UPDATE`.execute(trx);
    const guardada = bloqueada.rows[0]?.f;
    if (!guardada) throw new Rechazo(404, MENSAJES_REGISTRAR.noEncontrado);
    const inicial = cabeceraDe(guardada);

    // Los combos limitan lo que se puede elegir (`LimitToList`): lo que no figura en ellos es un
    // cuerpo mal formado. El valor que el expediente ya tenía vale aunque el catálogo lo haya perdido.
    const combos = await cargarCombos(trx, {
      calidad: guardada.idresponsablecalidad as number | null,
      seguridad: guardada.idresponsableseguridad as number | null,
    });
    const elegibles: [keyof CuerpoRegistrar, { id: number }[]][] = [
      ["idgradoclasificacion", combos.grados],
      ["idorganocontratacion", combos.organos],
      ["idejercito", combos.ejercitos],
      ["idoficinaprograma", combos.oficinas],
      ["idresponsablecalidad", combos.calidad],
      ["idresponsableseguridad", combos.seguridad],
    ];
    const invalidos = elegibles.filter(([campo, lista]) => {
      const elegido = cuerpo[campo] as number | null;
      if (elegido === null || (campo === "idresponsableseguridad" && elegido === 0)) return false;
      return !lista.some((o) => o.id === elegido) && elegido !== guardada[campo];
    });
    if (invalidos[0]) {
      throw new Rechazo(400, `Parámetros no válidos: ${invalidos[0][0]}.`);
    }

    // ── El formulario: lo que `RellenarDTO` deja en el DTO ───────────────────────────────────────
    const agedys = agedysDe(cuerpo.agedys);
    const formulario: Cabecera = {
      ...inicial,
      ambito: cuerpo.ambito,
      aplicaestado: cuerpo.aplicaestado,
      agedysaplica: agedys.aplica,
      agedysgenerico: agedys.generico,
      hpsaplica: cuerpo.hpsaplica,
      codexp: cuerpo.codexp,
      codexplargo: cuerpo.codexplargo,
      importelicitacion: cuerpo.importelicitacion,
      importecontratacion: cuerpo.importecontratacion,
      titulo: cuerpo.titulo,
      objetocontrato: cuerpo.objetocontrato,
      idgradoclasificacion: cuerpo.idgradoclasificacion,
      nemotecnico: cuerpo.nemotecnico,
      ordinal: cuerpo.ordinal,
      idorganocontratacion: cuerpo.idorganocontratacion,
      idejercito: cuerpo.idejercito,
      idoficinaprograma: cuerpo.idoficinaprograma,
      idresponsablecalidad: cuerpo.idresponsablecalidad,
      idresponsableseguridad: cuerpo.idresponsableseguridad,
      cods4h: cuerpo.cods4h,
      npedido: cuerpo.npedido,
      codproyecto: cuerpo.codproyecto,
      codigoactividad: cuerpo.codigoactividad,
      accesosharepoint: cuerpo.accesosharepoint,
      observaciones: cuerpo.observaciones,
      postagedo: cuerpo.postagedo,
      aplicatareas4h: cuerpo.aplicatareas4h,
      garantiameses: cuerpo.garantiameses,
    };
    for (const k of FECHAS) formulario[k] = cuerpo[k];
    // La fecha de fin de garantía de la pestaña Fechas la recalculan los `BeforeUpdate` de los tres
    // campos de los que sale; si no se toca ninguno, queda la guardada.
    formulario.fechafingarantia = finGarantiaDelFormulario(inicial, formulario);

    // ── HaHabidoCambios (Form_FormExpediente.cls:209-388), antes de validar ──────────────────────
    if (!COMPARADOS.some((k) => distinto(inicial[k], formulario[k]))) {
      throw new Rechazo(409, MENSAJES_REGISTRAR.sinCambios);
    }

    // ── Registrar ───────────────────────────────────────────────────────────────────────────────
    const c = normalizarCabecera(formulario) as Cabecera;

    // EXP-088: el enlace de SharePoint debe ser http(s); lo ya guardado no cuenta (la web no cambia los datos).
    const enlace = motivoAccesoSharePointNoValido(
      t(c.accesosharepoint),
      t(inicial.accesosharepoint),
    );
    if (enlace !== null) throw new Rechazo(409, enlace);

    const padre =
      inicial.idexpedientepadre === null || inicial.idexpedientepadre === undefined
        ? null
        : ((
            await sql<{ esam: string | null; eslote: string | null; nemotecnico: string | null }>`
              SELECT esam, eslote, nemotecnico FROM expedientes_legacy.tbexpedientes
              WHERE idexpediente = ${inicial.idexpedientepadre}`.execute(trx)
          ).rows[0] ?? null);

    // `CadenaDPDs` (:968-990) solo se consulta si se quita AGEDYS a quien lo tenía.
    const quitaAgedys =
      t(c.agedysaplica).toLowerCase() !== "sí" && t(inicial.agedysaplica).toLowerCase() === "sí";
    const tieneDpds = quitaAgedys
      ? (
          await dependencias.de({
            id,
            codExp: t(inicial.codexp),
            codS4H: t(inicial.cods4h),
          })
        ).dpds.length > 0
      : false;

    // `TienePECAL` (Expediente.cls:1104-1141): hay PECAL y no es solo «N/A».
    const pecales = await sql<{ idpecal: number; pecal: string }>`
      SELECT p.idpecal, p.pecal FROM expedientes_legacy.tbexpedientespecal x
      JOIN expedientes_legacy.tbpecal p ON p.idpecal = x.idpecal
      WHERE x.idexpediente = ${id} ORDER BY x.idpecalexpediente`.execute(trx);
    const cadenaPecal = [...new Map(pecales.rows.map((p) => [p.idpecal, p.pecal])).values()].join(
      "|",
    );
    const tienePecal = cadenaPecal !== "" && cadenaPecal.toLowerCase() !== "n/a";

    const duplicados = await buscarDuplicados(trx, c);

    const motivo = motivoNoOK(c, { inicial, padre, tieneDpds, tienePecal, duplicados });
    if (motivo !== null) throw new Rechazo(409, motivo);

    // ESTADO usa la fecha de fin de garantía de la cabecera, no la que se calcula después (:79-80).
    let estado: string;
    try {
      estado = estadoTexto(estadoCalculado(c, hoyEnMadrid(ahora())));
    } catch (error) {
      if (error instanceof ErrorEstadoLegacy) throw new Rechazo(409, error.message);
      throw error;
    }
    const guardar: Record<string, Valor> = {
      ...c,
      estado,
      fechafingarantia: fechaFinGarantia(c),
      tipo: tipoCalculadoTexto(tipoCalculado(c, padre)),
      tipoinforme: tipoInformeCalculado(c),
    };

    // El aviso de `Ordinal_AfterUpdate` (Form_FormExpedienteGeneral.cls:779-830): no bloquea.
    const avisos: string[] = [];
    if (padre && esNumerico(cuerpo.ordinal) && distinto(inicial.ordinal, cuerpo.ordinal)) {
      const otro = (
        await sql<{ codexp: string | null; nemotecnico: string | null; titulo: string | null }>`
          SELECT codexp, nemotecnico, titulo FROM expedientes_legacy.tbexpedientes
          WHERE idexpedientepadre = ${inicial.idexpedientepadre} AND ordinal = ${t(c.ordinal)}
            AND idexpediente <> ${id}
          ORDER BY idexpediente LIMIT 1`.execute(trx)
      ).rows[0];
      if (otro) {
        avisos.push(
          MENSAJES_REGISTRAR.ordinalRepetido(otro.codexp || otro.nemotecnico || t(otro.titulo)),
        );
      }
    }

    const dia = (k: string) => nulo(t(guardar[k]));
    const asignaciones = [
      sql`nemotecnico = ${dia("nemotecnico")}`,
      sql`titulo = ${dia("titulo")}`,
      sql`objetocontrato = ${dia("objetocontrato")}`,
      sql`importelicitacion = ${nulo(cuerpo.importelicitacion)}`,
      sql`importecontratacion = ${nulo(cuerpo.importecontratacion)}`,
      sql`codproyecto = ${dia("codproyecto")}`,
      sql`codexp = ${dia("codexp")}`,
      sql`codexplargo = ${dia("codexplargo")}`,
      sql`cods4h = ${dia("cods4h")}`,
      sql`ordinal = ${dia("ordinal")}`,
      sql`idgradoclasificacion = ${nulo(cuerpo.idgradoclasificacion)}`,
      sql`idorganocontratacion = ${nulo(cuerpo.idorganocontratacion)}`,
      sql`idoficinaprograma = ${nulo(cuerpo.idoficinaprograma)}`,
      sql`idejercito = ${nulo(cuerpo.idejercito)}`,
      sql`accesosharepoint = ${dia("accesosharepoint")}`,
      sql`observaciones = ${dia("observaciones")}`,
      sql`ambito = ${dia("ambito")}`,
      sql`npedido = ${dia("npedido")}`,
      sql`idresponsablecalidad = ${nulo(cuerpo.idresponsablecalidad)}`,
      sql`idresponsableseguridad = ${c.idresponsableseguridad == null ? null : Number(c.idresponsableseguridad)}`,
      sql`tipo = ${dia("tipo")}`,
      sql`agedysaplica = ${dia("agedysaplica")}`,
      sql`agedysgenerico = ${dia("agedysgenerico")}`,
      sql`hpsaplica = ${dia("hpsaplica")}`,
      sql`tipoinforme = ${dia("tipoinforme")}`,
      sql`postagedo = ${dia("postagedo")}`,
      sql`aplicaestado = ${dia("aplicaestado")}`,
      ...[
        "fechainiciolicitacion",
        "fechapreoferta",
        "fechaoferta",
        "fechadesestimada",
        "fechaperdida",
        "fechainiciocontrato",
        "fechafincontrato",
      ].map((k) => asignarFecha(k, dia(k))),
      sql`garantiameses = ${dia("garantiameses")}`,
      ...["fechaadjudicacion", "fechafirmacontrato", "fechacertificacion", "fechafingarantia"].map(
        (k) => asignarFecha(k, dia(k)),
      ),
      sql`estado = ${dia("estado")}`,
      sql`codigoactividad = ${dia("codigoactividad")}`,
      sql`contratistaprincipal = coalesce(contratistaprincipal, '')`,
      // Solo se escribe si tiene valor (:398-400).
      ...(dia("aplicatareas4h") === null ? [] : [sql`aplicatareas4h = ${dia("aplicatareas4h")}`]),
    ];
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ${sql.join(asignaciones)}
      WHERE idexpediente = ${id}`.execute(trx);

    const nuevoCalidad = nulo(cuerpo.idresponsablecalidad);
    const nuevoSeguridad =
      c.idresponsableseguridad == null ? null : Number(c.idresponsableseguridad);
    if (Number(inicial.idresponsablecalidad ?? 0) !== Number(nuevoCalidad ?? 0)) {
      await sincronizarRespDesdeCabecera(trx, id, "calidad", nuevoCalidad);
    }
    if (Number(inicial.idresponsableseguridad ?? 0) !== Number(nuevoSeguridad ?? 0)) {
      await sincronizarRespDesdeCabecera(trx, id, "seguridad", nuevoSeguridad);
    }

    return { estado: nulo(estado), avisos };
  }

  app.put<{ Params: { id: string } }>("/api/expedientes/:id", async (request, reply) => {
    // Con una suplantación `identidad` es el sujeto: manda su perfil.
    const identidad = identidadDe(request);
    if (!esTramitador(identidad.perfil)) {
      return reply.code(403).send({ error: MENSAJES_REGISTRAR.soloPerfil });
    }
    const parsed = idExpedienteSchema.safeParse(request.params.id);
    if (!parsed.success) return reply.code(400).send({ error: MENSAJES_REGISTRAR.idNoValido });
    const cuerpo = registrarSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
    const id = parsed.data;

    try {
      const respuesta = await db.transaction().execute((trx) => aplicar(trx, id, cuerpo.data));

      // Tras confirmar, como el legacy: el aviso a E2E no es fatal (:577-583) y el último cambio no
      // deshace lo guardado. `PintarTareas` no escribe nada (véase arriba).
      try {
        await avisoE2E.avisar({
          expediente: id,
          usuario: usuarioDeAviso(identidadDe(request)),
          log: request.log,
        });
      } catch (error) {
        request.log.error({ err: error, expediente: id }, "No se pudo avisar del cambio a E2E");
      }
      try {
        await registrarUltimoCambio(db, id, identidad, ahora(), request.log);
      } catch (error) {
        request.log.error({ err: error, expediente: id }, "No se pudo registrar el último cambio");
      }
      return reply.send(respuesta);
    } catch (error) {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      throw error;
    }
  });
}
