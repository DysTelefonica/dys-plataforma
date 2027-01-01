import type { Kysely, Selectable } from "kysely";
import type { Database } from "./db.js";
import { fechaIso } from "./publicabilidad.js";
import { calcularFechaMaxProximaPublicacion } from "./riesgos-logica.js";

/**
 * Maximum next publication date of a project (`GR-153`). The planned end is read from its
 * expediente (`Proyecto.cls:321`): `tbproyectos.fechaprevistacierre` is a copy that gets outdated.
 */
export async function calcularFechaMaximaProyecto(
  db: Kysely<Database>,
  datos: {
    proyecto: Pick<
      Selectable<Database["gestion_riesgos_legacy.tbproyectos"]>,
      "idexpediente" | "fechacierre" | "fecharegistroinicial"
    >;
    ultimaPublicacion: Date | null | undefined;
    ultimoCambio: Date | null | undefined;
    hoyIso: string;
  },
): Promise<string | null> {
  const expediente = await db
    .selectFrom("expedientes_legacy.tbexpedientes")
    .select("fechafincontrato")
    .where("idexpediente", "=", datos.proyecto.idexpediente)
    .executeTakeFirst();
  return calcularFechaMaxProximaPublicacion({
    fechaCierre: fechaIso(datos.proyecto.fechacierre),
    fechaRegistroInicial: fechaIso(datos.proyecto.fecharegistroinicial),
    fechaUltimaPublicacion: fechaIso(datos.ultimaPublicacion),
    fechaPrevistaCierre: fechaIso(expediente?.fechafincontrato),
    fechaUltimoCambio: fechaIso(datos.ultimoCambio),
    hoyIso: datos.hoyIso,
  });
}
