import { RUTA_TOKEN, type TokenRespuesta } from "../shared/maquinas.js";

/*
 * El cliente HTTP del CLI: pide un token con el secreto, lo guarda solo en memoria y lo renueva una vez si el
 * servidor responde 401. El token y el secreto no salen nunca en un mensaje, ni se guardan en disco: si el servidor
 * los repite en una respuesta, se quitan al leerla.
 */

export type Configuracion = { url: string; clientId: string; secreto: string };

/** Un fallo ya explicado para quien lo lee. `codigo`: 1 error del servicio o del entorno, 2 uso incorrecto. */
export class ErrorCli extends Error {
  constructor(
    mensaje: string,
    readonly codigo: 1 | 2 = 1,
    readonly sugerencias: string[] = [],
    readonly estado?: number,
  ) {
    super(mensaje);
  }
}

export type Respuesta<T = unknown> = {
  estado: number;
  datos: T;
  cabeceras: Headers;
  bytes?: Uint8Array;
};
export type Peticion = {
  metodo: "GET" | "POST" | "PUT";
  ruta: string;
  cuerpo?: unknown;
  /** Un fichero (imagen) en vez de JSON. */
  binario?: { tipo: string; bytes: Uint8Array };
  /** Respuesta binaria (pantallazos). */
  esperaBinario?: boolean;
};

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const TIEMPO_MS = 30_000;

export class Cliente {
  private token: string | undefined;
  private readonly base: string;
  /** El secreto y los tokens recibidos: lo que no puede salir de una respuesta. */
  private readonly ocultos: string[];

  constructor(
    private readonly cfg: Configuracion,
    private readonly peticion: Fetch,
  ) {
    this.base = cfg.url.replace(/\/+$/, "");
    this.ocultos = [cfg.secreto];
  }

  private ocultar(texto: string): string {
    return this.ocultos.reduce((t, o) => t.replaceAll(o, "[oculto]"), texto);
  }

  private async enviar(p: Peticion, conToken: boolean): Promise<Response> {
    const cabeceras: Record<string, string> = { accept: "application/json" };
    if (conToken && this.token) cabeceras.authorization = `Bearer ${this.token}`;
    let cuerpo: BodyInit | undefined;
    if (p.binario) {
      cabeceras["content-type"] = p.binario.tipo;
      cuerpo = p.binario.bytes as unknown as BodyInit;
    } else if (p.cuerpo !== undefined) {
      cabeceras["content-type"] = "application/json";
      cuerpo = JSON.stringify(p.cuerpo);
    }
    try {
      return await this.peticion(`${this.base}${p.ruta}`, {
        method: p.metodo,
        headers: cabeceras,
        ...(cuerpo !== undefined && { body: cuerpo }),
        redirect: "manual",
        signal: AbortSignal.timeout(TIEMPO_MS),
      });
    } catch (e) {
      const agotado = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new ErrorCli(
        agotado
          ? `El servidor no ha respondido en ${TIEMPO_MS / 1000} segundos.`
          : "No se pudo conectar con el servidor.",
        1,
        ["Ejecuta `desarrollo comprobar`: revisa la dirección (DESARROLLO_URL) y la conexión."],
      );
    }
  }

  /** `conToken`: es la respuesta que lo entrega, y puede ser el mismo de antes. */
  private async leer<T>(res: Response, binario: boolean, conToken = false): Promise<Respuesta<T>> {
    if (binario && res.ok) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { estado: res.status, datos: undefined as T, cabeceras: res.headers, bytes };
    }
    const ocultar = (t: string) => (conToken ? t : this.ocultar(t));
    const texto = ocultar(await res.text());
    let datos: unknown = texto;
    try {
      // Otra vez al interpretarlo: en JSON, las letras pueden llegar escapadas.
      datos = texto
        ? JSON.parse(texto, (_clave, v) => (typeof v === "string" ? ocultar(v) : v))
        : undefined;
    } catch {
      /* el servidor (o una puerta) devolvió algo que no es JSON: se queda como texto */
    }
    return { estado: res.status, datos: datos as T, cabeceras: res.headers };
  }

  private async pedirToken(): Promise<void> {
    const res = await this.enviar(
      {
        metodo: "POST",
        ruta: RUTA_TOKEN,
        cuerpo: { client_id: this.cfg.clientId, client_secret: this.cfg.secreto },
      },
      false,
    );
    const r = await this.leer<Partial<TokenRespuesta> & { error?: string }>(res, false, true);
    if (r.estado === 200 && typeof r.datos?.access_token === "string") {
      this.token = r.datos.access_token;
      this.ocultos.push(this.token);
      return;
    }
    if (r.estado === 429) throw errorDeLimite(r.cabeceras);
    if (r.estado === 401) {
      throw new ErrorCli("El servidor no acepta el id o el secreto del cliente.", 1, [
        "Revisa DESARROLLO_CLIENT_ID y DESARROLLO_CLIENT_SECRET (o DESARROLLO_CLIENT_SECRET_FILE).",
        "El secreto caduca y se rota: si es antiguo, pide uno nuevo a quien opera el servidor.",
        "Ejecuta `desarrollo comprobar` para ver cada paso.",
      ]);
    }
    if (r.estado === 503) {
      throw new ErrorCli("La entrada de máquinas está apagada en el servidor.", 1, [
        "Avisa a quien opera el servidor: falta activar el acceso para IA.",
      ]);
    }
    throw new ErrorCli(`El servidor respondió ${r.estado} al pedir el token.`, 1, [
      "Ejecuta `desarrollo comprobar` para ver cada paso.",
    ]);
  }

  /** Una petición autenticada; si el servidor dice 401 se renueva el token una vez y se repite. */
  async pedir<T = unknown>(p: Peticion): Promise<Respuesta<T>> {
    if (!this.token) await this.pedirToken();
    let res = await this.enviar(p, true);
    if (res.status === 401) {
      this.token = undefined;
      await this.pedirToken();
      res = await this.enviar(p, true);
    }
    if (res.status === 429) throw errorDeLimite(res.headers);
    return this.leer<T>(res, p.esperaBinario === true);
  }

  /** Sin token: `GET /api/healthz`. */
  async sinToken<T = unknown>(ruta: string): Promise<Respuesta<T>> {
    return this.leer<T>(await this.enviar({ metodo: "GET", ruta }, false), false);
  }

  /** Solo para `comprobar`: pide el token y dice cómo ha ido, sin lanzar. */
  async probarToken(): Promise<ErrorCli | undefined> {
    try {
      await this.pedirToken();
      return undefined;
    } catch (e) {
      if (e instanceof ErrorCli) return e;
      throw e;
    }
  }
}

function errorDeLimite(cabeceras: Headers): ErrorCli {
  const s = Number(cabeceras.get("retry-after"));
  const espera = Number.isFinite(s) && s > 0 ? Math.ceil(s) : 60;
  return new ErrorCli(
    `Demasiados intentos: el servidor pide esperar ${espera} segundos.`,
    1,
    [
      `Espera ${espera} segundos y repite la misma orden. No hace falta cambiar nada.`,
      "Cada orden pide un token; si lanzas muchas seguidas, agrupa el trabajo.",
    ],
    429,
  );
}
