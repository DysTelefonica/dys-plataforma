import { createHash, randomBytes } from "node:crypto";
import { tieneAcceso } from "@dys/identidad/permisos";
import type { Kysely, Transaction } from "kysely";
import { AMBITOS, type AplicacionAmbito, ambitosDe } from "../shared/ambitos.js";
import { MAX_TOKENS_VIVOS, PREFIJO_DYS } from "../shared/tokens.js";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import type { Database } from "./db.js";
import { filasLegacyDe, permisosLegacyDe, personaLegacyDe } from "./permisos-legacy.js";

export const huellaDe = (valor: string) => createHash("sha256").update(valor).digest("hex");

export type MotivoDeRetirada = "propietario" | "administrador" | "contrasena" | "desactivacion";

/**
 * Las aplicaciones del catálogo que se ofrecen a una persona: las que ella abre (`tieneAcceso` en alguna aplicación
 * para el tablero, que es de servicios comunes, como en el pase; en esa aplicación para las demás) y, si administra a
 * todas las personas, también Personas y Permisos. Una persona que no está activa no tiene nada, y una aplicación sin
 * fila en `tbaplicaciones` no se ofrece a nadie, como en el menú. Las partes que la instalación apaga siguen en el
 * catálogo, no disponibles; una aplicación sin ninguna disponible tampoco lo está.
 */
export async function catalogoDe(
  db: Kysely<Database>,
  correo: string,
  apagadas: ReadonlySet<string>,
): Promise<AplicacionAmbito[]> {
  const [persona, filas, sinFila] = await Promise.all([
    personaLegacyDe(db, correo),
    permisosLegacyDe(db, correo),
    aplicacionesSinFila(db),
  ]);
  if (!persona?.activa) return [];
  const permisosDe = new Map(filas.map((f) => [f.idAplicacion, f.permisos]));
  const entra = new Set(
    APLICACIONES_LEGACY.filter((a) => {
      const permisos = permisosDe.get(a.idaplicacion);
      return permisos !== undefined && tieneAcceso(permisos);
    }).map((a) => a.clave),
  );
  const ofrecida = (a: AplicacionAmbito) => {
    if (sinFila.some((s) => s.clave === a.clave)) return false;
    if (a.soloAdministracion) return persona.esAdministrador;
    if (persona.esAdministrador) return true;
    return a.clave === "tablero" ? entra.size > 0 : entra.has(a.clave);
  };
  return AMBITOS.filter(ofrecida).map((a) => {
    const partes = a.partes.map((p) => ({
      ...p,
      disponible: !apagadas.has(`${a.clave}.${p.clave}`),
    }));
    return { ...a, partes, disponible: a.disponible && partes.some((p) => p.disponible) };
  });
}

/**
 * Los ámbitos pedidos, en el orden del catálogo, o `null` si alguno no se puede dar: no está en el catálogo de la
 * persona, no está disponible, el nivel no existe en esa parte, o se repite (también con los dos niveles de una parte,
 * porque cambiar ya incluye leer).
 */
export function validarAmbitos(
  pedidos: readonly string[],
  catalogo: readonly AplicacionAmbito[],
): string[] | null {
  const posibles = new Set(ambitosDe(catalogo, true));
  const partes = new Set<string>();
  for (const ambito of pedidos) {
    if (!posibles.has(ambito) || pedidos.indexOf(ambito) !== pedidos.lastIndexOf(ambito))
      return null;
    const parte = ambito.slice(0, ambito.lastIndexOf(":"));
    if (partes.has(parte)) return null;
    partes.add(parte);
  }
  return ambitosDe(catalogo).filter((a) => pedidos.includes(a));
}

/**
 * Crea el token de una persona. Se llama dentro de la transacción de su confirmación, con su fila de `usuarios`
 * bloqueada: así dos altas a la vez no pasan del máximo. Devuelve `null` si ya tiene todos los que puede tener. El
 * valor solo existe en lo que devuelve; la base guarda su SHA-256 y cómo empieza.
 */
export async function crearToken(
  trx: Transaction<Database>,
  datos: { usuarioId: number; nombre: string; dias: number; ambitos: string[]; ahora: Date },
): Promise<{
  id: number;
  valor: string;
  principio: string;
  creadoEn: Date;
  caducaEn: Date;
} | null> {
  const { usuarioId, nombre, dias, ambitos, ahora } = datos;
  const { vivos } = await trx
    .selectFrom("tokens_personales")
    .select((eb) => eb.fn.countAll<string>().as("vivos"))
    .where("usuario_id", "=", usuarioId)
    .where("retirado_en", "is", null)
    .where("caduca_en", ">", ahora)
    .executeTakeFirstOrThrow();
  if (Number(vivos) >= MAX_TOKENS_VIVOS) return null;

  const valor = `${PREFIJO_DYS}${randomBytes(32).toString("base64url")}`;
  const principio = valor.slice(PREFIJO_DYS.length, PREFIJO_DYS.length + 4);
  const caducaEn = new Date(ahora.getTime() + dias * 86_400_000);
  const { id } = await trx
    .insertInto("tokens_personales")
    .values({
      usuario_id: usuarioId,
      nombre,
      huella: huellaDe(valor),
      principio,
      ambitos,
      creado_en: ahora,
      caduca_en: caducaEn,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await anotarAdministracion(trx, {
    momento: ahora,
    actorId: usuarioId,
    accion: "token_creado",
    sujetoId: usuarioId,
    detalle: { tokenId: id, ambitos, caducaEn: caducaEn.toISOString(), motivo: "creacion" },
  });
  return { id, valor, principio, creadoEn: ahora, caducaEn };
}

type Retirado = { id: number; ambitos: string[]; caduca_en: Date };

const anotarRetirada = (
  trx: Kysely<Database>,
  token: Retirado,
  { usuarioId, actorId, ahora, motivo }: DatosRetirada,
) =>
  anotarAdministracion(trx, {
    momento: ahora,
    actorId,
    accion: "token_retirado",
    sujetoId: usuarioId,
    detalle: {
      tokenId: token.id,
      ambitos: token.ambitos,
      caducaEn: token.caduca_en.toISOString(),
      motivo,
    },
  });

type DatosRetirada = {
  /** De quién es el token. */
  usuarioId: number;
  /** Quién lo retira; `null` si se retira solo al fijar la contraseña con un enlace. */
  actorId: number | null;
  ahora: Date;
  motivo: MotivoDeRetirada;
};

/**
 * Retira el token si sigue vivo y lo anota. Retirar uno ya retirado o caducado no hace nada. Se llama con la fila del token
 * bloqueada. La fila nunca se borra.
 */
export async function retirarToken(
  trx: Kysely<Database>,
  tokenId: number,
  datos: DatosRetirada,
): Promise<void> {
  const token = await trx
    .updateTable("tokens_personales")
    .set({ retirado_en: datos.ahora, retirado_por: datos.actorId })
    .where("id", "=", tokenId)
    .where("retirado_en", "is", null)
    .where("caduca_en", ">", datos.ahora)
    .returning(["id", "ambitos", "caduca_en"])
    .executeTakeFirst();
  if (token) await anotarRetirada(trx, token, datos);
}

/**
 * Retira todos los tokens vivos de una persona, uno a uno en la auditoría. Se llama con su fila de `usuarios`
 * bloqueada, dentro de la transacción en la que cambia su contraseña.
 */
export async function retirarTokensDe(
  trx: Kysely<Database>,
  usuarioId: number,
  datos: Omit<DatosRetirada, "usuarioId">,
): Promise<void> {
  const retirados = await trx
    .updateTable("tokens_personales")
    .set({ retirado_en: datos.ahora, retirado_por: datos.actorId })
    .where("usuario_id", "=", usuarioId)
    .where("retirado_en", "is", null)
    .where("caduca_en", ">", datos.ahora)
    .returning(["id", "ambitos", "caduca_en"])
    .execute();
  for (const token of retirados.sort((a, b) => a.id - b.id)) {
    await anotarRetirada(trx, token, { ...datos, usuarioId });
  }
}

/**
 * Una persona que Access ha desactivado o bloqueado: se retiran sus tokens vivos, anotando cada uno en la auditoría,
 * la primera vez que se intenta usar uno. **Solo con exactamente una fila suya en Access y esa fila inactiva o
 * bloqueada**: sin fila o con varias (una réplica que se está recargando, un correo repetido) no se sabe nada, y retirar
 * es irreversible. Su fila de `usuarios` va antes que sus tokens, el mismo orden que al cambiar la contraseña, al
 * desactivarla desde la web y al crear un token: nadie espera a nadie para siempre. Con la fila bloqueada se vuelve a
 * mirar el legacy: si ha cambiado mientras tanto, no se retira nada. Con varias peticiones a la vez, solo la primera
 * retira y anota. Devuelve si lo ha hecho.
 */
export async function retirarTokensDeDesactivada(
  db: Kysely<Database>,
  usuarioId: number,
  correo: string,
  ahora: Date,
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    await trx.selectFrom("usuarios").select("id").where("id", "=", usuarioId).forUpdate().execute();
    if ((await filasLegacyDe(trx, correo)) !== 1) return false;
    if ((await personaLegacyDe(trx, correo))?.activa !== false) return false;
    await retirarTokensDe(trx, usuarioId, { ahora, actorId: null, motivo: "desactivacion" });
    return true;
  });
}
