import { sql } from "kysely";
import { CUERPO_VACIO } from "../../src/shared/alta.js";
import { MENSAJES } from "../../src/shared/cambiar-tipo.js";
import { MENSAJES_GESTOR_E2E, mensajeDesvincularGestor } from "../../src/shared/e2e-gestor.js";
import { MENSAJES_REGISTRAR } from "../../src/shared/registrar.js";
import {
  ahoraMadrid,
  arbolDe,
  cabecera,
  comprobar,
  comprobarCreacion,
  comprobarFila,
  comprobarIgual,
  comprobarSiNo,
  cuenta,
  dia,
  diferencias,
  ejecutar,
  type Fila,
  filas,
  Interrumpido,
  idsDe,
  type NodoArbol,
  omitir,
  ordenado,
  peticion,
  type Run,
  relacionDe,
  ultimoCambioDe,
} from "./comprobaciones.js";
import { entradaTecnico, prepararTecnico } from "./datos.js";
import { huella, POR_EXPEDIENTE } from "./garantias.js";
import {
  seccionAnexos,
  seccionEliminarExterno,
  seccionNcJuridicaexp,
  seccionUsuarioTecnico,
} from "./otras-aplicaciones.js";

/*
 * Las operaciones de escritura de la Fase 2, por la API y con sus comprobaciones. Cada valor esperado
 * sale del código y de los tests actuales (se cita el fichero, y la línea si el comentario del fuente
 * no la da): src/server/*.ts y tests/*.test.ts. Si algo falla aquí es una diferencia real entre la web
 * y la regla que cita; no se corrige la aplicación desde este recorrido.
 */

const SI = "Sí";
const NO = "No";
type Cuerpo = Record<string, unknown>;

const FECHAS = new Set([
  "fechainiciolicitacion",
  "fechapreoferta",
  "fechaoferta",
  "fechadesestimada",
  "fechaperdida",
  "fechainiciocontrato",
  "fechafincontrato",
  "fechaadjudicacion",
  "fechafirmacontrato",
  "fechacertificacion",
  "fechafingarantia",
]);

/** La cabecera con las fechas como `YYYY-MM-DD`. */
async function plano(run: Run, id: number): Promise<Fila | undefined> {
  const c = await cabecera(run.db, id);
  return (
    c && Object.fromEntries(Object.entries(c).map(([k, v]) => [k, FECHAS.has(k) ? dia(v) : v]))
  );
}

const cuerpoDe = (r: { cuerpo: unknown }): Fila => (r.cuerpo ?? {}) as Fila;
const nuevoId = (r: { cuerpo: unknown }, que: string): number => {
  const id = cuerpoDe(r).id;
  if (typeof id !== "number") throw new Interrumpido(`${que} no devolvió el identificador`);
  return id;
};

/** Columnas Sí/No de TbExpedientes (H22): las que escribe el alta y el registro (alta.ts, registrar.ts). */
const SI_NO_CABECERA = [
  "esam",
  "eslote",
  "esbasado",
  "esexpediente",
  "aplicaestado",
  "hpsaplica",
  "postagedo",
  "agedysaplica",
  "pecal",
];

/** Lo que cuelga de un AM al terminar las pestañas de entidades y suministradores (y lo que copian sus derivados). */
function coleccionesAm(run: Run) {
  const d = run.datos;
  const arbol: NodoArbol[] = ordenado([
    { s: d.ajenos[0], padre: null, cp: SI, sub: NO, desc: "Adjudicatario" },
    { s: d.propio, padre: null, cp: SI, sub: NO, desc: "Adjudicatario" },
    { s: d.ajenos[1], padre: d.propio, cp: NO, sub: SI, desc: "Subcontratista" },
  ]);
  return {
    simples: [
      ["tbexpedientescomerciales", "idcomercial", [d.comerciales[0]]],
      ["tbexpedientescpvs", "idcpv", [d.cpvs[0]]],
      ["tbexpedientespecal", "idpecal", [d.pecal[0]]],
      ["tbexpedientesracs", "idrac", [d.racs[0]]],
      ["tbexpedienteslugaresejecucion", "idlugarejecucion", [d.lugares[0]]],
    ] as [string, string, (number | undefined)[]][],
    arbol,
  };
}

/** «en-ventana» si el instante cae entre los dos (para comparar fechas de segundo sin conocerlas de antemano). */
const enVentana = (v: unknown, desde: string, hasta: string): unknown =>
  typeof v === "string" && v >= desde && v <= hasta ? "en-ventana" : v;

const URL_EXP = (id: number) => `/api/expedientes/${id}`;

// ── Personas: ids de la Lanzadera ───────────────────────────────────────────────────────────────

/** Antes de escribir: cada persona elegida existe en la Lanzadera y su id web es DISTINTO del suyo. */
export async function seccionPersonas(run: Run): Promise<void> {
  const S = "personas";
  const d = run.datos;
  const todas = [
    ...new Set([...d.responsables, d.calidad, d.seguridad].filter((x): x is number => x !== null)),
  ];
  for (const l of todas) {
    const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n
      FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = ${l}`.execute(run.db);
    const web = d.web[l];
    comprobar(
      run,
      S,
      `persona de la Lanzadera ${l}: existe en TbUsuariosAplicaciones y su id web (${web}) es distinto del de la Lanzadera`,
      rows[0]?.n === 1 && web !== undefined && web !== l,
      `en Lanzadera: ${rows[0]?.n}, id web ${web}`,
    );
  }
}

/**
 * Las columnas legacy de personas guardan el id de la Lanzadera, nunca el id web. Comprueba, con
 * ids web distintos de los de la Lanzadera (ver `seccionPersonas`), que lo escrito en
 * tbexpedientesresponsables.idusuario, idresponsablecalidad e idresponsableseguridad son exactamente los
 * ids de la Lanzadera de las personas elegidas y existen en TbUsuariosAplicaciones.
 */
async function comprobarPersonas(
  run: Run,
  S: string,
  id: number,
  responsables: number[],
  conCalidadYSeguridad: boolean,
): Promise<void> {
  const d = run.datos;
  const { rows } = await sql<{ id: number; existe: boolean }>`SELECT r.idusuario AS id,
      EXISTS (SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones l WHERE l.id = r.idusuario) AS existe
    FROM expedientes_legacy.tbexpedientesresponsables r
    WHERE r.idexpediente = ${id} ORDER BY r.idusuario`.execute(run.db);
  comprobar(
    run,
    S,
    `tbexpedientesresponsables.idusuario = ids de la Lanzadera ${responsables.join(",") || "(ninguno)"}, existen en TbUsuariosAplicaciones y no son sus ids web`,
    JSON.stringify(rows.map((r) => r.id)) ===
      JSON.stringify([...responsables].sort((a, b) => a - b)) && rows.every((r) => r.existe),
    JSON.stringify(rows),
  );
  const c = await cabecera(run.db, id);
  const esperado = conCalidadYSeguridad
    ? { calidad: d.calidad, seguridad: d.seguridad }
    : { calidad: null, seguridad: null };
  const comprobables = [c?.idresponsablecalidad, c?.idresponsableseguridad].filter(
    (v): v is number => typeof v === "number",
  );
  const existen = comprobables.length
    ? Number(
        (
          await sql<{ n: string }>`SELECT count(*) AS n FROM lanzadera_legacy.tbusuariosaplicaciones
            WHERE id = ANY(${comprobables}::int[])`.execute(run.db)
        ).rows[0]?.n,
      ) === comprobables.length
    : true;
  comprobar(
    run,
    S,
    `TbExpedientes.IDResponsableCalidad/IDResponsableSeguridad = ids de la Lanzadera (${esperado.calidad ?? "-"}/${esperado.seguridad ?? "-"}) y existen en TbUsuariosAplicaciones`,
    (c?.idresponsablecalidad ?? null) === esperado.calidad &&
      (c?.idresponsableseguridad ?? null) === esperado.seguridad &&
      existen,
    JSON.stringify({ calidad: c?.idresponsablecalidad, seguridad: c?.idresponsableseguridad }),
  );
}

// ── Alta AM ──────────────────────────────────────────────────────────────────────────────────────

type Alta = { id: number; cuerpo: Cuerpo };

/** alta.test.ts «un AM queda con las banderas, los cálculos, la cadena PECAL y la creación del legacy». */
async function altaAm(run: Run): Promise<Alta> {
  const S = "alta-am";
  const d = run.datos;
  const cuerpo: Cuerpo = {
    ...CUERPO_VACIO,
    titulo: `${run.marca} AM`,
    codexp: `${run.marca}/AM`,
    nemotecnico: run.marca,
    ambito: "Defensa",
    aplicaestado: SI,
    agedys: "no",
    idorganocontratacion: d.organo,
    idejercito: d.ejercito.id,
    observaciones: "Recorrido de certificación",
  };
  const desde = ahoraMadrid();
  const res = await ejecutar(
    run,
    S,
    "POST /api/expedientes (AM)",
    null,
    () =>
      peticion(run, "POST", "/api/expedientes", {
        ...cuerpo,
        tipoAlta: "am",
        idexpedientepadre: null,
      }),
    201,
    "ignora",
  );
  const hasta = ahoraMadrid();
  const id = nuevoId(res, "El alta del AM");
  run.creados.push(id);
  const r = cuerpoDe(res);
  comprobarFila(run, S, "respuesta: estado «Oferta» (sin fechas) y sin avisos", r, {
    estado: "Oferta",
  });
  comprobarIgual(run, S, "respuesta: sin avisos", r.avisos, []);
  comprobar(
    run,
    S,
    `el id ${id} viene de la identidad: mayor que el máximo previo de tbexpedientes (${run.antes.maximos.tbexpedientes})`,
    id > (run.antes.maximos.tbexpedientes ?? 0),
  );
  comprobarFila(
    run,
    S,
    "TbExpedientes: banderas, tipo, estado y valores por defecto del alta",
    await plano(run, id),
    {
      idexpedientepadre: null,
      titulo: `${run.marca} AM`,
      codexp: `${run.marca}/AM`,
      nemotecnico: run.marca,
      esam: SI,
      eslote: NO,
      esbasado: NO,
      esexpediente: NO,
      tipo: "Acuerdo Marco",
      tipoinforme: "AM",
      estado: "Oferta",
      postagedo: SI,
      hpsaplica: NO,
      aplicaestado: SI,
      agedysaplica: NO,
      agedysgenerico: null,
      ordinal: null,
      aplicatareas4h: null,
      cadenapecal: null,
      pecal: NO,
      ambito: "Defensa",
      idorganocontratacion: d.organo,
      idejercito: d.ejercito.id,
      fechaultimocambio: null,
    },
  );
  // alta.ts «Tal cual, sin vacío = NULL (:402-406)»: sin padre se guarda la cadena vacía.
  comprobarFila(
    run,
    S,
    "ContratistaPrincipal del alta sin padre: cadena vacía, no NULL",
    await plano(run, id),
    {
      contratistaprincipal: "",
    },
  );
  await comprobarSiNo(run, S, "tbexpedientes", SI_NO_CABECERA, id);
  await comprobarCreacion(run, S, id, desde, hasta);
  return { id, cuerpo };
}

// ── Registrar ────────────────────────────────────────────────────────────────────────────────────

/** registrar.test.ts: la cabecera de General y Fechas con el estado, el fin de garantía y el último cambio (registrar.ts). */
async function registrar(run: Run, am: Alta): Promise<void> {
  const S = "registrar";
  const { datos: d, anio: Y } = run;
  const url = URL_EXP(am.id);
  const general: Cuerpo = {
    ...am.cuerpo,
    // Lo guardado por el alta (HPSAplica vacío pasa a «No», expediente-dominio.ts `normalizarCabecera`): sin él habría un cambio.
    hpsaplica: NO,
    objetocontrato: `${run.marca}: objeto del contrato`,
    idgradoclasificacion: d.grado,
    idoficinaprograma: d.oficina,
    observaciones: `${run.marca} registrar`,
    fechapreoferta: `${Y - 1}-01-10`,
  };
  // Los combos devuelven ids de la Lanzadera: ahí están las personas elegidas.
  const combos = cuerpoDe(await peticion(run, "GET", `${url}/edicion`));
  const idsCombo = (lista: unknown) => ((lista ?? []) as { id: number }[]).map((o) => o.id);
  comprobar(
    run,
    S,
    "GET edicion: los combos de calidad y seguridad ofrecen a las personas elegidas por su id de la Lanzadera",
    (d.calidad === null || idsCombo(combos.calidad).includes(d.calidad)) &&
      (d.seguridad === null || idsCombo(combos.seguridad).includes(d.seguridad)),
    JSON.stringify({ calidad: idsCombo(combos.calidad), seguridad: idsCombo(combos.seguridad) }),
  );
  // Los responsables se asignan en Entidades; registrar la cabecera no cambia columnas, filas ni principal.
  for (const [tipo, idUsuario] of [
    ["calidad", d.calidad],
    ["seguridad", d.seguridad],
  ] as const) {
    if (idUsuario === null) continue;
    await ejecutar(
      run,
      S,
      `POST entidades/${tipo} (primero, principal)`,
      am.id,
      () => peticion(run, "POST", `${url}/entidades/${tipo}`, { idUsuario }),
      201,
      "registra",
    );
  }
  const responsables = () =>
    filas(
      run.db,
      sql`SELECT e.idresponsablecalidad, e.idresponsableseguridad,
          (SELECT json_agg(c ORDER BY c.idexpedienterespcalidad)
            FROM expedientes_legacy.tbexpedientesrespcalidad c WHERE c.idexpediente = e.idexpediente) AS calidad,
          (SELECT json_agg(s ORDER BY s.idexpedienterespseguridad)
            FROM expedientes_legacy.tbexpedientesrespseguridad s WHERE s.idexpediente = e.idexpediente) AS seguridad
        FROM expedientes_legacy.tbexpedientes e WHERE e.idexpediente = ${am.id}`,
    );
  const responsablesAntes = await responsables();
  const r1 = await ejecutar(
    run,
    S,
    "PUT cabecera (General y Preoferta)",
    am.id,
    () => peticion(run, "PUT", url, general),
    200,
    "registra",
  );
  await comprobarPersonas(run, S, am.id, [], true);
  comprobarIgual(
    run,
    S,
    "PUT cabecera: responsables de calidad y seguridad idénticos (columnas, filas y principal)",
    await responsables(),
    responsablesAntes,
  );
  comprobarFila(run, S, "respuesta: estado «PreOferta»", cuerpoDe(r1), { estado: "PreOferta" });
  comprobarFila(
    run,
    S,
    "TbExpedientes: General y fecha de preoferta guardadas, estado recalculado",
    await plano(run, am.id),
    {
      objetocontrato: `${run.marca}: objeto del contrato`,
      idgradoclasificacion: d.grado,
      idoficinaprograma: d.oficina,
      idresponsablecalidad: d.calidad,
      idresponsableseguridad: d.seguridad,
      observaciones: `${run.marca} registrar`,
      fechapreoferta: `${Y - 1}-01-10`,
      estado: "PreOferta",
      tipo: "Acuerdo Marco",
      tipoinforme: "AM",
      titulo: `${run.marca} AM`,
    },
  );
  // registrar.ts: «contratistaprincipal = coalesce(contratistaprincipal, '')»: la cadena vacía se conserva.
  comprobarFila(
    run,
    S,
    "TbExpedientes: ContratistaPrincipal sigue siendo cadena vacía (no NULL)",
    await plano(run, am.id),
    {
      contratistaprincipal: "",
    },
  );

  const fechas: Cuerpo = {
    ...general,
    fechaoferta: `${Y - 1}-02-10`,
    fechaadjudicacion: `${Y - 1}-03-10`,
    fechafirmacontrato: `${Y - 1}-03-20`,
    fechainiciocontrato: `${Y - 1}-04-01`,
    fechafincontrato: `${Y + 2}-06-30`,
    garantiameses: "12",
  };
  const r2 = await ejecutar(
    run,
    S,
    "PUT cabecera (Fechas: adjudicación y contrato)",
    am.id,
    () => peticion(run, "PUT", url, fechas),
    200,
    "registra",
  );
  comprobarFila(run, S, "respuesta: estado «Ejecución»", cuerpoDe(r2), { estado: "Ejecución" });
  // expediente-dominio.ts: estadoCalculado (hoy ≤ fin de contrato → EnEjecución) y fechaFinGarantia (fin + meses).
  comprobarFila(
    run,
    S,
    "TbExpedientes: fechas guardadas, estado «Ejecución» y fin de garantía = fin de contrato + 12 meses",
    await plano(run, am.id),
    {
      fechaoferta: `${Y - 1}-02-10`,
      fechaadjudicacion: `${Y - 1}-03-10`,
      fechafirmacontrato: `${Y - 1}-03-20`,
      fechainiciocontrato: `${Y - 1}-04-01`,
      fechafincontrato: `${Y + 2}-06-30`,
      garantiameses: "12",
      fechafingarantia: `${Y + 3}-06-30`,
      estado: "Ejecución",
    },
  );
  await comprobarSiNo(run, S, "tbexpedientes", SI_NO_CABECERA, am.id);

  // Form_FormExpediente.cls:73 (registrar.ts): sin cambios no se guarda nada ni se registra el cambio.
  const r3 = await ejecutar(
    run,
    S,
    "PUT cabecera sin cambios",
    am.id,
    () => peticion(run, "PUT", url, fechas),
    409,
    "no-registra",
  );
  comprobarFila(run, S, "mensaje «Ningún cambio que guardar»", cuerpoDe(r3), {
    error: MENSAJES_REGISTRAR.sinCambios,
  });
}

// ── Entidades ────────────────────────────────────────────────────────────────────────────────────

type Catalogo = {
  nombre: string;
  ruta: string;
  campo: string;
  tabla: string;
  columna: string;
  clave: string;
  ids: number[];
  duplicado: boolean;
};

/** entidades-ficha.ts: alta (con duplicado idempotente) y baja de una relación de catálogo; todas registran el último cambio. */
async function relacionDeCatalogo(run: Run, id: number, c: Catalogo): Promise<void> {
  const S = "entidades";
  const base = `${URL_EXP(id)}/${c.ruta}`;
  const [a, b] = c.ids;
  if (a === undefined) return;
  await ejecutar(
    run,
    S,
    `POST ${c.ruta}`,
    id,
    () => peticion(run, "POST", base, { [c.campo]: a }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    `${c.tabla}: ${c.nombre} ${a}`,
    await idsDe(run.db, c.tabla, c.columna, id),
    [a],
  );
  if (c.duplicado) {
    await ejecutar(
      run,
      S,
      `POST ${c.ruta} repetido (idempotente)`,
      id,
      () => peticion(run, "POST", base, { [c.campo]: a }),
      204,
      "no-registra",
    );
    comprobarIgual(
      run,
      S,
      `${c.tabla}: el repetido no añade fila`,
      await idsDe(run.db, c.tabla, c.columna, id),
      [a],
    );
  }
  if (b === undefined) {
    omitir(run, S, `${c.ruta}: segundo elemento`, `el catálogo solo tiene un ${c.nombre}`);
    return;
  }
  await ejecutar(
    run,
    S,
    `POST ${c.ruta} (segundo)`,
    id,
    () => peticion(run, "POST", base, { [c.campo]: b }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    `${c.tabla}: ${c.nombre} ${a} y ${b}`,
    await idsDe(run.db, c.tabla, c.columna, id),
    [a, b].sort((x, y) => x - y),
  );
  const rel = await relacionDe(run.db, c.tabla, c.clave, c.columna, id, b);
  await ejecutar(
    run,
    S,
    `DELETE ${c.ruta}/:rel`,
    id,
    () => peticion(run, "DELETE", `${base}/${rel}`),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    `${c.tabla}: queda solo ${a}`,
    await idsDe(run.db, c.tabla, c.columna, id),
    [a],
  );
}

/** Pestaña Entidades de un expediente: siete bloques (entidades-ficha.ts; tests/entidades-ficha.test.ts). */
async function entidades(run: Run, id: number): Promise<void> {
  const S = "entidades";
  const d = run.datos;
  const url = URL_EXP(id);
  const catalogos: Catalogo[] = [
    {
      nombre: "comercial",
      ruta: "comerciales",
      campo: "idComercial",
      tabla: "tbexpedientescomerciales",
      columna: "idcomercial",
      clave: "idcomercialexpediente",
      ids: d.comerciales,
      duplicado: true,
    },
    {
      nombre: "CPV",
      ruta: "cpvs",
      campo: "idCpv",
      tabla: "tbexpedientescpvs",
      columna: "idcpv",
      clave: "idcpvexpediente",
      ids: d.cpvs,
      duplicado: false,
    },
    {
      nombre: "RAC",
      ruta: "racs",
      campo: "idRac",
      tabla: "tbexpedientesracs",
      columna: "idrac",
      clave: "idracexpediente",
      ids: d.racs,
      duplicado: false,
    },
    {
      nombre: "lugar de ejecución",
      ruta: "lugares",
      campo: "idLugar",
      tabla: "tbexpedienteslugaresejecucion",
      columna: "idlugarejecucion",
      clave: "idexpedientelugarejecucion",
      ids: d.lugares,
      duplicado: false,
    },
  ];
  for (const c of catalogos) await relacionDeCatalogo(run, id, c);

  // PECAL: sincroniza TbExpedientes.CadenaPECAL y PECAL (entidades-ficha.ts `sincronizarCabeceraPecal`).
  const [p1, p2] = d.pecal;
  const pecal = `${url}/pecal`;
  await ejecutar(
    run,
    S,
    "POST pecal",
    id,
    () => peticion(run, "POST", pecal, { idPecal: p1 }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedientespecal: el PECAL elegido",
    await idsDe(run.db, "tbexpedientespecal", "idpecal", id),
    [p1],
  );
  comprobarFila(
    run,
    S,
    "TbExpedientes: CadenaPECAL = su texto y PECAL = «Sí»",
    await plano(run, id),
    {
      cadenapecal: d.cadenaPecal[0],
      pecal: SI,
    },
  );
  if (p2 !== undefined && d.cadenaPecal[1] !== null) {
    await ejecutar(
      run,
      S,
      "POST pecal (segundo)",
      id,
      () => peticion(run, "POST", pecal, { idPecal: p2 }),
      204,
      "registra",
    );
    comprobarFila(
      run,
      S,
      "TbExpedientes: CadenaPECAL con los dos separados por «|»",
      await plano(run, id),
      {
        cadenapecal: d.cadenaPecal[1],
        pecal: SI,
      },
    );
    const rel = await relacionDe(
      run.db,
      "tbexpedientespecal",
      "idpecalexpediente",
      "idpecal",
      id,
      p2,
    );
    await ejecutar(
      run,
      S,
      "DELETE pecal/:rel",
      id,
      () => peticion(run, "DELETE", `${pecal}/${rel}`),
      204,
      "registra",
    );
    comprobarFila(run, S, "TbExpedientes: vuelve a CadenaPECAL del primero", await plano(run, id), {
      cadenapecal: d.cadenaPecal[0],
      pecal: SI,
    });
  } else {
    omitir(run, S, "pecal: segundo elemento", "el catálogo solo tiene un PECAL válido");
  }

  // Responsables: la web los valida por `expedientes.usuarios.id` (ver datos.ts); banderas siempre «Sí»/«No».
  const [r1, r2] = d.responsables;
  const resp = `${url}/responsables`;
  const opciones = cuerpoDe(await peticion(run, "GET", `${url}/entidades/opciones`));
  const ofrecidos = ((opciones.usuarios ?? []) as { id: number }[]).map((o) => o.id);
  comprobar(
    run,
    S,
    "GET entidades/opciones: ofrece a los responsables elegidos por su id de la Lanzadera",
    r1 !== undefined && r2 !== undefined && ofrecidos.includes(r1) && ofrecidos.includes(r2),
    `ofrecidos ${JSON.stringify(ofrecidos)}`,
  );
  const leer = () =>
    filas(
      run.db,
      sql`SELECT idusuario, espreventa, esjefeproyecto, correosiempre
        FROM expedientes_legacy.tbexpedientesresponsables
        WHERE idexpediente = ${id} ORDER BY idexpedienteresponsable`,
    );
  await ejecutar(
    run,
    S,
    "POST responsables (jefe de proyecto y correo siempre)",
    id,
    () => peticion(run, "POST", resp, { idUsuario: r1, esJefeProyecto: true, correoSiempre: true }),
    204,
    "registra",
  );
  await ejecutar(
    run,
    S,
    "POST responsables (banderas por defecto)",
    id,
    () => peticion(run, "POST", resp, { idUsuario: r2 }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedientesresponsables: las dos personas con sus banderas «Sí»/«No»",
    await leer(),
    [
      { idusuario: r1, espreventa: NO, esjefeproyecto: SI, correosiempre: SI },
      { idusuario: r2, espreventa: NO, esjefeproyecto: NO, correosiempre: NO },
    ],
  );
  await comprobarPersonas(run, S, id, [r1, r2], true);
  const rel2 = await relacionDe(
    run.db,
    "tbexpedientesresponsables",
    "idexpedienteresponsable",
    "idusuario",
    id,
    r2,
  );
  await ejecutar(
    run,
    S,
    "PATCH responsables/:rel (preventa)",
    id,
    () => peticion(run, "PATCH", `${resp}/${rel2}`, { esPreventa: true }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedientesresponsables: solo cambia la bandera editada",
    await leer(),
    [
      { idusuario: r1, espreventa: NO, esjefeproyecto: SI, correosiempre: SI },
      { idusuario: r2, espreventa: SI, esjefeproyecto: NO, correosiempre: NO },
    ],
  );
  await ejecutar(
    run,
    S,
    "DELETE responsables/:rel",
    id,
    () => peticion(run, "DELETE", `${resp}/${rel2}`),
    204,
    "registra",
  );
  comprobarIgual(run, S, "tbexpedientesresponsables: queda la primera persona", await leer(), [
    { idusuario: r1, espreventa: NO, esjefeproyecto: SI, correosiempre: SI },
  ]);
  await comprobarPersonas(run, S, id, [r1], true);
  await comprobarSiNo(
    run,
    S,
    "tbexpedientesresponsables",
    ["espreventa", "esjefeproyecto", "correosiempre"],
    id,
  );

  // Múltiples responsables de Calidad y Seguridad (#24: tbexpedientesrespcalidad y tbexpedientesrespseguridad).
  const rolesMulti = [
    {
      tipo: "calidad",
      tabla: "tbexpedientesrespcalidad",
      pk: "idexpedienterespcalidad",
      colLegacy: "idresponsablecalidad",
      primero: d.calidad,
      segundo: d.calidadSecundario,
    },
    {
      tipo: "seguridad",
      tabla: "tbexpedientesrespseguridad",
      pk: "idexpedienterespseguridad",
      colLegacy: "idresponsableseguridad",
      primero: d.seguridad,
      segundo: d.seguridadSecundario,
    },
  ] as const;
  for (const cfg of rolesMulti) {
    if (cfg.primero === null || cfg.segundo === null) {
      omitir(
        run,
        S,
        `responsables de ${cfg.tipo} múltiples`,
        `sin dos personas activas con rol ${cfg.tipo}`,
      );
      continue;
    }
    const baseUrl = `${url}/entidades/${cfg.tipo}`;
    const leerMulti = () =>
      filas(
        run.db,
        sql`SELECT idusuario, esprincipal
          FROM ${sql.table(`expedientes_legacy.${cfg.tabla}`)}
          WHERE idexpediente = ${id} ORDER BY ${sql.ref(cfg.pk)}`,
      );
    comprobarIgual(
      run,
      S,
      `${cfg.tabla}: estado inicial, asignado antes de registrar la cabecera (principal ${cfg.primero})`,
      await leerMulti(),
      [{ idusuario: cfg.primero, esprincipal: -1 }],
    );
    const creado = await ejecutar(
      run,
      S,
      `POST entidades/${cfg.tipo} (secundario)`,
      id,
      () => peticion(run, "POST", baseUrl, { idUsuario: cfg.segundo, esPrincipal: false }),
      201,
      "registra",
    );
    const idSegundo = nuevoId(creado, `POST entidades/${cfg.tipo}`);
    comprobarFila(
      run,
      S,
      `respuesta POST entidades/${cfg.tipo}: idUsuario y esPrincipal=false`,
      cuerpoDe(creado),
      { idUsuario: cfg.segundo, esPrincipal: false },
    );
    comprobarIgual(
      run,
      S,
      `${cfg.tabla}: principal ${cfg.primero} (-1) y secundario ${cfg.segundo} (0)`,
      await leerMulti(),
      [
        { idusuario: cfg.primero, esprincipal: -1 },
        { idusuario: cfg.segundo, esprincipal: 0 },
      ],
    );
    comprobarFila(
      run,
      S,
      `TbExpedientes.${cfg.colLegacy}: sigue siendo el principal ${cfg.primero}`,
      await plano(run, id),
      { [cfg.colLegacy]: cfg.primero },
    );
    const rechazo = await ejecutar(
      run,
      S,
      `PATCH entidades/${cfg.tipo}/:rel/principal sin confirmar (S9)`,
      id,
      () => peticion(run, "PATCH", `${baseUrl}/${idSegundo}/principal`, {}),
      409,
      "no-registra",
    );
    comprobarFila(
      run,
      S,
      `respuesta 409 entidades/${cfg.tipo}: requiereConfirmacion=true`,
      cuerpoDe(rechazo),
      { requiereConfirmacion: true },
    );
    await ejecutar(
      run,
      S,
      `PATCH entidades/${cfg.tipo}/:rel/principal con confirmarCambioPrincipal`,
      id,
      () =>
        peticion(run, "PATCH", `${baseUrl}/${idSegundo}/principal`, {
          confirmarCambioPrincipal: true,
        }),
      204,
      "registra",
    );
    comprobarIgual(
      run,
      S,
      `${cfg.tabla}: ${cfg.segundo} pasa a principal (-1) y ${cfg.primero} a secundario (0)`,
      await leerMulti(),
      [
        { idusuario: cfg.primero, esprincipal: 0 },
        { idusuario: cfg.segundo, esprincipal: -1 },
      ],
    );
    comprobarFila(
      run,
      S,
      `TbExpedientes.${cfg.colLegacy}: sincronizado al nuevo principal ${cfg.segundo}`,
      await plano(run, id),
      { [cfg.colLegacy]: cfg.segundo },
    );
    await ejecutar(
      run,
      S,
      `DELETE entidades/${cfg.tipo}/:rel (principal actual, S11)`,
      id,
      () => peticion(run, "DELETE", `${baseUrl}/${idSegundo}`),
      204,
      "registra",
    );
    comprobarIgual(
      run,
      S,
      `${cfg.tabla}: al borrar el principal, ${cfg.primero} promociona automáticamente a principal (-1)`,
      await leerMulti(),
      [{ idusuario: cfg.primero, esprincipal: -1 }],
    );
    comprobarFila(
      run,
      S,
      `TbExpedientes.${cfg.colLegacy}: vuelve a sincronizarse con ${cfg.primero}`,
      await plano(run, id),
      { [cfg.colLegacy]: cfg.primero },
    );
  }

  // Anualidades: un año se guarda y se sobrescribe; IVA, IPSI e IGIC fijos (entidades-ficha.ts `guardarAnualidad`).
  const Y = run.anio;
  const anual = `${url}/anualidades`;
  const leerAnual = () =>
    filas(
      run.db,
      sql`SELECT "año" AS anio, biiva::float8 AS biiva, biipsi::float8 AS biipsi, biigic::float8 AS biigic,
          biexenta::float8 AS biexenta, iva::float8 AS iva, ipsi::float8 AS ipsi, igic::float8 AS igic
        FROM expedientes_legacy.tbexpedientesanualidades
        WHERE idexpediente = ${id} ORDER BY "año", idanualidad`,
    );
  const fijos = { iva: 21, ipsi: 8, igic: 7 };
  await ejecutar(
    run,
    S,
    "POST anualidades",
    id,
    () => peticion(run, "POST", anual, { anio: Y, biiva: 1000.5, biipsi: 200 }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedientesanualidades: el año con sus importes y los porcentajes fijos",
    await leerAnual(),
    [{ anio: Y, biiva: 1000.5, biipsi: 200, biigic: null, biexenta: null, ...fijos }],
  );
  await ejecutar(
    run,
    S,
    "POST anualidades (mismo año)",
    id,
    () => peticion(run, "POST", anual, { anio: Y, biiva: 2000 }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedientesanualidades: el mismo año se actualiza, no se duplica",
    await leerAnual(),
    [{ anio: Y, biiva: 2000, biipsi: null, biigic: null, biexenta: null, ...fijos }],
  );
  await ejecutar(
    run,
    S,
    "POST anualidades (otro año)",
    id,
    () => peticion(run, "POST", anual, { anio: Y + 1, biexenta: 300 }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedientesanualidades: dos años",
    (await leerAnual()).map((f) => f.anio),
    [Y, Y + 1],
  );
  await ejecutar(
    run,
    S,
    "DELETE anualidades/:año",
    id,
    () => peticion(run, "DELETE", `${anual}/${Y + 1}`),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedientesanualidades: queda el primer año",
    (await leerAnual()).map((f) => f.anio),
    [Y],
  );
  await comprobarSiNo(run, S, "tbexpedientes", SI_NO_CABECERA, id);
}

// ── Suministradores ──────────────────────────────────────────────────────────────────────────────

/** suministradores.ts (y tests/suministradores.test.ts): roles de cada fila y ContratistaPrincipal de la cabecera. */
async function suministradores(run: Run, id: number): Promise<void> {
  const S = "suministradores";
  const { propio, ajenos } = run.datos;
  const [a1, a2] = ajenos;
  const url = `${URL_EXP(id)}/suministradores`;
  const rel = (s: number) =>
    relacionDe(
      run.db,
      "tbexpedientessuministradores",
      "idexpedientesuministrador",
      "idsuministrador",
      id,
      s,
    );
  const raiz = (s: number): NodoArbol => ({
    s,
    padre: null,
    cp: SI,
    sub: NO,
    desc: "Adjudicatario",
  });
  const hijo = (s: number, padre: number): NodoArbol => ({
    s,
    padre,
    cp: NO,
    sub: SI,
    desc: "Subcontratista",
  });
  const comprobarArbol = async (nombre: string, esperado: NodoArbol[], principal: string) => {
    comprobarIgual(
      run,
      S,
      `tbexpedientessuministradores: ${nombre}`,
      await arbolDe(run.db, id),
      ordenado(esperado),
    );
    comprobarFila(
      run,
      S,
      `TbExpedientes.ContratistaPrincipal = «${principal}» (¿raíz «Sí» de consorcio propio?)`,
      await plano(run, id),
      {
        contratistaprincipal: principal,
      },
    );
  };
  const colocar = (
    nombre: string,
    s: number,
    padreRel: number | null,
    registro: "registra" | "no-registra" = "registra",
    estado = 201,
  ) =>
    ejecutar(
      run,
      S,
      nombre,
      id,
      () => peticion(run, "POST", url, { idsuministrador: s, idpadre: padreRel }),
      estado,
      registro,
    );

  await colocar("POST contratista principal (empresa que no es de consorcio propio)", a1, null);
  await comprobarArbol("contratista principal Sí/No, «Adjudicatario»", [raiz(a1)], NO);
  await colocar("POST contratista principal (empresa de consorcio propio)", propio, null);
  await comprobarArbol("dos raíces", [raiz(a1), raiz(propio)], SI);
  await colocar("POST subcontratista bajo el de consorcio propio", a2, await rel(propio));
  await comprobarArbol(
    "subcontratista No/Sí, «Subcontratista»",
    [raiz(a1), raiz(propio), hijo(a2, propio)],
    SI,
  );

  const nodo = await rel(a2);
  await ejecutar(
    run,
    S,
    "PATCH mover bajo otro contratista",
    id,
    async () => peticion(run, "PATCH", `${url}/${nodo}`, { idpadre: await rel(a1) }),
    200,
    "registra",
  );
  await comprobarArbol(
    "mover bajo otro: sigue subcontratista (No/Sí)",
    [raiz(a1), raiz(propio), hijo(a2, a1)],
    SI,
  );
  await ejecutar(
    run,
    S,
    "PATCH mover a la raíz",
    id,
    () => peticion(run, "PATCH", `${url}/${nodo}`, { idpadre: null }),
    200,
    "registra",
  );
  await comprobarArbol(
    "mover a la raíz: roles de contratista (Sí/No) y «Adjudicatario»",
    [raiz(a1), raiz(propio), raiz(a2)],
    SI,
  );

  await ejecutar(
    run,
    S,
    "DELETE quitar la empresa movida",
    id,
    () => peticion(run, "DELETE", `${url}/${nodo}`),
    200,
    "registra",
  );
  await comprobarArbol("quitar la empresa movida", [raiz(a1), raiz(propio)], SI);
  await ejecutar(
    run,
    S,
    "DELETE quitar el contratista de consorcio propio",
    id,
    async () => peticion(run, "DELETE", `${url}/${await rel(propio)}`),
    200,
    "registra",
  );
  await comprobarArbol(
    "quitar la empresa propia: ContratistaPrincipal vuelve a «No»",
    [raiz(a1)],
    NO,
  );

  await colocar("POST de nuevo el de consorcio propio como contratista", propio, null);
  await colocar("POST de nuevo el subcontratista", a2, await rel(propio));
  await comprobarArbol(
    "árbol final: dos raíces y un subcontratista",
    [raiz(a1), raiz(propio), hijo(a2, propio)],
    SI,
  );

  // Reglas del legacy: una empresa no se repite en el mismo nivel y una con dependientes no se quita.
  const r1 = await colocar(
    "POST empresa repetida en el mismo nivel",
    propio,
    null,
    "no-registra",
    409,
  );
  comprobarFila(run, S, "mensaje de empresa repetida", cuerpoDe(r1), {
    error: "La empresa ya está vinculada directamente a este nivel.",
  });
  const r2 = await ejecutar(
    run,
    S,
    "DELETE empresa con dependientes",
    id,
    async () => peticion(run, "DELETE", `${url}/${await rel(propio)}`),
    409,
    "no-registra",
  );
  comprobarFila(run, S, "mensaje «Tiene dependencias.»", cuerpoDe(r2), {
    error: "Tiene dependencias.",
  });
  comprobarIgual(
    run,
    S,
    "tbexpedientessuministradores: el árbol no cambia con los rechazos",
    await arbolDe(run.db, id),
    ordenado([raiz(a1), raiz(propio), hijo(a2, propio)]),
  );
  await comprobarSiNo(
    run,
    S,
    "tbexpedientessuministradores",
    ["contratistaprincipal", "subcontratista"],
    id,
    3,
  );
}

// ── Hitos ────────────────────────────────────────────────────────────────────────────────────────

/** hitos.ts (tests/hitos.test.ts): alta, sobrescritura por fecha exacta y baja. */
async function hitos(run: Run, id: number): Promise<void> {
  const S = "hitos";
  const Y = run.anio;
  const url = `${URL_EXP(id)}/hitos`;
  const leer = () =>
    filas(
      run.db,
      sql`SELECT descripcion, to_char(fechahito, 'YYYY-MM-DD') AS fecha,
          to_char(fechagarantiahito, 'YYYY-MM-DD') AS fin, importe::float8 AS importe
        FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${id} ORDER BY fechahito`,
    );
  const h1 = {
    descripcion: `${run.marca} hito 1`,
    fecha: `${Y}-05-15`,
    fin: `${Y + 1}-05-15`,
    importe: 1234.5,
  };
  await ejecutar(
    run,
    S,
    "POST hito con fin de garantía e importe",
    id,
    () =>
      peticion(run, "POST", url, {
        descripcion: h1.descripcion,
        fecha: h1.fecha,
        finGarantia: h1.fin,
        importe: h1.importe,
      }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedienteshitos: el hito con descripción, fecha, fin de garantía e importe",
    await leer(),
    [h1],
  );
  const h2 = { descripcion: `${run.marca} hito 2`, fecha: `${Y}-06-15`, fin: null, importe: null };
  await ejecutar(
    run,
    S,
    "POST hito sin fin de garantía ni importe",
    id,
    () => peticion(run, "POST", url, { descripcion: h2.descripcion, fecha: h2.fecha }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedienteshitos: fin de garantía e importe vacíos quedan NULL",
    await leer(),
    [h1, h2],
  );
  const h1b = {
    ...h1,
    descripcion: `${run.marca} hito 1 (nueva descripción)`,
    fin: null,
    importe: null,
  };
  const cuerpoH1b = { descripcion: h1b.descripcion, fecha: h1b.fecha };
  const sustituir = await filas(
    run.db,
    sql`SELECT idhitoexpediente AS id, descripcion, importe::float8 AS importe,
        to_char(fechagarantiahito, 'YYYY-MM-DD') AS "finGarantia"
      FROM expedientes_legacy.tbexpedienteshitos
      WHERE idexpediente = ${id} AND fechahito = ${h1b.fecha}::timestamp`,
  );
  await ejecutar(
    run,
    S,
    "POST hito en la misma fecha (sobrescribe)",
    id,
    () => peticion(run, "POST", url, { ...cuerpoH1b, sustituir }),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedienteshitos: la misma fecha sustituye al hito (no lo duplica)",
    await leer(),
    [h1b, h2],
  );
  await ejecutar(
    run,
    S,
    "DELETE hito por fecha",
    id,
    () => peticion(run, "DELETE", `${url}/${h2.fecha}`),
    204,
    "registra",
  );
  comprobarIgual(run, S, "tbexpedienteshitos: queda el primer hito", await leer(), [h1b]);
}

// ── Modificados ──────────────────────────────────────────────────────────────────────────────────

/** modificados.ts (tests/modificados.test.ts): alta, edición (sin tocar la fecha que no cambia) y baja. */
async function modificados(run: Run, id: number): Promise<void> {
  const S = "modificados";
  const Y = run.anio;
  const url = `${URL_EXP(id)}/modificados`;
  const leer = () =>
    filas(
      run.db,
      sql`SELECT nmodificado AS numero, descripcion, to_char(fechafirmamodificado, 'YYYY-MM-DD') AS firma,
          to_char(fechafinmodificado, 'YYYY-MM-DD') AS fin
        FROM expedientes_legacy.tbexpedientesmodificados WHERE idexpediente = ${id} ORDER BY nmodificado`,
    );
  const m1 = {
    numero: "1",
    descripcion: `${run.marca} modificado 1`,
    firma: `${Y}-07-01`,
    fin: `${Y + 1}-07-01`,
  };
  await ejecutar(
    run,
    S,
    "POST modificado con fechas",
    id,
    () => peticion(run, "POST", url, m1),
    204,
    "registra",
  );
  comprobarIgual(run, S, "tbexpedientesmodificados: el modificado con sus fechas", await leer(), [
    m1,
  ]);
  const m2 = { numero: "2", descripcion: `${run.marca} modificado 2`, firma: null, fin: null };
  await ejecutar(
    run,
    S,
    "POST modificado sin fechas",
    id,
    () => peticion(run, "POST", url, { numero: "2", descripcion: m2.descripcion }),
    204,
    "registra",
  );
  comprobarIgual(run, S, "tbexpedientesmodificados: las fechas vacías quedan NULL", await leer(), [
    m1,
    m2,
  ]);
  const ids = (
    await sql<{
      id: number;
      numero: string;
    }>`SELECT idexpedientemodificado AS id, nmodificado AS numero
      FROM expedientes_legacy.tbexpedientesmodificados WHERE idexpediente = ${id}`.execute(run.db)
  ).rows;
  const idm1 = ids.find((f) => f.numero === "1")?.id;
  const idm2 = ids.find((f) => f.numero === "2")?.id;
  if (idm1 === undefined || idm2 === undefined)
    throw new Interrumpido("Faltan los modificados creados");
  const editado = { ...m1, descripcion: `${run.marca} modificado 1 (editado)` };
  await ejecutar(
    run,
    S,
    "PUT modificado (edición)",
    id,
    () => peticion(run, "PUT", `${url}/${idm1}`, editado),
    204,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "tbexpedientesmodificados: la descripción cambia y las fechas se conservan",
    await leer(),
    [editado, m2],
  );
  const sinCambios = await ejecutar(
    run,
    S,
    "PUT modificado sin cambios",
    id,
    () => peticion(run, "PUT", `${url}/${idm1}`, editado),
    409,
    "no-registra",
  );
  comprobarFila(run, S, "mensaje «No hay cambios que guardar»", cuerpoDe(sinCambios), {
    error: "No hay cambios que guardar",
  });
  await ejecutar(
    run,
    S,
    "DELETE modificado",
    id,
    () => peticion(run, "DELETE", `${url}/${idm2}`),
    204,
    "registra",
  );
  comprobarIgual(run, S, "tbexpedientesmodificados: queda el primero", await leer(), [editado]);
}

// ── Altas derivadas ──────────────────────────────────────────────────────────────────────────────

type Derivado = {
  seccion: string;
  tipo: "lote" | "basado";
  padre: number;
  ordinal: string;
  nemotecnico: string;
  titulo: string;
  tituloPadre: string;
  codexp: string;
  banderas: { esam: string; eslote: string; esbasado: string; esexpediente: string };
  tipoTexto: string;
  tipoInforme: string;
};

/**
 * alta.test.ts «propuesta de un derivado» y «alta de un derivado: las colecciones del padre»: la
 * cabecera propuesta, la heredada y lo que copia el alta (comerciales, CPV, PECAL, RAC, lugares,
 * responsables normalizados y el árbol de suministradores remapeado), sin hitos, modificados ni anualidades.
 */
async function altaDerivado(run: Run, e: Derivado): Promise<number> {
  const S = e.seccion;
  const d = run.datos;
  const prop = await ejecutar(
    run,
    S,
    `GET propuesta (${e.tipo} de ${e.padre})`,
    null,
    () => peticion(run, "GET", `/api/expedientes/alta/propuesta?tipo=${e.tipo}&padre=${e.padre}`),
    200,
    "ignora",
  );
  const propuesta = cuerpoDe(prop);
  comprobarFila(
    run,
    S,
    "la propuesta: ordinal, nemotécnico y título del derivado",
    (propuesta.cuerpo ?? {}) as Fila,
    {
      ordinal: e.ordinal,
      nemotecnico: e.nemotecnico,
      titulo: e.titulo,
      postagedo: SI,
    },
  );
  comprobarFila(
    run,
    S,
    "la propuesta: banderas del tipo y título del padre",
    {
      ...(((propuesta.edicion ?? {}) as Fila).banderas as Fila),
      tituloPadre: propuesta.tituloPadre,
    },
    { ...e.banderas, tituloPadre: e.tituloPadre },
  );

  const desde = ahoraMadrid();
  const res = await ejecutar(
    run,
    S,
    `POST /api/expedientes (${e.tipo} derivado)`,
    null,
    () =>
      peticion(run, "POST", "/api/expedientes", {
        ...((propuesta.cuerpo ?? {}) as Cuerpo),
        codexp: e.codexp,
        tipoAlta: e.tipo,
        idexpedientepadre: e.padre,
      }),
    201,
    "ignora",
  );
  const hasta = ahoraMadrid();
  const id = nuevoId(res, `El alta del ${e.tipo}`);
  const previo = run.creados[run.creados.length - 1] ?? run.antes.maximos.tbexpedientes ?? 0;
  run.creados.push(id);
  comprobarFila(
    run,
    S,
    "respuesta: estado «Oferta» y sin avisos",
    { ...cuerpoDe(res), avisos: JSON.stringify(cuerpoDe(res).avisos) },
    { estado: "Oferta", avisos: "[]" },
  );
  comprobar(
    run,
    S,
    `el id ${id} viene de la identidad: mayor que el anterior (${previo})`,
    id > previo,
  );
  comprobarFila(
    run,
    S,
    "TbExpedientes: padre, banderas, tipo, ordinal, nemotécnico, título y valores heredados",
    await plano(run, id),
    {
      idexpedientepadre: e.padre,
      ...e.banderas,
      tipo: e.tipoTexto,
      tipoinforme: e.tipoInforme,
      ordinal: e.ordinal,
      nemotecnico: e.nemotecnico,
      titulo: e.titulo,
      codexp: e.codexp === "" ? null : e.codexp,
      estado: "Oferta",
      postagedo: SI,
      aplicaestado: SI,
      hpsaplica: NO,
      agedysaplica: NO,
      ambito: "Defensa",
      idorganocontratacion: d.organo,
      idejercito: d.ejercito.id,
      idresponsablecalidad: d.calidad,
      idresponsableseguridad: d.seguridad,
      fechaadjudicacion: null,
      garantiameses: null,
      fechafingarantia: null,
    },
  );
  // alta.ts: PECAL heredado (sincronizarCabeceraPecal) y ContratistaPrincipal recalculado tras copiar el árbol.
  comprobarFila(
    run,
    S,
    "TbExpedientes: CadenaPECAL/PECAL del PECAL heredado y ContratistaPrincipal recalculado",
    await plano(run, id),
    {
      cadenapecal: d.cadenaPecal[0],
      pecal: SI,
      contratistaprincipal: SI,
    },
  );

  const heredado = coleccionesAm(run);
  const copiado = await Promise.all(
    heredado.simples.map(
      async ([tabla, columna]) => [tabla, await idsDe(run.db, tabla, columna, id)] as const,
    ),
  );
  comprobarIgual(
    run,
    S,
    "copia comerciales, CPV, PECAL, RAC y lugares del padre, sin repetidos",
    copiado,
    heredado.simples.map(([tabla, , ids]) => [tabla, ids]),
  );
  comprobarIgual(
    run,
    S,
    "copia los responsables (banderas «Sí»/«No» normalizadas, una fila por persona)",
    await filas(
      run.db,
      sql`SELECT idusuario, espreventa, esjefeproyecto, correosiempre
        FROM expedientes_legacy.tbexpedientesresponsables
        WHERE idexpediente = ${id} ORDER BY idexpedienteresponsable`,
    ),
    [{ idusuario: d.responsables[0], espreventa: NO, esjefeproyecto: SI, correosiempre: SI }],
  );
  await comprobarPersonas(run, S, id, [d.responsables[0]], true);
  const arbol = await arbolDe(run.db, id);
  comprobarIgual(
    run,
    S,
    "copia el árbol de suministradores con los roles de AsignarRolPorTipo",
    arbol,
    heredado.arbol,
  );
  const ajenas = (
    await sql<{ n: string }>`SELECT count(*) AS n
      FROM expedientes_legacy.tbexpedientessuministradores x
      JOIN expedientes_legacy.tbexpedientessuministradores p ON p.idexpedientesuministrador = x.idpadre
      WHERE x.idexpediente = ${id} AND p.idexpediente <> ${id}`.execute(run.db)
  ).rows[0]?.n;
  comprobar(
    run,
    S,
    "el árbol copiado cuelga solo de filas del derivado (idpadre remapeado)",
    Number(ajenas) === 0,
  );
  const noCopia = [
    await cuenta(run.db, "tbexpedienteshitos", id),
    await cuenta(run.db, "tbexpedientesmodificados", id),
    await cuenta(run.db, "tbexpedientesanualidades", id),
  ];
  comprobarIgual(run, S, "no copia hitos, modificados ni anualidades", noCopia, [0, 0, 0]);
  await comprobarSiNo(run, S, "tbexpedientes", SI_NO_CABECERA, id);
  await comprobarSiNo(
    run,
    S,
    "tbexpedientesresponsables",
    ["espreventa", "esjefeproyecto", "correosiempre"],
    id,
  );
  await comprobarSiNo(
    run,
    S,
    "tbexpedientessuministradores",
    ["contratistaprincipal", "subcontratista"],
    id,
    3,
  );
  await comprobarCreacion(run, S, id, desde, hasta);
  return id;
}

// ── Expediente individual (para cambiar tipo y eliminar) ─────────────────────────────────────────

/** Un individual con hijas de cada clase: lo que se convierte de tipo y se elimina al final. */
async function individual(run: Run): Promise<number> {
  const S = "alta-individual";
  const d = run.datos;
  const desde = ahoraMadrid();
  const res = await ejecutar(
    run,
    S,
    "POST /api/expedientes (individual)",
    null,
    () =>
      peticion(run, "POST", "/api/expedientes", {
        ...CUERPO_VACIO,
        tipoAlta: "individual",
        idexpedientepadre: null,
        titulo: `${run.marca} individual`,
        codexp: `${run.marca}/IND`,
        ambito: "Defensa",
        aplicaestado: SI,
        agedys: "no",
      }),
    201,
    "ignora",
  );
  const hasta = ahoraMadrid();
  const id = nuevoId(res, "El alta del individual");
  run.creados.push(id);
  comprobarFila(
    run,
    S,
    "TbExpedientes: individual (banderas, tipo, tipo de informe)",
    await plano(run, id),
    {
      esam: NO,
      eslote: NO,
      esbasado: NO,
      esexpediente: SI,
      tipo: "Expediente individual",
      tipoinforme: "C",
      contratistaprincipal: "",
    },
  );
  await comprobarCreacion(run, S, id, desde, hasta);
  const url = URL_EXP(id);
  await ejecutar(
    run,
    S,
    "POST comercial",
    id,
    () => peticion(run, "POST", `${url}/comerciales`, { idComercial: d.comerciales[0] }),
    204,
    "registra",
  );
  await ejecutar(
    run,
    S,
    "POST hito",
    id,
    () =>
      peticion(run, "POST", `${url}/hitos`, {
        descripcion: `${run.marca} hito individual`,
        fecha: `${run.anio}-05-15`,
      }),
    204,
    "registra",
  );
  await ejecutar(
    run,
    S,
    "POST responsable",
    id,
    () => peticion(run, "POST", `${url}/responsables`, { idUsuario: d.responsables[0] }),
    204,
    "registra",
  );
  await ejecutar(
    run,
    S,
    "POST empresa",
    id,
    () =>
      peticion(run, "POST", `${url}/suministradores`, {
        idsuministrador: d.ajenos[0],
        idpadre: null,
      }),
    201,
    "registra",
  );
  comprobarIgual(
    run,
    S,
    "el individual tiene una fila de comerciales, hitos, responsables y suministradores",
    [
      await cuenta(run.db, "tbexpedientescomerciales", id),
      await cuenta(run.db, "tbexpedienteshitos", id),
      await cuenta(run.db, "tbexpedientesresponsables", id),
      await cuenta(run.db, "tbexpedientessuministradores", id),
    ],
    [1, 1, 1, 1],
  );
  await comprobarPersonas(run, S, id, [d.responsables[0]], false);
  return id;
}

// ── Cambiar tipo ─────────────────────────────────────────────────────────────────────────────────

/** cambiar-tipo.ts (tests/cambiar-tipo.test.ts): solo cambian padre, banderas, Tipo y TipoInforme; ordinal, nemotécnico y título no. */
async function cambiarTipo(run: Run, am: number, z: number): Promise<void> {
  const S = "cambiar-tipo";
  const url = `${URL_EXP(z)}/cambiar-tipo`;
  const banderas = (esam: string, eslote: string, esbasado: string, esexpediente: string) => ({
    esam,
    eslote,
    esbasado,
    esexpediente,
  });
  const pasos: {
    nombre: string;
    cuerpo: Cuerpo;
    nodo: string;
    padre: number | null;
    esperado: Fila;
  }[] = [
    {
      nombre: "individual → lote (sin padre)",
      cuerpo: { tipo: "lote" },
      nodo: "L",
      padre: null,
      esperado: { ...banderas(NO, SI, NO, NO), tipo: "Lote", tipoinforme: "Lote" },
    },
    {
      nombre: "lote → lote de acuerdo marco",
      cuerpo: { tipo: "lote-de-acuerdo-marco", idpadre: am },
      nodo: "L",
      padre: am,
      esperado: { ...banderas(NO, SI, NO, NO), tipo: "Lote", tipoinforme: "Lote" },
    },
    {
      nombre: "lote → acuerdo marco",
      cuerpo: { tipo: "acuerdo-marco" },
      nodo: "AM",
      padre: null,
      esperado: { ...banderas(SI, NO, NO, NO), tipo: "Acuerdo Marco", tipoinforme: "AM" },
    },
    {
      nombre: "acuerdo marco → basado de AM",
      cuerpo: { tipo: "basado", idpadre: am },
      nodo: "B",
      padre: am,
      esperado: {
        ...banderas(NO, NO, SI, NO),
        tipo: "Contrato Basado de AM",
        tipoinforme: "Basado",
      },
    },
    {
      nombre: "basado → expediente independiente",
      cuerpo: { tipo: "independiente" },
      nodo: "C",
      padre: null,
      esperado: { ...banderas(NO, NO, NO, SI), tipo: "Expediente individual", tipoinforme: "C" },
    },
  ];
  for (const p of pasos) {
    const res = await ejecutar(
      run,
      S,
      `POST cambiar-tipo: ${p.nombre}`,
      z,
      () => peticion(run, "POST", url, p.cuerpo),
      200,
      "registra",
    );
    comprobarFila(
      run,
      S,
      `respuesta: nodo ${p.nodo} y padre ${p.padre ?? "ninguno"}`,
      cuerpoDe(res),
      { id: z, tipo: p.nodo, idpadre: p.padre },
    );
    comprobarFila(
      run,
      S,
      `TbExpedientes: ${p.nombre}: padre, banderas, Tipo y TipoInforme; título, ordinal y nemotécnico intactos`,
      await plano(run, z),
      {
        idexpedientepadre: p.padre,
        ...p.esperado,
        titulo: `${run.marca} individual`,
        ordinal: null,
        nemotecnico: null,
      },
    );
    await comprobarSiNo(run, S, "tbexpedientes", ["esam", "eslote", "esbasado", "esexpediente"], z);
  }
  // Un AM con derivados no se puede convertir (cambiar-tipo.ts): no cambia nada.
  const rechazo = await ejecutar(
    run,
    S,
    "POST cambiar-tipo del AM con derivados",
    am,
    () => peticion(run, "POST", `${URL_EXP(am)}/cambiar-tipo`, { tipo: "independiente" }),
    409,
    "no-registra",
  );
  comprobarFila(run, S, "mensaje «El AM tiene derivados…»", cuerpoDe(rechazo), {
    error: MENSAJES.derivadosAM,
  });
  comprobarFila(run, S, "TbExpedientes: el AM sigue siendo AM", await plano(run, am), {
    esam: SI,
    tipo: "Acuerdo Marco",
  });
}

// ── E2E ──────────────────────────────────────────────────────────────────────────────────────────

/** e2e.ts (tests/e2e.test.ts): enlazar (encola la familia en TbE2ECola) y desvincular la familia; no registra último cambio. */
async function e2e(run: Run, familia: number[]): Promise<void> {
  const S = "e2e";
  const [raiz, , hoja] = familia;
  if (raiz === undefined || hoja === undefined) throw new Interrumpido("Familia E2E incompleta");
  const url = (id: number) => `${URL_EXP(id)}/e2e`;
  const enlaces = () =>
    filas(
      run.db,
      sql`SELECT l.idexpediente, l.ordinale2e, e.ordinale2e AS ordinal_expediente,
          to_char(l.fechaalta, 'YYYY-MM-DD HH24:MI:SS') AS alta, to_char(l.fechabaja, 'YYYY-MM-DD HH24:MI:SS') AS baja,
          l.idusuarioalta, l.idusuariobaja, l.motivobaja
        FROM expedientes_legacy.tbe2eenlaces l
        JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = l.idexpediente
        WHERE l.idexpediente = ANY(${familia}::int[]) ORDER BY l.idenlace`,
    );
  // Los ordinales de miembro salen de la secuencia compartida con el Access (L28 de odd/tasks/e2e-exportador.md):
  // se esperan crecientes en el orden de la familia y por encima del último valor de la secuencia, con huecos
  // permitidos. `pg_sequence_last_value` lee la secuencia sin consumir valores (NULL si aún no se ha usado).
  const previo = Number(
    (
      await sql<{
        v: string | null;
      }>`SELECT pg_sequence_last_value('expedientes_legacy.tbexpedientes_ordinale2e_seq'::regclass) AS v`.execute(
        run.db,
      )
    ).rows[0]?.v ?? 0,
  );
  const secuenciaCola = await ultimoValor(run, SECUENCIA_COLA);
  const cabeceraPrevia = await cabecera(run.db, raiz);

  const desde = ahoraMadrid();
  const e = await ejecutar(
    run,
    S,
    "POST enlazar a E2E (desde un basado: enlaza toda la familia)",
    hoja,
    () => peticion(run, "POST", url(hoja)),
    200,
    "no-registra",
  );
  const hasta = ahoraMadrid();
  comprobarFila(run, S, "respuesta: enlaza 3 expedientes", cuerpoDe(e), {
    accion: "enlazar",
    cantidad: 3,
    enlazado: true,
  });
  // e2e.ts: un nextval de la secuencia por miembro, en el orden de la familia (raíz, hijos…); con huecos.
  const enlazadas = await enlaces();
  const ordinales = enlazadas.map((f) => Number(f.ordinale2e));
  comprobar(
    run,
    S,
    `OrdinalE2E de la familia: de la secuencia, estrictamente crecientes en el orden de la familia y por encima del último valor previo de la secuencia (${previo}), huecos permitidos`,
    ordinales.length === familia.length &&
      ordinales.every(
        (o, i) => Number.isInteger(o) && o > (i === 0 ? previo : (ordinales[i - 1] as number)),
      ),
    `previo ${previo}, ordinales ${ordinales.join(", ")}`,
  );
  comprobarIgual(
    run,
    S,
    `tbe2eenlaces y OrdinalE2E de TbExpedientes igual al del enlace, enlace vivo de la persona ${run.u0}`,
    enlazadas.map((f) => ({ ...f, alta: enVentana(f.alta, desde, hasta) })),
    familia.map((id, i) => ({
      idexpediente: id,
      ordinale2e: ordinales[i],
      ordinal_expediente: ordinales[i],
      alta: "en-ventana",
      baja: null,
      idusuarioalta: run.u0,
      idusuariobaja: null,
      motivobaja: null,
    })),
  );
  const estado = await peticion(run, "GET", url(raiz));
  comprobarFila(run, S, "GET e2e de la raíz: enlazado", cuerpoDe(estado), { enlazado: true });
  // La fila que recogerá Automatización: la entrega, «Enviado» y HashUltimaExportacion no son de la web.
  const encoladas = await colaDe(run, familia);
  const fila = encoladas[0];
  const difCola = diferencias(
    fila && { ...fila, deteccion: enVentana(fila.deteccion, desde, hasta) },
    {
      idexpediente: raiz,
      tipoorigen: "Auto",
      estado: "Pendiente",
      estadoimportacion: "Pendiente",
      fechaprocesado: null,
      idusuarioorigen: run.u0,
      deteccion: "en-ventana",
    },
  );
  comprobar(
    run,
    S,
    `enlazar: TbE2ECola gana una única fila de la raíz, Auto/Pendiente/Pendiente, FechaProcesado NULL e IDUsuarioOrigen=${run.u0}, con ordinal de su secuencia y HashDetectado`,
    encoladas.length === 1 &&
      difCola.length === 0 &&
      Number(fila?.ordinale2e) > secuenciaCola &&
      Number(fila?.largo_hash) > 0,
    `filas ${encoladas.length}, ordinal ${fila?.ordinale2e}, previo ${secuenciaCola}, largo del hash ${fila?.largo_hash}; ${difCola.join("; ")}`,
  );
  comprobarIgual(
    run,
    S,
    "enlazar: HashActual y HashUltimaExportacion de la raíz no cambian",
    hashes(await cabecera(run.db, raiz)),
    hashes(cabeceraPrevia),
  );

  const desde2 = ahoraMadrid();
  const b = await ejecutar(
    run,
    S,
    "POST desvincular de E2E",
    hoja,
    () => peticion(run, "POST", url(hoja)),
    200,
    "no-registra",
  );
  const hasta2 = ahoraMadrid();
  comprobarFila(run, S, "respuesta: desvincula 3 expedientes", cuerpoDe(b), {
    accion: "desvincular",
    cantidad: 3,
    enlazado: false,
  });
  comprobarIgual(
    run,
    S,
    `tbe2eenlaces: baja con motivo «Manual desde Gestión» e IDUsuarioBaja=${run.u0}; OrdinalE2E de TbExpedientes a NULL`,
    (await enlaces()).map((f) => ({
      ...f,
      alta: enVentana(f.alta, desde, hasta),
      baja: enVentana(f.baja, desde2, hasta2),
    })),
    familia.map((id, i) => ({
      idexpediente: id,
      ordinale2e: ordinales[i],
      ordinal_expediente: null,
      alta: "en-ventana",
      baja: "en-ventana",
      idusuarioalta: run.u0,
      idusuariobaja: run.u0,
      motivobaja: "Manual desde Gestión",
    })),
  );
  comprobarFila(
    run,
    S,
    "GET e2e de la raíz: ya no está enlazado",
    cuerpoDe(await peticion(run, "GET", url(raiz))),
    { enlazado: false },
  );
}

// ── Gestor E2E ───────────────────────────────────────────────────────────────────────────────────

const SECUENCIA_COLA = "expedientes_legacy.tbreservaordinale2ecola_id_seq";
const SECUENCIA_MIEMBROS = "expedientes_legacy.tbexpedientes_ordinale2e_seq";
/** `MOTIVO_BAJA_GESTOR` literal: el motivo exacto del Access (`Form_FormE2EGestionEnlaces.cls:98`). */
const MOTIVO_GESTOR = "Baja desde form de Gestión";

/** Último valor entregado por una secuencia, SIN consumir ninguno (`pg_sequence_last_value`; 0 si aún no se usó). */
async function ultimoValor(run: Run, secuencia: string): Promise<number> {
  const { rows } = await sql<{
    v: string | null;
  }>`SELECT pg_sequence_last_value(${secuencia}::regclass) AS v`.execute(run.db);
  return Number(rows[0]?.v ?? 0);
}

/** Las filas de TbE2ECola de los expedientes dados (en la base compartida solo se miran las de la familia de la ejecución). */
const colaDe = (run: Run, ids: number[]) =>
  filas(
    run.db,
    sql`SELECT idcola, idexpediente, ordinale2e, tipoorigen, estado, estadoimportacion,
        fechaprocesado, idusuarioorigen, coalesce(length(btrim(hashdetectado)), 0)::int AS largo_hash,
        to_char(fechadeteccion, 'YYYY-MM-DD HH24:MI:SS') AS deteccion
      FROM expedientes_legacy.tbe2ecola WHERE idexpediente = ANY(${ids}::int[]) ORDER BY idcola`,
  );

/** Los dos hashes de E2E de una cabecera de TbExpedientes. */
const hashes = (c: Fila | undefined) => ({
  hashactual: c?.hashactual ?? null,
  hashultimaexportacion: c?.hashultimaexportacion ?? null,
});

/** Los enlaces de los expedientes dados, vivos y dados de baja. */
const enlacesDe = (run: Run, ids: number[]) =>
  filas(
    run.db,
    sql`SELECT idenlace, idexpediente, ordinale2e,
        to_char(fechaalta, 'YYYY-MM-DD HH24:MI:SS') AS alta, to_char(fechabaja, 'YYYY-MM-DD HH24:MI:SS') AS baja,
        idusuarioalta, idusuariobaja, motivobaja
      FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente = ANY(${ids}::int[]) ORDER BY idenlace`,
  );

/** `OrdinalE2E` de TbExpedientes por id. */
async function ordinalesDe(run: Run, ids: number[]): Promise<Record<number, number | null>> {
  const rows = await filas(
    run.db,
    sql`SELECT idexpediente, ordinale2e FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ANY(${ids}::int[]) ORDER BY idexpediente`,
  );
  return Object.fromEntries(
    rows.map((f) => [Number(f.idexpediente), f.ordinale2e === null ? null : Number(f.ordinale2e)]),
  );
}

/** Huella de las tres tablas en las que escribe el Gestor E2E, sin las filas de los expedientes `excluir`. */
async function huellasGestor(run: Run, excluir: number[]) {
  return {
    tbe2ecola: await huella(run.db, "tbe2ecola", excluir, run.u0),
    tbe2eenlaces: await huella(run.db, "tbe2eenlaces", excluir, run.u0),
    tbexpedientes: await huella(run.db, "tbexpedientes", excluir, run.u0),
  };
}

/**
 * Gestor E2E (src/server/e2e-gestor.ts; L13 de odd/tasks/gestor-e2e.md, SANEAMIENTO): «Exportar a E2E ahora»,
 * «Generar JSON» y «Desvincular» escriben en tablas `*_legacy` compartidas (TbE2ECola, OrdinalE2E de
 * TbExpedientes y TbE2EEnlaces) y la web solo deja pasar a tramitadores. Todo sobre la familia de la
 * ejecución (marcada CERT-…) más un lote nuevo, también suyo, que se elimina al final por la API.
 */
async function gestorE2e(run: Run, familia: number[]): Promise<void> {
  const S = "gestor-e2e";
  const [raiz, lote, hoja] = familia;
  if (raiz === undefined || lote === undefined || hoja === undefined)
    throw new Interrumpido("Familia E2E incompleta");
  const u0 = run.u0;
  const url = (id: number, accion: string) => `${URL_EXP(id)}/e2e/${accion}`;

  // Preparación: la familia enlazada (el Gestor solo exporta y desvincula enlaces vivos).
  const enlazar = await ejecutar(
    run,
    S,
    "preparación: enlazar la familia a E2E (desde el basado)",
    hoja,
    () => peticion(run, "POST", `${URL_EXP(hoja)}/e2e`),
    200,
    "no-registra",
  );
  comprobarFila(run, S, "preparación: enlaza 3 expedientes", cuerpoDe(enlazar), {
    accion: "enlazar",
    cantidad: 3,
    enlazado: true,
  });

  // 1) «Exportar a E2E ahora» (desde el basado: la fila es de la raíz).
  const colaPrevia = await colaDe(run, familia);
  const secuenciaCola = await ultimoValor(run, SECUENCIA_COLA);
  const cabeceraPrevia = await cabecera(run.db, raiz);
  const desdeX = ahoraMadrid();
  const exportar = await ejecutar(
    run,
    S,
    "Exportar a E2E ahora",
    hoja,
    () => peticion(run, "POST", url(hoja, "exportar")),
    200,
    "no-registra",
  );
  const hastaX = ahoraMadrid();
  const colaAhora = await colaDe(run, familia);
  const previas = new Set(colaPrevia.map((f) => f.idcola));
  const nuevas = colaAhora.filter((f) => !previas.has(f.idcola));
  const fila = nuevas[0];
  const filaColaX = fila && { ...fila, deteccion: enVentana(fila.deteccion, desdeX, hastaX) };
  const difCola = diferencias(filaColaX, {
    idexpediente: raiz,
    tipoorigen: "Manual",
    estado: "Pendiente",
    estadoimportacion: "Pendiente",
    fechaprocesado: null,
    idusuarioorigen: u0,
    deteccion: "en-ventana",
  });
  comprobar(
    run,
    S,
    `Exportar a E2E ahora: TbE2ECola gana una única fila de la raíz, Manual/Pendiente/Pendiente, FechaProcesado NULL e IDUsuarioOrigen=${u0}`,
    colaAhora.length === colaPrevia.length + 1 && nuevas.length === 1 && difCola.length === 0,
    `filas ${colaPrevia.length} → ${colaAhora.length}, nuevas ${nuevas.length}; ${difCola.join("; ")}`,
  );
  const ordinalCola = Number(fila?.ordinale2e);
  comprobar(
    run,
    S,
    `Exportar a E2E ahora: OrdinalE2E de la cola de tbreservaordinale2ecola_id_seq (${ordinalCola} > last_value previo ${secuenciaCola}, sin MAX+1) y HashDetectado presente`,
    Number.isInteger(ordinalCola) && ordinalCola > secuenciaCola && Number(fila?.largo_hash) > 0,
    `ordinal ${fila?.ordinale2e}, previo ${secuenciaCola}, largo del hash ${fila?.largo_hash}`,
  );
  comprobarFila(
    run,
    S,
    "Exportar a E2E ahora: respuesta con la fila, el ordinal y el mensaje «encolado»",
    cuerpoDe(exportar),
    {
      idCola: fila?.idcola as number,
      idExpediente: raiz,
      ordinal: ordinalCola,
      miembros: 3,
      mensaje: MENSAJES_GESTOR_E2E.exportado,
    },
  );
  const cabeceraX = await cabecera(run.db, raiz);
  comprobarIgual(
    run,
    S,
    "Exportar a E2E ahora: HashActual y HashUltimaExportacion de la raíz no cambian",
    hashes(cabeceraX),
    hashes(cabeceraPrevia),
  );

  // Preparación del «Generar JSON»: un lote nuevo (propio) bajo el AM, sin OrdinalE2E, en una familia ya enlazada.
  const propuesta = await ejecutar(
    run,
    S,
    "preparación: GET propuesta (lote nuevo del AM, el miembro sin OrdinalE2E)",
    null,
    () => peticion(run, "GET", `/api/expedientes/alta/propuesta?tipo=lote&padre=${raiz}`),
    200,
    "ignora",
  );
  const altaNuevo = await ejecutar(
    run,
    S,
    "preparación: POST /api/expedientes (lote nuevo)",
    null,
    () =>
      peticion(run, "POST", "/api/expedientes", {
        ...((cuerpoDe(propuesta).cuerpo ?? {}) as Cuerpo),
        codexp: "",
        tipoAlta: "lote",
        idexpedientepadre: raiz,
      }),
    201,
    "ignora",
  );
  const nuevo = nuevoId(altaNuevo, "El alta del lote del Gestor E2E");
  run.creados.push(nuevo);
  const miembros = [...familia, nuevo];
  const ordinalesPrevios = await ordinalesDe(run, miembros);
  comprobar(
    run,
    S,
    "preparación: el lote nuevo no tiene OrdinalE2E y los tres miembros enlazados sí",
    ordinalesPrevios[nuevo] === null && familia.every((id) => ordinalesPrevios[id] !== null),
    JSON.stringify(ordinalesPrevios),
  );

  // 4) El permiso, con la familia enlazada y un miembro sin ordinal: si el guardián faltara, escribiría.
  const idTecnico = await prepararTecnico(run.db, run.datos);
  if (idTecnico === null) {
    omitir(
      run,
      S,
      "Permiso: una persona sin tramitador recibe 403 en exportar, json y desvincular",
      "no hay ninguna persona de la Lanzadera sin persona web a la que mapear la persona técnica",
    );
  } else {
    const tecnico = { ...run, entrada: entradaTecnico(run.lanzadera, idTecnico) };
    const yo = await peticion(tecnico, "GET", "/api/me");
    comprobar(
      run,
      S,
      "Permiso: la persona técnica entra con el pase (perfil Consulta)",
      yo.estado === 200 && cuerpoDe(yo).perfil === "Consulta",
      `HTTP ${yo.estado}`,
    );
    const antes = await huellasGestor(run, []);
    const rechazos: Fila[] = [];
    for (const accion of ["exportar", "json", "desvincular"]) {
      rechazos.push(
        cuerpoDe(
          await ejecutar(
            tecnico,
            S,
            `Permiso: sin tramitador, POST ${accion}`,
            null,
            () => peticion(tecnico, "POST", url(raiz, accion)),
            403,
            "ignora",
          ),
        ),
      );
    }
    comprobar(
      run,
      S,
      "Permiso: una persona sin tramitador recibe 403 en exportar, json y desvincular, con el mensaje del Gestor",
      rechazos.every((r) => r.error === MENSAJES_GESTOR_E2E.soloPerfil),
      JSON.stringify(rechazos),
    );
    comprobarIgual(
      run,
      S,
      "Permiso: no cambia nada (huellas de TbE2ECola, TbE2EEnlaces y TbExpedientes)",
      await huellasGestor(run, []),
      antes,
    );
  }

  // 2) «Generar JSON»: asigna y guarda el ordinal del miembro que no lo tiene.
  const secuenciaMiembros = await ultimoValor(run, SECUENCIA_MIEMBROS);
  const colaJson = await colaDe(run, miembros);
  const cambiosJson = await ultimoCambioDe(run);
  const descarga: { bytes?: Buffer; disposicion?: string } = {};
  await ejecutar(
    run,
    S,
    "Generar JSON",
    raiz,
    async () => {
      const res = await run.app.inject({
        method: "POST",
        url: url(raiz, "json"),
        headers: run.entrada(),
      });
      descarga.bytes = res.rawPayload;
      descarga.disposicion = String(res.headers["content-disposition"] ?? "");
      return { estado: res.statusCode, cuerpo: null };
    },
    200,
    "no-registra",
  );
  const ordinalesJson = await ordinalesDe(run, miembros);
  const nuevoOrdinal = ordinalesJson[nuevo];
  comprobar(
    run,
    S,
    `Generar JSON: el miembro sin ordinal recibe el suyo de tbexpedientes_ordinale2e_seq (${nuevoOrdinal} > last_value previo ${secuenciaMiembros}) y los que ya tenían ordinal lo conservan`,
    typeof nuevoOrdinal === "number" &&
      nuevoOrdinal > secuenciaMiembros &&
      familia.every((id) => ordinalesJson[id] === ordinalesPrevios[id]),
    `antes ${JSON.stringify(ordinalesPrevios)}, después ${JSON.stringify(ordinalesJson)}`,
  );
  const bytes = descarga.bytes ?? Buffer.alloc(0);
  const sinBom = !(bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf);
  let datosJson: Fila[] = [];
  try {
    datosJson = (JSON.parse(bytes.toString("utf8")) as { data?: Fila[] }).data ?? [];
  } catch {
    // El contenido ilegible se refleja abajo como descarga no válida.
  }
  comprobar(
    run,
    S,
    `Generar JSON: descarga sin BOM y sin OrdinalE2E nulo (E2E_Expediente_${raiz}_<yyyymmddhhnnss>.json, ${datosJson.length} miembros)`,
    sinBom &&
      new RegExp(`^attachment; filename="E2E_Expediente_${raiz}_\\d{14}\\.json"$`).test(
        descarga.disposicion ?? "",
      ) &&
      datosJson.length === miembros.length &&
      datosJson.every((m) => {
        const id = Number(m.idexpediente);
        return Number.isInteger(m.OrdinalE2E) && m.OrdinalE2E === ordinalesJson[id];
      }),
    `BOM ${!sinBom}, ${descarga.disposicion}, ordinales ${JSON.stringify(datosJson.map((m) => [m.idexpediente, m.OrdinalE2E]))}`,
  );
  comprobar(
    run,
    S,
    "Generar JSON: no escribe TbE2ECola ni TbUltimoCambio",
    JSON.stringify(await colaDe(run, miembros)) === JSON.stringify(colaJson) &&
      JSON.stringify(await ultimoCambioDe(run)) === JSON.stringify(cambiosJson),
    "cambió una fila de la cola de la familia o de TbUltimoCambio de la persona",
  );

  // 3) «Desvincular»: baja de los enlaces vivos con el motivo del Gestor; no toca otras familias.
  const enlacesPrevios = await enlacesDe(run, miembros);
  const vivos = enlacesPrevios.filter((f) => f.baja === null);
  const fuera = await huellasGestor(run, miembros);
  const desdeD = ahoraMadrid();
  const desvincular = await ejecutar(
    run,
    S,
    "Desvincular (Gestor)",
    lote,
    () => peticion(run, "POST", url(lote, "desvincular")),
    200,
    "no-registra",
  );
  const hastaD = ahoraMadrid();
  comprobarFila(
    run,
    S,
    "Desvincular (Gestor): respuesta con la familia entera y su mensaje",
    cuerpoDe(desvincular),
    {
      accion: "desvincular",
      cantidad: 3,
      enlazado: false,
      mensaje: mensajeDesvincularGestor(lote),
    },
  );
  const enlacesDespues = await enlacesDe(run, miembros);
  const eranVivos = new Set(vivos.map((f) => f.idenlace));
  const ordinalesD = await ordinalesDe(run, familia);
  comprobar(
    run,
    S,
    `Desvincular (Gestor): enlaces vivos con FechaBaja (ahora, Madrid), MotivoBaja «${MOTIVO_GESTOR}» e IDUsuarioBaja=${u0}; OrdinalE2E de los enlazados a NULL`,
    vivos.length === 3 &&
      JSON.stringify(
        enlacesDespues
          .filter((f) => eranVivos.has(f.idenlace))
          .map((f) => ({ ...f, baja: enVentana(f.baja, desdeD, hastaD) })),
      ) ===
        JSON.stringify(
          vivos.map((f) => ({
            ...f,
            baja: "en-ventana",
            idusuariobaja: u0,
            motivobaja: MOTIVO_GESTOR,
          })),
        ) &&
      familia.every((id) => ordinalesD[id] === null),
    `vivos antes ${JSON.stringify(vivos)}, después ${JSON.stringify(enlacesDespues)}, ordinales ${JSON.stringify(ordinalesD)}, ventana ${desdeD}..${hastaD}`,
  );
  comprobar(
    run,
    S,
    "Desvincular (Gestor): no toca otras familias ni las bajas anteriores (huellas de TbE2EEnlaces y TbExpedientes fuera de la familia)",
    JSON.stringify(await huellasGestor(run, miembros)) === JSON.stringify(fuera) &&
      JSON.stringify(enlacesDespues.filter((f) => !eranVivos.has(f.idenlace))) ===
        JSON.stringify(enlacesPrevios.filter((f) => !eranVivos.has(f.idenlace))),
    "cambió una fila de otra familia o una baja anterior",
  );

  // Limpieza: el lote nuevo es de la ejecución; sale por la misma vía que «eliminar».
  await ejecutar(
    run,
    S,
    "limpieza: DELETE del lote nuevo (propio de la ejecución)",
    nuevo,
    () => peticion(run, "DELETE", URL_EXP(nuevo)),
    200,
    "no-registra",
  );
  comprobar(
    run,
    S,
    "limpieza: el lote nuevo ya no tiene filas en ninguna tabla del expediente",
    Object.values(await conteos(run, [nuevo])).every((n) => n === 0),
    JSON.stringify(await conteos(run, [nuevo])),
  );
}

// ── Eliminar ─────────────────────────────────────────────────────────────────────────────────────

async function conteos(run: Run, ids: number[]): Promise<Record<string, number>> {
  const r: Record<string, number> = {};
  for (const tabla of POR_EXPEDIENTE) {
    const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n
      FROM ${sql.table(`expedientes_legacy.${tabla}`)} WHERE idexpediente = ANY(${ids}::int[])`.execute(
      run.db,
    );
    r[tabla] = rows[0]?.n ?? 0;
  }
  return r;
}

/** eliminar.ts (tests/eliminar.test.ts): borrado duro de las 12 tablas del expediente; no registra último cambio ni toca los demás. */
async function eliminar(run: Run, familia: number[], z: number): Promise<void> {
  const S = "eliminar";
  const raiz = familia[0] as number;
  const antesFamilia = await conteos(run, familia);
  const rechazo = await ejecutar(
    run,
    S,
    "DELETE del AM con derivados",
    raiz,
    () => peticion(run, "DELETE", URL_EXP(raiz)),
    409,
    "no-registra",
  );
  comprobar(
    run,
    S,
    "mensaje «De este elemento derivan otros expedientes…»",
    String(cuerpoDe(rechazo).error ?? "").startsWith("De este elemento derivan otros expedientes"),
    JSON.stringify(rechazo.cuerpo),
  );
  comprobarIgual(
    run,
    S,
    "el rechazo no borra nada de la familia",
    await conteos(run, familia),
    antesFamilia,
  );

  const antesZ = await conteos(run, [z]);
  comprobar(
    run,
    S,
    "el individual tiene filas en tbexpedientes y sus hijas antes de eliminarlo",
    antesZ.tbexpedientes === 1 &&
      (antesZ.tbexpedientescomerciales ?? 0) > 0 &&
      (antesZ.tbexpedienteshitos ?? 0) > 0 &&
      (antesZ.tbexpedientesresponsables ?? 0) > 0 &&
      (antesZ.tbexpedientessuministradores ?? 0) > 0,
    JSON.stringify(antesZ),
  );
  const res = await ejecutar(
    run,
    S,
    "DELETE del individual",
    z,
    () => peticion(run, "DELETE", URL_EXP(z)),
    200,
    "no-registra",
  );
  comprobarFila(run, S, "respuesta: el eliminado y su padre", cuerpoDe(res), {
    id: z,
    idpadre: null,
  });
  const despuesZ = await conteos(run, [z]);
  comprobar(
    run,
    S,
    "ninguna de las tablas del expediente conserva filas del eliminado",
    Object.values(despuesZ).every((n) => n === 0),
    JSON.stringify(despuesZ),
  );
  comprobarIgual(
    run,
    S,
    "los demás expedientes creados no cambian",
    await conteos(run, familia),
    antesFamilia,
  );
}

/** Todas las operaciones, en el orden en que se apoyan unas en otras. */
export async function seccionesDeOperaciones(run: Run): Promise<void> {
  const am = await altaAm(run);
  await registrar(run, am);
  await entidades(run, am.id);
  await suministradores(run, am.id);
  await seccionNcJuridicaexp(run, am.id);
  await hitos(run, am.id);
  await modificados(run, am.id);
  await seccionAnexos(run, am.id);
  const marca = run.marca;
  const lote = await altaDerivado(run, {
    seccion: "alta-lote",
    tipo: "lote",
    padre: am.id,
    ordinal: "01",
    nemotecnico: `${marca}_L01`,
    titulo: `L1 del ${marca} AM`,
    tituloPadre: `${marca} AM`,
    codexp: "",
    banderas: { esam: NO, eslote: SI, esbasado: NO, esexpediente: NO },
    tipoTexto: "Lote",
    tipoInforme: "Lote",
  });
  const basado = await altaDerivado(run, {
    seccion: "alta-basado",
    tipo: "basado",
    padre: lote,
    ordinal: "01",
    nemotecnico: `${marca}_L01_CB01_${run.datos.ejercito.nombre}`,
    titulo: `CB1 del L1 del ${marca} AM`,
    tituloPadre: `L1 del ${marca} AM`,
    codexp: `${marca}/CB`,
    banderas: { esam: NO, eslote: NO, esbasado: SI, esexpediente: NO },
    tipoTexto: "Contrato Basado de Lote",
    tipoInforme: "Basado",
  });
  const z = await individual(run);
  await cambiarTipo(run, am.id, z);
  await e2e(run, [am.id, lote, basado]);
  await gestorE2e(run, [am.id, lote, basado]);
  await seccionUsuarioTecnico(run);
  await seccionEliminarExterno(run, lote, basado);
  await eliminar(run, [am.id, lote, basado], z);
  await comprobarCacheVacia(run);
}

/** Opción B (SANEAMIENTO 2026-12-16): la web no escribe `tbexpedientesconentidades`. */
async function comprobarCacheVacia(run: Run): Promise<void> {
  const n = Number(
    (
      await sql<{
        n: string;
      }>`SELECT count(*) AS n FROM expedientes_legacy.tbexpedientesconentidades
        WHERE idexpediente = ANY(${run.creados}::int[])`.execute(run.db)
    ).rows[0]?.n,
  );
  comprobar(
    run,
    "eliminar",
    "la web no escribe la caché TbExpedientesConEntidades (Opción B de SANEAMIENTO)",
    n === 0,
    `${n} filas`,
  );
}
