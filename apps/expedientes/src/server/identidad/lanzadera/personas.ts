import { type Kysely, sql, type Transaction } from "kysely";
import type { Database } from "../../db.js";

export type PersonaDelPase = {
  idLanzadera: number;
  correo: string;
  nombre: string;
  usuarioRed: string | null;
};

/** La persona del pase choca con otra fila de `expedientes.usuarios`: no se adivina cuál es. */
export class ConflictoPersona extends Error {}

/** `id_lanzadera` es un `integer`; el pase admite diez cifras. */
const MAXIMO = 2_147_483_647;
export const cabeEnLaBase = (idLanzadera: number) => idLanzadera <= MAXIMO;

/** El correo imposible de quien ha suplantado sin haber entrado nunca. */
const correoProvisional = (idLanzadera: number) => `lanzadera-${idLanzadera}@pase.invalid`;

/**
 * Condición sobre `expedientes.usuarios` para las listas de personas: fuera la fila provisional ya separada de su
 * persona (`separarProvisional`), que solo se conserva por la auditoría.
 */
export const SIN_SEPARADAS = sql<boolean>`NOT (id_lanzadera IS NULL
  AND email ~ '^lanzadera-[0-9]+@pase[.]invalid$')`;

/** No es un hash: ninguna contraseña lo cumple en el inicio de sesión provisional. */
const SIN_CONTRASENA = "!";

const esDuplicado = (error: unknown) => (error as { code?: unknown } | null)?.code === "23505";

const alta = (p: {
  idLanzadera: number;
  email: string;
  nombre: string;
  usuarioRed: string | null;
}) => ({
  email: p.email,
  nombre: p.nombre,
  usuario_red: p.usuarioRed,
  id_lanzadera: p.idLanzadera,
  // Obligatorias en la tabla; con el pase nadie las lee: los permisos salen de él en cada petición.
  cargo: "",
  perfil: "Consulta" as const,
  password_hash: SIN_CONTRASENA,
});

const COLUMNAS = ["id", "email", "nombre", "usuario_red", "id_lanzadera"] as const;

/** Los `id` de `expedientes.usuarios` de la fila que se queda sin persona y de la que la recibe. */
export type Separadas = { filaProvisional: number; fila: number };

/**
 * Quien suplantó antes de entrar y ya tenía cuenta tiene dos filas: la provisional, con su `id_lanzadera`, y la de
 * su correo, sin él. El `id_lanzadera` pasa a la suya. La provisional no se borra: la auditoría, que es lo único que
 * la señala, sigue diciendo quién fue. Cualquier otro choque es `ConflictoPersona`.
 */
async function separarProvisional(
  db: Kysely<Database>,
  p: { idLanzadera: number; email: string; nombre: string; usuarioRed: string | null },
  alSeparar?: (filas: Separadas) => void,
) {
  const separar = async (trx: Transaction<Database>) => {
    // Siempre en el mismo orden, para que dos entradas a la vez se esperen en vez de bloquearse entre sí.
    const filas = await trx
      .selectFrom("expedientes.usuarios")
      .select(COLUMNAS)
      .where((eb) => eb.or([eb("id_lanzadera", "=", p.idLanzadera), eb("email", "=", p.email)]))
      .orderBy("id")
      .forUpdate()
      .execute();
    const suya = filas.find((f) => f.email === p.email);
    // Otra petición de la misma persona se ha adelantado.
    if (suya?.id_lanzadera === p.idLanzadera) return { suya };
    const provisional = filas.find((f) => f.id_lanzadera === p.idLanzadera);
    if (
      !suya ||
      suya.id_lanzadera !== null ||
      provisional?.email !== correoProvisional(p.idLanzadera)
    ) {
      throw new ConflictoPersona();
    }
    await trx
      .updateTable("expedientes.usuarios")
      .set({ id_lanzadera: null })
      .where("id", "=", provisional.id)
      .execute();
    return {
      suya: await trx
        .updateTable("expedientes.usuarios")
        .set({ nombre: p.nombre, usuario_red: p.usuarioRed, id_lanzadera: p.idLanzadera })
        .where("id", "=", suya.id)
        .returning(COLUMNAS)
        .executeTakeFirstOrThrow(),
      separadas: { filaProvisional: provisional.id, fila: suya.id },
    };
  };
  const { suya, separadas } = await db
    .transaction()
    .execute(separar)
    .catch((error: unknown) => {
      throw esDuplicado(error) ? new ConflictoPersona() : error;
    });
  if (separadas) alSeparar?.(separadas);
  return suya;
}

/**
 * El `id` de la fila propia de la persona del pase, que es la clave ajena de la auditoría, los avisos y
 * el catálogo. Solo escribe si no existe o si algún dato ha cambiado.
 *
 * Por correo solo se enlaza una fila sin `id_lanzadera`; cualquier otro choque es `ConflictoPersona`, salvo el de
 * quien suplantó antes de entrar y ya tenía cuenta (`separarProvisional`). `alSeparar` recibe los `id` de las dos filas.
 */
export async function enlazarPersona(
  db: Kysely<Database>,
  persona: PersonaDelPase,
  alSeparar?: (filas: Separadas) => void,
): Promise<number> {
  const { idLanzadera, nombre } = persona;
  const email = persona.correo.trim().toLowerCase();
  const usuarioRed = persona.usuarioRed?.trim() || null;

  const buscar = async () => {
    const filas = await db
      .selectFrom("expedientes.usuarios")
      .select(COLUMNAS)
      .where((eb) => eb.or([eb("id_lanzadera", "=", idLanzadera), eb("email", "=", email)]))
      .execute();
    const [fila, otra] = filas;
    if (otra) {
      return separarProvisional(db, { idLanzadera, email, nombre, usuarioRed }, alSeparar);
    }
    if (fila && fila.id_lanzadera !== null && fila.id_lanzadera !== idLanzadera) {
      throw new ConflictoPersona();
    }
    return fila;
  };

  let fila = await buscar();
  if (!fila) {
    const nueva = await db
      .insertInto("expedientes.usuarios")
      .values(alta({ idLanzadera, email, nombre, usuarioRed }))
      .onConflict((oc) => oc.doNothing())
      .returning("id")
      .executeTakeFirst();
    if (nueva) return nueva.id;
    // Otra petición de la misma persona se ha adelantado; si no es eso, choca con el usuario de red de otra.
    fila = await buscar();
    if (!fila) throw new ConflictoPersona();
  }
  if (
    fila.id_lanzadera === idLanzadera &&
    fila.email === email &&
    fila.nombre === nombre &&
    fila.usuario_red === usuarioRed
  ) {
    return fila.id;
  }
  try {
    const { numUpdatedRows } = await db
      .updateTable("expedientes.usuarios")
      .set({ email, nombre, usuario_red: usuarioRed, id_lanzadera: idLanzadera })
      .where("id", "=", fila.id)
      .where((eb) => eb.or([eb("id_lanzadera", "=", idLanzadera), eb("id_lanzadera", "is", null)]))
      .executeTakeFirst();
    if (numUpdatedRows === 0n) throw new ConflictoPersona();
  } catch (error) {
    if (esDuplicado(error)) throw new ConflictoPersona();
    throw error;
  }
  return fila.id;
}

/**
 * Igual, para quien suplanta: el pase solo trae su id y su nombre. Si nunca ha entrado, se guarda con un
 * correo imposible, que `enlazarPersona` sustituye cuando entra por sí misma.
 */
export async function enlazarActor(
  db: Kysely<Database>,
  actor: { idLanzadera: number; nombre: string },
): Promise<number> {
  const buscar = () =>
    db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("id_lanzadera", "=", actor.idLanzadera)
      .executeTakeFirst();
  const fila = await buscar();
  if (fila) return fila.id;
  const nueva = await db
    .insertInto("expedientes.usuarios")
    .values(alta({ ...actor, email: correoProvisional(actor.idLanzadera), usuarioRed: null }))
    .onConflict((oc) => oc.doNothing())
    .returning("id")
    .executeTakeFirst();
  const id = nueva?.id ?? (await buscar())?.id;
  if (id === undefined) throw new ConflictoPersona();
  return id;
}
