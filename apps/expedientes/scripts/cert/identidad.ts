import { sql } from "kysely";
import { comprobar, comprobarIgual, info, peticion, type Run } from "./comprobaciones.js";
import { crearLanzadera, type Permiso, permisos } from "./pases.js";

/*
 * Entrada con el pase de la Lanzadera: quién entra, con qué permisos y qué pasa durante una suplantación. Usa
 * dos personas propias con ids del rango alto reservado, que solo existen en el esquema `expedientes`, y las
 * retira al terminar. La única escritura es su preferencia «Mostrar estado», que también se retira.
 */

const S = "identidad";
const PERSONA = 2_100_000_001;
const ACTOR = 2_100_000_002;
const OTRA = 2_100_000_003;
const PROPIAS = [PERSONA, ACTOR, OTRA];
const CORREO = "cert-pase@ejemplo.invalid";
const USUARIO_RED = "cert.pase";
const RUTA = "/api/preferencias/mostrar-estado";

export async function seccionIdentidad(run: Run): Promise<void> {
  await retirar(run);
  try {
    await entradas(run);
    await suplantacion(run);
  } finally {
    await retirar(run);
  }
  comprobarIgual(run, S, "no quedan las personas de esta sección", await personas(run), []);
}

const pase = (run: Run, cambios: Record<string, unknown> = {}) =>
  run.lanzadera.pase({
    sub: String(PERSONA),
    correo: CORREO,
    usuario_red: USUARIO_RED,
    nombre: "Persona del pase de certificación",
    ...cambios,
  });
const yo = (run: Run, cabeceras: Record<string, string>) =>
  peticion({ app: run.app, entrada: () => cabeceras }, "GET", "/api/me");

const personas = async (run: Run) =>
  (
    await sql<{
      email: string;
      perfil: string;
      es_admin: boolean;
      id_lanzadera: number;
    }>`SELECT email, perfil, es_admin, id_lanzadera FROM expedientes.usuarios
      WHERE id_lanzadera = ANY(${PROPIAS}::int[]) ORDER BY id_lanzadera`.execute(run.db)
  ).rows;

async function entradas(run: Run): Promise<void> {
  const rechazados: [string, Record<string, string>][] = [
    ["sin pase", {}],
    ["con un pase caducado", pase(run, { iat: 1_000_000, exp: 1_000_060 })],
    ["con un pase de otra aplicación", pase(run, { aud: "condor" })],
    ["con un pase firmado con otra clave", crearLanzadera().pase({ sub: String(PERSONA) })],
    ["con algo que no es un pase", { "x-lanzadera-pase": "nada" }],
  ];
  for (const [nombre, cabeceras] of rechazados)
    comprobarIgual(run, S, `${nombre}: 401`, (await yo(run, cabeceras)).estado, 401);

  const sinAcceso: [string, Permiso[]][] = [
    ["sin ningún permiso", []],
    ["solo con avisos de calidad", ["EsUsuarioCalidadAvisos"]],
    ["marcada sin acceso", ["EsUsuarioSinAcceso", "EsUsuarioAdministrador"]],
  ];
  for (const [nombre, activos] of sinAcceso) {
    const res = await yo(run, pase(run, { permisos: permisos(...activos) }));
    comprobarIgual(run, S, `una persona ${nombre}: 403`, res.estado, 403);
  }
  comprobarIgual(run, S, "ningún rechazo crea a la persona", await personas(run), []);

  const conAcceso: [string, Record<string, unknown>, string, boolean][] = [
    ["Técnico", { permisos: permisos("EsUsuarioTecnico") }, "Consulta", false],
    ["Calidad", { permisos: permisos("EsUsuarioCalidad") }, "Consulta", false],
    ["Economía", { permisos: permisos("EsUsuarioEconomia") }, "Consulta", false],
    ["Secretaría", { permisos: permisos("EsUsuarioSecretaria") }, "Consulta", false],
    ["Administrador", { permisos: permisos("EsUsuarioAdministrador") }, "Tramitación", false],
    ["administración general", { admin_general: true, permisos: permisos() }, "Tramitación", true],
  ];
  for (const [nombre, claims, perfil, esAdmin] of conAcceso) {
    const cuerpo = (await yo(run, pase(run, claims))).cuerpo as Record<string, unknown> | null;
    comprobarIgual(
      run,
      S,
      `${nombre}: perfil ${perfil}${esAdmin ? ", con administración" : ""}`,
      [cuerpo?.perfil, cuerpo?.esAdmin],
      [perfil, esAdmin],
    );
  }
  const alta = [{ email: CORREO, perfil: "Consulta", es_admin: false, id_lanzadera: PERSONA }];
  comprobarIgual(
    run,
    S,
    "la persona nueva tiene una sola fila, sin permisos guardados",
    await personas(run),
    alta,
  );
  const choque = await yo(run, pase(run, { sub: String(OTRA), usuario_red: null }));
  comprobarIgual(run, S, "otra persona con el mismo correo: 409", choque.estado, 409);
  comprobarIgual(run, S, "el choque no cambia ninguna fila", await personas(run), alta);
  const login = await peticion(
    { app: run.app, entrada: () => pase(run) },
    "POST",
    "/api/auth/login",
    {
      email: CORREO,
      password: "x",
    },
  );
  comprobarIgual(run, S, "no hay inicio de sesión propio: 404", login.estado, 404);
}

async function suplantacion(run: Run): Promise<void> {
  const guardadas = async () =>
    (
      await sql<{ n: number }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbconfmostrarestado
        WHERE usuariored = ${USUARIO_RED}`.execute(run.db)
    ).rows[0]?.n;
  const intentar = async (modo: "ver" | "actuar", confirmar: boolean) => {
    const cabeceras = {
      ...pase(run, {
        suplantacion: {
          actor_id_lanzadera: String(ACTOR),
          actor_nombre: "Actor de certificación",
          modo,
        },
      }),
      ...(confirmar && { "x-confirmar-actuar": "1" }),
    };
    const res = await peticion({ app: run.app, entrada: () => cabeceras }, "PUT", RUTA, {
      mostrarEstado: false,
    });
    return [res.estado, await guardadas()];
  };
  comprobarIgual(run, S, "«ver» no escribe: 403", await intentar("ver", true), [403, 0]);
  comprobarIgual(
    run,
    S,
    "«actuar» sin confirmar no escribe: 428",
    await intentar("actuar", false),
    [428, 0],
  );
  comprobarIgual(
    run,
    S,
    "«actuar» con confirmación escribe por la persona vista",
    await intentar("actuar", true),
    [200, 1],
  );
  const { rows } = await sql<{ actor: number; sujeto: number; resultado: number }>`
    SELECT a.id_lanzadera AS actor, s.id_lanzadera AS sujeto, x.resultado
    FROM expedientes.auditoria x
    JOIN expedientes.usuarios a ON a.id = x.actor_id
    JOIN expedientes.usuarios s ON s.id = x.sujeto_id
    WHERE x.ruta = ${RUTA} AND a.id_lanzadera = ${ACTOR} ORDER BY x.id`.execute(run.db);
  comprobarIgual(
    run,
    S,
    "auditoría: los tres intentos, con las dos personas",
    rows,
    [403, 428, 200].map((resultado) => ({ actor: ACTOR, sujeto: PERSONA, resultado })),
  );
  const avisos = await peticion({ app: run.app, entrada: () => pase(run) }, "GET", "/api/avisos");
  comprobarIgual(
    run,
    S,
    "la persona vista recibe un aviso",
    (avisos.cuerpo as { noLeidos?: number } | null)?.noLeidos,
    1,
  );
  comprobar(
    run,
    S,
    "quien suplanta sin haber entrado queda con un correo imposible",
    (await personas(run)).some(
      (p) => p.id_lanzadera === ACTOR && p.email === `lanzadera-${ACTOR}@pase.invalid`,
    ),
    "no está o tiene otro correo",
  );
}

/** Quita las personas de esta sección, su auditoría y su preferencia; sus avisos caen en cascada. */
async function retirar(run: Run): Promise<void> {
  const suyas = sql`(SELECT id FROM expedientes.usuarios WHERE id_lanzadera = ANY(${PROPIAS}::int[]))`;
  await sql`DELETE FROM expedientes.auditoria
    WHERE actor_id IN ${suyas} OR sujeto_id IN ${suyas}`.execute(run.db);
  await sql`DELETE FROM expedientes_legacy.tbconfmostrarestado
    WHERE usuariored = ${USUARIO_RED}`.execute(run.db);
  const { numAffectedRows } = await sql`DELETE FROM expedientes.usuarios
    WHERE id_lanzadera = ANY(${PROPIAS}::int[])`.execute(run.db);
  if (numAffectedRows) info(run, `identidad: ${numAffectedRows} personas propias retiradas`);
}
