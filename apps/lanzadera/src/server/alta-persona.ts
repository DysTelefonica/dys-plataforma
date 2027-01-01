import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { type Kysely, sql } from "kysely";
import {
  type AltaPersona,
  type DatosEditables,
  normalizarDatos,
  obligatoriosQueFaltan,
  validarCambios,
} from "../shared/personas.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import type { Database } from "./db.js";
import {
  bloquearEdiciones,
  camposRepetidos,
  rechazoDeCampos,
  resolverResponsable,
} from "./edicion-personas.js";
import { esSi, filaActiva } from "./permisos-legacy.js";
import {
  ADMINISTRADORA,
  CORREO_REPETIDO,
  escribirPermisos,
  exigirAplicacionesConFila,
  Rechazo,
  valoresPorAplicacion,
} from "./permisos-personas.js";
import { insertarPersonaLegacy } from "./seed-datos.js";

const YA_TENIA_PERMISOS =
  "Esa persona ya tiene permisos guardados en Access: regístrela sin permisos y revíselos después.";
const YA_REGISTRADA = "Esa persona ya está registrada en la Lanzadera.";
const YA_EN_LEGACY_CON_DATOS =
  "Esa persona ya tiene datos en la Lanzadera de Access, y no se sustituyen al registrarla. Indique solo el correo, el nombre y los permisos, y modifique los demás datos después.";
const NO_ACTIVA =
  "Esa persona figura en Access, pero no está activa (de baja, bloqueada o sin activar): no se registra de nuevo ni se reactiva desde aquí.";

/** Como en el alta del Access: ese dominio exacto y al menos un punto en lo que va delante. Sin dominio, no se comprueba. */
function errorDeCorreo(correo: string, dominio: string | undefined): { correo?: string } {
  if (dominio === undefined) return {};
  if (correo.endsWith(`@${dominio}`) && correo.slice(0, -dominio.length).includes(".")) return {};
  return { correo: `El correo debe ser corporativo, con el formato nombre.apellido@${dominio}.` };
}

const SIN_DATOS: DatosEditables = {
  nombre: null,
  matricula: null,
  usuarioRed: null,
  telefono: null,
  movil: null,
  responsable: null,
  administrador: false,
  activado: true,
  nuncaCaduca: false,
};
const CAMPOS_OPCIONALES = ["matricula", "usuarioRed", "telefono", "movil", "responsable"] as const;

export type DatosAltaPreparados = {
  correo: string;
  nombre: string;
  permisos: NonNullable<AltaPersona["permisos"]>;
  datos: DatosEditables;
  dados: (typeof CAMPOS_OPCIONALES)[number][];
};

/** Normaliza y valida los campos opcionales de un alta; devuelve errores de campo o los datos listos. */
export function prepararDatosAlta(
  entrada: AltaPersona,
): { ok: true; datos: DatosAltaPreparados } | { ok: false; errores: Record<string, string> } {
  const { correo, nombre, permisos = [] } = entrada;
  const datos = normalizarDatos({
    nombre,
    matricula: entrada.matricula ?? null,
    usuarioRed: entrada.usuarioRed ?? null,
    telefono: entrada.telefono ?? null,
    movil: entrada.movil ?? null,
    responsable: entrada.responsable ?? null,
    administrador: false,
    activado: true,
    nuncaCaduca: false,
  });
  const invalidos = validarCambios(datos, SIN_DATOS);
  // El nombre ya lo ha revisado el esquema, con su mensaje de siempre.
  delete invalidos.nombre;
  if (Object.keys(invalidos).length > 0) {
    return { ok: false, errores: invalidos };
  }
  const dados = CAMPOS_OPCIONALES.filter((c) => datos[c] !== null);
  return { ok: true, datos: { correo, nombre, permisos, datos, dados } };
}

/** Comprueba todas las precondiciones de un alta sin escribir todavía (bloqueando ediciones y el correo). */
export async function comprobarPrecondicionesAlta(
  trx: Kysely<Database>,
  p: DatosAltaPreparados,
  dominioCorreo: string | undefined,
): Promise<{ fila: { correousuario: string } | undefined }> {
  await bloquearEdiciones(trx);
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`alta-persona:${p.correo}`}))`.execute(trx);
  const { rows } = await sql<{
    correousuario: string;
    activado: number;
    fechabaja: Date | null;
    fechabloqueo: Date | null;
    esadministrador: string | null;
  }>`SELECT correousuario, activado, fechabaja, fechabloqueo, esadministrador FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) = lower(btrim(${p.correo}))`.execute(trx);
  if (rows.length > 1) throw new Rechazo(409, CORREO_REPETIDO);
  const fila = rows[0];
  if (fila && !filaActiva(fila)) throw new Rechazo(409, NO_ACTIVA);
  const cuenta = await trx
    .selectFrom("usuarios")
    .select("id")
    .where("email", "=", p.correo)
    .executeTakeFirst();
  if (cuenta) throw new Rechazo(409, YA_REGISTRADA);
  if (p.permisos.length > 0 && fila && esSi(fila.esadministrador)) {
    throw new Rechazo(409, ADMINISTRADORA);
  }
  if (fila && p.dados.length > 0) throw new Rechazo(409, YA_EN_LEGACY_CON_DATOS);
  if (!fila) {
    const errores = {
      ...errorDeCorreo(p.correo, dominioCorreo),
      ...obligatoriosQueFaltan(p.datos),
    };
    if (Object.keys(errores).length > 0) throw rechazoDeCampos(400, errores);
    // Como al modificar: el nombre, la matrícula y el usuario de red no se repiten.
    const repetidos = await camposRepetidos(trx, p.correo, p.datos, () => true);
    if (Object.keys(repetidos).length > 0) throw rechazoDeCampos(409, repetidos);
    await resolverResponsable(trx, p.correo, p.datos, { responsable: null, usuarioRed: null });
  }
  if (p.permisos.length > 0) {
    await exigirAplicacionesConFila(
      trx,
      p.permisos.map((a) => a.idAplicacion),
    );
  }
  const guardados = await valoresPorAplicacion(trx, fila?.correousuario ?? p.correo);
  if (p.permisos.some((a) => guardados.has(a.idAplicacion))) {
    throw new Rechazo(409, YA_TENIA_PERMISOS);
  }
  return { fila };
}

/**
 * Registra una persona en `lanzadera.usuarios`, en `lanzadera_legacy.tbusuariosaplicaciones` (si no estaba) y sus
 * permisos iniciales, dentro de la transacción de quien llama.
 */
export async function registrarPersonaEnBd(
  trx: Kysely<Database>,
  p: {
    alta: DatosAltaPreparados;
    actorId: number;
    /** El de la persona conectada: queda en las observaciones de la fila, como en el Access. */
    actorCorreo: string;
    momento: Date;
    dominioCorreo: string | undefined;
    asistenteId?: number;
  },
): Promise<number> {
  const { alta, actorId, momento, asistenteId } = p;
  // Nadie conoce esta contraseña: la persona elegirá la suya con el enlace.
  const inutilizable = await hash(randomBytes(32).toString("base64url"));
  const { fila } = await comprobarPrecondicionesAlta(trx, alta, p.dominioCorreo);
  if (!fila) {
    await insertarPersonaLegacy(trx, {
      correo: alta.correo,
      nombre: alta.nombre,
      esAdministrador: false,
      permisosAsignados: 0,
      fechaAlta: momento,
      // Literal del Access, con esa misma redacción.
      observaciones: `Usuario dado de Registrar por ${p.actorCorreo}`,
      datos: alta.datos,
    });
  }
  const { id } = await trx
    .insertInto("usuarios")
    .values({
      email: alta.correo,
      nombre: alta.nombre,
      cargo: "",
      password_hash: inutilizable,
      contrasena_desde: momento,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await anotarAdministracion(trx, {
    momento,
    actorId,
    accion: "persona_registrada",
    sujetoId: id,
    // Los nombres de los datos dados, nunca sus valores.
    detalle: {
      filaLegacy: fila ? "existente" : "creada",
      ...(alta.dados.length > 0 ? { campos: alta.dados } : {}),
      ...(asistenteId !== undefined ? { asistenteId } : {}),
    },
  });
  for (const { idAplicacion, permisos: nuevo } of alta.permisos) {
    await escribirPermisos(trx, {
      momento,
      actorId,
      sujetoId: id,
      correo: fila?.correousuario ?? alta.correo,
      idAplicacion,
      anterior: null,
      nuevo,
      asistenteId,
    });
  }
  return id;
}
