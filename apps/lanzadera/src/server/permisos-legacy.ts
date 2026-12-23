import { type Kysely, sql } from "kysely";
import type { PermisosAplicacion } from "../shared/permisos.js";
import type { Database } from "./db.js";

export type PermisosLegacy = { idAplicacion: number; permisos: PermisosAplicacion };

type Fila = {
  idaplicacion: number;
  esusuarioadministrador: string | null;
  esusuariocalidad: string | null;
  esusuarioeconomia: string | null;
  esusuariosecretaria: string | null;
  esusuariotecnico: string | null;
  esusuariosinacceso: string | null;
  esusuariocalidadavisos: string | null;
};

/** Access los guarda como texto («Sí», «No» o sin valor) y los compara sin distinguir mayúsculas. */
const esSi = (valor: string | null): boolean => valor?.toLowerCase() === "sí";

/**
 * Permisos de una persona en cada aplicación, tal como están en el legacy. Solo lee. Que haya una
 * fila no significa que la persona pueda entrar: puede llevar `EsUsuarioSinAcceso` o ningún permiso.
 */
export async function permisosLegacyDe(
  db: Kysely<Database>,
  correo: string,
): Promise<PermisosLegacy[]> {
  const { rows } = await sql<Fila>`
    SELECT idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia,
           esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos
    FROM lanzadera_legacy.tbusuariosaplicacionespermisos
    WHERE lower(correousuario) = lower(${correo})
    ORDER BY idaplicacion`.execute(db);
  return rows.map((f) => ({
    idAplicacion: f.idaplicacion,
    permisos: {
      EsUsuarioAdministrador: esSi(f.esusuarioadministrador),
      EsUsuarioCalidad: esSi(f.esusuariocalidad),
      EsUsuarioEconomia: esSi(f.esusuarioeconomia),
      EsUsuarioSecretaria: esSi(f.esusuariosecretaria),
      EsUsuarioTecnico: esSi(f.esusuariotecnico),
      EsUsuarioSinAcceso: esSi(f.esusuariosinacceso),
      EsUsuarioCalidadAvisos: esSi(f.esusuariocalidadavisos),
    },
  }));
}
