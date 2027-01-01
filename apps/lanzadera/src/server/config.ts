import { isIP } from "node:net";
import { type AjustesCorreo, leerAjustesCorreo } from "@dys/correos";
import { z } from "zod";
import { AMBITOS } from "../shared/ambitos.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import type { Entorno } from "./auth.js";
import type { PlazosSesion } from "./sesiones.js";

/** Una IP o un CIDR válidos. */
function esIpOCidr(valor: string): boolean {
  const [ip, prefijo, ...resto] = valor.split("/");
  if (!ip || resto.length > 0) return false;
  const version = isIP(ip);
  if (version === 0) return false;
  if (prefijo === undefined) return true;
  return /^\d{1,3}$/.test(prefijo) && Number(prefijo) <= (version === 4 ? 32 : 128);
}

/** Sin definir: false; un número: saltos de proxy de confianza; si no, lista de IP/CIDR. */
const trustProxySchema = z
  .string()
  .optional()
  .transform((valor, ctx): boolean | number | string[] => {
    const texto = valor?.trim();
    if (!texto) return false;
    if (/^\d+$/.test(texto)) return Number(texto);
    const lista = texto.split(",").map((e) => e.trim());
    if (!lista.every(esIpOCidr)) {
      ctx.addIssue({
        code: "custom",
        message: "TRUST_PROXY: número de saltos o lista de IP/CIDR separados por comas",
      });
      return z.NEVER;
    }
    return lista;
  });

/** `clave=/ruta/` (detrás de la puerta) o `clave=https://…`, separadas por comas: qué aplicaciones tienen versión web y dónde. */
const aplicacionesWebSchema = z
  .string()
  .default("")
  .transform((valor, ctx): Map<string, string> => {
    const webs = new Map<string, string>();
    for (const par of valor.split(",").map((p) => p.trim())) {
      if (!par) continue;
      const corte = par.indexOf("=");
      const clave = par.slice(0, corte).trim();
      const url = par.slice(corte + 1).trim();
      const conocida = APLICACIONES_LEGACY.some((a) => a.clave === clave);
      if (
        !conocida ||
        webs.has(clave) ||
        !(
          /^\/[a-z0-9-]+\/$/.test(url) ||
          (/^https?:\/\/[^\s"'<>]+$/.test(url) && URL.canParse(url))
        )
      ) {
        ctx.addIssue({
          code: "custom",
          message: `APLICACIONES_WEB: «${clave || par}» no es una aplicación conocida, está repetida o no lleva una ruta como /expedientes/ ni una dirección http(s)`,
        });
        return z.NEVER;
      }
      webs.set(clave, url);
    }
    return webs;
  });

/**
 * El origen público de la Lanzadera, para los enlaces que viajan por correo: https, o http solo en la propia máquina;
 * sin ruta, parámetros, fragmento ni usuario. Vacío o sin definir: no hay dirección.
 */
const direccionPublicaSchema = z
  .string()
  .optional()
  .transform((valor, ctx): string | undefined => {
    const texto = valor?.trim();
    if (!texto) return undefined;
    const url =
      /^https?:\/\/[^\s/?#@]+\/?$/.test(texto) && URL.canParse(texto) ? new URL(texto) : null;
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!url || (url.protocol === "http:" && !local.includes(url.hostname))) {
      ctx.addIssue({
        code: "custom",
        message:
          "DIRECCION_PUBLICA: un origen https (http solo para localhost), sin ruta, parámetros ni usuario",
      });
      return z.NEVER;
    }
    return url.origin;
  });

/**
 * Quién recibe el aviso de los errores inesperados: una dirección o varias separadas por «;». Vacío o sin definir: la
 * función está apagada. Si alguna parte no lleva «@», no vale, y el mensaje nombra la variable, nunca su valor.
 */
const correoErroresSchema = z
  .string()
  .optional()
  .transform((valor, ctx): string | undefined => {
    if (!valor?.trim()) return undefined;
    const partes = valor
      .split(";")
      .map((d) => d.trim())
      .filter((d) => d !== "");
    if (partes.length === 0 || !partes.every((d) => d.includes("@"))) {
      ctx.addIssue({
        code: "custom",
        message: "CORREO_ERRORES: una dirección de correo, o varias separadas por punto y coma",
      });
      return z.NEVER;
    }
    return partes.join(";");
  });

/** El dominio del correo de las personas nuevas, sin arroba. Vacío: no se comprueba. Mal escrito, impide arrancar. */
const dominioCorreoSchema = z
  .string()
  .optional()
  .transform((valor) => valor?.trim().toLowerCase() || undefined)
  .pipe(
    z
      .string()
      .regex(/^[a-z0-9]+(-+[a-z0-9]+)*(\.[a-z0-9]+(-+[a-z0-9]+)*)+$/, {
        error: "DOMINIO_CORREO: un solo dominio, sin arroba y con al menos un punto",
      })
      .optional(),
  );

/**
 * Identificadores (`tbusuariosaplicaciones.id`) de las personas con tokens personales, separados por comas. Vacía o
 * sin definir: nadie, y la función no existe. Un valor mal escrito impide arrancar y no se repite en el mensaje.
 */
const tokensPersonasSchema = z
  .string()
  .optional()
  .transform((valor, ctx): number[] => {
    const texto = valor?.trim();
    if (!texto) return [];
    const trozos = texto.split(",").map((p) => p.trim());
    const ids = trozos.map((p) => (/^\d{1,10}$/.test(p) ? Number(p) : 0));
    if (ids.some((id) => id < 1 || id > 2_147_483_647)) {
      ctx.addIssue({
        code: "custom",
        message: "TOKENS_PERSONAS: identificadores enteros positivos separados por comas",
      });
      return z.NEVER;
    }
    return [...new Set(ids)];
  });

/**
 * Partes de los ámbitos de los tokens que esta instalación apaga, `aplicacion.parte` separadas por comas: salen con
 * «Todavía no» y el servidor las rechaza. Un valor que no es una parte del catálogo impide arrancar.
 */
const tokensAmbitosApagadosSchema = z
  .string()
  .optional()
  .transform((valor, ctx): string[] => {
    const texto = valor?.trim();
    if (!texto) return [];
    const conocidas = new Set(AMBITOS.flatMap((a) => a.partes.map((p) => `${a.clave}.${p.clave}`)));
    const partes = texto.split(",").map((p) => p.trim());
    const desconocida = partes.find((p) => !conocidas.has(p));
    if (desconocida !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: `TOKENS_AMBITOS_APAGADOS: «${desconocida}» no es una parte conocida; use aplicacion.parte separadas por comas`,
      });
      return z.NEVER;
    }
    return [...new Set(partes)];
  });

/**
 * La versión mínima de la CLI que dice `/api/token/yo`, como `1.2.3`. Con una anterior, la CLI no envía cambios y
 * explica cómo actualizarse. Vacía o sin definir: `0.0.0`, que no exige nada.
 */
const tokensVersionMinimaSchema = z
  .string()
  .optional()
  .transform((valor, ctx): string => {
    const texto = valor?.trim();
    if (!texto) return "0.0.0";
    if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(texto)) {
      ctx.addIssue({ code: "custom", message: "TOKENS_VERSION_MINIMA: una versión como 1.2.3" });
      return z.NEVER;
    }
    return texto;
  });

/**
 * Cuántos días vale la contraseña de la web. Vacía o sin definir: no caduca. De un mes a un año: fuera de ahí lo más
 * probable es un dígito de más o de menos (9 o 900 por 90), y un plazo corto haría caducar a casi todos a la vez.
 */
const contrasenaCaducaSchema = z
  .string()
  .optional()
  .transform((valor, ctx): number | undefined => {
    const texto = valor?.trim();
    if (!texto) return undefined;
    const dias = /^\d{2,3}$/.test(texto) ? Number(texto) : 0;
    if (dias < 30 || dias > 365) {
      ctx.addIssue({
        code: "custom",
        message:
          "CONTRASENA_CADUCA_DIAS: un número entero de días, de 30 a 365; vacía, la contraseña no caduca",
      });
      return z.NEVER;
    }
    return dias;
  });

/** Minutos enteros, o el valor por defecto. Al menos 15: la última actividad se guarda con 5 minutos de margen. */
const minutos = (porDefecto: number) =>
  z.coerce.number().int().min(15).max(1440).default(porDefecto);

const logLevelSchema = z
  .string()
  .optional()
  .transform((value) => (value ? value.trim().toUpperCase() : "INFO"))
  .pipe(z.enum(["DEBUG", "INFO", "WARN", "ERROR", "FATAL"]));

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  APP_COMMIT: z.string().min(1).default("dev"),
  APP_DESPLIEGUE: z
    .string()
    .optional()
    .transform((v) => v?.trim() || undefined),
  TRUST_PROXY: trustProxySchema,
  APLICACIONES_WEB: aplicacionesWebSchema,
  TOKENS_PERSONAS: tokensPersonasSchema,
  TOKENS_AMBITOS_APAGADOS: tokensAmbitosApagadosSchema,
  TOKENS_VERSION_MINIMA: tokensVersionMinimaSchema,
  ENTORNO_PRUEBAS: z.enum(["0", "1"]).default("0"),
  /** Por defecto activa en producción fuera de `ENTORNO_PRUEBAS`; con `0` o `1` se fija explícitamente. */
  COOKIE_SEGURA: z.enum(["0", "1"]).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  SESION_INACTIVIDAD_MINUTOS: minutos(60),
  SESION_MAXIMO_MINUTOS: minutos(480),
  CONTRASENA_CADUCA_DIAS: contrasenaCaducaSchema,
  /** Carpeta de las claves del pase. Sin ella, la Lanzadera no da pases. */
  PASE_CLAVES: z.string().optional(),
  /** Solo con `si` (tal cual) se envía por correo el enlace de acceso. */
  ENLACE_POR_CORREO: z.string().optional(),
  DIRECCION_PUBLICA: direccionPublicaSchema,
  CORREO_ERRORES: correoErroresSchema,
  DOMINIO_CORREO: dominioCorreoSchema,
  LOG_LEVEL: logLevelSchema,
  SERVICE_NAME: z.string().min(1).default("lanzadera-web"),
  SERVICE_ENV: z.string().min(1).optional(),
});

export type Config = {
  databaseUrl: string;
  sessionSecret: string;
  commit: string;
  despliegue: string | undefined;
  port: number;
  trustProxy: boolean | number | string[];
  /** Si la cookie de sesión lleva siempre el atributo `Secure`, incluso sin `TRUST_PROXY` ni HTTPS local. */
  cookieSegura: boolean;
  entorno: Entorno;
  carpetaClavesPase: string | undefined;
  /** Quién puede tener tokens personales: identificadores de `tbusuariosaplicaciones`. Vacía: la función no existe. */
  tokensPersonas: number[];
  /** Partes de ámbitos (`aplicacion.parte`) que esta instalación no ofrece. */
  tokensAmbitosApagados: string[];
  /** La versión mínima de la CLI que se anuncia con los tokens. */
  tokensVersionMinima: string;
  plazosSesion: PlazosSesion;
  /** `CONTRASENA_CADUCA_DIAS`: cuántos días vale la contraseña de la web; sin definir, no caduca. */
  contrasenaCaducaDias: number | undefined;
  /** `CORREO_COPIA_OCULTA` y `CORREO_DESTINATARIOS`: solo con «reales» los correos van a sus destinatarios. */
  correo: AjustesCorreo;
  /** Con `ENLACE_POR_CORREO=si` y su `DIRECCION_PUBLICA`; sin definir, la función está apagada. */
  enlaceCorreo: { direccionPublica: string } | undefined;
  /** `CORREO_ERRORES`: a quién se avisa de los errores inesperados; sin definir, la función está apagada. */
  correoErrores: string | undefined;
  /** `DOMINIO_CORREO`: el dominio que se exige al correo de una persona nueva; sin definir, no se comprueba. */
  dominioCorreo: string | undefined;
  logLevel: "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";
  serviceName: string;
  serviceEnv: string;
};

/** Para las órdenes de línea (migrar, sembrar) que solo necesitan la BD. */
export function loadDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return envSchema.pick({ DATABASE_URL: true }).parse(env).DATABASE_URL;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema
    .refine((e) => e.SESION_INACTIVIDAD_MINUTOS <= e.SESION_MAXIMO_MINUTOS, {
      message: "SESION_INACTIVIDAD_MINUTOS no puede ser mayor que SESION_MAXIMO_MINUTOS",
      path: ["SESION_INACTIVIDAD_MINUTOS"],
    })
    .refine((e) => e.ENLACE_POR_CORREO !== "si" || e.DIRECCION_PUBLICA !== undefined, {
      message:
        "ENLACE_POR_CORREO=si exige DIRECCION_PUBLICA: la dirección con la que se componen los enlaces",
      path: ["DIRECCION_PUBLICA"],
    })
    .parse(env);
  const serviceEnv =
    parsed.SERVICE_ENV ?? (env.NODE_ENV === "production" ? "pro" : (env.NODE_ENV ?? "dev"));
  const cookieSegura =
    parsed.COOKIE_SEGURA !== undefined
      ? parsed.COOKIE_SEGURA === "1"
      : env.NODE_ENV === "production" && parsed.ENTORNO_PRUEBAS !== "1";
  return {
    databaseUrl: parsed.DATABASE_URL,
    sessionSecret: parsed.SESSION_SECRET,
    commit: parsed.APP_COMMIT,
    despliegue: parsed.APP_DESPLIEGUE,
    port: parsed.PORT,
    trustProxy: parsed.TRUST_PROXY,
    cookieSegura,
    plazosSesion: {
      inactividadMs: parsed.SESION_INACTIVIDAD_MINUTOS * 60_000,
      maximoMs: parsed.SESION_MAXIMO_MINUTOS * 60_000,
    },
    contrasenaCaducaDias: parsed.CONTRASENA_CADUCA_DIAS,
    carpetaClavesPase: parsed.PASE_CLAVES || undefined,
    tokensPersonas: parsed.TOKENS_PERSONAS,
    tokensAmbitosApagados: parsed.TOKENS_AMBITOS_APAGADOS,
    tokensVersionMinima: parsed.TOKENS_VERSION_MINIMA,
    correo: leerAjustesCorreo(env),
    enlaceCorreo:
      parsed.ENLACE_POR_CORREO === "si" && parsed.DIRECCION_PUBLICA
        ? { direccionPublica: parsed.DIRECCION_PUBLICA }
        : undefined,
    correoErrores: parsed.CORREO_ERRORES,
    dominioCorreo: parsed.DOMINIO_CORREO,
    logLevel: parsed.LOG_LEVEL,
    serviceName: parsed.SERVICE_NAME,
    serviceEnv,
    entorno: {
      aplicacionesWeb: parsed.APLICACIONES_WEB,
      entornoPruebas: parsed.ENTORNO_PRUEBAS === "1",
    },
  };
}
