import { z } from "zod";

/*
 * Contrato del tablero de tareas de desarrollo, compartido por el servidor, la web y una futura línea de
 * órdenes. No conoce ninguna aplicación concreta: la clave de aplicación es un texto con el formato del pase.
 */

/** Mismo formato que la clave de aplicación del pase y de la configuración. */
export const CLAVE_APLICACION = /^[a-z][a-z0-9-]{1,39}$/;
export const claveAplicacionSchema = z.string().regex(CLAVE_APLICACION, "La aplicación no existe.");

/** Columnas del tablero, en el orden en que se muestran. */
export const COLUMNAS = [
  "backlog",
  "planificada",
  "desarrollo",
  "prueba",
  "rechazada",
  "aprobada",
  "descartada",
] as const;
export const columnaSchema = z.enum(COLUMNAS);
export type Columna = z.infer<typeof columnaSchema>;

export const ETIQUETA_COLUMNA: Record<Columna, string> = {
  backlog: "Propuestas",
  planificada: "Planificadas",
  desarrollo: "En desarrollo",
  prueba: "Para prueba",
  rechazada: "Rechazadas",
  aprobada: "Aprobadas",
  descartada: "Descartadas",
};

export const TIPOS_MOVIMIENTO = [
  "alta",
  "planificar",
  "descartar",
  "fechas",
  "personas",
  "vincular",
  "desvincular",
  "paso",
  "ficha",
  "comentario",
  "pantallazo",
  "vincular_tarde",
  "retirar_pantallazo",
  "recolocar",
  "editar",
] as const;
export const tipoMovimientoSchema = z.enum(TIPOS_MOVIMIENTO);
export type TipoMovimiento = z.infer<typeof tipoMovimientoSchema>;

export const TIPOS_PANTALLAZO = ["image/png", "image/jpeg"] as const;
export type TipoPantallazo = (typeof TIPOS_PANTALLAZO)[number];

export const TITULO_MAX = 200;
export const PANTALLA_MAX = 200;
export const TEXTO_MAX = 5000;
export const MOTIVO_MAX = 1000;
export const PANTALLAZO_MAX_BYTES = 5 * 1024 * 1024;
/** Hasta 10 en la propuesta y hasta 10 más en cada ronda de prueba. */
export const PANTALLAZOS_MAX = 10;

/** `DES-0001`: el identificador visible de una tarea (cuatro dígitos como mínimo). */
export const codigoTarea = (id: number): string => `DES-${String(id).padStart(4, "0")}`;

// Sin caracteres de control (NUL, que PostgreSQL rechaza), salvo tabulador y saltos de línea.
const sinControl = (texto: string) => !/[^\P{Cc}\t\n\r]/u.test(texto);

// Caracteres invisibles que cambian lo que se lee sin cambiar lo que se ve: control de dirección del texto
// (U+202A-202E, U+2066-2069 y las marcas U+061C, U+200E, U+200F) y de ancho cero (U+200B, U+200C, U+2060-2064,
// U+FEFF, U+180E). El texto en castellano y las vocales con tilde no los necesitan.
const INVISIBLES = /[\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/u;
// La unión de ancho cero (U+200D) solo vale para pegar emojis: entre dos pictogramas.
const UNION_DE_EMOJI =
  /(?<=\p{Extended_Pictographic}|\u{FE0F}|[\u{1F3FB}-\u{1F3FF}])\u200D(?=\p{Extended_Pictographic})/gu;
export const sinInvisibles = (texto: string) => !INVISIBLES.test(texto.replace(UNION_DE_EMOJI, ""));
const texto = (max: number) => z.string().trim().max(max).refine(sinControl).refine(sinInvisibles);
const textoNoVacio = (max: number) => texto(max).pipe(z.string().min(1));

export const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((f) => {
    const d = new Date(`${f}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f;
  });
const numeroGitHubSchema = z.number().int().min(1).max(2_147_483_647);

/** `propietario/repo`, tal como lo escribe GitHub; se guarda en minúsculas (GitHub no distingue). */
export const REPOSITORIO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
export const repositorioSchema = z
  .string()
  .trim()
  .regex(REPOSITORIO, "repositorio no válido: propietario/repo")
  .transform((r) => r.toLowerCase());

/** Commit hexadecimal de Git (de 7 a 40 caracteres); se guarda siempre en minúsculas. */
export const COMMIT_SHA = /^[0-9a-f]{7,40}$/i;
export const commitSchema = z
  .string()
  .trim()
  .regex(COMMIT_SHA, "commit no válido: de 7 a 40 caracteres hexadecimales")
  .transform((c) => c.toLowerCase());

/** Fecha y hora ISO 8601 con zona horaria (por ejemplo, `mergedAt` de GitHub). */
export const fechaUnionSchema = z.iso.datetime({ offset: true });

export const TIPOS_VINCULO = ["issue", "pr"] as const;
export const tipoVinculoSchema = z.enum(TIPOS_VINCULO);
export type TipoVinculo = z.infer<typeof tipoVinculoSchema>;

/** Enlace de una issue o PR de GitHub. */
export const urlVinculo = (tipo: TipoVinculo, repositorio: string, numero: number): string =>
  `https://github.com/${repositorio}/${tipo === "issue" ? "issues" : "pull"}/${numero}`;

/** Personas (o IA) que piden o resuelven un cambio: nombres escritos, sin repetir aunque cambien las mayúsculas. */
export const PERSONAS_MAX = 10;
export const NOMBRE_PERSONA_MAX = 100;
const personasSchema = z
  .array(textoNoVacio(NOMBRE_PERSONA_MAX))
  .max(PERSONAS_MAX)
  .refine((n) => new Set(n.map((x) => x.toLocaleLowerCase("es"))).size === n.length);

/** Cuerpo de `POST /api/tareas`. El autor es el de la identidad; no se escribe a mano. */
export const altaTareaSchema = z.strictObject({
  aplicacion: claveAplicacionSchema,
  titulo: textoNoVacio(TITULO_MAX),
  descripcion: textoNoVacio(TEXTO_MAX),
  pantalla: texto(PANTALLA_MAX).default(""),
  /** Quiénes piden el cambio; sin este campo, quien da de alta la tarea. */
  solicitantes: personasSchema.refine((n) => n.length > 0).optional(),
});
export type AltaTarea = z.input<typeof altaTareaSchema>;

/**
 * Cuerpo de `PUT /api/tareas/:id`: el título, la descripción y la pantalla que quedan (los mismos límites que al crear) y,
 * en `antes`, los que vio quien edita: si alguien los ha cambiado mientras tanto, 409 y no se guarda nada.
 */
export const editarTareaSchema = z
  .strictObject({
    titulo: altaTareaSchema.shape.titulo,
    descripcion: altaTareaSchema.shape.descripcion,
    pantalla: altaTareaSchema.shape.pantalla.unwrap(),
    antes: z.strictObject({
      titulo: z.string().max(TITULO_MAX),
      descripcion: z.string().max(TEXTO_MAX),
      pantalla: z.string().max(PANTALLA_MAX),
    }),
  })
  .refine(
    (c) =>
      c.titulo !== c.antes.titulo ||
      c.descripcion !== c.antes.descripcion ||
      c.pantalla !== c.antes.pantalla,
  );
export type EditarTarea = z.input<typeof editarTareaSchema>;

/** Cuerpo de `PUT /api/tareas/:id/personas`: cada lista enviada sustituye a la anterior; la que no viene no cambia. */
export const personasTareaSchema = z
  .strictObject({
    solicitantes: personasSchema.refine((n) => n.length > 0).optional(),
    resolutores: personasSchema.optional(),
  })
  .refine((c) => c.solicitantes !== undefined || c.resolutores !== undefined);
export type PersonasTarea = z.input<typeof personasTareaSchema>;

/** Cuerpo de `POST /api/tareas/:id/planificar`. */
export const planificarSchema = z.strictObject({
  fechaPrevista: fechaSchema,
  motivo: textoNoVacio(MOTIVO_MAX),
});

/** Cuerpo de `POST /api/tareas/:id/descartar`. */
export const descartarSchema = z.strictObject({ motivo: textoNoVacio(MOTIVO_MAX) });

/** Cuerpo de `PUT /api/tareas/:id/fechas`: lo que no viene no cambia; `null` borra. */
export const fechasSchema = z
  .strictObject({
    fechaPrevista: fechaSchema.nullable().optional(),
    fechaRealizacion: fechaSchema.nullable().optional(),
    motivo: textoNoVacio(MOTIVO_MAX),
  })
  .refine((c) => c.fechaPrevista !== undefined || c.fechaRealizacion !== undefined);

/**
 * Cuerpo de `POST /api/tareas/:id/vinculos`. Sin `repositorio`, el de la aplicación de la tarea.
 * La primera issue de una ronda da, a la vez, el paso a «En desarrollo».
 */
export const vincularSchema = z
  .strictObject({
    tipo: tipoVinculoSchema,
    numero: numeroGitHubSchema,
    repositorio: repositorioSchema.optional(),
    /** Solo para PR: commit de unión (de 7 a 40 caracteres hexadecimales). */
    commit: commitSchema.optional(),
    /** Solo para PR: fecha y hora de unión en ISO 8601. */
    fechaUnion: fechaUnionSchema.optional(),
    /** Solo la administradora general (una persona): añade el vínculo a esa ronda ya cerrada, con `motivo`. */
    ronda: z.number().int().min(1).max(2_147_483_647).optional(),
    motivo: textoNoVacio(MOTIVO_MAX).optional(),
  })
  .superRefine((c, ctx) => {
    // `ronda` y `motivo` van juntos: sin la ronda no hay nada que justificar, y sin motivo no se toca una ronda cerrada.
    if (c.ronda !== undefined && c.motivo === undefined) {
      ctx.addIssue({ code: "custom", path: ["motivo"], message: "motivo obligatorio" });
    }
    if (c.motivo !== undefined && c.ronda === undefined) {
      ctx.addIssue({ code: "custom", path: ["ronda"], message: "ronda obligatoria con motivo" });
    }
    if (c.tipo !== "pr") {
      if (c.commit !== undefined) {
        ctx.addIssue({ code: "custom", path: ["commit"], message: "solo para PR" });
      }
      if (c.fechaUnion !== undefined) {
        ctx.addIssue({ code: "custom", path: ["fechaUnion"], message: "solo para PR" });
      }
    }
  });
export type Vincular = z.input<typeof vincularSchema>;

/** Cuerpo de `PATCH /api/tareas/:id/vinculos/:vid`: completa el commit y/o la fecha de unión de una PR. */
export const completarVinculoSchema = z
  .strictObject({
    commit: commitSchema.optional(),
    fechaUnion: fechaUnionSchema.optional(),
  })
  .refine((c) => c.commit !== undefined || c.fechaUnion !== undefined, {
    message: "indica commit o fechaUnion",
  });
export type CompletarVinculo = z.input<typeof completarVinculoSchema>;

/** Cuerpo de `POST /api/tareas/:id/vinculos/:vid/quitar`. */
export const quitarVinculoSchema = z.strictObject({ motivo: textoNoVacio(MOTIVO_MAX) });

/** Consulta de `GET /api/vinculos`: qué tareas cubre una issue o PR. */
export const consultaVinculosSchema = z.strictObject({
  repositorio: repositorioSchema,
  numero: z
    .string()
    .regex(/^\d{1,10}$/)
    .transform(Number)
    .pipe(numeroGitHubSchema),
  tipo: tipoVinculoSchema,
});

/** Cuerpo de `POST /api/tareas/:id/mover`: solo `desarrollo` → `prueba` se hace así. */
export const moverSchema = z.strictObject({ a: columnaSchema });

/**
 * Cuerpo de `POST /api/tareas/:id/recolocar`: solo la administración general, de una columna cualquiera a otra.
 * `de` es la columna que vio quien lo pide: si la tarea ya no está ahí, 409 y no se cambia nada.
 */
export const recolocarSchema = z.strictObject({
  de: columnaSchema,
  a: columnaSchema,
  motivo: textoNoVacio(MOTIVO_MAX).optional(),
});
export type Recolocar = z.input<typeof recolocarSchema>;

/** Cómo se llama una tarea que la administración pasó a «Aprobadas» sin que su última ronda tenga ficha aprobada. */
export const ETIQUETA_SIN_FICHA = "aprobada por administración, sin ficha";

export const RESULTADOS_FICHA = ["aprobada", "rechazada"] as const;
export const resultadoFichaSchema = z.enum(RESULTADOS_FICHA);
export type ResultadoFicha = z.infer<typeof resultadoFichaSchema>;

/** Cuerpo de `POST /api/tareas/:id/ficha`; «qué está mal» es obligatorio al rechazar. */
export const fichaSchema = z.strictObject({
  /** La ronda que se ha probado: si ya no es la actual, la ficha se rechaza (409) y no se guarda nada. */
  ronda: z.number().int().positive(),
  resultado: resultadoFichaSchema,
  probado: textoNoVacio(TEXTO_MAX),
  mal: texto(TEXTO_MAX).optional(),
});
export type EnvioFicha = z.input<typeof fichaSchema>;

/**
 * Consulta de `POST /api/tareas/:id/pantallazos`: adónde cree quien lo sube que va el pantallazo. Si no coincide con
 * lo que toca ahora (la ronda en prueba o, en las demás columnas, la propuesta), 409. Sin ella, va adonde toque.
 */
export const consultaPantallazoSchema = z.strictObject({
  ronda: z
    .union([
      z.literal("propuesta"),
      z
        .string()
        .regex(/^[1-9]\d{0,5}$/)
        .transform(Number),
    ])
    .optional(),
});
export type RondaPantallazo = number | "propuesta";

/** Cuerpo de `POST /api/tareas/:id/pantallazos/:pid/retirar`: solo la administración general, siempre con motivo. */
export const retirarPantallazoSchema = z.strictObject({ motivo: textoNoVacio(MOTIVO_MAX) });

/** Cuerpo de `POST /api/tareas/:id/comentarios`. */
export const comentarioSchema = z.strictObject({ texto: textoNoVacio(TEXTO_MAX) });

/** Consulta de `GET /api/tareas`: `columna` admite varias separadas por comas. */
export const consultaListaSchema = z.strictObject({
  aplicacion: claveAplicacionSchema.optional(),
  /** Las tareas en desarrollo cuya ronda en curso no tiene ninguna PR. */
  sinPr: z.literal("true").optional(),
  /** Nombre exacto de un solicitante o de un resolutor, sin distinguir mayúsculas. */
  solicitante: textoNoVacio(NOMBRE_PERSONA_MAX).optional(),
  resolutor: textoNoVacio(NOMBRE_PERSONA_MAX).optional(),
  columna: z
    .string()
    .transform((c) => c.split(","))
    .pipe(z.array(columnaSchema).min(1))
    .optional(),
});

export const resumenTareaSchema = z.object({
  id: z.number().int(),
  codigo: z.string(),
  aplicacion: z.string(),
  /** Falso si la aplicación ya no está en la configuración: sus tareas solo las lee el administrador general. */
  aplicacionActiva: z.boolean(),
  titulo: z.string(),
  /** Quien dio de alta la tarea, según su identidad. */
  autor: z.string(),
  /** Cierto si quien lo pide dio de alta la tarea con su cuenta (nunca un cliente máquina). */
  esMia: z.boolean(),
  /** Falso si no consta la cuenta de quien la propuso (anterior a la regla o dada de alta por una máquina). */
  autorConocido: z.boolean(),
  /** Quiénes piden el cambio: siempre al menos uno. */
  solicitantes: z.array(z.string()),
  /** Quiénes lo resuelven (personas o IA); vacía mientras nadie esté asignado. */
  resolutores: z.array(z.string()),
  pantalla: z.string(),
  columna: columnaSchema,
  fechaPrevista: z.string().nullable(),
  fechaRealizacion: z.string().nullable(),
  /** Número de la ronda en curso; `null` mientras no se haya vinculado la primera issue. */
  ronda: z.number().int().nullable(),
  ultimoMotivoRechazo: z.string().nullable(),
  /** Cierto si está en «Aprobadas» y su última ronda no tiene ficha aprobada: la aprobó la administración con un salto. */
  aprobadaSinFicha: z.boolean(),
  /** Issues y PR de la ronda en curso. */
  numIssues: z.number().int(),
  numPrs: z.number().int(),
  numPantallazos: z.number().int(),
  numComentarios: z.number().int(),
  creadaEn: z.string(),
  actualizadaEn: z.string(),
});
export type ResumenTarea = z.infer<typeof resumenTareaSchema>;
export const listaTareasSchema = z.array(resumenTareaSchema);

export const fichaEnviadaSchema = z.object({
  resultado: resultadoFichaSchema,
  probado: z.string(),
  mal: z.string(),
  /** Versión desplegada al enviar la ficha; `null` si no se pudo leer. */
  version: z.string().nullable(),
  /** Cierto si al enviar la ficha la versión ya era otra que la de la entrada a `prueba`; `null` si no se pudo saber. */
  versionCambiada: z.boolean().nullable(),
  autor: z.string(),
  enviadaEn: z.string(),
});
export type FichaEnviada = z.infer<typeof fichaEnviadaSchema>;

export const vinculoSchema = z.object({
  id: z.number().int(),
  tipo: tipoVinculoSchema,
  repositorio: z.string(),
  numero: z.number().int(),
  url: z.string(),
  autor: z.string(),
  creadoEn: z.string(),
  /** Por qué se añadió con la ronda ya cerrada; `null` si se vinculó en su momento. */
  motivoTarde: z.string().nullable(),
  /** Commit de unión de la PR; `null` si no consta o es una issue. */
  commit: z.string().nullable().optional(),
  /** Fecha y hora de unión de la PR en ISO 8601; `null` si no consta o es una issue. */
  fechaUnion: z.string().nullable().optional(),
});
export type Vinculo = z.infer<typeof vinculoSchema>;

/** Respuesta de `GET /api/aplicaciones/:clave/version`. Nunca expone la dirección `healthz`. */
export const versionAplicacionSchema = z.object({
  aplicacion: claveAplicacionSchema,
  commit: z.string().nullable(),
});
export type VersionAplicacion = z.infer<typeof versionAplicacionSchema>;

export const rondaSchema = z.object({
  numero: z.number().int(),
  issues: z.array(vinculoSchema),
  prs: z.array(vinculoSchema),
  /** Versión desplegada al entrar en `prueba`. */
  version: z.string().nullable(),
  ficha: fichaEnviadaSchema.nullable(),
  /** Cuándo y por qué se cerró sin ficha, al sacar la tarea de desarrollo o prueba con un salto; `null` si no. */
  cerrada: z.object({ en: z.string(), motivo: z.string() }).nullable(),
});
export type Ronda = z.infer<typeof rondaSchema>;

export const movimientoSchema = z.object({
  id: z.number().int(),
  momento: z.string(),
  autor: z.string(),
  /** Quien actuaba de verdad cuando había una suplantación. */
  actor: z.string().nullable(),
  /** El nombre del token personal con el que lo hizo la persona; falta si no fue con un token. */
  asistente: z.string().optional(),
  tipo: tipoMovimientoSchema,
  de: columnaSchema.nullable(),
  a: columnaSchema.nullable(),
  ronda: z.number().int().nullable(),
  texto: z.string(),
});
export type Movimiento = z.infer<typeof movimientoSchema>;

export const pantallazoSchema = z.object({
  id: z.number().int(),
  /** Número de la ronda de prueba a la que pertenece; `null` si es de la propuesta. */
  ronda: z.number().int().nullable(),
  tipo: z.enum(TIPOS_PANTALLAZO),
  bytes: z.number().int(),
  autor: z.string(),
  subidoEn: z.string(),
  /** Cuándo se retiró: su fichero ya no existe y no se sirve. `null` mientras se sirve. */
  retiradoEn: z.string().nullable(),
});
export type Pantallazo = z.infer<typeof pantallazoSchema>;

/** Lo que responde el servidor (404) al pedir la imagen de un pantallazo retirado. */
export const PANTALLAZO_RETIRADO = "El pantallazo se ha retirado.";

/** Un pantallazo retirado conserva su sitio y su número, pero ya no se sirve ni se cuenta. */
export const estaRetirado = (p: { retiradoEn?: string | null }): boolean =>
  typeof p.retiradoEn === "string";

export const detalleTareaSchema = resumenTareaSchema.extend({
  descripcion: z.string(),
  rondas: z.array(rondaSchema),
  movimientos: z.array(movimientoSchema),
  pantallazos: z.array(pantallazoSchema),
});
export type DetalleTarea = z.infer<typeof detalleTareaSchema>;

/** Lo que responde `POST /api/tareas/:id/recolocar`: la tarea y lo que faltaba para el paso normal. */
export const recolocadaSchema = detalleTareaSchema.extend({ avisos: z.array(z.string()) });
export type Recolocada = z.infer<typeof recolocadaSchema>;

/** Una issue o PR y la tarea y ronda que cubre. */
export const coberturaSchema = vinculoSchema.extend({
  ronda: z.number().int(),
  tarea: resumenTareaSchema,
});
export type Cobertura = z.infer<typeof coberturaSchema>;
export const coberturasSchema = z.array(coberturaSchema);

export const pantallazoCreadoSchema = z.object({ id: z.number().int() });
export const errorSchema = z.object({ error: z.string() });
