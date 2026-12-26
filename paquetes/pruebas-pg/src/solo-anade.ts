import pg from "pg";

/*
 * Regla «siempre hacia delante»: toda migración posterior a la de partida solo añade. Se aplican de una en
 * una sobre una base que ya tiene las anteriores; antes de cada una se toma una instantánea del catálogo y se
 * protegen las filas, y después se compara. Además, ninguna migración, tampoco las de partida, crea nada en un
 * esquema `*_legacy`: son de Access y están certificados.
 */

export type Columna = {
  tabla: string;
  columna: string;
  tipo: string;
  noNulo: boolean;
  /** Valor por defecto, identidad o columna generada: una fila existente recibe valor sin intervención. */
  conValor: boolean;
};

export type Restriccion = {
  tabla: string;
  nombre: string;
  /** `p` clave primaria, `u` única, `f` clave ajena, `c` CHECK. */
  tipo: "p" | "u" | "f" | "c";
  definicion: string;
  columnas: string[];
};

export type Indice = {
  tabla: string;
  nombre: string;
  definicion: string;
  /** Vacío si el índice tiene alguna expresión. */
  columnas: string[];
};

export type Instantanea = {
  /** `esquema.tabla`. */
  tablas: string[];
  columnas: Columna[];
  restricciones: Restriccion[];
  indices: Indice[];
};

export type Incumplimiento = { objeto: string; motivo: string; check: boolean };

/** Cambio de un CHECK que se acepta tras revisarlo: lo declara la aplicación. */
export type ExcepcionCheck = { migracion: string; objeto: string; motivo: string };

export type OpcionesSoloAnade = {
  /** Base desechable que ya tiene aplicadas las migraciones anteriores a la primera; la ayuda abre su propia conexión. */
  url: string;
  esquemas: string[];
  /** Aplica exactamente la siguiente migración pendiente y devuelve su nombre. */
  aplicarSiguiente: () => Promise<string | undefined>;
  /** Nombres en el orden en que se aplican. */
  migraciones: string[];
  /** Última migración que existía cuando empezó la regla: hasta ella (incluida) no se comprueba nada. */
  ultimaBase: string;
  /** Un CHECK que cambia o se sustituye por otro más amplio: `objeto` es `esquema.tabla.restriccion` tras la migración. */
  excepciones?: ExcepcionCheck[];
};

export type ResultadoSoloAnade = { comprobadas: string[] };

const REGISTRO_KYSELY = ["kysely_migration", "kysely_migration_lock"];
const ESQUEMA_PROTECCION = "proteccion_solo_anade";
const MARCA_FILAS = "FILAS_PROTEGIDAS";

const ident = (nombre: string) => `"${nombre.replaceAll('"', '""')}"`;

/** Tablas, columnas, restricciones y índices únicos de los esquemas, sin las tablas de control de Kysely. */
export async function tomarInstantanea(
  cliente: pg.Client,
  esquemas: string[],
): Promise<Instantanea> {
  const p = [esquemas, REGISTRO_KYSELY];
  const tablas = await cliente.query<{ tabla: string }>(
    `SELECT n.nspname || '.' || c.relname AS tabla
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = ANY($1) AND c.relkind IN ('r', 'p') AND NOT c.relname = ANY($2)
     ORDER BY 1`,
    p,
  );
  const columnas = await cliente.query<{
    tabla: string;
    columna: string;
    tipo: string;
    no_nulo: boolean;
    con_valor: boolean;
  }>(
    `SELECT n.nspname || '.' || c.relname AS tabla, a.attname::text AS columna,
            format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS no_nulo,
            (d.adbin IS NOT NULL OR a.attidentity <> '' OR a.attgenerated <> '') AS con_valor
     FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE n.nspname = ANY($1) AND c.relkind IN ('r', 'p') AND NOT c.relname = ANY($2)
       AND a.attnum > 0 AND NOT a.attisdropped
     ORDER BY 1, 2`,
    p,
  );
  const restricciones = await cliente.query<{
    tabla: string;
    nombre: string;
    tipo: Restriccion["tipo"];
    definicion: string;
    columnas: string[];
  }>(
    `SELECT n.nspname || '.' || c.relname AS tabla, k.conname::text AS nombre, k.contype::text AS tipo,
            pg_get_constraintdef(k.oid) AS definicion,
            ARRAY(SELECT a.attname::text FROM unnest(k.conkey) u(n)
                  JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = u.n) AS columnas
     FROM pg_constraint k
       JOIN pg_class c ON c.oid = k.conrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE k.contype IN ('p', 'u', 'f', 'c') AND n.nspname = ANY($1)
       AND c.relkind IN ('r', 'p') AND NOT c.relname = ANY($2)
     ORDER BY 1, 2`,
    p,
  );
  const indices = await cliente.query<{
    tabla: string;
    nombre: string;
    definicion: string;
    columnas: string[];
  }>(
    `SELECT n.nspname || '.' || c.relname AS tabla, n.nspname || '.' || ic.relname AS nombre,
            pg_get_indexdef(i.indexrelid) AS definicion,
            CASE WHEN 0 = ANY(i.indkey::int2[]) THEN ARRAY[]::text[]
                 ELSE ARRAY(SELECT a.attname::text FROM unnest(i.indkey::int2[]) u(n)
                            JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = u.n) END AS columnas
     FROM pg_index i
       JOIN pg_class c ON c.oid = i.indrelid
       JOIN pg_class ic ON ic.oid = i.indexrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE i.indisunique AND n.nspname = ANY($1) AND c.relkind IN ('r', 'p') AND NOT c.relname = ANY($2)
       AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid)
     ORDER BY 1, 2`,
    p,
  );
  return {
    tablas: tablas.rows.map((f) => f.tabla),
    columnas: columnas.rows.map((f) => ({
      tabla: f.tabla,
      columna: f.columna,
      tipo: f.tipo,
      noNulo: f.no_nulo,
      conValor: f.con_valor,
    })),
    restricciones: restricciones.rows,
    indices: indices.rows,
  };
}

const ENTEROS = ["smallint", "integer", "bigint"];

function largoVarchar(tipo: string): number | undefined {
  const m = /^character varying(?:\((\d+)\))?$/.exec(tipo);
  if (!m) return undefined;
  return m[1] === undefined ? Number.POSITIVE_INFINITY : Number(m[1]);
}

/** Cambio de tipo que no puede perder ni rechazar datos: más largo o sin límite, varchar a text, o entero más ancho. */
export function ensancha(antes: string, despues: string): boolean {
  if (antes === despues) return true;
  const a = largoVarchar(antes);
  if (a !== undefined) {
    const d = largoVarchar(despues);
    return despues === "text" || (d !== undefined && d >= a);
  }
  const ia = ENTEROS.indexOf(antes);
  return ia >= 0 && ENTEROS.indexOf(despues) >= ia;
}

/** Lo que una migración ha quitado, estrechado o endurecido entre dos instantáneas. */
export function compararInstantaneas(antes: Instantanea, despues: Instantanea): Incumplimiento[] {
  const fallos: Incumplimiento[] = [];
  const caso = (objeto: string, motivo: string, check = false) =>
    fallos.push({ objeto, motivo, check });
  const tablasDespues = new Set(despues.tablas);
  const tablasAntes = new Set(antes.tablas);
  const columnasDespues = new Map(despues.columnas.map((c) => [`${c.tabla}.${c.columna}`, c]));
  const columnasAntes = new Map(antes.columnas.map((c) => [`${c.tabla}.${c.columna}`, c]));

  for (const t of antes.tablas) {
    if (!tablasDespues.has(t)) caso(t, "la tabla desaparece (renombrarla también cuenta)");
  }
  for (const [clave, c] of columnasAntes) {
    if (!tablasDespues.has(c.tabla)) continue;
    const nueva = columnasDespues.get(clave);
    if (!nueva) {
      caso(clave, "la columna desaparece (renombrarla también cuenta)");
      continue;
    }
    if (!ensancha(c.tipo, nueva.tipo)) {
      caso(clave, `el tipo pasa de ${c.tipo} a ${nueva.tipo}, que no es un ensanche sin pérdida`);
    }
    if (!c.noNulo && nueva.noNulo) caso(clave, "la columna admitía nulos y pasa a ser NOT NULL");
  }
  for (const [clave, c] of columnasDespues) {
    if (tablasAntes.has(c.tabla) && !columnasAntes.has(clave) && c.noNulo && !c.conValor) {
      caso(clave, "columna nueva NOT NULL sin valor por defecto en una tabla que ya existía");
    }
  }

  // Lo que solo afecta a columnas creadas en la misma migración no puede rechazar filas que ya existían.
  const soloNuevas = (tabla: string, columnas: string[]) =>
    columnas.length > 0 && columnas.every((c) => !columnasAntes.has(`${tabla}.${c}`));
  const restriccionesAntes = new Map(antes.restricciones.map((r) => [`${r.tabla}.${r.nombre}`, r]));
  for (const r of despues.restricciones) {
    if (!tablasAntes.has(r.tabla)) continue;
    const clave = `${r.tabla}.${r.nombre}`;
    const previa = restriccionesAntes.get(clave);
    if (!previa) {
      if (!soloNuevas(r.tabla, r.columnas)) {
        caso(
          clave,
          `restricción nueva en una tabla que ya existía: ${r.definicion}`,
          r.tipo === "c",
        );
      }
    } else if (previa.definicion !== r.definicion) {
      caso(
        clave,
        `la restricción cambia de definición: antes ${previa.definicion}, ahora ${r.definicion}`,
        r.tipo === "c",
      );
    }
  }
  const indicesAntes = new Map(antes.indices.map((i) => [i.nombre, i]));
  for (const i of despues.indices) {
    if (!tablasAntes.has(i.tabla)) continue;
    const previo = indicesAntes.get(i.nombre);
    if (!previo) {
      if (!soloNuevas(i.tabla, i.columnas)) {
        caso(i.nombre, `índice único nuevo en una tabla que ya existía: ${i.definicion}`);
      }
    } else if (previo.definicion !== i.definicion) {
      caso(
        i.nombre,
        `el índice único cambia de definición: antes ${previo.definicion}, ahora ${i.definicion}`,
      );
    }
  }
  return fallos;
}

/*
 * Protección de filas: triggers de sentencia BEFORE DELETE y BEFORE TRUNCATE sobre cada tabla que ya existe.
 * Disparan aunque la tabla esté vacía y aunque el DELETE no tenga filas que borrar, cosa que no logra un
 * recuento de filas antes y después. Se crean en la base desechable y se retiran al acabar cada migración
 * (al borrar la función, PostgreSQL borra sus triggers). Quedan fuera las tablas de control de Kysely, que
 * el propio migrador actualiza.
 */
async function proteger(cliente: pg.Client, tablas: string[]): Promise<void> {
  await retirar(cliente);
  await cliente.query(`CREATE SCHEMA ${ESQUEMA_PROTECCION}`);
  await cliente.query(
    `CREATE FUNCTION ${ESQUEMA_PROTECCION}.impedir() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN
       RAISE EXCEPTION '${MARCA_FILAS} % %.%', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME;
     END $$`,
  );
  for (const t of tablas) {
    const [esquema = "", tabla = ""] = t.split(".");
    const destino = `${ident(esquema)}.${ident(tabla)}`;
    for (const [nombre, evento] of [
      ["solo_anade_borrado", "DELETE"],
      ["solo_anade_vaciado", "TRUNCATE"],
    ] as const) {
      await cliente.query(
        `CREATE TRIGGER ${nombre} BEFORE ${evento} ON ${destino}
         FOR EACH STATEMENT EXECUTE FUNCTION ${ESQUEMA_PROTECCION}.impedir()`,
      );
    }
  }
}

/** Los esquemas `*_legacy` de la base. La cadena de la web empieza sin ninguno y tiene que acabar igual. */
async function esquemasLegacy(cliente: pg.Client): Promise<string[]> {
  const { rows } = await cliente.query<{ esquema: string }>(
    `SELECT nspname::text AS esquema FROM pg_namespace WHERE nspname LIKE '%\\_legacy' ORDER BY 1`,
  );
  return rows.map((f) => f.esquema);
}

async function retirar(cliente: pg.Client): Promise<void> {
  await cliente.query(`DROP SCHEMA IF EXISTS ${ESQUEMA_PROTECCION} CASCADE`);
}

function textoDe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return `${error.message} ${error.cause ? textoDe(error.cause) : ""}`;
}

/**
 * Aplica la cadena de una en una y falla, con un mensaje en castellano que nombra migración, objeto y motivo,
 * si alguna migración posterior a `ultimaBase` quita, estrecha o borra datos. Hasta `ultimaBase` solo aplica.
 */
export async function verificarMigracionesSoloAnaden(
  opciones: OpcionesSoloAnade,
): Promise<ResultadoSoloAnade> {
  const { migraciones, ultimaBase, esquemas, aplicarSiguiente } = opciones;
  const excepciones = opciones.excepciones ?? [];
  const base = migraciones.indexOf(ultimaBase);
  if (base < 0) {
    throw new Error(
      `La migración de partida ${ultimaBase} no está en la cadena (${migraciones.join(", ")}).`,
    );
  }
  for (const e of excepciones) {
    if (!e.migracion || !e.objeto || !e.motivo.trim()) {
      throw new Error("Cada excepción necesita migración, objeto y motivo.");
    }
  }
  if (esquemas.includes(ESQUEMA_PROTECCION)) {
    throw new Error(`El esquema ${ESQUEMA_PROTECCION} está reservado.`);
  }

  const aplicar = async (esperada: string) => {
    const aplicada = await aplicarSiguiente();
    if (aplicada !== esperada) {
      throw new Error(
        `Se esperaba aplicar la migración ${esperada} y se aplicó ${aplicada ?? "ninguna"}.`,
      );
    }
    const nuevos = (await esquemasLegacy(cliente)).filter((e) => !legacyPrevios.includes(e));
    if (nuevos.length > 0) {
      throw new Error(
        `Migración ${esperada}, objeto ${nuevos.join(", ")}: una migración de la web no crea un esquema \`*_legacy\`; es de Access y está certificado.`,
      );
    }
  };

  const cliente = new pg.Client({ connectionString: opciones.url });
  await cliente.connect();
  const legacyPrevios = await esquemasLegacy(cliente);
  const problemas: string[] = [];
  const usadas = new Set<ExcepcionCheck>();
  const comprobadas: string[] = [];
  try {
    for (const nombre of migraciones.slice(0, base + 1)) await aplicar(nombre);

    for (const nombre of migraciones.slice(base + 1)) {
      const antes = await tomarInstantanea(cliente, esquemas);
      await proteger(cliente, antes.tablas);
      try {
        await aplicar(nombre);
      } catch (error) {
        const filas = new RegExp(`${MARCA_FILAS} (\\w+) (\\S+)`).exec(textoDe(error));
        if (!filas) throw error;
        problemas.push(
          `Migración ${nombre}, objeto ${filas[2]}: ${filas[1]} sobre una tabla que ya existía; las migraciones no borran filas ni vacían tablas.`,
        );
        // La migración se ha deshecho: no se puede seguir encadenando las siguientes.
        break;
      } finally {
        await retirar(cliente);
      }
      comprobadas.push(nombre);
      const despues = await tomarInstantanea(cliente, esquemas);
      for (const f of compararInstantaneas(antes, despues)) {
        const aceptada = f.check
          ? excepciones.find((e) => e.migracion === nombre && e.objeto === f.objeto)
          : undefined;
        if (aceptada) usadas.add(aceptada);
        else problemas.push(`Migración ${nombre}, objeto ${f.objeto}: ${f.motivo}.`);
      }
    }
  } finally {
    await retirar(cliente).catch(() => {});
    await cliente.end();
  }

  if (problemas.length === 0) {
    for (const e of excepciones) {
      if (!usadas.has(e)) {
        problemas.push(
          `Migración ${e.migracion}, objeto ${e.objeto}: la excepción (${e.motivo}) no corresponde a ningún cambio de un CHECK; retírela de la lista.`,
        );
      }
    }
  }
  if (problemas.length > 0) {
    throw new Error(
      `Las migraciones solo añaden: si algo falla, se publica un arreglo en una migración nueva.\n${problemas.join("\n")}`,
    );
  }
  return { comprobadas };
}
