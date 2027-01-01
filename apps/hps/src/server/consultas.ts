import { type Kysely, sql } from "kysely";
import { z } from "zod";
import type { Database } from "./db.js";
import { consultaPersonal, contarHabilitacionesActivas, patronLiteral } from "./personal.js";

/** One table result: the rail shows filters, the results panel renders columns and rows. */
export type Resultado = {
  titulo: string;
  columnas: { id: string; etiqueta: string }[];
  filas: Record<string, unknown>[];
};

export const POBLACIONES = ["activo", "historico", "sica", "subcontratas"] as const;
export type Poblacion = (typeof POBLACIONES)[number];

const ETIQUETA_POBLACION: Record<Poblacion, string> = {
  activo: "Personal activo",
  historico: "Histórico",
  sica: "Personal SICA",
  subcontratas: "Subcontratas",
};

/** Certified degree values per `hpst_legacy.tbhpsgrado` (SANEAMIENTO export 2026-12-29). */
const GRADOS = {
  nacional: ["Secreto", "Reservado", "Confidencial"],
  otan: ["Secreto", "Confidencial"],
  ue: ["Reservado", "Confidencial"],
  esa: ["Confidencial"],
} satisfies Record<string, string[]>;
export type ClaveGrado = keyof typeof GRADOS;

const TIPOHPS: Record<ClaveGrado, string> = {
  nacional: "Nacional",
  otan: "OTAN",
  ue: "UE",
  esa: "ESA",
};

/** Default renewal window, as in the legacy application. */
const MESES_RENOVACION = 9;

const campoGradoDe = (clave: ClaveGrado) =>
  z
    .string()
    .optional()
    .refine(
      (v) => v === undefined || v === "cualquiera" || (GRADOS[clave] as string[]).includes(v),
      {
        message: "Grado no válido.",
      },
    );
const campoTexto = z.string().trim().min(1).max(100);
const campoEntero = z.coerce.number().int().positive();
const esquemaPoblacion = z.enum(POBLACIONES).default("activo");

const ESQUEMAS = {
  grado: z.object({
    poblacion: esquemaPoblacion,
    nacional: campoGradoDe("nacional"),
    otan: campoGradoDe("otan"),
    ue: campoGradoDe("ue"),
    esa: campoGradoDe("esa"),
    ambito: z.string().trim().max(100).optional(),
  }),
  caducidades: z.object({
    poblacion: esquemaPoblacion,
    situacion: z.enum(["proximas", "caducadas"]).default("proximas"),
    meses: z.coerce.number().int().min(1).max(120).default(MESES_RENOVACION),
  }),
  persona: z.object({ q: campoTexto, poblacion: z.enum(POBLACIONES).optional() }),
  expediente: z.object({ idexpediente: campoEntero }),
  empresa: z.object({ idempresa: campoEntero }),
  cursos: z.object({
    poblacion: esquemaPoblacion,
    estado: z.enum(["vigente", "caducado", "pendiente", "todos"]).default("todos"),
  }),
  observaciones: z.object({ q: campoTexto }),
  global: z.object({ q: campoTexto }),
  indicadores: z.object({}),
  // `consultaPersonal` validates its own filters.
  estado: z.looseObject({}),
} as const;

export const PRESETS = Object.keys(ESQUEMAS) as (keyof typeof ESQUEMAS)[];

const COLUMNAS_PERSONA = [
  { id: "persona", etiqueta: "Persona" },
  { id: "dni", etiqueta: "DNI" },
] as const;

const nombre = (p: {
  nombre: string;
  apellido_1?: string | null;
  apellido_2?: string | null;
  apellido1?: string | null;
  apellido2?: string | null;
}) =>
  [p.apellido_1 ?? p.apellido1, p.apellido_2 ?? p.apellido2, p.nombre]
    .filter((v) => v !== undefined && v !== null)
    .join(" ");

const DIA_EN_MADRID = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });

/** Expiry is compared by day; "upcoming" and "expired" never overlap. */
const enSituacion = (
  columna: string,
  situacion: "proximas" | "caducadas",
  dia: string,
  meses: number,
) => {
  const caducidad = sql`${sql.ref(columna)}::date`;
  return situacion === "caducadas"
    ? sql<boolean>`${caducidad} < ${dia}::date`
    : sql<boolean>`${caducidad} BETWEEN ${dia}::date AND (${dia}::date + make_interval(months => ${meses}::int))::date`;
};

/** Degree filters chosen in the rail ("cualquiera" is dropped). */
const gradosElegidos = (p: { nacional?: string; otan?: string; ue?: string; esa?: string }) =>
  (Object.keys(TIPOHPS) as ClaveGrado[])
    .filter((k) => p[k] !== undefined && p[k] !== "cualquiera")
    .map((k) => ({ tipohps: TIPOHPS[k], grado: p[k] as string }));

const tipoCursos = (u: { cursoenvigor: string | null; f_curso: Date | null }) =>
  u.cursoenvigor === "Sí" ? "Vigente" : u.f_curso ? "Caducado" : "Pendiente";

/** Preset 1: per degree and scope (expediente `ambito` for populations linked to expedientes). */
async function consultaGrado(
  db: Kysely<Database>,
  p: z.infer<typeof ESQUEMAS.grado>,
): Promise<Resultado> {
  const elegidos = gradosElegidos(p);
  const columnas = [
    ...COLUMNAS_PERSONA,
    { id: "tipohps", etiqueta: "Habilitación" },
    { id: "grado", etiqueta: "Grado" },
    { id: "ambito", etiqueta: "Ámbito" },
  ];
  const filas: Record<string, unknown>[] = [];

  if (p.poblacion === "activo") {
    let q = db
      .selectFrom("hpst_legacy.tbusuarios")
      .leftJoin("hpst_legacy.tbhps", "hpst_legacy.tbhps.idusuario", "hpst_legacy.tbusuarios.id")
      .leftJoin(
        "expedientes_legacy.tbexpedientes",
        "expedientes_legacy.tbexpedientes.idexpediente",
        "hpst_legacy.tbusuarios.idexpediente",
      )
      .select([
        "hpst_legacy.tbusuarios.nombre as nombre",
        "hpst_legacy.tbusuarios.apellido_1 as apellido_1",
        "hpst_legacy.tbusuarios.apellido_2 as apellido_2",
        "hpst_legacy.tbusuarios.dni as dni",
        "hpst_legacy.tbhps.tipohps as tipohps",
        "hpst_legacy.tbhps.grado as grado",
        "expedientes_legacy.tbexpedientes.ambito as ambito",
      ]);
    if (elegidos.length > 0)
      q = q.where((eb) =>
        eb.or(
          elegidos.map((g) =>
            eb.and([
              eb("hpst_legacy.tbhps.tipohps", "=", g.tipohps),
              eb("hpst_legacy.tbhps.grado", "=", g.grado),
            ]),
          ),
        ),
      );
    if (p.ambito) q = q.where("expedientes_legacy.tbexpedientes.ambito", "=", p.ambito);
    for (const r of await q.execute())
      filas.push({
        persona: nombre(r),
        dni: r.dni,
        tipohps: r.tipohps,
        grado: r.grado,
        ambito: r.ambito,
      });
  }

  if (p.poblacion === "historico") {
    // `tbhps` only holds habilitations for active staff (FK to tbusuarios); historical rows carry no degree.
    let q = db
      .selectFrom("hpst_legacy.tbusuarioshistoricos")
      .leftJoin(
        "expedientes_legacy.tbexpedientes",
        "expedientes_legacy.tbexpedientes.idexpediente",
        "hpst_legacy.tbusuarioshistoricos.idexpediente",
      )
      .select([
        "hpst_legacy.tbusuarioshistoricos.nombre as nombre",
        "hpst_legacy.tbusuarioshistoricos.apellido_1 as apellido_1",
        "hpst_legacy.tbusuarioshistoricos.apellido_2 as apellido_2",
        "hpst_legacy.tbusuarioshistoricos.dni as dni",
        "expedientes_legacy.tbexpedientes.ambito as ambito",
      ]);
    if (p.ambito) q = q.where("expedientes_legacy.tbexpedientes.ambito", "=", p.ambito);
    for (const r of await q.execute())
      filas.push({ persona: nombre(r), dni: r.dni, tipohps: null, grado: null, ambito: r.ambito });
  }

  if (p.poblacion === "sica") {
    // SICA personnel carry no degree in the certified schema.
    for (const r of await db
      .selectFrom("hpst_legacy.tbusuariossica")
      .select(["nombre", "apellido_1", "apellido_2", "id"])
      .execute())
      filas.push({ persona: nombre(r), dni: r.id, tipohps: null, grado: null, ambito: null });
  }

  if (p.poblacion === "subcontratas") {
    let q = db
      .selectFrom("hpst_legacy.tbusuariossubcontratas")
      .leftJoin(
        "hpst_legacy.tbhpssubcontratas",
        "hpst_legacy.tbhpssubcontratas.idsubcontrata",
        "hpst_legacy.tbusuariossubcontratas.idsubcontrata",
      )
      .leftJoin(
        "expedientes_legacy.tbexpedientes",
        "expedientes_legacy.tbexpedientes.idexpediente",
        "hpst_legacy.tbusuariossubcontratas.idexpediente",
      )
      .select([
        "hpst_legacy.tbusuariossubcontratas.nombre as nombre",
        "hpst_legacy.tbusuariossubcontratas.apellido1 as apellido1",
        "hpst_legacy.tbusuariossubcontratas.apellido2 as apellido2",
        "hpst_legacy.tbusuariossubcontratas.dni as dni",
        "hpst_legacy.tbhpssubcontratas.tipohps as tipohps",
        "hpst_legacy.tbhpssubcontratas.grado as grado",
        "expedientes_legacy.tbexpedientes.ambito as ambito",
      ]);
    if (elegidos.length > 0)
      q = q.where((eb) =>
        eb.or(
          elegidos.map((g) =>
            eb.and([
              eb("hpst_legacy.tbhpssubcontratas.tipohps", "=", g.tipohps),
              eb("hpst_legacy.tbhpssubcontratas.grado", "=", g.grado),
            ]),
          ),
        ),
      );
    if (p.ambito) q = q.where("expedientes_legacy.tbexpedientes.ambito", "=", p.ambito);
    for (const r of await q.execute())
      filas.push({
        persona: nombre(r),
        dni: r.dni,
        tipohps: r.tipohps,
        grado: r.grado,
        ambito: r.ambito,
      });
  }

  const filtro =
    elegidos.length > 0
      ? elegidos.map((g) => `${g.tipohps} = ${g.grado}`).join(" · ")
      : "Cualquiera";
  return { titulo: `Por grado · ${filtro} · ${ETIQUETA_POBLACION[p.poblacion]}`, columnas, filas };
}

/**
 * Preset 2: habilitations that expire within `meses` months, or the expired ones (active staff and
 * subcontractors). As in the legacy queries, active staff count as removed when they, or any of their
 * habilitations, are removed, or when one expired without renewal.
 */
async function consultaCaducidades(
  db: Kysely<Database>,
  p: z.infer<typeof ESQUEMAS.caducidades>,
  hoy: Date,
): Promise<Resultado> {
  const dia = DIA_EN_MADRID.format(hoy);
  const columnas = [
    ...COLUMNAS_PERSONA,
    { id: "tipohps", etiqueta: "Habilitación" },
    { id: "grado", etiqueta: "Grado" },
    { id: "f_caducidad", etiqueta: "Caduca" },
    { id: "dias", etiqueta: "Días" },
  ];
  const filas: Record<string, unknown>[] = [];

  // Historico and SICA personnel carry no habilitations in the certified schema.
  if (p.poblacion === "activo") {
    for (const r of await db
      .selectFrom("hpst_legacy.tbhps")
      .innerJoin(
        "hpst_legacy.tbusuarios",
        "hpst_legacy.tbusuarios.id",
        "hpst_legacy.tbhps.idusuario",
      )
      .select(["nombre", "apellido_1", "apellido_2", "dni", "tipohps", "grado", "f_caducidad"])
      .select(sql<number>`f_caducidad::date - ${dia}::date`.as("dias"))
      .where(enSituacion("hpst_legacy.tbhps.f_caducidad", p.situacion, dia, p.meses))
      .where("hpst_legacy.tbusuarios.f_baja", "is", null)
      .where(
        sql<boolean>`NOT EXISTS (
          SELECT 1 FROM hpst_legacy.tbhps b
          WHERE b.idusuario = hpst_legacy.tbusuarios.id
            AND (b.f_baja IS NOT NULL OR (b.renovacion = 'No' AND b.f_caducidad::date < ${dia}::date))
        )`,
      )
      .orderBy("hpst_legacy.tbhps.f_caducidad")
      .execute())
      filas.push({
        persona: nombre(r),
        dni: r.dni,
        tipohps: r.tipohps,
        grado: r.grado,
        f_caducidad: r.f_caducidad,
        dias: r.dias,
      });
  }
  if (p.poblacion === "subcontratas") {
    for (const r of await db
      .selectFrom("hpst_legacy.tbhpssubcontratas")
      .innerJoin(
        "hpst_legacy.tbusuariossubcontratas",
        "hpst_legacy.tbusuariossubcontratas.idsubcontrata",
        "hpst_legacy.tbhpssubcontratas.idsubcontrata",
      )
      .select([
        "hpst_legacy.tbusuariossubcontratas.nombre as nombre",
        "hpst_legacy.tbusuariossubcontratas.apellido1 as apellido1",
        "hpst_legacy.tbusuariossubcontratas.apellido2 as apellido2",
        "hpst_legacy.tbusuariossubcontratas.dni as dni",
        "hpst_legacy.tbhpssubcontratas.tipohps as tipohps",
        "hpst_legacy.tbhpssubcontratas.grado as grado",
        "hpst_legacy.tbhpssubcontratas.f_caducidad as f_caducidad",
        sql<number>`f_caducidad::date - ${dia}::date`.as("dias"),
      ])
      .where(enSituacion("hpst_legacy.tbhpssubcontratas.f_caducidad", p.situacion, dia, p.meses))
      .where("hpst_legacy.tbhpssubcontratas.f_baja", "is", null)
      .orderBy("hpst_legacy.tbhpssubcontratas.f_caducidad")
      .execute())
      filas.push({
        persona: nombre(r),
        dni: r.dni,
        tipohps: r.tipohps,
        grado: r.grado,
        f_caducidad: r.f_caducidad,
        dias: r.dias,
      });
  }

  const titulo =
    p.situacion === "caducadas"
      ? "Habilitaciones caducadas"
      : `Caducidades próximas · ${p.meses} ${p.meses === 1 ? "mes" : "meses"}`;
  return { titulo, columnas, filas };
}

const patronDe = (q: string) => `%${q}%`;

/** Preset 3: persons by name or DNI across the chosen population (all of them by default). */
async function consultaPersona(
  db: Kysely<Database>,
  p: z.infer<typeof ESQUEMAS.persona>,
): Promise<Resultado> {
  const like = patronLiteral(p.q);
  const columnas = [...COLUMNAS_PERSONA, { id: "poblacion", etiqueta: "Población" }];
  const filas: Record<string, unknown>[] = [];
  const poblaciones: Poblacion[] = p.poblacion ? [p.poblacion] : [...POBLACIONES];

  if (poblaciones.includes("activo"))
    for (const r of await db
      .selectFrom("hpst_legacy.tbusuarios")
      .select(["nombre", "apellido_1", "apellido_2", "dni"])
      .where((eb) =>
        eb.or([
          eb("dni", "ilike", like),
          eb("nombre", "ilike", like),
          eb("apellido_1", "ilike", like),
          eb("apellido_2", "ilike", like),
        ]),
      )
      .orderBy("apellido_1")
      .execute())
      filas.push({ persona: nombre(r), dni: r.dni, poblacion: ETIQUETA_POBLACION.activo });
  if (poblaciones.includes("historico"))
    for (const r of await db
      .selectFrom("hpst_legacy.tbusuarioshistoricos")
      .select(["nombre", "apellido_1", "apellido_2", "dni"])
      .where((eb) =>
        eb.or([
          eb("dni", "ilike", like),
          eb("nombre", "ilike", like),
          eb("apellido_1", "ilike", like),
          eb("apellido_2", "ilike", like),
        ]),
      )
      .orderBy("apellido_1")
      .execute())
      filas.push({ persona: nombre(r), dni: r.dni, poblacion: ETIQUETA_POBLACION.historico });
  if (poblaciones.includes("sica"))
    for (const r of await db
      .selectFrom("hpst_legacy.tbusuariossica")
      .select(["nombre", "apellido_1", "apellido_2", "id as dni"])
      .where(
        (eb) =>
          eb.or([
            eb("nombre", "ilike", like),
            eb("apellido_1", "ilike", like),
            eb("apellido_2", "ilike", like),
          ]) as never,
      )
      .orderBy("apellido_1")
      .execute())
      filas.push({ persona: nombre(r), dni: r.dni, poblacion: ETIQUETA_POBLACION.sica });
  if (poblaciones.includes("subcontratas"))
    for (const r of await db
      .selectFrom("hpst_legacy.tbusuariossubcontratas")
      .select(["nombre", "apellido1", "apellido2", "dni"])
      .where((eb) =>
        eb.or([
          eb("dni", "ilike", like),
          eb("nombre", "ilike", like),
          eb("apellido1", "ilike", like),
          eb("apellido2", "ilike", like),
        ]),
      )
      .orderBy("apellido1")
      .execute())
      filas.push({ persona: nombre(r), dni: r.dni, poblacion: ETIQUETA_POBLACION.subcontratas });

  return { titulo: `Por nombre y DNI · «${p.q}»`, columnas, filas };
}

/** Preset 4: everyone linked to an expediente, with the expediente header. */
async function consultaExpediente(
  db: Kysely<Database>,
  p: z.infer<typeof ESQUEMAS.expediente>,
): Promise<Resultado> {
  const expediente = await db
    .selectFrom("expedientes_legacy.tbexpedientes")
    .selectAll()
    .where("idexpediente", "=", p.idexpediente)
    .executeTakeFirst();
  const columnas = [...COLUMNAS_PERSONA, { id: "poblacion", etiqueta: "Población" }];
  const filas: Record<string, unknown>[] = [];

  for (const r of await db
    .selectFrom("hpst_legacy.tbusuarios")
    .select(["nombre", "apellido_1", "apellido_2", "dni"])
    .where("idexpediente", "=", p.idexpediente)
    .orderBy("apellido_1")
    .execute())
    filas.push({ persona: nombre(r), dni: r.dni, poblacion: ETIQUETA_POBLACION.activo });
  for (const r of await db
    .selectFrom("hpst_legacy.tbusuarioshistoricos")
    .select(["nombre", "apellido_1", "apellido_2", "dni"])
    .where("idexpediente", "=", p.idexpediente)
    .orderBy("apellido_1")
    .execute())
    filas.push({ persona: nombre(r), dni: r.dni, poblacion: ETIQUETA_POBLACION.historico });
  for (const r of await db
    .selectFrom("hpst_legacy.tbusuariossubcontratas")
    .select(["nombre", "apellido1", "apellido2", "dni"])
    .where("idexpediente", "=", p.idexpediente)
    .orderBy("apellido1")
    .execute())
    filas.push({ persona: nombre(r), dni: r.dni, poblacion: ETIQUETA_POBLACION.subcontratas });

  const titulo = expediente
    ? `Por expediente · ${expediente.nemotecnico} — ${expediente.titulo ?? ""} (${expediente.estado ?? "sin estado"})`
    : `Por expediente · ${p.idexpediente}`;
  return { titulo, columnas, filas };
}

/** Preset 5: persons whose company (FK-less legacy link, by seed convention) matches `idempresa`. */
async function consultaEmpresa(
  db: Kysely<Database>,
  p: z.infer<typeof ESQUEMAS.empresa>,
): Promise<Resultado> {
  const empresa = await db
    .selectFrom("expedientes_legacy.tbsuministradores")
    .selectAll()
    .where("idsuministrador", "=", p.idempresa)
    .executeTakeFirst();
  const columnas = [
    ...COLUMNAS_PERSONA,
    { id: "empresa", etiqueta: "Empresa" },
    { id: "poblacion", etiqueta: "Población" },
  ];
  const filas: Record<string, unknown>[] = [];
  const etiquetaEmpresa = empresa ? empresa.nombre : String(p.idempresa);

  for (const r of await db
    .selectFrom("hpst_legacy.tbusuarios")
    .select(["nombre", "apellido_1", "apellido_2", "dni"])
    .where(
      (eb) =>
        eb.or([
          eb("idempresausuario", "=", p.idempresa),
          eb("idempresahps", "=", p.idempresa),
        ]) as never,
    )
    .orderBy("apellido_1")
    .execute())
    filas.push({
      persona: nombre(r),
      dni: r.dni,
      empresa: etiquetaEmpresa,
      poblacion: ETIQUETA_POBLACION.activo,
    });
  for (const r of await db
    .selectFrom("hpst_legacy.tbusuariossubcontratas")
    .select(["nombre", "apellido1", "apellido2", "dni"])
    .where("idempresausuario", "=", p.idempresa)
    .orderBy("apellido1")
    .execute())
    filas.push({
      persona: nombre(r),
      dni: r.dni,
      empresa: etiquetaEmpresa,
      poblacion: ETIQUETA_POBLACION.subcontratas,
    });

  return { titulo: `Por empresa · ${etiquetaEmpresa}`, columnas, filas };
}

/** Preset 6: security course state, denormalized on the person tables (no course join table). */
async function consultaCursos(
  db: Kysely<Database>,
  p: z.infer<typeof ESQUEMAS.cursos>,
): Promise<Resultado> {
  const columnas = [
    ...COLUMNAS_PERSONA,
    { id: "curso", etiqueta: "Curso" },
    { id: "estado", etiqueta: "Estado" },
    { id: "poblacion", etiqueta: "Población" },
  ];
  const filas: Record<string, unknown>[] = [];
  const ETIQUETA_ESTADO = {
    vigente: "Vigente",
    caducado: "Caducado",
    pendiente: "Pendiente",
  } as const;
  const pasaEstado =
    p.estado === "todos"
      ? () => true
      : (e: string) => e === ETIQUETA_ESTADO[p.estado as keyof typeof ETIQUETA_ESTADO];

  if (p.poblacion === "activo" || p.poblacion === "historico") {
    const activo = p.poblacion === "activo";
    const tabla = activo
      ? ("hpst_legacy.tbusuarios" as const)
      : ("hpst_legacy.tbusuarioshistoricos" as const);
    const q = db
      .selectFrom(tabla)
      .select([
        "nombre",
        "apellido_1",
        "apellido_2",
        "dni",
        "f_curso",
        "cursoenvigor",
        "requiere_curso",
      ])
      .where("requiere_curso", "=", "Sí")
      .orderBy("apellido_1");
    for (const r of await q.execute()) {
      const estado = tipoCursos(r);
      if (pasaEstado(estado))
        filas.push({
          persona: nombre(r),
          dni: r.dni,
          curso: r.f_curso,
          estado,
          poblacion: ETIQUETA_POBLACION[p.poblacion],
        });
    }
  }
  if (p.poblacion === "sica") {
    // SICA rows carry no course state in the certified schema.
  }
  if (p.poblacion === "subcontratas") {
    for (const r of await db
      .selectFrom("hpst_legacy.tbusuariossubcontratas")
      .select(["nombre", "apellido1", "apellido2", "dni", "fechacursotlf"])
      .orderBy("apellido1")
      .execute()) {
      const estado = r.fechacursotlf ? "Vigente" : "Pendiente";
      if (pasaEstado(estado))
        filas.push({
          persona: nombre(r),
          dni: r.dni,
          curso: r.fechacursotlf,
          estado,
          poblacion: ETIQUETA_POBLACION.subcontratas,
        });
    }
  }

  return { titulo: `Cursos de seguridad · ${ETIQUETA_POBLACION[p.poblacion]}`, columnas, filas };
}

/** Preset 7: observations by text, with the person they belong to (FK to tbusuarios). */
async function consultaObservaciones(
  db: Kysely<Database>,
  p: z.infer<typeof ESQUEMAS.observaciones>,
): Promise<Resultado> {
  const columnas = [
    ...COLUMNAS_PERSONA,
    { id: "fecha", etiqueta: "Fecha" },
    { id: "tipo", etiqueta: "Tipo" },
    { id: "observacion", etiqueta: "Observación" },
  ];
  const filas: Record<string, unknown>[] = [];
  for (const r of await db
    .selectFrom("hpst_legacy.tbobservaciones")
    .innerJoin(
      "hpst_legacy.tbusuarios",
      "hpst_legacy.tbusuarios.id",
      "hpst_legacy.tbobservaciones.id",
    )
    .select(["nombre", "apellido_1", "apellido_2", "dni", "fecha", "tipo", "observacion"])
    .where("hpst_legacy.tbobservaciones.observacion", "ilike", patronLiteral(p.q))
    .orderBy("hpst_legacy.tbobservaciones.fecha")
    .execute())
    filas.push({
      persona: nombre(r),
      dni: r.dni,
      fecha: r.fecha,
      tipo: r.tipo,
      observacion: r.observacion,
    });
  return { titulo: `Por observaciones · «${p.q}»`, columnas, filas };
}

/** Preset 8: keyword search across persons and HPS expedientes. */
async function consultaGlobal(
  db: Kysely<Database>,
  p: z.infer<typeof ESQUEMAS.global>,
): Promise<Resultado> {
  const like = patronDe(p.q);
  const columnas = [
    ...COLUMNAS_PERSONA,
    { id: "tipo", etiqueta: "Tipo" },
    { id: "detalle", etiqueta: "Detalle" },
  ];
  const filas: Record<string, unknown>[] = [];

  for (const r of await db
    .selectFrom("hpst_legacy.tbusuarios")
    .select(["nombre", "apellido_1", "apellido_2", "dni", "motivo_hps"])
    .where((eb) =>
      eb.or([
        eb("dni", "ilike", like),
        eb("nombre", "ilike", like),
        eb("apellido_1", "ilike", like),
        eb("apellido_2", "ilike", like),
      ]),
    )
    .orderBy("apellido_1")
    .execute())
    filas.push({
      persona: nombre(r),
      dni: r.dni,
      tipo: ETIQUETA_POBLACION.activo,
      detalle: r.motivo_hps,
    });
  for (const r of await db
    .selectFrom("hpst_legacy.tbusuarioshistoricos")
    .select(["nombre", "apellido_1", "apellido_2", "dni", "referenciabaja"])
    .where((eb) =>
      eb.or([
        eb("dni", "ilike", like),
        eb("nombre", "ilike", like),
        eb("apellido_1", "ilike", like),
        eb("apellido_2", "ilike", like),
      ]),
    )
    .orderBy("apellido_1")
    .execute())
    filas.push({
      persona: nombre(r),
      dni: r.dni,
      tipo: ETIQUETA_POBLACION.historico,
      detalle: r.referenciabaja,
    });
  for (const r of await db
    .selectFrom("hpst_legacy.tbusuariossica")
    .select(["nombre", "apellido_1", "apellido_2", "id as dni"])
    .where(
      (eb) =>
        eb.or([
          eb("nombre", "ilike", like),
          eb("apellido_1", "ilike", like),
          eb("apellido_2", "ilike", like),
        ]) as never,
    )
    .orderBy("apellido_1")
    .execute())
    filas.push({ persona: nombre(r), dni: r.dni, tipo: ETIQUETA_POBLACION.sica, detalle: null });
  for (const r of await db
    .selectFrom("hpst_legacy.tbusuariossubcontratas")
    .select(["nombre", "apellido1", "apellido2", "dni", "motivo_hps"])
    .where((eb) =>
      eb.or([
        eb("dni", "ilike", like),
        eb("nombre", "ilike", like),
        eb("apellido1", "ilike", like),
        eb("apellido2", "ilike", like),
      ]),
    )
    .orderBy("apellido1")
    .execute())
    filas.push({
      persona: nombre(r),
      dni: r.dni,
      tipo: ETIQUETA_POBLACION.subcontratas,
      detalle: r.motivo_hps,
    });
  for (const r of await db
    .selectFrom("expedientes_legacy.tbexpedientes")
    .select(["nemotecnico", "titulo", "estado"])
    .where((eb) => eb.or([eb("nemotecnico", "ilike", like), eb("titulo", "ilike", like)]) as never)
    .orderBy("nemotecnico")
    .execute())
    filas.push({ persona: r.nemotecnico, dni: r.estado, tipo: "Expediente", detalle: r.titulo });

  return { titulo: `Búsqueda global · «${p.q}»`, columnas, filas };
}

/** Preset 9: aggregated counters for the indicators panel. */
export async function consultaIndicadores(db: Kysely<Database>, hoy: Date): Promise<Resultado> {
  const dia = DIA_EN_MADRID.format(hoy);
  const personasCon = (situacion: "proximas" | "caducadas") =>
    cuenta(
      sql`SELECT count(DISTINCT idusuario) AS n FROM hpst_legacy.tbhps
          WHERE f_baja IS NULL AND ${enSituacion("f_caducidad", situacion, dia, MESES_RENOVACION)}`,
    );
  const cuenta = async (consulta: ReturnType<typeof sql>) => {
    const { rows } = await (
      consulta as unknown as {
        execute: (db: Kysely<Database>) => Promise<{ rows: { n: string }[] }>;
      }
    ).execute(db);
    return Number(rows[0]?.n ?? 0);
  };
  const filas = [
    {
      indicador: "Usuarios HPS activos",
      valor: await cuenta(sql`SELECT count(*) AS n FROM hpst_legacy.tbusuarios`),
    },
    {
      indicador: "Históricos",
      valor: await cuenta(sql`SELECT count(*) AS n FROM hpst_legacy.tbusuarioshistoricos`),
    },
    {
      indicador: "Personal SICA",
      valor: await cuenta(sql`SELECT count(*) AS n FROM hpst_legacy.tbusuariossica`),
    },
    {
      indicador: "Subcontratas",
      valor: await cuenta(sql`SELECT count(*) AS n FROM hpst_legacy.tbusuariossubcontratas`),
    },
    {
      indicador: "Habilitaciones vigentes",
      valor: await contarHabilitacionesActivas(db, hoy),
    },
    {
      indicador: `Personas con HPS a punto de caducar (${MESES_RENOVACION} meses)`,
      valor: await personasCon("proximas"),
    },
    {
      indicador: "Personas con HPS caducada",
      valor: await personasCon("caducadas"),
    },
    {
      indicador: "Expedientes con HPS",
      valor: await cuenta(
        sql`SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes WHERE hpsaplica = 'Sí'`,
      ),
    },
    {
      indicador: "Observaciones",
      valor: await cuenta(sql`SELECT count(*) AS n FROM hpst_legacy.tbobservaciones`),
    },
  ];
  return {
    titulo: "Indicadores agregados",
    columnas: [
      { id: "indicador", etiqueta: "Indicador" },
      { id: "valor", etiqueta: "Valor" },
    ],
    filas,
  };
}

const FILTROS_ESTADO = {
  estado: "Estado",
  nombre: "Nombre",
  dni: "DNI",
  idexpediente: "Expediente",
  empresausuario: "Empresa del usuario",
  empresatramitadora: "Jurídica que tramita",
  cadenacontratistas: "Cadena de contratistas",
  motivo: "Motivo",
  referenciabaja: "Referencia de baja",
  ...TIPOHPS,
  especialidad: "Especialidad",
  operador: "Operador",
};

/** Preset 10: active staff with the legacy state per scope and the legacy list columns. */
async function consultaEstado(
  db: Kysely<Database>,
  params: ConsultaParams,
  hoy: Date,
): Promise<Resultado> {
  const personal = await consultaPersonal(db, params, hoy);
  const filtros = Object.entries(FILTROS_ESTADO)
    .filter(([clave]) => params[clave])
    .map(([clave, etiqueta]) => `${etiqueta}: ${params[clave]}`);
  return {
    titulo: [
      "Personal activo por estado",
      ...(filtros.length ? filtros : ["Todo el personal"]),
    ].join(" · "),
    columnas: [
      { id: "id", etiqueta: "ID" },
      { id: "dni", etiqueta: "DNI" },
      { id: "usuario", etiqueta: "Usuario" },
      { id: "empresaUsuario", etiqueta: "Empresa usuario" },
      { id: "empresaTramitadora", etiqueta: "Empresa tramitadora" },
      { id: "expediente", etiqueta: "Expediente" },
      { id: "nacional", etiqueta: "HPS Nacional" },
      { id: "otan", etiqueta: "HPS OTAN" },
      { id: "ue", etiqueta: "HPS UE" },
      { id: "esa", etiqueta: "HPS ESA" },
      { id: "requiereCurso", etiqueta: "Requiere curso" },
      { id: "semaforo", etiqueta: "Semáforo" },
      { id: "referenciaBaja", etiqueta: "Referencia baja" },
    ],
    filas: personal.map(({ hps, semaforoVerde, ...persona }) => ({
      ...persona,
      nacional: hps.nacional.estado,
      otan: hps.otan.estado,
      ue: hps.ue.estado,
      esa: hps.esa.estado,
      requiereCurso: persona.requiereCurso ? "Sí" : "No",
      semaforo: semaforoVerde ? "Verde" : "Rojo",
    })),
  };
}

export type ConsultaParams = Record<string, string | undefined>;

/** Runs one rail preset; `hoy` defaults to now and is injectable for deterministic tests. */
export async function ejecutarConsulta(
  db: Kysely<Database>,
  preset: string,
  params: ConsultaParams,
  hoy: Date = new Date(),
): Promise<Resultado> {
  if (!(preset in ESQUEMAS))
    throw Object.assign(new Error("Preset de consulta no válido."), { statusCode: 400 });
  let p: unknown;
  try {
    p = ESQUEMAS[preset as keyof typeof ESQUEMAS].parse(params);
  } catch {
    throw Object.assign(new Error("La petición no es válida."), { statusCode: 400 });
  }
  switch (preset) {
    case "grado":
      return consultaGrado(db, p as z.infer<typeof ESQUEMAS.grado>);
    case "caducidades":
      return consultaCaducidades(db, p as z.infer<typeof ESQUEMAS.caducidades>, hoy);
    case "persona":
      return consultaPersona(db, p as z.infer<typeof ESQUEMAS.persona>);
    case "expediente":
      return consultaExpediente(db, p as z.infer<typeof ESQUEMAS.expediente>);
    case "empresa":
      return consultaEmpresa(db, p as z.infer<typeof ESQUEMAS.empresa>);
    case "cursos":
      return consultaCursos(db, p as z.infer<typeof ESQUEMAS.cursos>);
    case "observaciones":
      return consultaObservaciones(db, p as z.infer<typeof ESQUEMAS.observaciones>);
    case "global":
      return consultaGlobal(db, p as z.infer<typeof ESQUEMAS.global>);
    case "estado":
      return consultaEstado(db, params, hoy);
    default:
      return consultaIndicadores(db, hoy);
  }
}
