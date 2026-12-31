import { type Kysely, type RawBuilder, sql } from "kysely";
import { ESTADOS_IMPORTACION_TERMINALES } from "../../shared/e2e-gestor.js";
import type { Database } from "../db.js";
import {
  type Aplicacion,
  type DependenciasExternas,
  type ExpedienteConsultado,
  type PuertoDependenciasExternas,
  type PuertoUsoExpediente,
  type UsoAplicacion,
  UsoNoComprobable,
} from "./puerto.js";

/**
 * Adaptador real del puerto de dependencias externas (EXP-130, odd/tasks/eliminar-dependencias.md S1-S3): lee
 * las tablas de las otras aplicaciones vivas, que están en el mismo PostgreSQL en sus esquemas `*_legacy` y a
 * las que el rol de la web solo necesita `SELECT` (scripts/cert/grants-web.sql). Esta lectura es la defensa contra
 * borrar un expediente en uso (la clave ajena de la réplica 0020 es la segunda: véase `eliminar.ts`).
 *
 * No se leen `agedys_legacy.tbexpedientesanualidades` ni `agedys_legacy.tbexpedientescodigocompras` (son tablas de
 * Expedientes; las de AGEDYS son copias viejas) ni `hpst_legacy.tbusuariosentidades` (congelada): no bloquean la baja.
 *
 * Cada entrada de `USOS` es una tabla con la columna del id del expediente y, donde el Access compara por código,
 * la columna con `CodExp` o `CodS4H`:
 *  - Paridad con el Access (`getDPDsParaExpediente`, `getGestionesDeRiesgoParaExpediente`, `getHPSParaExpediente`
 *    y `getNCParaExpediente`, `modules/FUNCIONES UTILES.bas:2337-2605`): AGEDYS `tbproyectos.idexpediente`, Riesgos
 *    `tbproyectos.proyecto`, HPS `tbusuarios.idexpediente` y No Conformidades `tbnoconformidades.expediente`. De estas
 *    se lista cada elemento, como el legacy.
 *  - Columnas que el Access no mira (S3), agrupadas por aplicación y solo contadas.
 *
 * Comparación por código: Jet compara texto sin distinguir mayúsculas, así que `lower()` a los dos lados (como el
 * resto de la web). Un código vacío no se compara (el legacy sale si `CodExp = ""`): con `proyecto = ''` acertaría
 * con toda fila de código vacío. No se recorta: el legacy compara el texto tal cual.
 *
 * E2E (Automatización, L4 de odd/tasks/eliminar-dependencias.md, decisión del propietario que sustituye a L3): bloquea
 * solo lo vivo. `TbE2EEnlaces` bloquea con una fila del expediente de `fechabaja` nula (enlace activo) y `TbE2ECola`
 * con una fila de `estadoimportacion` nulo o distinto de los terminales (`ESTADOS_IMPORTACION_TERMINALES`, comparación
 * exacta, L5; la columna `estado` no se usa). Un expediente ya exportado (enlace de baja, cola procesada o fallida) se
 * elimina y su histórico queda en esas tablas, que Eliminar no toca (como el legacy) y no tienen clave ajena. El
 * recuento solo cuenta las filas vivas.
 */

type Uso = {
  aplicacion: Aplicacion;
  tabla: string;
  /** Columna con el id del expediente. */
  id: string;
  /** Qué filas cuentan como en uso, si no todas: el histórico de E2E no bloquea (L4). */
  vivo?: RawBuilder<boolean>;
  /** Cómo cuenta el Access las filas de esta tabla, en singular y en plural, cuando las da por separado. */
  unidad?: readonly [string, string];
  /** Columna con CodExp o CodS4H, solo donde el Access compara por código. */
  codigo?: string;
  /** Lo que lista el Access de esta tabla: la lista del puerto, por qué columna acierta, el texto y el orden. */
  acceso?: {
    lista: keyof DependenciasExternas;
    por: "id" | "codigo";
    texto: string;
    orden: string;
  };
};

const USOS: readonly Uso[] = [
  {
    aplicacion: "AGEDYS",
    tabla: "agedys_legacy.tbproyectos",
    id: "idexpediente",
    acceso: { lista: "dpds", por: "id", texto: "codproyectos", orden: "id_proyectos" },
  },
  { aplicacion: "AGEDYS", tabla: "agedys_legacy.tbfacturascliente", id: "idexpediente" },
  { aplicacion: "AGEDYS", tabla: "agedys_legacy.tbgtvcontratosexpedientes", id: "idexpediente" },
  {
    aplicacion: "Gestión de Riesgos",
    tabla: "gestion_riesgos_legacy.tbproyectos",
    id: "idexpediente",
    codigo: "proyecto",
    acceso: {
      lista: "gestionesDeRiesgo",
      por: "codigo",
      texto: "idproyecto::text",
      orden: "idproyecto",
    },
  },
  {
    aplicacion: "HPS",
    tabla: "hpst_legacy.tbusuarios",
    id: "idexpediente",
    acceso: {
      lista: "usuariosHps",
      por: "id",
      texto:
        "coalesce(nombre, '') || ' ' || coalesce(apellido_1, '') || ' ' || coalesce(apellido_2, '')",
      orden: "id",
    },
  },
  { aplicacion: "HPS", tabla: "hpst_legacy.tbusuarioshistoricos", id: "idexpediente" },
  { aplicacion: "HPS", tabla: "hpst_legacy.tbusuariossubcontratas", id: "idexpediente" },
  {
    aplicacion: "No Conformidades",
    tabla: "noconformidades_legacy.tbnoconformidades",
    id: "idexpediente",
    codigo: "expediente",
    acceso: {
      lista: "noConformidades",
      por: "codigo",
      texto: "codigonoconformidad",
      orden: "idnoconformidad",
    },
  },
  {
    aplicacion: "Solicitudes HPS",
    tabla: "solicitudes_hps_legacy.tbsolicitudes",
    id: "idexpediente",
  },
  // Condor (EXP-130, odd/tasks/eliminar-condor.md S1 y S3): solo por id y contado; no es una de las cuatro del Access.
  { aplicacion: "Condor", tabla: "condor_legacy.tbsolicitudes", id: "idexpediente" },
  { aplicacion: "Condor", tabla: "condor_legacy.tbpeticionessub", id: "idexpediente" },
  {
    aplicacion: "Automatización",
    tabla: "expedientes_legacy.tbe2eenlaces",
    id: "idexpediente",
    vivo: sql<boolean>`fechabaja IS NULL`,
    unidad: ["enlace E2E activo", "enlaces E2E activos"],
  },
  {
    aplicacion: "Automatización",
    tabla: "expedientes_legacy.tbe2ecola",
    id: "idexpediente",
    vivo: sql<boolean>`(estadoimportacion IS NULL OR estadoimportacion NOT IN (${sql.join(
      ESTADOS_IMPORTACION_TERMINALES,
    )}))`,
    unidad: ["exportación E2E pendiente", "exportaciones E2E pendientes"],
  },
];

/** Los códigos con los que otras aplicaciones conocen al expediente, sin los vacíos ni los repetidos. */
const codigosDe = (e: ExpedienteConsultado) => [
  ...new Set([e.codExp, e.codS4H].filter((c) => c !== "")),
];

type Lectura = { filas: number; elementos: string[] };

/**
 * Lee una tabla: cuántas filas usan el expediente (una fila que acierta por id y por código cuenta una vez) y, si
 * el Access la mira, el texto de cada elemento que el Access lista. Con `soloAcceso` solo lee lo que el Access mira.
 */
async function leer(
  ejecutor: Kysely<Database>,
  uso: Uso,
  e: ExpedienteConsultado,
  soloAcceso: boolean,
): Promise<Lectura> {
  const porId = sql<boolean>`${sql.ref(uso.id)} = ${e.id}`;
  const codigos = codigosDe(e);
  const porCodigo: RawBuilder<boolean> | null =
    uso.codigo && codigos.length > 0
      ? sql<boolean>`lower(${sql.ref(uso.codigo)}) IN (${sql.join(codigos.map((c) => sql`lower(${c})`))})`
      : null;
  const acceso = uso.acceso;
  try {
    if (!acceso) {
      const { rows } = await sql<{
        n: number;
      }>`SELECT count(*)::int AS n FROM ${sql.table(uso.tabla)}
        WHERE ${porId}${uso.vivo ? sql` AND ${uso.vivo}` : sql``}`.execute(ejecutor);
      return { filas: rows[0]?.n ?? 0, elementos: [] };
    }
    // Sin código válido, ninguna fila acierta por código: `false`, no «todas».
    const paridad = (acceso.por === "id" ? porId : porCodigo) ?? sql<boolean>`false`;
    const donde = soloAcceso
      ? paridad
      : sql`(${porId}${porCodigo ? sql` OR ${porCodigo}` : sql``})`;
    // El Access lista primero lo que acierta por CodExp y después por CodS4H.
    const porCodExp =
      acceso.por === "codigo" && e.codExp !== ""
        ? sql`CASE WHEN lower(${sql.ref(uso.codigo as string)}) = lower(${e.codExp}) THEN 0 ELSE 1 END`
        : sql`0::int`;
    const { rows } = await sql<{ texto: string; acierta: boolean }>`
      SELECT ${sql.raw(acceso.texto)} AS texto, ${paridad} AS acierta FROM ${sql.table(uso.tabla)}
      WHERE ${donde} ORDER BY ${porCodExp}, ${sql.ref(acceso.orden)}`.execute(ejecutor);
    return { filas: rows.length, elementos: rows.filter((r) => r.acierta).map((r) => r.texto) };
  } catch (error) {
    throw new UsoNoComprobable(uso.aplicacion, uso.tabla, error);
  }
}

/**
 * El adaptador real, sobre la conexión de la web. `de` da las cuatro listas del Access (lo que consulta Registrar
 * al quitar AGEDYS) y `usos` el recuento por aplicación de todas las tablas (lo que consulta Eliminar, con su
 * transacción).
 */
export function crearAdaptadorDependencias(
  db: Kysely<Database>,
): PuertoDependenciasExternas & PuertoUsoExpediente {
  return {
    async de(expediente) {
      const salida: DependenciasExternas = {
        dpds: [],
        gestionesDeRiesgo: [],
        usuariosHps: [],
        noConformidades: [],
      };
      for (const uso of USOS) {
        if (!uso.acceso) continue;
        salida[uso.acceso.lista] = (await leer(db, uso, expediente, true)).elementos;
      }
      return salida;
    },

    async usos(expediente, ejecutor) {
      const porAplicacion = new Map<Aplicacion, UsoAplicacion>();
      for (const uso of USOS) {
        const { filas, elementos } = await leer(ejecutor, uso, expediente, false);
        if (filas === 0) continue;
        const actual = porAplicacion.get(uso.aplicacion) ?? {
          aplicacion: uso.aplicacion,
          filas: 0,
          elementos: [],
        };
        actual.filas += filas;
        actual.elementos.push(...elementos);
        if (uso.unidad) actual.elementos.push(`${filas} ${uso.unidad[filas === 1 ? 0 : 1]}`);
        porAplicacion.set(uso.aplicacion, actual);
      }
      return [...porAplicacion.values()];
    },
  };
}
