import {
  aplicacionesAdminSchema,
  aplicacionGuardadaSchema,
  conflictoAplicacionSchema,
  type DatosAplicacion,
  type FichaAplicacion,
  fichaAplicacionSchema,
  type ResumenAplicacion,
  type UsoAplicacion,
  usoAplicacionSchema,
} from "../shared/aplicaciones";
import { type Me, meSchema, type Opciones, opcionesSchema } from "../shared/auth";
import {
  type AltaPersona,
  type BajaVista,
  camposRechazadosSchema,
  conflictoDatosSchema,
  conflictoPermisosSchema,
  type DatosEditables,
  datosGuardadosSchema,
  type EdicionPersona,
  type EnlaceAcceso,
  type EnvioEnlace,
  edicionPersonaSchema,
  enlaceAccesoSchema,
  envioEnlaceSchema,
  type FichaConCuenta,
  type FichaPersona,
  fichaConCuentaSchema,
  fichaPersonaSchema,
  type OpcionesAlta,
  opcionesAltaSchema,
  type Perfil,
  type PermisosLectura,
  type PermisosMarcados,
  type PermisosPersona,
  type PersonaRegistrada,
  type PersonaSinCuenta,
  perfilSchema,
  permisosGuardadosSchema,
  permisosLecturaSchema,
  permisosPersonaSchema,
  personaRegistradaSchema,
  personasSinCuentaSchema,
  type ValoresLegacy,
} from "../shared/personas";
import {
  PLAZO_RESUMEN_REAL_MS,
  type Resumen,
  type ResumenReal,
  resumenRealSchema,
  resumenSchema,
} from "../shared/resumen";
import { CABECERA_DE_FONDO } from "../shared/sesion";
import {
  type Avisos,
  avisosSchema,
  type Historial,
  historialSchema,
  type IniciarSuplantacion,
  type Persona,
  personasSchema,
  type ResumenSalida,
  respuestaSuplantacionSchema,
  resumenSalidaSchema,
} from "../shared/suplantacion";
import {
  type CatalogoTokens,
  type CrearToken,
  catalogoTokensSchema,
  type TokenCreado,
  tokenCreadoSchema,
  tokensAjenosSchema,
  tokensSchema,
} from "../shared/tokens";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Cuerpo de la respuesta de error, por si trae más que el mensaje. */
    readonly cuerpo: unknown = null,
  ) {
    super(message);
  }
}

async function enviar(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, { credentials: "same-origin", ...init });
  if (res.ok) return res;
  const cuerpo = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new ApiError(res.status, cuerpo?.error ?? `Error ${res.status}`, cuerpo);
}

/** Para lo que la página pide sola: no cuenta como actividad de la persona. */
const DE_FONDO: RequestInit = { headers: { [CABECERA_DE_FONDO]: "1" } };

export const esSinSesion = (error: unknown) => error instanceof ApiError && error.status === 401;

/** `null` si no hay sesión. */
export async function fetchMe(): Promise<Me | null> {
  try {
    return meSchema.parse(await (await enviar("/api/me")).json());
  } catch (error) {
    if (esSinSesion(error)) return null;
    throw error;
  }
}

/** Los números de ejemplo del servidor: se piden de fondo, como todo lo que carga el inicio sin que nadie haga nada. */
export async function fetchResumen(): Promise<Resumen> {
  return resumenSchema.parse(await (await enviar("/api/resumen", DE_FONDO)).json());
}

/**
 * Los totales reales de una aplicación, que contesta el navegador y no el servidor de la Lanzadera. De fondo, sin
 * consulta y con un plazo: pasado, la lectura falla. Cualquier respuesta que no sea la esperada también.
 */
export async function fetchResumenReal(
  ruta: string,
  plazoMs = PLAZO_RESUMEN_REAL_MS,
): Promise<ResumenReal> {
  // Sin memoria del navegador: el número puede ser de cada persona, y nunca debe verlo otra.
  const res = await enviar(ruta, {
    ...DE_FONDO,
    cache: "no-store",
    signal: AbortSignal.timeout(plazoMs),
  });
  return resumenRealSchema.parse(await res.json());
}

export async function iniciarSesion(email: string, password: string): Promise<void> {
  await enviar("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

/** Qué ofrece la página de acceso; se pide de fondo y sin sesión. */
export async function fetchOpciones(): Promise<Opciones> {
  return opcionesSchema.parse(await (await enviar("/api/auth/opciones", DE_FONDO)).json());
}

/** «He olvidado mi contraseña»: el servidor responde siempre lo mismo; solo un 400 o un 429 llegan como error. */
export async function pedirEnlaceDeAcceso(email: string): Promise<void> {
  await enviar("/api/auth/olvido", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
}

export async function cerrarSesion(): Promise<void> {
  await enviar("/api/auth/logout", { method: "POST" });
}

function enviarJson(url: string, cuerpo: unknown, signal?: AbortSignal): Promise<Response> {
  return enviar(url, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
}

export async function fetchPersonas(): Promise<Persona[]> {
  return personasSchema.parse(await (await enviar("/api/personas")).json()).personas;
}

export async function fetchFicha(personaId: number): Promise<FichaConCuenta> {
  return fichaConCuentaSchema.parse(
    await (await enviar(`/api/admin/personas/${personaId}/ficha`)).json(),
  );
}

/** Quienes están en Access y no tienen cuenta en la web. */
export async function fetchPersonasSinCuenta(): Promise<PersonaSinCuenta[]> {
  return personasSinCuentaSchema.parse(
    await (await enviar("/api/admin/personas-sin-cuenta")).json(),
  ).personas;
}

export async function fetchFichaSinCuenta(idAccess: number): Promise<FichaPersona> {
  return fichaPersonaSchema.parse(
    await (await enviar(`/api/admin/personas-sin-cuenta/${idAccess}/ficha`)).json(),
  );
}

/** Los permisos guardados, solo para verlos. Sin cuenta en la web, `id` es el de su fila de Access. */
export async function fetchPermisosLectura(
  id: number,
  sinCuenta: boolean,
): Promise<PermisosLectura> {
  const ruta = sinCuenta
    ? `/api/admin/personas-sin-cuenta/${id}/permisos`
    : `/api/admin/personas/${id}/permisos-guardados`;
  return permisosLecturaSchema.parse(await (await enviar(ruta)).json());
}

export async function fetchAplicaciones(): Promise<ResumenAplicacion[]> {
  return aplicacionesAdminSchema.parse(await (await enviar("/api/admin/aplicaciones")).json())
    .aplicaciones;
}

export async function fetchAplicacion(id: number): Promise<FichaAplicacion> {
  return fichaAplicacionSchema.parse(await (await enviar(`/api/admin/aplicaciones/${id}`)).json());
}

export async function fetchUsoAplicacion(id: number): Promise<UsoAplicacion> {
  return usoAplicacionSchema.parse(
    await (await enviar(`/api/admin/aplicaciones/${id}/uso`)).json(),
  );
}

export async function fetchPerfil(): Promise<Perfil> {
  return perfilSchema.parse(await (await enviar("/api/perfil")).json());
}

export async function fetchHistorial(deFondo = false): Promise<Historial> {
  const res = await enviar("/api/suplantaciones", deFondo ? DE_FONDO : undefined);
  return historialSchema.parse(await res.json());
}

export async function iniciarSuplantacion(entrada: IniciarSuplantacion): Promise<void> {
  respuestaSuplantacionSchema.parse(await (await enviarJson("/api/suplantacion", entrada)).json());
}

export async function actuarComo(motivo: string): Promise<void> {
  respuestaSuplantacionSchema.parse(
    await (await enviarJson("/api/suplantacion/actuar", { motivo })).json(),
  );
}

export async function salirSuplantacion(): Promise<ResumenSalida> {
  return resumenSalidaSchema.parse(
    await (await enviar("/api/suplantacion/salir", { method: "POST" })).json(),
  );
}

export async function fetchAvisos(): Promise<Avisos> {
  return avisosSchema.parse(await (await enviar("/api/avisos", DE_FONDO)).json());
}

export async function marcarAvisoLeido(id: number): Promise<void> {
  await enviar(`/api/avisos/${id}/leido`, { method: "POST" });
}

/**
 * Solicitudes de confirmación pendientes de una aplicación, pedidas desde el navegador de fondo y con plazo.
 * Nunca se almacenan en la caché del navegador porque pertenecen a la persona con sesión.
 */
export async function fetchConfirmacionesRuta(base: string, plazoMs = 3_000): Promise<unknown> {
  const res = await enviar(`${base}/api/confirmaciones`, {
    ...DE_FONDO,
    cache: "no-store",
    signal: AbortSignal.timeout(plazoMs),
  });
  return res.json();
}

/** Confirma o rechaza una solicitud pendiente en su aplicación de origen (acción directa de la persona). */
export async function enviarResolucionConfirmacion(
  base: string,
  id: number,
  accion: "confirmar" | "rechazar",
): Promise<void> {
  await enviar(`${base}/api/confirmaciones/${id}/${accion}`, {
    method: "POST",
    cache: "no-store",
  });
}

/** Un error del servidor que señala campos concretos: un mensaje para cada uno. */
function conCampos(error: unknown): never {
  if (!(error instanceof ApiError)) throw error;
  const campos = camposRechazadosSchema.safeParse(error.cuerpo);
  if (campos.success) throw new CamposRechazados(error.status, error.message, campos.data.campos);
  throw error;
}

export async function registrarPersona(entrada: AltaPersona): Promise<PersonaRegistrada> {
  try {
    return personaRegistradaSchema.parse(
      await (await enviarJson("/api/admin/personas", entrada)).json(),
    );
  } catch (error) {
    return conCampos(error);
  }
}

export async function fetchOpcionesAlta(): Promise<OpcionesAlta> {
  return opcionesAltaSchema.parse(await (await enviar("/api/admin/alta/opciones")).json());
}

export async function crearEnlaceAcceso(personaId: number): Promise<EnlaceAcceso> {
  return enlaceAccesoSchema.parse(
    await (await enviar(`/api/admin/personas/${personaId}/enlace`, { method: "POST" })).json(),
  );
}

export async function enviarEnlacePorCorreo(personaId: number): Promise<EnvioEnlace> {
  return envioEnlaceSchema.parse(
    await (
      await enviar(`/api/admin/personas/${personaId}/enlace-correo`, { method: "POST" })
    ).json(),
  );
}

const PLAZO_CONTRASENA_MS = 20_000;
/** Lo que contesta la puerta cuando el servidor no responde: la petición pudo llegarle. */
const DE_LA_PUERTA = [502, 503, 504];

/** La petición salió y no se sabe si el servidor llegó a hacer el cambio. */
export class ResultadoDesconocido extends Error {}

/** Un `ApiError` dice que no ha cambiado y por qué; un `ResultadoDesconocido`, que no se sabe. */
async function enviarCambio(url: string, cuerpo: object): Promise<void> {
  if (!navigator.onLine) {
    throw new ApiError(0, "No hay conexión. La contraseña no ha cambiado.");
  }
  try {
    const plazo = AbortSignal.timeout(PLAZO_CONTRASENA_MS);
    await enviarJson(url, cuerpo, plazo);
  } catch (error) {
    if (error instanceof ApiError && !DE_LA_PUERTA.includes(error.status)) throw error;
    throw new ResultadoDesconocido();
  }
}

export const cambiarContrasena = (actual: string, nueva: string) =>
  enviarCambio("/api/contrasena", { actual, nueva });

/** Sin sesión: elige otra en lugar de la caducada y, si vale, deja la sesión abierta. */
export const cambiarCaducada = (email: string, actual: string, nueva: string) =>
  enviarCambio("/api/auth/contrasena-caducada", { email, actual, nueva });

/** Quien usa el enlace no tiene sesión: el servidor responde 204 o el motivo del rechazo. */
export async function usarEnlaceAcceso(token: string, password: string): Promise<void> {
  await enviarJson("/api/acceso", { token, password });
}

export async function fetchPermisosPersona(personaId: number): Promise<PermisosPersona> {
  return permisosPersonaSchema.parse(
    await (await enviar(`/api/admin/personas/${personaId}/permisos`)).json(),
  );
}

/** Los permisos de la aplicación han cambiado desde que se mostraron: `actual` es lo que hay ahora. */
export class ConflictoPermisos extends ApiError {
  constructor(
    message: string,
    readonly actual: ValoresLegacy | null,
  ) {
    super(409, message);
  }
}

async function cambiarPermisos(
  metodo: "PUT" | "DELETE",
  personaId: number,
  idAplicacion: number,
  cuerpo: { anterior: ValoresLegacy | null; nuevo?: PermisosMarcados },
): Promise<ValoresLegacy | null> {
  try {
    const res = await enviar(`/api/admin/personas/${personaId}/permisos/${idAplicacion}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    });
    return permisosGuardadosSchema.parse(await res.json()).permisos;
  } catch (error) {
    const conflicto =
      error instanceof ApiError && error.status === 409
        ? conflictoPermisosSchema.safeParse(error.cuerpo)
        : null;
    if (error instanceof ApiError && conflicto?.success) {
      throw new ConflictoPermisos(error.message, conflicto.data.actual);
    }
    throw error;
  }
}

export const guardarPermisos = (
  personaId: number,
  idAplicacion: number,
  anterior: ValoresLegacy | null,
  nuevo: PermisosMarcados,
) => cambiarPermisos("PUT", personaId, idAplicacion, { anterior, nuevo });

export const quitarPermisos = (
  personaId: number,
  idAplicacion: number,
  anterior: ValoresLegacy | null,
) => cambiarPermisos("DELETE", personaId, idAplicacion, { anterior });

export async function fetchEdicion(personaId: number): Promise<EdicionPersona> {
  return edicionPersonaSchema.parse(
    await (await enviar(`/api/admin/personas/${personaId}/datos`)).json(),
  );
}

/** Los datos han cambiado desde que se mostraron: `actual` es lo que hay ahora. */
export class ConflictoDatos extends ApiError {
  constructor(
    message: string,
    readonly actual: DatosEditables,
  ) {
    super(409, message);
  }
}

/** El servidor rechaza campos concretos (datos no válidos o ya usados por otra persona): un mensaje para cada uno. */
export class CamposRechazados extends ApiError {
  constructor(
    status: number,
    message: string,
    readonly campos: Record<string, string>,
  ) {
    super(status, message);
  }
}

export async function guardarDatos(
  personaId: number,
  anterior: DatosEditables,
  nuevo: DatosEditables,
  bajaVista?: BajaVista,
): Promise<DatosEditables> {
  try {
    const res = await enviar(`/api/admin/personas/${personaId}/datos`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anterior, nuevo, bajaVista }),
    });
    return datosGuardadosSchema.parse(await res.json()).datos;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const conflicto = error.status === 409 ? conflictoDatosSchema.safeParse(error.cuerpo) : null;
    if (conflicto?.success) throw new ConflictoDatos(error.message, conflicto.data.actual);
    return conCampos(error);
  }
}

/** La ficha de una aplicación ha cambiado desde que se mostró: `actual` es lo que hay ahora. */
export class ConflictoAplicacion extends ApiError {
  constructor(
    message: string,
    readonly actual: DatosAplicacion,
  ) {
    super(409, message);
  }
}

export async function guardarAplicacion(
  id: number,
  anterior: DatosAplicacion,
  nuevo: DatosAplicacion,
): Promise<DatosAplicacion> {
  try {
    const res = await enviar(`/api/admin/aplicaciones/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anterior, nuevo }),
    });
    return aplicacionGuardadaSchema.parse(await res.json()).datos;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const conflicto =
      error.status === 409 ? conflictoAplicacionSchema.safeParse(error.cuerpo) : null;
    if (conflicto?.success) throw new ConflictoAplicacion(error.message, conflicto.data.actual);
    return conCampos(error);
  }
}

export async function fetchCatalogoTokens(): Promise<CatalogoTokens> {
  return catalogoTokensSchema.parse(await (await enviar("/api/tokens/catalogo")).json());
}

export async function fetchTokens() {
  return tokensSchema.parse(await (await enviar("/api/tokens")).json()).tokens;
}

/** Los de todas las personas; solo para quien administra. Nunca llevan el valor. */
export async function fetchTokensAjenos() {
  return tokensAjenosSchema.parse(await (await enviar("/api/admin/tokens")).json()).tokens;
}

/** El valor del token solo viene en esta respuesta: quien llama lo enseña y no lo guarda en ningún otro sitio. */
export async function crearToken(entrada: CrearToken): Promise<TokenCreado> {
  return tokenCreadoSchema.parse(await (await enviarJson("/api/tokens", entrada)).json());
}

export async function retirarToken(id: number): Promise<void> {
  await enviar(`/api/tokens/${id}/retirar`, { method: "POST" });
}
