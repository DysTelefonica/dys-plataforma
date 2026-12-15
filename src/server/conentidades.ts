import { type RawBuilder, sql, type Transaction } from "kysely";
import type { Database } from "./db.js";
import { plegar } from "./expedientes.js";

/*
 * Caché TbExpedientesConEntidades, calculada como el legacy: ExpedienteEntidadOperaciones.Registrar
 * (ExpedienteEntidadOperaciones.cls:17-167) con los valores de getExpEntidadDeExpediente
 * (FUNCIONES UTILES.bas:3207-3338) y las cadenas de Expediente.cls. Todo ocurre en la transacción
 * de quien llama, que es quien confirma.
 *
 * Ámbitos (Variables Globales.bas:162-175) y columnas que escribe cada uno (cls:72-139):
 *  - Cabecera: Clasificacion, OrganoContratacion, OficinaPrograma, Ejercito, ResponsableCalidad,
 *    ResponsableSeguridad y TipoParaLista (cls:73-81).
 *  - PECAL: CadenaPecal y Pecal (cls:84-87).
 *  - Suministradores: CadenaContratistas y CadenaSubContratistas (cls:90-98).
 *  - Comerciales: CadenaComerciales (cls:101-103).
 *  - Responsables: CadenaJPs (cls:106-109).
 *  - RACs: CadenaRACs y CadenaCorreoRACs (cls:112-115).
 *  - Hitos: CadenaHitos (cls:118-120).
 *  - Lugares: CadenaLugares (cls:124-128).
 *  - E2E: OrdinalE2E y EnlazadoE2E (cls:131-141).
 *  - Todo: todos los anteriores. Ninguno escribe Estado, CadenaSuministradores ni CadenaJuridicas.
 * Un valor vacío se guarda como NULL (`IIf(.X <> "", .X, Null)`), salvo Pecal, que es «No» si no
 * hay cadena. Si el expediente no tiene fila se crea entera, con el ámbito Todo (cls:57-64): la
 * fachada ExpedienteOperaciones.RegistrarExpEntidades (cls:629-686) recalcula siempre Todo
 * (:655-656); los ámbitos estrechos solo se alcanzan llamando a Registrar, como hace E2E.
 *
 * No se porta ActualizarNCsContratistas (cls:144-148, cuando cambia CadenaContratistas): escribe
 * TbNoConformidades y queda pendiente con el puerto de efectos en otras aplicaciones (#45).
 */
export type Ambito =
  | "Todo"
  | "Cabecera"
  | "PECAL"
  | "Suministradores"
  | "Comerciales"
  | "Responsables"
  | "RACs"
  | "Hitos"
  | "Lugares"
  | "E2E";

const L = "expedientes_legacy";
const SI = sql`'sí'`;
type Expr = RawBuilder<unknown>;

/*
 * Une los valores `v` (ordenados por `ord`) con `separador`, como el bucle de las propiedades
 * Cadena* del legacy: `If cadena = "" Then cadena = v Else cadena = cadena & sep & v`, de modo que
 * los elementos vacíos del principio no cuentan y los demás sí. Sin elementos, NULL.
 */
const unir = (origen: Expr, separador = "|"): Expr => sql`(
  SELECT string_agg(t.v, ${sql.lit(separador)} ORDER BY t.ord)
  FROM (SELECT o.v, o.ord, bool_or(o.v <> '') OVER (ORDER BY o.ord) AS iniciada
        FROM (${origen}) o) t
  WHERE t.iniciada)`;

/** Valor de un catálogo por su id (los objetos Nothing del legacy dan ""): vacío = NULL. */
const catalogo = (tabla: string, id: string, columna: string, idExp: Expr): Expr =>
  sql`(SELECT nullif(c.${sql.id(columna)}, '') FROM ${sql.table(`${L}.${tabla}`)} c
       WHERE c.${sql.id(id)} = ${idExp})`;

/** Nombre de la persona (Usuario.Nombre) en la tabla de personas del adaptador de identidad. */
const persona = (idUsuario: Expr): Expr =>
  sql`(SELECT nullif(u.nombre, '') FROM expedientes.usuarios u WHERE u.id = ${idUsuario})`;

/*
 * Cadena de un catálogo N:M (getExpedientePECALES, getExpedienteComerciales, getExpedienteRACS,
 * getExpedienteLugaresEjecucion; constructor.bas): nombres en el orden del vínculo, unidos con '|'.
 * Esos cargadores guardan cada objeto en un Dictionary por el id del catálogo y saltan los repetidos
 * (`If Not .Exists(...)`, p. ej. :4869), así que un vínculo duplicado cuenta una vez, en su primera
 * posición.
 */
const cadenaDeVinculo = (
  vinculo: string,
  idVinculo: string,
  tablaCatalogo: string,
  idCatalogo: string,
  valor: string,
  filtro: Expr = sql`true`,
  separador = "|",
): Expr =>
  unir(
    sql`SELECT d.v, d.ord FROM (
          SELECT DISTINCT ON (x.${sql.id(idCatalogo)})
                 coalesce(c.${sql.id(valor)}, '') AS v, x.${sql.id(idVinculo)} AS ord
          FROM ${sql.table(`${L}.${vinculo}`)} x
          JOIN ${sql.table(`${L}.${tablaCatalogo}`)} c ON c.${sql.id(idCatalogo)} = x.${sql.id(idCatalogo)}
          WHERE x.idexpediente = e.idexpediente AND ${filtro}
          ORDER BY x.${sql.id(idCatalogo)}, x.${sql.id(idVinculo)}) d`,
    separador,
  );

/** GetCadenaJerarquica (Expediente.cls:819-880): nemotécnico o, si falta, nombre; por nemotécnico y nombre. */
const cadenaDeSuministradores = (criterio: Expr): Expr =>
  unir(
    sql`SELECT coalesce(nullif(s.nemotecnico, ''), s.nombre, '') AS v,
               row_number() OVER (ORDER BY ${plegar(sql`s.nemotecnico`)} NULLS FIRST,
                                  ${plegar(sql`s.nombre`)} NULLS FIRST,
                                  x.idexpedientesuministrador) AS ord
        FROM ${sql.table(`${L}.tbexpedientessuministradores`)} x
        JOIN ${sql.table(`${L}.tbsuministradores`)} s ON s.idsuministrador = x.idsuministrador
        WHERE x.idexpediente = e.idexpediente AND (${criterio})`,
  );

const vacioANull = (expr: Expr): Expr => sql`nullif(${expr}, '')`;

/** getCadenaPecal (FUNCIONES UTILES.bas:1651-1688). */
const cadenaPecal = cadenaDeVinculo(
  "tbexpedientespecal",
  "idpecalexpediente",
  "tbpecal",
  "idpecal",
  "pecal",
);

/** Expediente.CadenaHitos (cls:1067-1100): «descripción;fecha» con la fecha como String de VBA. */
const cadenaHitos = unir(
  sql`SELECT coalesce(h.descripcion, '') || ';' || coalesce(
             to_char(h.fechahito, 'DD/MM/YYYY')
             || CASE WHEN h.fechahito::time <> time '00:00:00'
                     THEN ' ' || extract(hour FROM h.fechahito)::int || to_char(h.fechahito, ':MI:SS')
                     ELSE '' END, '') AS v,
             h.idhitoexpediente AS ord
      FROM ${sql.table(`${L}.tbexpedienteshitos`)} h
      WHERE h.idexpediente = e.idexpediente`,
);

/**
 * CadenaJPs de la caché (FUNCIONES UTILES.bas:3307-3313): vacía con AGEDYS genérico «Sí»; si no, los
 * responsables que son JP (EsJefeProyecto distinto de «No», como ResponsablesJP, Expediente.cls
 * :2819-2850, así que un valor vacío cuenta como JP), con persona, en el orden del vínculo y
 * unidos con '|'. DEFECTO DEL LEGACY corregido (docs/defectos-legacy.md): el legacy vuelca
 * CadenaResponsables (:995-1030), que, si hay algún JP, recorre todos los responsables y mete
 * también a los que no lo son; CadenaJPs (:961-993) sí recorre solo los JP.
 */
const cadenaJPs = sql`CASE
  WHEN lower(coalesce(e.agedysgenerico, '')) = ${SI} THEN NULL
  ELSE ${unir(
    sql`SELECT u.nombre AS v, r.idexpedienteresponsable AS ord
        FROM ${sql.table(`${L}.tbexpedientesresponsables`)} r
        JOIN expedientes.usuarios u ON u.id = r.idusuario
        WHERE r.idexpediente = e.idexpediente AND lower(coalesce(r.esjefeproyecto, '')) <> 'no'`,
  )} END`;

/** Las expresiones de cada columna de la caché, sobre `e` = tbexpedientes. */
const EXPRESIONES = {
  clasificacion: catalogo(
    "tbgradosclasificacion",
    "idgradoclasificacion",
    "gradoclasificacion",
    sql`e.idgradoclasificacion`,
  ),
  organocontratacion: catalogo(
    "tborganoscontratacion",
    "idorganocontratacion",
    "organocontratacion",
    sql`e.idorganocontratacion`,
  ),
  oficinaprograma: catalogo(
    "tboficinasprograma",
    "idoficinaprograma",
    "oficinaprograma",
    sql`e.idoficinaprograma`,
  ),
  ejercito: catalogo("tbejercitos", "idejercito", "ejercito", sql`e.idejercito`),
  responsablecalidad: persona(sql`e.idresponsablecalidad`),
  responsableseguridad: persona(sql`e.idresponsableseguridad`),
  // Expediente.TipoParaLista (cls:685-711): «AM» si EsAM, «C» si EsExpediente; lotes y basados, vacío.
  tipoparalista: sql`CASE WHEN lower(e.esam) = ${SI} THEN 'AM' WHEN lower(e.esexpediente) = ${SI} THEN 'C' END`,
  cadenapecal: vacioANull(cadenaPecal),
  // «No» sin cadena o con «N/A» (FUNCIONES UTILES.bas:3256-3268).
  pecal: sql`CASE WHEN coalesce(${cadenaPecal}, '') = '' OR lower(${cadenaPecal}) = 'n/a' THEN 'No' ELSE 'Sí' END`,
  // Principales: raíces marcadas como principal; subcontratas: cualquier hijo o raíz marcada como tal.
  cadenacontratistas: vacioANull(
    cadenaDeSuministradores(sql`x.idpadre IS NULL AND lower(x.contratistaprincipal) = ${SI}`),
  ),
  cadenasubcontratistas: vacioANull(
    cadenaDeSuministradores(
      sql`x.idpadre IS NOT NULL OR (x.idpadre IS NULL AND lower(x.subcontratista) = ${SI})`,
    ),
  ),
  cadenacomerciales: vacioANull(
    cadenaDeVinculo(
      "tbexpedientescomerciales",
      "idcomercialexpediente",
      "tbcomerciales",
      "idcomercial",
      "comercial",
    ),
  ),
  cadenajps: vacioANull(cadenaJPs),
  cadenaracs: vacioANull(
    cadenaDeVinculo("tbexpedientesracs", "idracexpediente", "tbracs", "idrac", "rac"),
  ),
  // Expediente.CadenaCorreoRACs (cls:356-389): solo los correos con «@», unidos con ';'.
  cadenacorreoracs: vacioANull(
    cadenaDeVinculo(
      "tbexpedientesracs",
      "idracexpediente",
      "tbracs",
      "idrac",
      "correo",
      sql`position('@' in coalesce(c.correo, '')) <> 0`,
      ";",
    ),
  ),
  cadenahitos: vacioANull(cadenaHitos),
  cadenalugares: vacioANull(
    cadenaDeVinculo(
      "tbexpedienteslugaresejecucion",
      "idexpedientelugarejecucion",
      "tblugaresejecucion",
      "idlugarejecucion",
      "lugarejecucion",
    ),
  ),
  // OrdinalE2E es el de TbExpedientes (texto en la caché); EnlazadoE2E, si hay enlace vivo (EstaVinculado).
  ordinale2e: sql`nullif(e.ordinale2e::text, '')`,
  enlazadoe2e: sql`CASE WHEN EXISTS (SELECT 1 FROM ${sql.table(`${L}.tbe2eenlaces`)} l
                                      WHERE l.idexpediente = e.idexpediente AND l.fechabaja IS NULL)
                        THEN 'Sí' ELSE 'No' END`,
} satisfies Record<string, Expr>;
type Columna = keyof typeof EXPRESIONES;

const COLUMNAS: Record<Ambito, readonly Columna[]> = {
  Cabecera: [
    "clasificacion",
    "organocontratacion",
    "oficinaprograma",
    "ejercito",
    "responsablecalidad",
    "responsableseguridad",
    "tipoparalista",
  ],
  PECAL: ["cadenapecal", "pecal"],
  Suministradores: ["cadenacontratistas", "cadenasubcontratistas"],
  Comerciales: ["cadenacomerciales"],
  Responsables: ["cadenajps"],
  RACs: ["cadenaracs", "cadenacorreoracs"],
  Hitos: ["cadenahitos"],
  Lugares: ["cadenalugares"],
  E2E: ["ordinale2e", "enlazadoe2e"],
  Todo: Object.keys(EXPRESIONES) as Columna[],
};

/**
 * Registrar (cls:17-167) para cada expediente de `ids`: si no tiene fila, la crea entera con el
 * ámbito Todo; si la tiene, reescribe solo las columnas del ámbito. Un id que no existe en
 * TbExpedientes se ignora.
 */
export async function registrarExpEntidades(
  trx: Transaction<Database>,
  ids: number[],
  ambito: Ambito = "Todo",
): Promise<void> {
  await escribir(trx, ids, COLUMNAS[ambito]);
}

async function escribir(
  trx: Transaction<Database>,
  ids: number[],
  columnas: readonly Columna[],
): Promise<void> {
  const lista = [...new Set(ids)];
  // Primero el alta (ON CONFLICT DO NOTHING no pisa la fila de otra transacción) y luego el resto.
  const { rows: altas } = await sql<{ id: number }>`
    INSERT INTO ${sql.table(`${L}.tbexpedientesconentidades`)}
      (idexpediente, ${sql.join(COLUMNAS.Todo.map((c) => sql.id(c)))})
    SELECT e.idexpediente, ${sql.join(COLUMNAS.Todo.map((c) => EXPRESIONES[c]))}
    FROM ${sql.table(`${L}.tbexpedientes`)} e
    WHERE e.idexpediente = ANY(${lista}::int[])
    ON CONFLICT (idexpediente) DO NOTHING
    RETURNING idexpediente AS id`.execute(trx);
  const creadas = new Set(altas.map((r) => r.id));
  const existentes = lista.filter((id) => !creadas.has(id));
  if (existentes.length === 0) return;
  await sql`
    UPDATE ${sql.table(`${L}.tbexpedientesconentidades`)} c
    SET ${sql.join(columnas.map((col) => sql`${sql.id(col)} = ${EXPRESIONES[col]}`))}
    FROM ${sql.table(`${L}.tbexpedientes`)} e
    WHERE c.idexpediente = e.idexpediente AND e.idexpediente = ANY(${existentes}::int[])`.execute(
    trx,
  );
}

/*
 * Caché tras enlazar o desvincular de E2E: el legacy ejecuta Registrar con el ámbito E2E para cada
 * miembro de la familia (E2EEnlacesService.bas:128-135 y :209-216), que escribe OrdinalE2E y
 * EnlazadoE2E (cls:131-141); un miembro sin fila la recibe entera.
 */
export async function registrarEnlaceE2E(
  trx: Transaction<Database>,
  idsExpedientes: number[],
): Promise<void> {
  await registrarExpEntidades(trx, idsExpedientes, "E2E");
}
