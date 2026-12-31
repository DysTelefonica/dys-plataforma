import type { Kysely } from "kysely";
import type { PersonaQueUsa } from "../shared/aplicaciones.js";
import type { Database } from "./db.js";
import { activasLegacy } from "./permisos-legacy.js";
import { type PlazosSesion, sesionVigente } from "./sesiones.js";
import { modoDe } from "./suplantacion.js";

/**
 * Quién usa una aplicación: las personas con una sesión que el servidor aceptaría ahora y que han entrado en ella por la
 * puerta, cada una una vez y la entrada más reciente primero. Es siempre quien ha iniciado la sesión; la persona vista
 * solo se nombra, y mientras dura la suplantación con la que se entró. Los tokens no dejan entrada: no cuentan. Solo lee.
 */
export async function personasQueUsan(
  db: Kysely<Database>,
  clave: string,
  ahora: Date,
  plazos: PlazosSesion,
): Promise<PersonaQueUsa[]> {
  const filas = await db
    .selectFrom("sesiones as s")
    .innerJoin("entradas_aplicacion as e", "e.sesion_id", "s.id")
    .innerJoin("usuarios as u", "u.id", "s.usuario_id")
    .leftJoin("suplantaciones as p", (j) =>
      j
        .onRef("p.id", "=", "s.suplantacion_id")
        .onRef("p.id", "=", "e.suplantacion_id")
        .on("p.fin_real", "is", null)
        .on("p.fin_previsto", ">", ahora),
    )
    .leftJoin("usuarios as v", "v.id", "p.sujeto_id")
    .select(["u.email", "u.nombre", "e.momento", "p.modo_actuar_desde", "v.nombre as vista"])
    .where(sesionVigente(ahora, plazos))
    .where("e.aplicacion", "=", clave)
    .where("e.resultado", "=", "entrada")
    // La de una suplantación ya terminada no es suya: entró con el acceso de la persona vista.
    .where((eb) => eb.or([eb("e.suplantacion_id", "is", null), eb("p.id", "is not", null)]))
    .orderBy("e.momento", "desc")
    .orderBy("e.id", "desc")
    .execute();
  const activas = await activasLegacy(db, [...new Set(filas.map((f) => f.email))]);
  const personas = new Map<string, PersonaQueUsa>();
  for (const f of filas) {
    if (!activas.has(f.email.toLowerCase())) continue;
    const persona = personas.get(f.email) ?? {
      nombre: f.nombre,
      correo: f.email,
      ultimaEntrada: f.momento.toISOString(),
      suplantacion: null,
    };
    if (f.vista !== null) persona.suplantacion ??= { modo: modoDe(f), nombre: f.vista };
    personas.set(f.email, persona);
  }
  return [...personas.values()];
}
