import { type Kysely, sql } from "kysely";
import type { FichaPersona, Perfil } from "../shared/personas.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import type { Database } from "./db.js";
import { esSi, filaActiva, permisosLegacyDe } from "./permisos-legacy.js";
import { CORREO_REPETIDO, Rechazo } from "./permisos-personas.js";

/** La cuenta de la web de la persona: lo único que se muestra si no tiene fila en el legacy. */
export type Cuenta = { email: string; nombre: string };

const sinEspacios = (valor: string | null): string | null => valor?.trim() || null;

/**
 * Lo que el legacy guarda en `jefedelusuario` es el usuario de red (`usuariored`) de la persona responsable, no su
 * nombre: lo escribe el formulario de datos generales con `Constructor.getUsuario(...).UsuarioRed`
 * (`Form_FormUsuarioDatosGenerales.cls:297-298`) y se vuelve a buscar con `getUsuario(, JefeDelUsuario)`
 * (`Usuario.cls:90`), que compara `LCase(UsuarioRed) = LCase(valor)` (`Constructor.bas:53,70`).
 */
const ES_NOMBRE = /^\p{L}[\p{L}'’.-]*(?: +\p{L}[\p{L}'’.-]*)+$/u;

/**
 * El nombre de la persona responsable. Si el usuario de red no lleva a una única persona, solo se muestra lo
 * guardado cuando es un nombre (letras, al menos dos palabras); un usuario de red o un código no se enseñan.
 */
export async function responsableDe(
  db: Kysely<Database>,
  guardado: string | null,
): Promise<string | null> {
  const valor = sinEspacios(guardado);
  if (!valor) return null;
  const { rows } = await sql<{ nombre: string | null }>`
    SELECT nombre FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(usuariored)) = lower(${valor})`.execute(db);
  const nombre = rows.length === 1 ? sinEspacios(rows[0]?.nombre ?? null) : null;
  return nombre ?? (ES_NOMBRE.test(valor) ? valor : null);
}

/**
 * Los datos de una persona en `tbusuariosaplicaciones`. Solo lee y pide cada columna por su nombre: de las de
 * contraseña, solo si nunca caduca. Con el correo repetido (solo se diferencia en mayúsculas) lanza el mismo rechazo que los permisos; sin
 * fila, devuelve lo de la cuenta y la persona como no activada.
 */
export async function fichaDe(db: Kysely<Database>, cuenta: Cuenta): Promise<FichaPersona> {
  const { rows } = await sql<{
    correousuario: string;
    nombre: string | null;
    matricula: string | null;
    telefono: string | null;
    movil: string | null;
    usuariored: string | null;
    esadministrador: string | null;
    activado: number;
    passwordnuncacaduca: number;
    jefedelusuario: string | null;
    fechaalta: string | null;
    fechabaja: string | null;
    fechabloqueo: string | null;
  }>`
    SELECT correousuario, nombre, matricula, telefono, movil, usuariored, esadministrador, activado,
           jefedelusuario, passwordnuncacaduca,
           to_char(fechaalta, 'YYYY-MM-DD') AS fechaalta,
           to_char(fechabaja, 'YYYY-MM-DD') AS fechabaja,
           to_char(fechabloqueo, 'YYYY-MM-DD') AS fechabloqueo
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) = lower(btrim(${cuenta.email}))`.execute(db);
  if (rows.length > 1) throw new Rechazo(409, CORREO_REPETIDO);
  const fila = rows[0];
  if (!fila) {
    return {
      nombre: cuenta.nombre,
      correo: cuenta.email,
      matricula: null,
      telefono: null,
      movil: null,
      usuarioRed: null,
      administrador: false,
      activado: false,
      nuncaCaduca: false,
      fechaAlta: null,
      fechaBaja: null,
      fechaBloqueo: null,
      responsable: null,
    };
  }
  return {
    nombre: sinEspacios(fila.nombre),
    correo: fila.correousuario.trim(),
    matricula: sinEspacios(fila.matricula),
    telefono: sinEspacios(fila.telefono),
    movil: sinEspacios(fila.movil),
    usuarioRed: sinEspacios(fila.usuariored),
    administrador: esSi(fila.esadministrador),
    // La misma regla que la lista: con baja o con bloqueo (también el que escribe Access) no está activada.
    activado: filaActiva(fila),
    nuncaCaduca: fila.passwordnuncacaduca !== 0,
    fechaAlta: fila.fechaalta,
    fechaBaja: fila.fechabaja,
    fechaBloqueo: fila.fechabloqueo,
    responsable: await responsableDe(db, fila.jefedelusuario),
  };
}

/** La ficha de una persona y sus permisos tal como están guardados en cada aplicación del catálogo (`null`: sin fila). */
export async function perfilDe(db: Kysely<Database>, cuenta: Cuenta): Promise<Perfil> {
  const ficha = await fichaDe(db, cuenta);
  const [permisos, catalogo] = await Promise.all([
    permisosLegacyDe(db, cuenta.email),
    db.selectFrom("aplicaciones").select(["clave", "nombre"]).orderBy("id").execute(),
  ]);
  const idDe = new Map(APLICACIONES_LEGACY.map((a) => [a.clave, a.idaplicacion]));
  const porId = new Map(permisos.map((p) => [p.idAplicacion, p.permisos]));
  return {
    ...ficha,
    aplicaciones: catalogo.flatMap(({ clave, nombre }) => {
      const id = idDe.get(clave);
      return id === undefined ? [] : [{ clave, nombre, permisos: porId.get(id) ?? null }];
    }),
  };
}
