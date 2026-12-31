import type { FastifyInstance, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import {
  altaSchema,
  BANDERAS_ALTA,
  CUERPO_VACIO,
  type CuerpoAlta,
  consultaPropuestaSchema,
  MENSAJES_ALTA,
  type PropuestaAlta,
  type RespuestaAlta,
  type TipoAlta,
} from "../shared/alta.js";
import { motivoAccesoSharePointNoValido } from "../shared/anexos.js";
import {
  ErrorEstadoLegacy,
  esNumerico,
  estadoCalculado,
  estadoTexto,
  fechaFinGarantia,
  finGarantiaDelFormulario,
  MOTIVO_SIN_RESPONSABLE_CALIDAD,
  motivoNoOK,
  nemotecnicoCalculado,
  normalizarCabecera,
  ordinalPropuestoDerivado,
  tipoCalculado,
  tipoCalculadoTexto,
  tipoInformeCalculado,
  tituloPropuestoDerivado,
  type Valor,
} from "../shared/expediente-dominio.js";
import { esTramitador } from "../shared/perfil.js";
import {
  agedysDe,
  type CuerpoRegistrar,
  MENSAJES_REGISTRAR,
  opcionAgedys,
} from "../shared/registrar.js";
import { type Combos, cargarCombos } from "./catalogo-combos.js";
import type { Database } from "./db.js";
import { altaRespPrincipal, sincronizarCabeceraPecal } from "./entidades-ficha.js";
import { errorDeConsulta, errorDeCuerpo } from "./expedientes.js";
import { hoyEnMadrid } from "./fechas.js";
import { type PuertoAvisoCambioE2E, usuarioDeAviso } from "./notificar-e2e.js";
import { buscarDuplicados, recortado } from "./registrar.js";
import { sincronizar as recalcularContratistaPrincipal } from "./suministradores.js";
import { registrarUltimoCambio } from "./ultimo-cambio.js";

/*
 * Alta de un expediente (EXP-CAP-001, EXP-065 a 068, EXP-177). Paridad de RESULTADO con el legacy:
 * las filas que quedan son las que deja el Access, aunque la web llegue a ellas de otra manera.
 *  - Propuesta (GET): la cabecera con que se abre `FormExpediente` desde `FormExpedienteAltaTipo`.
 *    Sin padre, vacía con las banderas del tipo (`SetDatosDeExpedienteTipo`, FUNCIONES UTILES.bas
 *    :2068-2114). Derivada, la del padre (`EstablecerDTODeExpediente(p_ParaCopia:=Sí)`, :2120-2192)
 *    con lo que `Form_FormExpedienteAltaTipo.cls:110-185` vacía o propone: ordinal, nemotécnico
 *    (`AsignarNemotecnicoPropuestoDerivado`) y título (`AsignarTituloPropuestoDerivado`).
 *  - Alta (POST): `ExpedienteOperaciones.Registrar` con `p_ExpedienteAlInicio Is Nothing` (:28-625):
 *    normalización, `MotivoNoOK` (en un alta, la unicidad se mira siempre), `INSERT` de TbExpedientes
 *    (vacío = NULL; `ContratistaPrincipal` tal cual; `AplicaTareaS4H` solo con valor) y, en un derivado,
 *    las colecciones del padre que llegan en el DTO: comerciales, CPV, lugares, PECAL, RAC,
 *    responsables (`NormalizarFlagSiNo`), el responsable de calidad y el de seguridad principales
 *    (`AltaRespPrincipalDelDTO`; nunca llegan en el cuerpo) y el árbol de suministradores
 *    (`PersistirArbolDesdeMemoria`, con los roles de `AsignarRolPorTipo` y `RecalcularFlagContratistaPrincipal`). Anexos y
 *    anualidades no se copian (:2146-2149); hitos y modificados tampoco: `ColHitos` no se asigna en la
 *    copia y `Registrar` no recorre `ColModificados`. Siempre, `ActualizarCadenaPECAL` (:1581-1650).
 *    `ActualizarNCs` no escribe nada en un alta (FUNCIONES UTILES.bas:5350).
 *  - Tras confirmar: aviso a E2E (puerto, no fatal) y `RegistrarUltimoCambio` (la creación).
 * La web no escribe la caché `tbexpedientesconentidades` (Opción B, SANEAMIENTO 2026-12-16).
 *
 * Lo que la web hace de otra manera sin cambiar el resultado: el legacy deja rellenar las pestañas
 * de entidades e hitos antes del primer «Registrar»; la web da de alta la cabecera (con las
 * colecciones heredadas) y las demás pestañas se editan después en la ficha, con las mismas filas.
 */

/** La clave del bloqueo de aviso que serializa las altas. */
export const CLAVE_BLOQUEO_ALTA = "expedientes_legacy.tbexpedientes.alta";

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

const t = (v: Valor | undefined): string => (v === null || v === undefined ? "" : String(v));
const nulo = <T extends string | number>(v: T | null | undefined): T | null =>
  v === null || v === undefined || v === "" ? null : v;
const esSi = (v: Valor | undefined): boolean => t(v).toLowerCase() === "sí";
/** El valor de un combo Sí/No tal como lo muestra el formulario: lo que no es Sí ni No, vacío. */
const siNoCombo = (v: Valor | undefined): "" | "Sí" | "No" => {
  const x = t(v).toLowerCase();
  return x === "sí" ? "Sí" : x === "no" ? "No" : "";
};
const numero = (v: Valor | undefined): number | null =>
  v === null || v === undefined ? null : Number(v);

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

async function leerPadre(trx: Kysely<Database> | Trx, id: number, bloquear: boolean) {
  const { rows } = bloquear
    ? await sql<{ f: Fila }>`SELECT to_jsonb(e) AS f FROM expedientes_legacy.tbexpedientes e
        WHERE idexpediente = ${id} FOR SHARE`.execute(trx)
    : await sql<{ f: Fila }>`SELECT to_jsonb(e) AS f FROM expedientes_legacy.tbexpedientes e
        WHERE idexpediente = ${id}`.execute(trx);
  const padre = rows[0]?.f;
  if (!padre) throw new Rechazo(404, MENSAJES_ALTA.padreNoEncontrado);
  return padre;
}

/**
 * Qué padre admite cada tipo (EXP-CAP-006; los botones del legacy, `Form_FormExpedientesGestion.cls`
 * :1990-1998, :2485-2547, :3004-3018): AM e individual no tienen padre; un lote, ninguno o un AM; un
 * basado, un AM o un lote.
 */
function comprobarPadre(tipo: TipoAlta, padre: Fila | null): void {
  if (tipo === "am" || tipo === "individual") {
    if (padre) throw new Rechazo(400, MENSAJES_ALTA.sinPadre);
    return;
  }
  if (tipo === "basado" && !padre) throw new Rechazo(400, MENSAJES_ALTA.basadoSinPadre);
  if (!padre) return;
  const valido = tipo === "lote" ? esSi(padre.esam) : esSi(padre.esam) || esSi(padre.eslote);
  if (!valido) throw new Rechazo(409, MENSAJES_ALTA.padreNoValido);
}

/** Los ordinales de los hermanos del mismo tipo (`UltimoLoteDerivado` / `UltimoBasadoDerivado`). */
async function ordinalesHermanos(trx: Kysely<Database> | Trx, padre: number, tipo: TipoAlta) {
  const bandera = tipo === "lote" ? sql.ref("eslote") : sql.ref("esbasado");
  const { rows } = await sql<{ ordinal: string | null }>`
    SELECT ordinal FROM expedientes_legacy.tbexpedientes
    WHERE idexpedientepadre = ${padre} AND lower(${bandera}) = 'sí'`.execute(trx);
  return rows.map((r) => r.ordinal);
}

/**
 * El responsable de calidad y el de seguridad con que nace un expediente: los principales del padre
 * (`EstablecerDTODeExpediente` copia los dos y nada los vacía antes de `Registrar`); sin padre, ninguno.
 * La web no hereda a quien ya no está activo: `combos` se carga con `soloActivos`.
 */
function responsablesHeredados(padre: Fila | null, combos: Pick<Combos, "calidad" | "seguridad">) {
  const activo = (id: number | null, lista: { id: number }[]) =>
    lista.some((o) => o.id === id) ? id : null;
  return {
    idresponsablecalidad: activo(numero(padre?.idresponsablecalidad), combos.calidad),
    idresponsableseguridad: activo(numero(padre?.idresponsableseguridad), combos.seguridad),
  };
}

/** La cabecera de un derivado (`Form_FormExpedienteAltaTipo.cls:110-185`). */
function cuerpoDerivado(
  p: Fila,
  tipo: TipoAlta,
  ordinal: string,
  ejercito: string | null,
): CuerpoRegistrar {
  const banderas = BANDERAS_ALTA[tipo];
  const nemotecnico = nemotecnicoCalculado(
    { ...banderas, ordinal, nemotecnico: "" },
    { padre: { esam: p.esam, eslote: p.eslote, nemotecnico: p.nemotecnico }, ejercito },
  );
  return {
    ...CUERPO_VACIO,
    ambito: t(p.ambito),
    aplicaestado: siNoCombo(p.aplicaestado),
    agedys: opcionAgedys(p.agedysaplica as string | null, p.agedysgenerico as string | null),
    hpsaplica: siNoCombo(p.hpsaplica),
    titulo: tituloPropuestoDerivado({ ...banderas, ordinal, titulo: p.titulo }, p.titulo),
    objetocontrato: t(p.objetocontrato),
    idgradoclasificacion: numero(p.idgradoclasificacion),
    nemotecnico,
    ordinal,
    idorganocontratacion: numero(p.idorganocontratacion),
    idejercito: numero(p.idejercito),
    idoficinaprograma: numero(p.idoficinaprograma),
    cods4h: t(p.cods4h),
    npedido: t(p.npedido),
    codproyecto: t(p.codproyecto),
    codigoactividad: t(p.codigoactividad),
    accesosharepoint: t(p.accesosharepoint),
    postagedo: "Sí",
    aplicatareas4h: siNoCombo(p.aplicatareas4h),
  };
}

/** En el alta el responsable no se elige: hay que decir cómo se llega a tener el expediente adjudicado. */
const SIN_RESPONSABLE_AL_CREAR = `${MOTIVO_SIN_RESPONSABLE_CALIDAD}. Cree el expediente sin fecha de adjudicación, asigne el responsable en «Entidades» y registre después la adjudicación.`;

/**
 * `TienePECAL` del derivado: el PECAL que hereda del padre, sin «N/A», igual que al editar. El Access aplica la regla
 * en el alta desde la 2026-013, pero ahí cuenta cualquier PECAL heredado, también «N/A»
 * (`ExpedienteOperaciones.cls:1177-1178`), y al editar no (`Expediente.cls:1135-1137`).
 */
async function padreTienePecal(trx: Trx, padre: number): Promise<boolean> {
  const { rows } = await sql<{ pecal: string }>`
    SELECT DISTINCT p.pecal FROM expedientes_legacy.tbexpedientespecal x
    JOIN expedientes_legacy.tbpecal p ON p.idpecal = x.idpecal
    WHERE x.idexpediente = ${padre} ORDER BY p.pecal`.execute(trx);
  const cadena = rows
    .map((r) => r.pecal)
    .filter((v) => v !== "")
    .join("|");
  return cadena !== "" && cadena.toLowerCase() !== "n/a";
}

/** Las colecciones del padre que el DTO copia (`EstablecerDTODeExpediente`, :2152-2190). */
async function copiarColecciones(trx: Trx, padre: number, nuevo: number): Promise<number> {
  // Cada colección se carga con INNER JOIN a su catálogo y como diccionario por el id del catálogo
  // (`constructor.bas:4487, 4602, 4830, 4945, 1092-1117`): una fila sin catálogo no se copia y un
  // id repetido se copia una vez.
  const simples: [string, string, string, string][] = [
    ["tbexpedientescomerciales", "idcomercial", "idcomercialexpediente", "tbcomerciales"],
    ["tbexpedientescpvs", "idcpv", "idcpvexpediente", "tbcpv"],
    ["tbexpedientespecal", "idpecal", "idpecalexpediente", "tbpecal"],
    ["tbexpedientesracs", "idrac", "idracexpediente", "tbracs"],
    [
      "tbexpedienteslugaresejecucion",
      "idlugarejecucion",
      "idexpedientelugarejecucion",
      "tblugaresejecucion",
    ],
  ];
  for (const [tabla, columna, clave, catalogo] of simples) {
    const t = sql.table(`expedientes_legacy.${tabla}`);
    const col = sql.ref(`x.${columna}`);
    await sql`INSERT INTO ${t} (idexpediente, ${sql.ref(columna)})
      SELECT ${nuevo}, ${col} FROM ${t} x
      JOIN ${sql.table(`expedientes_legacy.${catalogo}`)} k ON k.${sql.ref(columna)} = ${col}
      WHERE x.idexpediente = ${padre}
      GROUP BY ${col} ORDER BY min(${sql.ref(`x.${clave}`)})`.execute(trx);
  }

  // Responsables: se cargan todas las filas, sin catálogo (`constructor.bas:4129`), pero
  // `RegistraResponsable` (`ExpedienteOperaciones.cls:1499-1515`) no inserta un `IDUsuario` que ya
  // está: queda la primera fila de cada persona. Al insertar, `NormalizarFlagSiNo`
  // (`modResponsableAlta.bas:8-28`, FUNCIONES UTILES.bas:2854) deja «No» lo nulo o en blanco y el
  // resto recortado.
  const bandera = (c: string) =>
    sql`CASE WHEN btrim(coalesce(${sql.ref(c)}, '')) = '' THEN 'No' ELSE btrim(${sql.ref(c)}) END`;
  await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, esjefeproyecto, correosiempre, espreventa)
    SELECT ${nuevo}, idusuario, ${bandera("esjefeproyecto")}, ${bandera("correosiempre")},
      ${bandera("espreventa")}
    FROM (SELECT DISTINCT ON (idusuario) * FROM expedientes_legacy.tbexpedientesresponsables
          WHERE idexpediente = ${padre} ORDER BY idusuario, idexpedienteresponsable) r
    ORDER BY idexpedienteresponsable`.execute(trx);

  return copiarArbol(trx, padre, nuevo);
}

type Nodo = {
  id: number;
  idsuministrador: number;
  idpadre: number | null;
  contratistaprincipal: string | null;
};

/** `AsignarRolPorTipo` con `TipoNodoDeMemoria` (`ExpedienteSuministradorServicio.cls:429-448`). */
function rolDelNodo(n: Nodo) {
  if (n.idpadre !== null) {
    return { contratistaprincipal: "No", subcontratista: "Sí", descripcon: "Subcontratista" };
  }
  return esSi(n.contratistaprincipal ?? "No")
    ? { contratistaprincipal: "Sí", subcontratista: "No", descripcon: "Adjudicatario" }
    : { contratistaprincipal: "No", subcontratista: "Sí", descripcon: "Participación Telefónica" };
}

/**
 * `PersistirArbolDesdeMemoria` (`ExpedienteSuministradorServicio.cls:330-420`): valida el árbol,
 * inserta por pasadas (los padres antes) remapeando `IdPadre` y, si había árbol, recalcula
 * `TbExpedientes.ContratistaPrincipal`. Devuelve cuántas relaciones ha copiado.
 */
async function copiarArbol(trx: Trx, padre: number, nuevo: number): Promise<number> {
  const { rows: nodos } = await sql<Nodo & { existe: boolean }>`
    SELECT x.idexpedientesuministrador AS id, x.idsuministrador, x.idpadre, x.contratistaprincipal,
      s.idsuministrador IS NOT NULL AS existe
    FROM expedientes_legacy.tbexpedientessuministradores x
    LEFT JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
    WHERE x.idexpediente = ${padre}
    ORDER BY coalesce(x.idpadre, 0), x.idexpedientesuministrador`.execute(trx);
  if (nodos.length === 0) return 0;

  const claves = new Set(nodos.map((n) => n.id));
  for (const n of nodos) {
    if (!n.existe) throw new Rechazo(409, `El suministrador '${n.idsuministrador}' no existe.`);
    if (n.idpadre !== null && !claves.has(n.idpadre)) {
      throw new Rechazo(
        409,
        `El elemento '${n.id}' apunta a un padre inexistente ('${n.idpadre}').`,
      );
    }
  }

  const nuevos = new Map<number, number>();
  let pendientes: Nodo[] = nodos;
  while (pendientes.length > 0) {
    const siguientes: Nodo[] = [];
    for (const n of pendientes) {
      const idpadre = n.idpadre === null ? null : nuevos.get(n.idpadre);
      if (idpadre === undefined) {
        siguientes.push(n);
        continue;
      }
      const rol = rolDelNodo(n);
      const { rows } = await sql<{ id: number }>`
        INSERT INTO expedientes_legacy.tbexpedientessuministradores
          (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
        VALUES (${nuevo}, ${n.idsuministrador}, ${idpadre}, ${rol.contratistaprincipal},
          ${rol.subcontratista}, ${rol.descripcon})
        RETURNING idexpedientesuministrador AS id`.execute(trx);
      nuevos.set(n.id, (rows[0] as { id: number }).id);
    }
    if (siguientes.length === pendientes.length) {
      throw new Rechazo(409, "Referencia circular entre padres del árbol.");
    }
    pendientes = siguientes;
  }
  await recalcularContratistaPrincipal(trx, nuevo);
  return nodos.length;
}

const identidadDe = (request: FastifyRequest) => {
  if (!request.identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return request.identidad;
};

export function registrarAlta(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
  avisoE2E: PuertoAvisoCambioE2E,
): void {
  app.get("/api/expedientes/alta/propuesta", async (request, reply) => {
    if (!esTramitador(identidadDe(request).perfil)) {
      return reply.code(403).send({ error: MENSAJES_ALTA.soloPerfil });
    }
    const consulta = consultaPropuestaSchema.safeParse(request.query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    const { tipo, padre: idPadre } = consulta.data;
    try {
      const padre = idPadre === undefined ? null : await leerPadre(db, idPadre, false);
      comprobarPadre(tipo, padre);
      const combos = await cargarCombos(
        db,
        {
          calidad: numero(padre?.idresponsablecalidad),
          seguridad: numero(padre?.idresponsableseguridad),
        },
        { soloActivos: true },
      );
      let cuerpo: CuerpoRegistrar = CUERPO_VACIO;
      if (padre && idPadre !== undefined) {
        const ordinal = ordinalPropuestoDerivado(await ordinalesHermanos(db, idPadre, tipo));
        const ejercito = combos.ejercitos.find((e) => e.id === numero(padre.idejercito));
        cuerpo = cuerpoDerivado(padre, tipo, ordinal, ejercito?.nombre ?? null);
      }
      const respuesta: PropuestaAlta = {
        cuerpo,
        edicion: {
          ...combos,
          banderas: BANDERAS_ALTA[tipo],
          padre: padre
            ? {
                esam: padre.esam as string | null,
                eslote: padre.eslote as string | null,
                nemotecnico: padre.nemotecnico as string | null,
              }
            : null,
          enlazadoE2E: false,
          ordinalE2E: null,
        },
        tituloPadre: padre ? t(padre.titulo) : null,
      };
      return reply.send(respuesta);
    } catch (error) {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      throw error;
    }
  });

  /** `Registrar` de un alta, dentro de la transacción de quien llama. */
  async function aplicar(trx: Trx, original: CuerpoAlta): Promise<RespuestaAlta> {
    // Las altas se serializan para que dos simultáneas no pasen a la vez la comprobación de unicidad
    // (el legacy no lo evita; decisión del propietario 2026-12-17). Se libera al cerrar la transacción.
    await sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_ALTA}))`.execute(trx);
    const { tipoAlta, idexpedientepadre, ...resto } = original;
    const cuerpo = recortado(resto);
    const padre = idexpedientepadre === null ? null : await leerPadre(trx, idexpedientepadre, true);
    comprobarPadre(tipoAlta, padre);

    // Los combos limitan lo que se puede elegir; en un derivado admiten también el valor heredado.
    const combos = await cargarCombos(
      trx,
      {
        calidad: numero(padre?.idresponsablecalidad),
        seguridad: numero(padre?.idresponsableseguridad),
      },
      { soloActivos: true },
    );
    const elegibles: [keyof CuerpoRegistrar, { id: number }[]][] = [
      ["idgradoclasificacion", combos.grados],
      ["idorganocontratacion", combos.organos],
      ["idejercito", combos.ejercitos],
      ["idoficinaprograma", combos.oficinas],
    ];
    const invalido = elegibles.find(([campo, lista]) => {
      const elegido = cuerpo[campo] as number | null;
      if (elegido === null) return false;
      return !lista.some((o) => o.id === elegido) && elegido !== numero(padre?.[campo]);
    });
    if (invalido) throw new Rechazo(400, `Parámetros no válidos: ${invalido[0]}.`);

    const agedys = agedysDe(cuerpo.agedys);
    const responsables = responsablesHeredados(padre, combos);
    const formulario: Record<string, Valor> = {
      ...cuerpo,
      ...responsables,
      ...BANDERAS_ALTA[tipoAlta],
      idexpedientepadre,
      // No se elige (véase `registrar.ts`): el del padre en un derivado; vacío sin padre.
      hpsaplica: t(padre?.hpsaplica),
      agedysaplica: agedys.aplica,
      agedysgenerico: agedys.generico,
      tipo: "",
    };
    formulario.fechafingarantia = finGarantiaDelFormulario({}, formulario);
    const c = normalizarCabecera(formulario) as Record<string, Valor>;

    // EXP-088: el enlace de SharePoint debe ser http(s).
    const enlace = motivoAccesoSharePointNoValido(t(c.accesosharepoint));
    if (enlace !== null) throw new Rechazo(409, enlace);

    const reglasPadre = padre ? { esam: padre.esam, eslote: padre.eslote } : null;
    // «Adjudicado con PECAL requiere Responsable de Calidad» también en el alta, con el PECAL que el
    // derivado hereda, como el Access. Sin padre no hay PECAL todavía: las entidades se añaden después en la ficha.
    const tienePecal =
      idexpedientepadre === null ? false : await padreTienePecal(trx, idexpedientepadre);
    const duplicados = await buscarDuplicados(trx, c);
    const motivo = motivoNoOK(c, {
      inicial: null,
      padre: reglasPadre,
      tieneDpds: false,
      tienePecal,
      duplicados,
    });
    if (motivo !== null) {
      throw new Rechazo(
        409,
        motivo === MOTIVO_SIN_RESPONSABLE_CALIDAD ? SIN_RESPONSABLE_AL_CREAR : motivo,
      );
    }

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
      tipo: tipoCalculadoTexto(tipoCalculado(c, reglasPadre)),
      tipoinforme: tipoInformeCalculado(c),
    };
    const dia = (k: string) => nulo(t(guardar[k]));
    const columnas: [string, unknown][] = [
      ["idexpedientepadre", idexpedientepadre],
      ["nemotecnico", dia("nemotecnico")],
      ["titulo", dia("titulo")],
      ["objetocontrato", dia("objetocontrato")],
      ["importelicitacion", nulo(cuerpo.importelicitacion)],
      ["importecontratacion", nulo(cuerpo.importecontratacion)],
      ["codproyecto", dia("codproyecto")],
      ["codexp", dia("codexp")],
      ["codexplargo", dia("codexplargo")],
      ["cods4h", dia("cods4h")],
      ["esam", dia("esam")],
      ["eslote", dia("eslote")],
      ["esbasado", dia("esbasado")],
      ["esexpediente", dia("esexpediente")],
      ["ordinal", dia("ordinal")],
      ["idgradoclasificacion", nulo(cuerpo.idgradoclasificacion)],
      ["idorganocontratacion", nulo(cuerpo.idorganocontratacion)],
      ["idoficinaprograma", nulo(cuerpo.idoficinaprograma)],
      ["idejercito", nulo(cuerpo.idejercito)],
      ["accesosharepoint", dia("accesosharepoint")],
      ["observaciones", dia("observaciones")],
      ["ambito", dia("ambito")],
      ["npedido", dia("npedido")],
      ["idresponsablecalidad", responsables.idresponsablecalidad],
      ["idresponsableseguridad", responsables.idresponsableseguridad],
      ["tipo", dia("tipo")],
      ["agedysaplica", dia("agedysaplica")],
      ["agedysgenerico", dia("agedysgenerico")],
      ["hpsaplica", dia("hpsaplica")],
      ["tipoinforme", dia("tipoinforme")],
      ["postagedo", dia("postagedo")],
      ["aplicaestado", dia("aplicaestado")],
      ...[...FECHAS, "fechafingarantia"].map((k): [string, unknown] => [k, dia(k)]),
      ["garantiameses", dia("garantiameses")],
      ["estado", dia("estado")],
      ["codigoactividad", dia("codigoactividad")],
      // Tal cual, sin «vacío = NULL» (:402-406): el del padre en un derivado, «» sin padre.
      ["contratistaprincipal", padre ? t(padre.contratistaprincipal) : ""],
      // Solo se escribe si tiene valor (:398-400).
      ...(dia("aplicatareas4h") === null
        ? []
        : [["aplicatareas4h", dia("aplicatareas4h")] as [string, unknown]]),
    ];
    // El número que ya trae el formulario (`.Ordinal = Format(CInt(último) + 1, "00")`, `:153-157`): se
    // calcula antes de insertar, con los hermanos que hay.
    const ordinalPropuesto =
      idexpedientepadre !== null && (tipoAlta === "lote" || tipoAlta === "basado")
        ? ordinalPropuestoDerivado(await ordinalesHermanos(trx, idexpedientepadre, tipoAlta))
        : null;
    const { rows } = await sql<{ id: number }>`
      INSERT INTO expedientes_legacy.tbexpedientes
        (${sql.join(columnas.map(([k]) => sql.ref(k)))})
      VALUES (${sql.join(columnas.map(([, v]) => v))})
      RETURNING idexpediente AS id`.execute(trx);
    const id = (rows[0] as { id: number }).id;

    if (idexpedientepadre !== null) await copiarColecciones(trx, idexpedientepadre, id);
    await sincronizarCabeceraPecal(trx, id);
    await altaRespPrincipal(trx, id, "calidad", responsables.idresponsablecalidad);
    await altaRespPrincipal(trx, id, "seguridad", responsables.idresponsableseguridad);

    // El aviso de `Ordinal_AfterUpdate` (Form_FormExpedienteGeneral.cls:779-830): no bloquea y solo salta
    // al elegir un número en el combo; el que propone el alta se asigna por código, sin avisar.
    const avisos: string[] = [];
    if (idexpedientepadre !== null && esNumerico(c.ordinal) && t(c.ordinal) !== ordinalPropuesto) {
      const otro = (
        await sql<{ codexp: string | null; nemotecnico: string | null; titulo: string | null }>`
          SELECT codexp, nemotecnico, titulo FROM expedientes_legacy.tbexpedientes
          WHERE idexpedientepadre = ${idexpedientepadre} AND ordinal = ${t(c.ordinal)}
            AND idexpediente <> ${id}
          ORDER BY idexpediente LIMIT 1`.execute(trx)
      ).rows[0];
      if (otro) {
        avisos.push(
          MENSAJES_REGISTRAR.ordinalRepetido(otro.codexp || otro.nemotecnico || t(otro.titulo)),
        );
      }
    }
    return { id, estado: nulo(estado), avisos };
  }

  app.post("/api/expedientes", async (request, reply) => {
    const identidad = identidadDe(request);
    if (!esTramitador(identidad.perfil)) {
      return reply.code(403).send({ error: MENSAJES_ALTA.soloPerfil });
    }
    const cuerpo = altaSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: errorDeCuerpo(cuerpo.error) });

    try {
      const respuesta = await db.transaction().execute((trx) => aplicar(trx, cuerpo.data));
      const id = respuesta.id;
      app.observability.audit({
        action: "expediente.create",
        outcome: "success",
        resource: { type: "expediente", id: String(id) },
        message: "Expediente created",
        details: {
          tipo_alta: cuerpo.data.tipoAlta,
          has_parent: cuerpo.data.idexpedientepadre !== null,
        },
      });
      // Tras confirmar, como el legacy: el aviso a E2E no es fatal (:577-583) y el último cambio
      // (aquí, la creación) no deshace lo guardado.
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
      return reply.code(201).send(respuesta);
    } catch (error) {
      if (error instanceof Rechazo) {
        app.observability.audit({
          action: "expediente.create",
          outcome: "failure",
          resource: { type: "expediente", id: String(cuerpo.data.idexpedientepadre ?? "") },
          message: "Expediente creation rejected",
          details: { status_code: error.estado, tipo_alta: cuerpo.data.tipoAlta },
        });
        return reply.code(error.estado).send({ error: error.message });
      }
      throw error;
    }
  });
}
