import type { Fetch } from "../cliente.js";
import { unir, valor } from "./comando.js";
import { ErrorDys } from "./errores.js";
import { externo, linea, sinAnsi } from "./salida.js";
import type { Credencial } from "./tipos.js";

/*
 * La única puerta de `dys` a la red. Solo hay una dirección a la que se manda el token: la de la Lanzadera, fijada
 * al entrar. Nunca se siguen redirecciones, nunca hay cookies, y lo que el servidor devuelva no puede contener el
 * token: se quita al leerlo.
 */

const ESPERA_MS = 30_000;
/** La forma de un token es dys_ seguido de 32 bytes en base64url (el último carácter solo puede ser uno de cuatro). */
export const FORMA_TOKEN = /^dys_[A-Za-z0-9_-]{42}[AQgw]$/;
const TOKEN_EN_TEXTO = /dys_[A-Za-z0-9_-]{42}[AQgw]/g;

/** Quita el token (el conocido y cualquiera con su forma) de un texto. */
export function redactar(texto: string, secretos: readonly string[]): string {
  let t = texto;
  for (const s of secretos) if (s.length > 0) t = t.replaceAll(s, "[oculto]");
  return t.replace(TOKEN_EN_TEXTO, "[oculto]");
}

export type MetodoHttp = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type Recibida = { estado: number; tipo: string; cabeceras: Headers; bytes: Uint8Array };
export type OpcionesPeticion = {
  /** Método HTTP (por defecto `GET`). */
  metodo?: MetodoHttp;
  /** Cuerpo JSON para peticiones de escritura. */
  cuerpo?: unknown;
  /** De qué se trata, para el mensaje si el servidor la rechaza: «la orden», «la identidad»… */
  sujeto?: string;
  /** La orden corregida que se propone si la rechaza por algo que no es del token. */
  siguiente?: string[];
};

/** El código de un fallo del token, con lo que hay que decir y hacer en cada caso. */
type CasoToken = (c: Conexion, ambito: string | undefined, espera: number) => [string, string[]];

export class Conexion {
  readonly direccion: string;
  private readonly token: string;
  private readonly peticion: Fetch;

  constructor(credencial: Credencial, peticion: Fetch) {
    this.direccion = new URL(credencial.direccion).origin;
    this.token = credencial.token;
    this.peticion = peticion;
  }

  redactar(texto: string): string {
    return redactar(texto, [this.token]);
  }

  /** `dys entrar` con la dirección fijada: la orden corregida de todo fallo del token. */
  get paraEntrar(): string[] {
    return [unir(["entrar", valor(this.direccion)]) ?? "dys entrar <dirección>"];
  }

  /** Una petición con el token. Solo a la dirección fijada, sin cookies ni seguir redirecciones. */
  async pedir(url: URL, opciones: OpcionesPeticion = {}): Promise<Recibida> {
    if (url.origin !== this.direccion) {
      throw new ErrorDys(
        "direccion_ajena",
        "dys solo envía el token a la dirección de la Lanzadera en la que entró.",
      );
    }
    const metodo = opciones.metodo ?? "GET";
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.token}`,
      accept: "application/json, */*;q=0.5",
    };
    let body: string | undefined;
    if (opciones.cuerpo !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(opciones.cuerpo);
    }
    let res: Response;
    let bytes: Uint8Array;
    try {
      res = await this.peticion(url.href, {
        method: metodo,
        headers,
        ...(body !== undefined && { body }),
        redirect: "manual",
        credentials: "omit",
        signal: AbortSignal.timeout(ESPERA_MS),
      });
      // Aquí dentro: la conexión también se puede cortar a mitad de la respuesta.
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      const agotado = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new ErrorDys(
        agotado ? "sin_respuesta" : "sin_conexion",
        agotado
          ? `La Lanzadera no ha respondido en ${ESPERA_MS / 1000} segundos.`
          : "No se ha podido conectar con la Lanzadera.",
        1,
        [
          "Compruebe la conexión y repita la orden. Si sigue igual, avise a quien opera la Lanzadera.",
        ],
        opciones.siguiente,
      );
    }
    if (res.status >= 300 && res.status < 400) {
      throw new ErrorDys(
        "redireccion",
        `La respuesta pide ir a otra dirección (redirección) y dys no la sigue: el token solo viaja a ${linea(this.direccion)}.`,
        1,
        ["Avise a quien opera la Lanzadera: la dirección ha cambiado o algo la está desviando."],
        this.paraEntrar,
        res.status,
      );
    }
    const recibida: Recibida = {
      estado: res.status,
      tipo: (res.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "",
      cabeceras: res.headers,
      bytes,
    };
    if (res.status >= 400) throw this.rechazo(recibida, opciones);
    return recibida;
  }

  texto(r: Recibida): string {
    return this.redactar(new TextDecoder().decode(r.bytes));
  }

  /** El JSON de una respuesta, con el token quitado también de lo que llegue escrito con escapes. */
  json(r: Recibida): unknown {
    return JSON.parse(this.texto(r), (_clave, v) => (typeof v === "string" ? this.redactar(v) : v));
  }

  private rechazo(r: Recibida, opciones: OpcionesPeticion): ErrorDys {
    let cuerpo: Record<string, unknown> = {};
    let crudo = "";
    try {
      const j = this.json(r);
      if (typeof j === "object" && j !== null && !Array.isArray(j))
        cuerpo = j as Record<string, unknown>;
    } catch {
      crudo = this.texto(r);
    }
    const codigo = typeof cuerpo.codigo === "string" ? cuerpo.codigo : undefined;
    const ambito = typeof cuerpo.ambito === "string" ? cuerpo.ambito : undefined;
    const retry = Number(r.cabeceras.get("retry-after"));
    const espera = Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : 60;
    const caso = codigo === undefined ? undefined : CASOS[codigo];
    if (caso) {
      const [mensaje, consejo] = caso(this, ambito, espera);
      const reintento = codigo === "demasiados_intentos";
      return new ErrorDys(
        codigo as string,
        mensaje,
        1,
        consejo,
        reintento ? [] : this.paraEntrarSiToken(codigo as string),
        r.estado,
      );
    }
    if (r.estado === 401) {
      return new ErrorDys(
        "token_no_aceptado",
        "La Lanzadera no acepta este token.",
        1,
        ["Cree un token nuevo en la Lanzadera y entre con él."],
        this.paraEntrar,
        401,
      );
    }
    if (r.estado === 429) {
      const [mensaje, consejo] = (CASOS.demasiados_intentos as CasoToken)(this, undefined, espera);
      return new ErrorDys("demasiados_intentos", mensaje, 1, consejo, [], 429);
    }
    const texto =
      typeof cuerpo.error === "string"
        ? cuerpo.error
        : typeof cuerpo.mensaje === "string"
          ? cuerpo.mensaje
          : sinAnsi(crudo);
    const sujeto = opciones.sujeto ?? "la orden";
    return new ErrorDys(
      `http_${r.estado}`,
      texto.trim() === ""
        ? `El servidor ha rechazado ${sujeto} (${r.estado}).`
        : `El servidor ha rechazado ${sujeto} (${r.estado}): ${externo(texto)}`,
      1,
      [],
      opciones.siguiente,
      r.estado,
    );
  }

  /** Un token que no sirve se arregla entrando con otro; que la aplicación no lo admita, una sesión de más o una operación que pide confirmación, no. */
  private paraEntrarSiToken(codigo: string): string[] {
    return [
      "token_no_admitido",
      "token_persona_no_admitida",
      "token_con_sesion",
      "confirmacion_no_disponible",
    ].includes(codigo)
      ? []
      : this.paraEntrar;
  }
}

const CASOS: Record<string, CasoToken> = {
  token_desconocido: () => [
    "El servidor no reconoce este token: puede estar mal copiado o ser de otro entorno.",
    ["Cree un token nuevo en la Lanzadera y entre con él."],
  ],
  token_caducado: () => [
    "Este token ha caducado.",
    ["Un token caducado no se renueva: cree uno nuevo en la Lanzadera y entre con él."],
  ],
  token_retirado: () => [
    "Este token fue retirado y ya no sirve.",
    [
      "Lo retiró usted o la administración. Si lo necesita, cree otro en la Lanzadera y entre con él.",
    ],
  ],
  token_sin_ambito: (_c, ambito) => [
    `El token no tiene el ámbito ${externo(ambito ?? "(no dicho)")}, que esta orden necesita.`,
    [
      "Cree un token que incluya ese ámbito y entre con él.",
      "Las órdenes que no lo necesitan siguen funcionando con el actual.",
    ],
  ],
  token_no_admitido: () => [
    "Esta aplicación no admite tokens: solo se puede usar desde el navegador.",
    [
      "Con otro token no se arregla. Use las demás aplicaciones con `dys` y esta desde el navegador.",
    ],
  ],
  token_persona_no_admitida: () => [
    "Su persona ya no figura en la lista de las que pueden usar tokens.",
    ["Hable con la administración de la Lanzadera: con otro token no se arregla."],
  ],
  token_necesario: () => [
    "La Lanzadera esperaba un token y esta petición no lo traía.",
    [
      "Repita la orden. Si sigue igual, entre otra vez: puede que el token guardado en este equipo se haya perdido.",
    ],
  ],
  token_mal_formado: () => [
    "Lo que se ha enviado no tiene la forma de un token, y la Lanzadera no lo acepta.",
    [
      "Puede que el que se guardó esté incompleto o dañado. Cree un token nuevo en la Lanzadera y entre con él.",
    ],
  ],
  token_con_sesion: () => [
    "La petición llevaba a la vez un token y una sesión del navegador (una cookie) y la Lanzadera no admite las dos.",
    [
      "dys nunca envía cookies: algo entre este equipo y la Lanzadera las está añadiendo, como un proxy o una extensión de la red.",
      "Pruebe desde otra red o avise a quien opera la Lanzadera.",
    ],
  ],
  confirmacion_no_disponible: () => [
    "Esta operación pide su confirmación expresa y todavía no se puede dar con un token.",
    ["Hágala desde el navegador, en la propia aplicación."],
  ],
  demasiados_intentos: (_c, _a, espera) => [
    `Demasiados intentos: la Lanzadera pide esperar ${espera} segundos.`,
    [`Espere ${espera} segundos y repita la misma orden: no hace falta cambiar nada.`],
  ],
};

const ESPERA_DESCARGA_MS = 60_000;

/**
 * Una descarga pública: `GET` sin `Authorization`, sin cookies y sin seguir redirecciones, con un tope de bytes.
 * Es una función aparte y no un método de `Conexion` para que no pueda llevar el token: no lo recibe.
 */
export async function pedirPublico(
  peticion: Fetch,
  url: URL,
  { maximo, sujeto }: { maximo: number; sujeto: string },
): Promise<Uint8Array> {
  const sinConexion = (agotado: boolean) =>
    new ErrorDys(
      agotado ? "sin_respuesta" : "sin_conexion",
      agotado
        ? `La Lanzadera no ha respondido en ${ESPERA_DESCARGA_MS / 1000} segundos.`
        : "No se ha podido conectar con la Lanzadera.",
      1,
      [
        "Compruebe la conexión y repita la orden. Si sigue igual, avise a quien opera la Lanzadera.",
      ],
    );
  const demasiado = () =>
    new ErrorDys(
      "descarga_demasiado_grande",
      `${sujeto} es mayor de lo que dys acepta (${maximo} bytes): no lo descargo.`,
      1,
      ["Avise a quien opera la Lanzadera."],
    );
  let res: Response;
  try {
    res = await peticion(url.href, {
      method: "GET",
      headers: { accept: "*/*" },
      redirect: "manual",
      credentials: "omit",
      signal: AbortSignal.timeout(ESPERA_DESCARGA_MS),
    });
  } catch (e) {
    throw sinConexion(e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError"));
  }
  if (res.status === 0 || (res.status >= 300 && res.status < 400)) {
    throw new ErrorDys(
      "redireccion",
      "La respuesta pide ir a otra dirección (redirección) y dys no la sigue.",
      1,
      ["Avise a quien opera la Lanzadera: la dirección ha cambiado o algo la está desviando."],
      [],
      res.status,
    );
  }
  if (res.status !== 200) {
    throw new ErrorDys(
      `http_${res.status}`,
      `No se ha podido descargar ${sujeto}: la Lanzadera ha respondido ${res.status}.`,
      1,
      res.status === 404 ? ["Puede que esta Lanzadera todavía no ofrezca dys para descargar."] : [],
      [],
      res.status,
    );
  }
  const declarado = Number(res.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > maximo) {
    await res.body?.cancel().catch(() => {});
    throw demasiado();
  }
  const trozos: Uint8Array[] = [];
  let total = 0;
  try {
    const lector = res.body?.getReader();
    while (lector) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.length;
      if (total > maximo) {
        await lector.cancel().catch(() => {});
        throw demasiado();
      }
      trozos.push(value);
    }
  } catch (e) {
    if (e instanceof ErrorDys) throw e;
    throw new ErrorDys(
      "descarga_cortada",
      `La descarga de ${sujeto} se ha cortado antes de terminar.`,
      1,
      ["Compruebe la conexión y repita la orden."],
    );
  }
  return Buffer.concat(trozos);
}
