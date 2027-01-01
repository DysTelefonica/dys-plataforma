import { z } from "zod";
import { permisosAplicacionSchema } from "./permisos.js";

export const CORREO_MAX = 254;
export const NOMBRE_MAX = 200;
export const CONTRASENA_MIN = 12;
export const CONTRASENA_MAX = 200;

export const MENSAJE_CORREO = `El correo no es válido (máximo ${CORREO_MAX} caracteres).`;
export const MENSAJE_NOMBRE = `El nombre es obligatorio y admite hasta ${NOMBRE_MAX} caracteres visibles.`;
export const MENSAJE_CONTRASENA = `La contraseña debe tener entre ${CONTRASENA_MIN} y ${CONTRASENA_MAX} caracteres y no puede ser solo espacios.`;
export const MENSAJE_ENLACE =
  "El enlace no es válido o ha caducado. Solicite uno nuevo a su administrador.";

export const MENSAJE_SIN_MARCAR =
  "Marque al menos un permiso; para quitarlos todos, use «Quitar permisos».";
export const MENSAJE_PERMISOS =
  "Los permisos no son válidos: marque al menos uno por aplicación, no repita aplicaciones y use solo las del catálogo.";

/** Los seis permisos que se marcan en pantalla: `EsUsuarioSinAcceso` no tiene casilla y se guarda siempre «No». */
export const permisosMarcadosSchema = permisosAplicacionSchema
  .omit({ EsUsuarioSinAcceso: true })
  .refine((p) => Object.values(p).some(Boolean), { message: MENSAJE_SIN_MARCAR });
export type PermisosMarcados = z.infer<typeof permisosMarcadosSchema>;

const valorLegacy = z.string().max(2).nullable();
/** Los siete indicadores tal como están guardados («Sí», «No» o sin valor): sin valor y «No» son distintos. */
export const valoresLegacySchema = z.strictObject({
  EsUsuarioAdministrador: valorLegacy,
  EsUsuarioCalidad: valorLegacy,
  EsUsuarioEconomia: valorLegacy,
  EsUsuarioSecretaria: valorLegacy,
  EsUsuarioTecnico: valorLegacy,
  EsUsuarioSinAcceso: valorLegacy,
  EsUsuarioCalidadAvisos: valorLegacy,
});
export type ValoresLegacy = z.infer<typeof valoresLegacySchema>;

/** `anterior` son los valores que la pantalla mostró, o `null` si no había fila. */
export const cambioPermisosSchema = z.strictObject({
  anterior: valoresLegacySchema.nullable(),
  nuevo: permisosMarcadosSchema,
});
export const quitarPermisosSchema = z.strictObject({ anterior: valoresLegacySchema.nullable() });

export const permisosNuevaPersonaSchema = z
  .array(
    z.strictObject({ idAplicacion: z.number().int().positive(), permisos: permisosMarcadosSchema }),
  )
  .max(100)
  .refine((lista) => new Set(lista.map((a) => a.idAplicacion)).size === lista.length);

export const permisosPersonaSchema = z.object({
  aplicaciones: z.array(
    z.object({
      idAplicacion: z.number().int(),
      clave: z.string(),
      nombre: z.string(),
      valores: valoresLegacySchema.nullable(),
    }),
  ),
});
export type PermisosPersona = z.infer<typeof permisosPersonaSchema>;

export const permisosGuardadosSchema = z.object({ permisos: valoresLegacySchema.nullable() });
/** Cuerpo del 409 por cambio concurrente: los valores reales de ahora. */
export const conflictoPermisosSchema = z.object({ actual: valoresLegacySchema.nullable() });

export const PANTALLA_DESACTUALIZADA =
  "Esta pantalla está desactualizada y no se ha guardado nada. Recargue la página y vuelva a introducir los cambios.";

/** Un texto opcional que llega tal cual: el recorte, la longitud y los caracteres se revisan con `validarCambios`. */
const textoEditable = z.string().max(1000).nullable();

export const altaPersonaSchema = z.object({
  correo: z.string().trim().toLowerCase().max(CORREO_MAX).pipe(z.email()),
  nombre: z
    .string()
    .trim()
    .min(1)
    .max(NOMBRE_MAX)
    .regex(/^\P{C}*$/u),
  // Los datos opcionales son los mismos que se modifican después y siguen sus reglas (`validarCambios`); si la
  // persona no está en el legacy, el servidor exige además la matrícula y el usuario de red.
  matricula: textoEditable.optional(),
  usuarioRed: textoEditable.optional(),
  telefono: textoEditable.optional(),
  movil: textoEditable.optional(),
  responsable: textoEditable.optional(),
  permisos: permisosNuevaPersonaSchema.optional(),
});
export type AltaPersona = z.infer<typeof altaPersonaSchema>;

export const personaRegistradaSchema = z.object({
  id: z.number().int(),
  correo: z.string(),
  nombre: z.string(),
});
export type PersonaRegistrada = z.infer<typeof personaRegistradaSchema>;

export const enlaceAccesoSchema = z.object({ token: z.string(), expiraEn: z.string() });
export type EnlaceAcceso = z.infer<typeof enlaceAccesoSchema>;

/** Qué pasó al pedir el envío del enlace por correo; el enlace en sí nunca viaja aquí. */
export const envioEnlaceSchema = z.object({
  enviado: z.boolean(),
  expiraEn: z.string().optional(),
  motivo: z.literal("pruebas").optional(),
});
export type EnvioEnlace = z.infer<typeof envioEnlaceSchema>;

export const contrasenaValida = (valor: unknown): valor is string =>
  typeof valor === "string" &&
  valor.length >= CONTRASENA_MIN &&
  valor.length <= CONTRASENA_MAX &&
  valor.trim().length > 0;

/** Las personas que están en Access y no tienen cuenta en la web. `id` es el de su fila de Access: no vale como `id` de una cuenta. */
export const personasSinCuentaSchema = z.object({
  personas: z.array(
    z.object({
      id: z.number().int(),
      /** El suyo, o su correo si no lo tiene. */
      nombre: z.string(),
      /** Vacío si en Access no tiene. */
      email: z.string(),
      esAdmin: z.boolean(),
      activa: z.boolean(),
    }),
  ),
});
export type PersonasSinCuenta = z.infer<typeof personasSinCuentaSchema>;
export type PersonaSinCuenta = PersonasSinCuenta["personas"][number];

const textoOpcional = z.string().nullable();
/**
 * Lo que se muestra de una persona, de solo lectura. Las fechas son «año-mes-día»; los textos sin valor, `null`.
 * `administrador` es la persona administradora global; `activado`, la marca del legacy; `nuncaCaduca`, que su
 * contraseña está exenta de caducar en las dos Lanzaderas.
 */
const datosDeFicha = {
  nombre: textoOpcional,
  correo: z.string(),
  matricula: textoOpcional,
  telefono: textoOpcional,
  movil: textoOpcional,
  usuarioRed: textoOpcional,
  administrador: z.boolean(),
  activado: z.boolean(),
  nuncaCaduca: z.boolean(),
  fechaAlta: textoOpcional,
  fechaBaja: textoOpcional,
  fechaBloqueo: textoOpcional,
  responsable: textoOpcional,
};
export const fichaPersonaSchema = z.object(datosDeFicha);
export type FichaPersona = z.infer<typeof fichaPersonaSchema>;

/**
 * Los días que le quedan a la contraseña de la web: 0, hoy es el último; negativo, caducada; `null`, nunca caduca. Solo
 * llega si la instalación tiene un plazo y la persona está activada. No es parte de `fichaPersonaSchema` a propósito.
 */
const caducidad = { diasContrasena: z.number().int().nullable().optional() };
export const fichaConCuentaSchema = fichaPersonaSchema.extend(caducidad);
export type FichaConCuenta = z.infer<typeof fichaConCuentaSchema>;

/** `permisos` es `null` si la persona no tiene fila en esa aplicación. */
export const perfilSchema = z.object({
  ...datosDeFicha,
  ...caducidad,
  aplicaciones: z.array(
    z.object({
      clave: z.string(),
      nombre: z.string(),
      permisos: permisosAplicacionSchema.nullable(),
    }),
  ),
});
export type Perfil = z.infer<typeof perfilSchema>;

/** Los permisos guardados de una persona, solo para verlos, y lo que hace falta para decir qué significan. */
export const permisosLecturaSchema = perfilSchema.pick({
  administrador: true,
  activado: true,
  aplicaciones: true,
});
export type PermisosLectura = z.infer<typeof permisosLecturaSchema>;

export const USUARIO_RED_MAX = 50;
export const TEXTO_MAX = 255;

/** Los datos de una persona que se pueden modificar. `responsable` es el usuario de red de su responsable, como lo guarda el legacy. */
export const datosEditablesSchema = z.strictObject({
  nombre: textoEditable,
  matricula: textoEditable,
  usuarioRed: textoEditable,
  telefono: textoEditable,
  movil: textoEditable,
  responsable: textoEditable,
  administrador: z.boolean(),
  activado: z.boolean(),
  // Una pantalla abierta antes de que existiera no lo envía: se le pide que recargue.
  nuncaCaduca: z.boolean({ error: PANTALLA_DESACTUALIZADA }),
});
export type DatosEditables = z.infer<typeof datosEditablesSchema>;
export type CampoDatos = keyof DatosEditables;

/** Lo que se pide con un token: quien no conoce `nuncaCaduca` no lo envía, y entonces se queda como está. */
const datosPedidosSchema = datosEditablesSchema.partial({ nuncaCaduca: true });
export type DatosPedidos = z.infer<typeof datosPedidosSchema>;

/** `anterior` son los datos que se mostraron; `nuevo`, los que se quieren guardar. */
export const cambioDatosSchema = z.strictObject({
  anterior: datosPedidosSchema,
  nuevo: datosPedidosSchema,
});

/** La fecha de baja y la de bloqueo («año-mes-día») que enseñó la confirmación de reactivar a la persona. */
const bajaVistaSchema = z.strictObject({
  fechaBaja: z.string().max(10),
  fechaBloqueo: z.string().max(10).nullable(),
});
export type BajaVista = z.infer<typeof bajaVistaSchema>;

/** Solo desde la sesión web: con un token no hay pantalla que enseñe la fecha a quien confirma. */
export const cambioDatosEnSesionSchema = z.strictObject({
  anterior: datosEditablesSchema,
  nuevo: datosEditablesSchema,
  bajaVista: bajaVistaSchema.optional(),
});

/** Los campos con un mensaje propio, para mostrarlo junto a cada uno. */
export type ErroresDatos = Partial<Record<CampoDatos, string>>;

const SIN_CONTROL = "sin caracteres de control";
export const MENSAJES_DATOS = {
  nombre: `El nombre es obligatorio y admite hasta ${NOMBRE_MAX} caracteres, ${SIN_CONTROL}.`,
  usuarioRed: `El usuario de red admite hasta ${USUARIO_RED_MAX} caracteres, ${SIN_CONTROL}.`,
  matricula: `La matrícula admite hasta ${TEXTO_MAX} caracteres, ${SIN_CONTROL}.`,
  telefono: `El teléfono admite hasta ${TEXTO_MAX} caracteres, ${SIN_CONTROL}.`,
  movil: `El móvil admite hasta ${TEXTO_MAX} caracteres, ${SIN_CONTROL}.`,
  responsable: "Elija una persona responsable de la lista o déjelo vacío.",
} as const;
export const MENSAJE_RESPONSABLE_PROPIO = "Una persona no puede ser su propio responsable.";
export const MENSAJE_USUARIO_RED_FIJO =
  "El usuario de red ya está asignado: no se puede cambiar ni vaciar.";
export const MENSAJE_MATRICULA_VACIADA =
  "La matrícula no se puede vaciar: indique otra o deje la actual.";
export const MENSAJE_USUARIO_RED_OBLIGATORIO = "El usuario de red es obligatorio.";
export const MENSAJE_MATRICULA_OBLIGATORIA = "La matrícula es obligatoria.";

const CAMPOS_TEXTO = ["nombre", "matricula", "usuarioRed", "telefono", "movil"] as const;
const LONGITUD: Record<(typeof CAMPOS_TEXTO)[number], number> = {
  nombre: NOMBRE_MAX,
  usuarioRed: USUARIO_RED_MAX,
  matricula: TEXTO_MAX,
  telefono: TEXTO_MAX,
  movil: TEXTO_MAX,
};

/** Sin espacios en los extremos; un texto vacío es «sin valor». */
export const sinEspacios = (valor: string | null): string | null => valor?.trim() || null;

/** Los textos recortados y los vacíos como `null`: así se comparan y así se guardan. */
export const normalizarDatos = <T extends DatosPedidos>(d: T): T => ({
  ...d,
  nombre: sinEspacios(d.nombre),
  matricula: sinEspacios(d.matricula),
  usuarioRed: sinEspacios(d.usuarioRed),
  telefono: sinEspacios(d.telefono),
  movil: sinEspacios(d.movil),
  responsable: sinEspacios(d.responsable),
});

/**
 * Los campos de texto que no valen, con su mensaje. Se comprueba sobre los datos normalizados, comparados con
 * los que había: la longitud y los caracteres de control, solo en lo que cambia; el nombre es obligatorio; la matrícula no se vacía y el usuario de red no se cambia ni se vacía
 * una vez asignados. No exige el usuario de red ni la matrícula: en el alta, solo el servidor sabe si hacen falta.
 */
export function validarCambios(nuevo: DatosEditables, anterior: DatosEditables): ErroresDatos {
  const errores: ErroresDatos = {};
  for (const campo of CAMPOS_TEXTO) {
    const valor = nuevo[campo];
    // Un valor guardado que ya no cumple los límites no impide editar el resto: solo se revisa lo que cambia.
    const cambia = valor !== anterior[campo];
    if (
      valor === null
        ? campo === "nombre"
        : cambia && (valor.length > LONGITUD[campo] || /\p{C}/u.test(valor))
    ) {
      errores[campo] = MENSAJES_DATOS[campo];
    }
  }
  if (
    !errores.usuarioRed &&
    anterior.usuarioRed !== null &&
    nuevo.usuarioRed !== anterior.usuarioRed
  ) {
    errores.usuarioRed = MENSAJE_USUARIO_RED_FIJO;
  }
  if (!errores.matricula && anterior.matricula !== null && nuevo.matricula === null) {
    errores.matricula = MENSAJE_MATRICULA_VACIADA;
  }
  return errores;
}

/** El usuario de red y la matrícula, si faltan, con su mensaje. */
export const obligatoriosQueFaltan = (datos: DatosEditables): ErroresDatos => ({
  ...(datos.usuarioRed === null && { usuarioRed: MENSAJE_USUARIO_RED_OBLIGATORIO }),
  ...(datos.matricula === null && { matricula: MENSAJE_MATRICULA_OBLIGATORIA }),
});

/** Si el único cambio es desactivar a la persona. El responsable puede llegar con otras mayúsculas: es el mismo. */
const soloDesactiva = (nuevo: DatosEditables, anterior: DatosEditables): boolean =>
  anterior.activado &&
  !nuevo.activado &&
  (Object.keys(anterior) as CampoDatos[]).every(
    (campo) =>
      campo === "activado" ||
      nuevo[campo] === anterior[campo] ||
      (campo === "responsable" &&
        nuevo.responsable?.toLowerCase() === anterior.responsable?.toLowerCase()),
  );

/**
 * Lo que impide guardar una edición: lo de `validarCambios` y los obligatorios que falten, aunque ya faltaran
 * antes. Para solo desactivar no se exigen: retirar un acceso no puede esperar a que se averigüe un dato.
 */
export const validarDatos = (nuevo: DatosEditables, anterior: DatosEditables): ErroresDatos => ({
  ...(!soloDesactiva(nuevo, anterior) && obligatoriosQueFaltan(nuevo)),
  ...validarCambios(nuevo, anterior),
});

const personaResponsableSchema = z.object({ usuarioRed: z.string(), nombre: z.string() });
export const edicionPersonaSchema = z.object({
  datos: datosEditablesSchema,
  correo: z.string(),
  fechaBaja: textoOpcional,
  /** Desde cuándo está bloqueada (por esta aplicación o por Access), «año-mes-día». */
  fechaBloqueo: textoOpcional,
  /** Las personas registradas con usuario de red que se pueden elegir como responsable. */
  responsables: z.array(personaResponsableSchema),
});
export type EdicionPersona = z.infer<typeof edicionPersonaSchema>;

/** Lo que el diálogo de alta pide al servidor: el catálogo de permisos y las personas elegibles de responsable. */
export const opcionesAltaSchema = z.object({
  aplicaciones: z.array(
    z.object({ idAplicacion: z.number().int(), clave: z.string(), nombre: z.string() }),
  ),
  responsables: z.array(personaResponsableSchema),
});
export type OpcionesAlta = z.infer<typeof opcionesAltaSchema>;

export const datosGuardadosSchema = z.object({ datos: datosEditablesSchema });
/** Cuerpo del 409 por cambio concurrente: los datos reales de ahora. */
export const conflictoDatosSchema = z.object({ actual: datosEditablesSchema });
/** Cuerpo de un 400 o un 409 que señala campos concretos. */
export const camposRechazadosSchema = z.object({
  campos: z.record(z.string(), z.string()),
});
