import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import { ALCANCES, type Alcance, alcanceSchema } from "../shared/maquinas.js";
import type { Database } from "./db.js";

/*
 * Alta, rotación, revocación y listado de clientes de la entrada de máquinas. Solo los usa la línea de órdenes
 * del operador del servidor: ninguna ruta HTTP los expone, así que nadie se concede alcances a sí mismo ni a otro.
 */

const DIA_MS = 24 * 60 * 60 * 1000;
/** El secreto de un cliente con `administrar` caduca antes. */
export const DIAS_CON_ADMINISTRAR = 90;
export const DIAS_SIN_ADMINISTRAR = 365;
/** `nombre` admite 90 caracteres: con «IA · » el autor de la columna (200) sobra. */
const NOMBRE_MAX = 90;
const AUTOR_MAX = 100;

export const autorMaquina = (nombre: string) => `IA · ${nombre}`;

export class ErrorClientes extends Error {}

const sinControl = (t: string) => !/\p{Cc}/u.test(t);

export const altaClienteSchema = z
  .object({
    clientId: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9._-]{2,63}$/,
        "El client_id debe tener 3 a 64 caracteres: minúsculas, dígitos, «.», «_» o «-».",
      ),
    nombre: z
      .string()
      .trim()
      .min(1, "Falta el nombre del cliente.")
      .max(NOMBRE_MAX, `El nombre admite como mucho ${NOMBRE_MAX} caracteres.`)
      .refine(sinControl, "El nombre no admite caracteres de control."),
    alcances: z.array(alcanceSchema).min(1, "Hace falta al menos un alcance.").max(ALCANCES.length),
    autorizadoPor: z
      .string()
      .trim()
      .min(1, "Falta quién lo autoriza.")
      .max(AUTOR_MAX, `Quien autoriza admite como mucho ${AUTOR_MAX} caracteres.`)
      .refine(sinControl, "Quien autoriza no admite caracteres de control.")
      .optional(),
  })
  .refine((d) => !d.alcances.includes("administrar") || d.autorizadoPor, {
    message: "El alcance «administrar» exige --autorizado-por <nombre>.",
    path: ["autorizadoPor"],
  });
export type DatosAlta = z.input<typeof altaClienteSchema>;

const nuevoSecreto = () => randomBytes(32).toString("base64url");
const caducidad = (ahora: Date, alcances: readonly Alcance[]) =>
  new Date(
    ahora.getTime() +
      (alcances.includes("administrar") ? DIAS_CON_ADMINISTRAR : DIAS_SIN_ADMINISTRAR) * DIA_MS,
  );

/** Deja constancia de lo hecho, en la misma transacción: sin el secreto ni su hash. */
async function anotar(
  trx: Transaction<Database>,
  tipo: "alta" | "rotar" | "revocar",
  clientId: string,
  momento: Date,
): Promise<void> {
  await trx
    .insertInto("desarrollo.clientes_movimientos")
    .columns(["client_id", "tipo", "alcances", "autorizado_por", "version_secreto", "hecho_en"])
    .expression((eb) =>
      eb
        .selectFrom("desarrollo.clientes")
        .select([
          "client_id",
          eb.val(tipo).as("tipo"),
          "alcances",
          "autorizado_por",
          "version_secreto",
          sql<Date>`${momento}::timestamptz`.as("hecho_en"),
        ])
        .where("client_id", "=", clientId),
    )
    .execute();
}

/** El secreto generado solo se devuelve aquí: la base guarda su hash. */
export type SecretoNuevo = { secreto: string; caducaEn: Date };

export async function altaCliente(
  db: Kysely<Database>,
  ahora: () => Date,
  datos: DatosAlta,
): Promise<SecretoNuevo> {
  const parsed = altaClienteSchema.safeParse(datos);
  if (!parsed.success) {
    throw new ErrorClientes(parsed.error.issues[0]?.message ?? "Datos no válidos.");
  }
  const { clientId, nombre, autorizadoPor } = parsed.data;
  // Sin repetidos y en el orden canónico, que es el del scope del token.
  const alcances = ALCANCES.filter((a) => parsed.data.alcances.includes(a));
  const secreto = nuevoSecreto();
  const momento = ahora();
  const caducaEn = caducidad(momento, alcances);
  const secretoHash = await hash(secreto);
  try {
    await db.transaction().execute(async (trx) => {
      await trx
        .insertInto("desarrollo.clientes")
        .values({
          client_id: clientId,
          nombre,
          secreto_hash: secretoHash,
          alcances,
          autorizado_por: autorizadoPor ?? null,
          secreto_caduca_en: caducaEn,
          creado_en: momento,
          revocado_en: null,
        })
        .execute();
      await anotar(trx, "alta", clientId, momento);
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new ErrorClientes(`El cliente «${clientId}» ya existe.`);
    }
    throw error;
  }
  return { secreto, caducaEn };
}

/**
 * Secreto nuevo (el anterior deja de valer), versión siguiente (los tokens ya emitidos dejan de valer) y
 * caducidad reiniciada. Un cliente revocado no se rota.
 */
export async function rotarCliente(
  db: Kysely<Database>,
  ahora: () => Date,
  clientId: string,
): Promise<SecretoNuevo> {
  const fila = await db
    .selectFrom("desarrollo.clientes")
    .select(["alcances", "revocado_en", "version_secreto"])
    .where("client_id", "=", clientId)
    .executeTakeFirst();
  if (!fila) throw new ErrorClientes(`El cliente «${clientId}» no existe.`);
  if (fila.revocado_en) throw new ErrorClientes(`El cliente «${clientId}» está revocado.`);
  const secreto = nuevoSecreto();
  const momento = ahora();
  const caducaEn = caducidad(momento, fila.alcances);
  const nuevoHash = await hash(secreto);
  await db.transaction().execute(async (trx) => {
    const { numUpdatedRows } = await trx
      .updateTable("desarrollo.clientes")
      .set((eb) => ({
        secreto_hash: nuevoHash,
        version_secreto: eb("version_secreto", "+", 1),
        secreto_caduca_en: caducaEn,
      }))
      .where("client_id", "=", clientId)
      .where("revocado_en", "is", null)
      // Si otra rotación se ha adelantado, esta falla: su secreto no llegaría a valer.
      .where("version_secreto", "=", fila.version_secreto)
      .executeTakeFirstOrThrow();
    if (numUpdatedRows === 0n) {
      throw new ErrorClientes(
        `El cliente «${clientId}» ha cambiado mientras se rotaba: no se ha hecho nada. Compruébelo con «listar».`,
      );
    }
    await anotar(trx, "rotar", clientId, momento);
  });
  return { secreto, caducaEn };
}

/** Revoca solo a este cliente: los demás siguen funcionando. */
export async function revocarCliente(
  db: Kysely<Database>,
  ahora: () => Date,
  clientId: string,
): Promise<void> {
  const momento = ahora();
  await db.transaction().execute(async (trx) => {
    const { numUpdatedRows } = await trx
      .updateTable("desarrollo.clientes")
      .set({ revocado_en: momento })
      .where("client_id", "=", clientId)
      .where("revocado_en", "is", null)
      .executeTakeFirstOrThrow();
    if (numUpdatedRows === 0n) {
      throw new ErrorClientes(`El cliente «${clientId}» no existe o ya estaba revocado.`);
    }
    await anotar(trx, "revocar", clientId, momento);
  });
}

/** Sin el hash del secreto: no sale nunca de la base. */
export const listarClientes = (db: Kysely<Database>) =>
  db
    .selectFrom("desarrollo.clientes")
    .select([
      "client_id",
      "nombre",
      "alcances",
      "autorizado_por",
      "version_secreto",
      "secreto_caduca_en",
      "creado_en",
      "revocado_en",
    ])
    .orderBy("client_id")
    .execute();
