import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  type BajaVista,
  type CampoDatos,
  type DatosEditables,
  type DatosPedidos,
  type ErroresDatos,
  MENSAJE_RESPONSABLE_PROPIO,
  MENSAJES_DATOS,
  normalizarDatos,
  sinEspacios,
  validarDatos,
} from "../shared/personas.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import type { Database } from "./db.js";
import { esSi, filaActiva, horaDeMadrid } from "./permisos-legacy.js";
import { CORREO_REPETIDO, Rechazo } from "./permisos-personas.js";
import { retirarTokensDe } from "./tokens.js";

const SIN_FILA = "Esa persona no figura en el legacy: no se pueden modificar sus datos desde aquí.";
export const CAMBIADOS =
  "Los datos de esta persona han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.";
const PROPIA_ADMINISTRACION = "No puede cambiar su propia condición de administrador global.";
const PROPIA_ACTIVACION = "No puede cambiar su propia activación.";
const ULTIMA_ADMINISTRADORA =
  "Es la última persona administradora global activa: no se le puede quitar la administración ni desactivarla.";
const CON_BAJA =
  "Esa persona tiene fecha de baja en el legacy: solo se reactiva desde su ficha, en la Lanzadera, confirmando esa fecha.";
const REPETIDOS = {
  nombre: "Ya hay otra persona con ese nombre.",
  usuarioRed: "Ya hay otra persona con ese usuario de red.",
  matricula: "Ya hay otra persona con esa matrícula.",
} as const;

type Fila = {
  correousuario: string;
  nombre: string | null;
  matricula: string | null;
  usuariored: string | null;
  telefono: string | null;
  movil: string | null;
  jefedelusuario: string | null;
  esadministrador: string | null;
  activado: number;
  passwordnuncacaduca: number;
  fechabaja: Date | null;
  fechabloqueo: Date | null;
  /** La fecha de baja como «año-mes-día», para enseñarla. */
  fechabaja_texto: string | null;
  /** La fecha de bloqueo como «año-mes-día», para enseñarla. */
  fechabloqueo_texto: string | null;
  /** Lo que decide si puede entrar, con las fechas completas: lo que se anota al reactivarla. */
  acceso: { activado: number; fechabloqueo: string | null; fechabaja: string | null };
};
const COLUMNAS = sql`correousuario, nombre, matricula, usuariored, telefono, movil, jefedelusuario,
  esadministrador, activado, passwordnuncacaduca, fechabaja, fechabloqueo,
  to_char(fechabaja, 'YYYY-MM-DD') AS fechabaja_texto,
  to_char(fechabloqueo, 'YYYY-MM-DD') AS fechabloqueo_texto,
  json_build_object('activado', activado, 'fechabloqueo', fechabloqueo, 'fechabaja', fechabaja) AS acceso`;

/** Lo que se puede editar de una fila, tal como lo guarda el legacy y como se compara y se muestra. */
export const datosDeFila = (f: Fila): DatosEditables => ({
  nombre: sinEspacios(f.nombre),
  matricula: sinEspacios(f.matricula),
  usuarioRed: sinEspacios(f.usuariored),
  telefono: sinEspacios(f.telefono),
  movil: sinEspacios(f.movil),
  responsable: sinEspacios(f.jefedelusuario),
  administrador: esSi(f.esadministrador),
  // Access bloquea escribiendo `fechabloqueo` y puede dejar `activado` en -1: quien no puede entrar no está activada.
  activado: filaActiva(f),
  nuncaCaduca: f.passwordnuncacaduca !== 0,
});

/**
 * La fila de la persona en `tbusuariosaplicaciones`, localizada por el correo de su cuenta. Con `bloquear`, la
 * deja bloqueada hasta el final de la transacción. Sin fila o con el correo repetido, lanza el rechazo.
 */
export async function filaDe(
  db: Kysely<Database>,
  correo: string,
  bloquear = false,
): Promise<Fila> {
  const { rows } = await sql<Fila>`
    SELECT ${COLUMNAS} FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) = lower(btrim(${correo}))
    ${bloquear ? sql`FOR UPDATE` : sql``}`.execute(db);
  if (rows.length > 1) throw new Rechazo(409, CORREO_REPETIDO);
  const fila = rows[0];
  if (!fila) throw new Rechazo(409, SIN_FILA);
  return fila;
}

/** Las personas con cuenta en la web y usuario de red que se pueden elegir como responsables de otra. */
export async function candidatosResponsable(
  db: Kysely<Database>,
  correoPropio: string,
): Promise<{ usuarioRed: string; nombre: string }[]> {
  const { rows } = await sql<{ usuariored: string; nombre: string | null }>`
    SELECT btrim(l.usuariored) AS usuariored, l.nombre
    FROM lanzadera_legacy.tbusuariosaplicaciones l
    JOIN lanzadera.usuarios u ON lower(btrim(u.email)) = lower(btrim(l.correousuario))
    WHERE btrim(coalesce(l.usuariored, '')) <> ''
      AND lower(btrim(l.correousuario)) <> lower(btrim(${correoPropio}))
    ORDER BY l.nombre, l.usuariored`.execute(db);
  return rows.map((r) => ({
    usuarioRed: r.usuariored,
    nombre: sinEspacios(r.nombre) ?? r.usuariored,
  }));
}

/**
 * Deja en `nuevo.responsable` el usuario de red, con su grafía guardada, de la persona elegida entre las registradas
 * con usuario de red; con otro texto, o con la propia persona, lanza el rechazo del campo. Sirve a la edición y al
 * alta (en el alta, `antes` no tiene ni responsable ni usuario de red).
 */
export async function resolverResponsable(
  trx: Kysely<Database>,
  correoPropio: string,
  nuevo: DatosEditables,
  antes: Pick<DatosEditables, "responsable" | "usuarioRed">,
): Promise<void> {
  if (nuevo.responsable === null) return;
  if (igualesSinMayusculas(nuevo.responsable, antes.responsable)) {
    // Solo cambian las mayúsculas: sigue siendo la misma persona.
    nuevo.responsable = antes.responsable;
    return;
  }
  if (
    igualesSinMayusculas(nuevo.responsable, antes.usuarioRed) ||
    igualesSinMayusculas(nuevo.responsable, nuevo.usuarioRed)
  ) {
    throw rechazoDeCampos(400, { responsable: MENSAJE_RESPONSABLE_PROPIO });
  }
  const elegida = (await candidatosResponsable(trx, correoPropio)).find((c) =>
    igualesSinMayusculas(c.usuarioRed, nuevo.responsable),
  );
  if (!elegida) throw rechazoDeCampos(400, { responsable: MENSAJES_DATOS.responsable });
  // Lo que se guarda es el usuario de red de esa persona, con su grafía.
  nuevo.responsable = elegida.usuarioRed;
}

/** Los campos de texto cuyo valor guardado deja de ser el mismo, en el orden de la pantalla. */
const CAMPOS_DE_DATOS = [
  "nombre",
  "matricula",
  "usuarioRed",
  "telefono",
  "movil",
  "responsable",
] as const;

const COLUMNA: Record<(typeof CAMPOS_DE_DATOS)[number], string> = {
  nombre: "nombre",
  matricula: "matricula",
  usuarioRed: "usuariored",
  telefono: "telefono",
  movil: "movil",
  responsable: "jefedelusuario",
};

const igualesSinMayusculas = (a: string | null, b: string | null) =>
  a !== null && b !== null && a.toLowerCase() === b.toLowerCase();

/** Cuánto espera una transacción de personas a un bloqueo antes de rendirse: otra aplicación escribe esta tabla. */
const ESPERA_MAXIMA = "5s";

/**
 * Toma el bloqueo único que serializa las ediciones y los altas de personas, con una espera máxima. Si se agota,
 * la base lanza el error 55P03, que las rutas contestan con un 503 y sin haber escrito nada. Dura hasta el final
 * de la transacción y se toma al empezarla.
 */
export async function bloquearEdiciones(trx: Kysely<Database>): Promise<void> {
  await sql.raw(`SET LOCAL lock_timeout = '${ESPERA_MAXIMA}'`).execute(trx);
  await sql`SELECT pg_advisory_xact_lock(hashtext('editar-persona'))`.execute(trx);
}

export type EdicionPreparada = {
  fila: Fila;
  antes: DatosEditables;
  nuevo: DatosEditables;
  datosCambiados: (typeof CAMPOS_DE_DATOS)[number][];
  cambiaAdministrador: boolean;
  cambiaActivado: boolean;
  cambiaNuncaCaduca: boolean;
  sinCambios: boolean;
};

/**
 * Comprueba todas las precondiciones de una edición sin escribir todavía (bloqueando ediciones y la fila de la persona).
 * Si `anterior` no coincide con lo guardado, lanza 409 con `{ actual }`.
 */
export async function comprobarPrecondicionesEdicion(
  trx: Kysely<Database>,
  p: {
    actorId: number;
    sujetoId: number;
    anterior: DatosPedidos;
    nuevo: DatosPedidos;
    /** Lo que vio quien confirma reactivar a quien tiene fecha de baja. */
    bajaVista?: BajaVista;
    asistenteId?: number;
  },
): Promise<EdicionPreparada> {
  const cuenta = await trx
    .selectFrom("usuarios")
    .select("email")
    .where("id", "=", p.sujetoId)
    .executeTakeFirst();
  if (!cuenta) throw new Rechazo(404, "La persona no existe.");

  await bloquearEdiciones(trx);
  const fila = await filaDe(trx, cuenta.email, true);
  const antes = datosDeFila(fila);
  // Solo falta `nuncaCaduca` en lo pedido con un token: sin él, ni se compara ni se cambia.
  const { nuncaCaduca } = antes;
  const anterior: DatosEditables = { nuncaCaduca, ...normalizarDatos(p.anterior) };
  if ((Object.keys(antes) as CampoDatos[]).some((campo) => anterior[campo] !== antes[campo])) {
    throw new Rechazo(409, CAMBIADOS, { actual: antes });
  }

  const nuevo: DatosEditables = { nuncaCaduca, ...normalizarDatos(p.nuevo) };
  const errores: ErroresDatos = validarDatos(nuevo, antes);
  if (Object.keys(errores).length > 0) throw rechazoDeCampos(400, errores);

  await resolverResponsable(trx, cuenta.email, nuevo, antes);

  const cambia = (campo: CampoDatos) => nuevo[campo] !== antes[campo];
  const datosCambiados = CAMPOS_DE_DATOS.filter(cambia);
  const cambiaAdministrador = nuevo.administrador !== antes.administrador;
  const cambiaActivado = nuevo.activado !== antes.activado;
  const cambiaNuncaCaduca = nuevo.nuncaCaduca !== antes.nuncaCaduca;
  if (
    datosCambiados.length === 0 &&
    !cambiaAdministrador &&
    !cambiaActivado &&
    !cambiaNuncaCaduca
  ) {
    return {
      fila,
      antes,
      nuevo,
      datosCambiados,
      cambiaAdministrador,
      cambiaActivado,
      cambiaNuncaCaduca,
      sinCambios: true,
    };
  }

  const esPropia = p.sujetoId === p.actorId;
  if (cambiaAdministrador && esPropia) throw new Rechazo(409, PROPIA_ADMINISTRACION);
  if (cambiaActivado && esPropia) throw new Rechazo(409, PROPIA_ACTIVACION);
  if (cambiaActivado && nuevo.activado) {
    // Con baja, solo si quien confirma ha visto la que hay ahora; sin ella, no puede haber visto ninguna.
    if (fila.fechabaja !== null && !p.bajaVista) {
      throw new Rechazo(409, CON_BAJA, { actual: antes });
    }
    if (
      p.bajaVista &&
      (p.bajaVista.fechaBaja !== fila.fechabaja_texto ||
        p.bajaVista.fechaBloqueo !== fila.fechabloqueo_texto)
    ) {
      throw new Rechazo(409, CAMBIADOS, { actual: antes });
    }
  }

  if ((cambiaAdministrador && !nuevo.administrador) || (cambiaActivado && !nuevo.activado)) {
    if (
      esSi(fila.esadministrador) &&
      filaActiva(fila) &&
      !(await quedaOtraAdministradora(trx, fila))
    ) {
      throw new Rechazo(409, ULTIMA_ADMINISTRADORA);
    }
  }

  const repetidos = await camposRepetidos(trx, fila.correousuario, nuevo, cambia);
  if (Object.keys(repetidos).length > 0) throw rechazoDeCampos(409, repetidos);

  return {
    fila,
    antes,
    nuevo,
    datosCambiados,
    cambiaAdministrador,
    cambiaActivado,
    cambiaNuncaCaduca,
    sinCambios: false,
  };
}

/** Lo que se escribe al reactivar: quita todo lo que impedía entrar en el Access. */
export const cambiosAlReactivar = (fila: Fila) => [
  sql`activado = -1`,
  sql`fechabloqueo = NULL`,
  ...(fila.fechabaja !== null ? [sql`fechabaja = NULL`] : []),
];

/** Escribe los cambios en la fila, ya bloqueada, y deja en sus observaciones quién la ha actualizado. */
export async function actualizarFila(
  trx: Kysely<Database>,
  fila: Fila,
  cambios: RawBuilder<unknown>[],
  actorCorreo: string,
): Promise<void> {
  const todos = [...cambios, sql`observaciones = ${`Usuario actualizado por ${actorCorreo}`}`];
  const actualizada = await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones
    SET ${sql.join(todos)} WHERE correousuario = ${fila.correousuario}`.execute(trx);
  if (Number(actualizada.numAffectedRows) !== 1) {
    throw new Error("La edición no ha cambiado exactamente una fila.");
  }
}

/**
 * Guarda los datos de una persona: `nuevo` sustituye a lo guardado siempre que `anterior` (lo que vio quien
 * administra) coincida con ello; si no, lanza un 409 con los datos actuales. Va dentro de la transacción de quien
 * llama. Un bloqueo único serializa todas las ediciones, porque la tabla no tiene índice de unicidad y porque
 * quitar la administración depende de las demás filas. Cada cambio se anota con los nombres de sus campos; la
 * administración y la activación, además, con su valor nuevo, y si la contraseña nunca caduca, con el anterior y el nuevo. Como en el Access, las observaciones de la fila dicen quién
 * la ha actualizado y desactivar anota siempre el momento de esa desactivación:
 * es lo único que mira el Access para no dejar entrar a la persona. Reactivar quita todo lo que se lo impedía: el
 * bloqueo, la fecha de baja y el bloqueo de su cuenta de la web; lo que había en el legacy queda en la auditoría.
 */
export async function editarPersona(
  trx: Kysely<Database>,
  p: {
    momento: Date;
    actorId: number;
    /** El de la persona conectada. */
    actorCorreo: string;
    sujetoId: number;
    anterior: DatosPedidos;
    nuevo: DatosPedidos;
    /** Lo que vio quien confirma reactivar a quien tiene fecha de baja. */
    bajaVista?: BajaVista;
    asistenteId?: number;
  },
): Promise<DatosEditables> {
  const {
    fila,
    antes,
    nuevo,
    datosCambiados,
    cambiaAdministrador,
    cambiaActivado,
    cambiaNuncaCaduca,
    sinCambios,
  } = await comprobarPrecondicionesEdicion(trx, p);
  // Guardar lo que ya había no es un cambio: ni se escribe ni se anota.
  if (sinCambios) return antes;

  const marca = nuevo.nuncaCaduca ? -1 : 0;
  const cambios = [
    ...datosCambiados.map((c) => sql`${sql.ref(COLUMNA[c])} = ${nuevo[c]}`),
    ...(cambiaAdministrador ? [sql`esadministrador = ${nuevo.administrador ? "Sí" : "No"}`] : []),
    ...(cambiaNuncaCaduca ? [sql`passwordnuncacaduca = ${marca}`] : []),
    ...(cambiaActivado
      ? nuevo.activado
        ? cambiosAlReactivar(fila)
        : [sql`activado = 0`, sql`fechabloqueo = ${horaDeMadrid(p.momento)}`]
      : []),
  ];
  await actualizarFila(trx, fila, cambios, p.actorCorreo);

  const anotar = (
    accion: Parameters<typeof anotarAdministracion>[1]["accion"],
    extra: Record<string, unknown> = {},
  ) =>
    anotarAdministracion(trx, {
      momento: p.momento,
      actorId: p.actorId,
      accion,
      sujetoId: p.sujetoId,
      detalle: {
        ...extra,
        ...(p.asistenteId !== undefined ? { asistenteId: p.asistenteId } : {}),
      },
    });
  if (datosCambiados.length > 0 || cambiaNuncaCaduca) {
    await anotar("persona_datos_cambiados", {
      campos: [...datosCambiados, ...(cambiaNuncaCaduca ? ["nuncaCaduca"] : [])],
      ...(cambiaNuncaCaduca && {
        nuncaCaduca: { anterior: fila.passwordnuncacaduca, nuevo: marca },
      }),
    });
  }
  if (cambiaAdministrador) {
    await anotar(nuevo.administrador ? "administrador_concedido" : "administrador_retirado", {
      administrador: nuevo.administrador,
    });
  }
  if (cambiaActivado) {
    if (nuevo.activado) {
      await trx
        .updateTable("usuarios")
        .set({ fallos_login: 0, bloqueado_hasta: null })
        .where("id", "=", p.sujetoId)
        .execute();
      await anotar("persona_activada", { activa: true, anterior: fila.acceso });
    } else {
      // Su fila, antes que sus sesiones: es el orden de quien cambia su contraseña o crea un token a la vez, y así ninguno
      // de los dos espera al otro para siempre.
      await trx
        .selectFrom("usuarios")
        .select("id")
        .where("id", "=", p.sujetoId)
        .forUpdate()
        .execute();
      // Sin sesiones abiertas no puede seguir usando lo que ya tenía abierto.
      const { numDeletedRows } = await trx
        .deleteFrom("sesiones")
        .where("usuario_id", "=", p.sujetoId)
        .executeTakeFirst();
      await anotar("persona_desactivada", {
        activa: false,
        sesionesCerradas: Number(numDeletedRows),
      });
      // Sus tokens dejan de valer con ella; reactivarla no los devuelve.
      await retirarTokensDe(trx, p.sujetoId, {
        ahora: p.momento,
        actorId: p.actorId,
        motivo: "desactivacion",
      });
    }
  }

  if (datosCambiados.includes("nombre")) {
    await trx
      .updateTable("usuarios")
      .set({ nombre: nuevo.nombre ?? "" })
      .where("id", "=", p.sujetoId)
      .execute();
  }
  return nuevo;
}

export function rechazoDeCampos(estado: number, campos: Partial<Record<string, string>>): Rechazo {
  return new Rechazo(estado, Object.values(campos).join(" "), { campos });
}

/** ¿Queda alguna otra persona administradora global activa, además de esta fila? */
async function quedaOtraAdministradora(trx: Kysely<Database>, fila: Fila): Promise<boolean> {
  const { rows } = await sql<Fila>`
    SELECT ${COLUMNAS} FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE esadministrador IS NOT NULL AND correousuario <> ${fila.correousuario}`.execute(trx);
  return rows.some((f) => esSi(f.esadministrador) && filaActiva(f));
}

/** Los campos cambiados cuyo valor ya tiene otra fila, sin distinguir mayúsculas ni espacios en los extremos. */
export async function camposRepetidos(
  trx: Kysely<Database>,
  clave: string,
  nuevo: DatosEditables,
  cambia: (campo: CampoDatos) => boolean,
): Promise<ErroresDatos> {
  const errores: ErroresDatos = {};
  for (const [campo, columna] of [
    ["nombre", "nombre"],
    ["usuarioRed", "usuariored"],
    ["matricula", "matricula"],
  ] as const) {
    const valor = nuevo[campo];
    if (!cambia(campo) || valor === null) continue;
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM lanzadera_legacy.tbusuariosaplicaciones
      WHERE lower(btrim(${sql.ref(columna)})) = lower(${valor}) AND correousuario <> ${clave}`.execute(
      trx,
    );
    if ((rows[0]?.n ?? 0) > 0) errores[campo] = REPETIDOS[campo];
  }
  return errores;
}
