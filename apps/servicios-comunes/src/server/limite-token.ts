/*
 * Límite de frecuencia de `POST /api/token`, en memoria de este proceso. Protege el trabajo de argon2 y los
 * secretos, sin estorbar a quien entra bien: un cliente puede pedir un token para cada orden, y una empresa
 * entera puede salir por una sola IP.
 *
 * Qué se limita (todo con ventanas fijas de 60 s, que acaban solas):
 * - FALLOS por IP (20) y FALLOS por cliente (30): solo cuentan los intentos que no acaban en token. Una entrada
 *   correcta devuelve su plaza, así que usarlo cuanto se quiera no gasta esta cuota. El de la IP es menor
 *   que el del cliente: una sola IP agota antes el suyo y nunca llega a gastar el del cliente.
 * - TRABAJO por IP (300): todos los intentos admitidos, salgan bien o mal y aunque no lleguen a argon2 (un cuerpo
 *   mal formado o un fallo de la base). Es el tope generoso del coste
 *   total de una IP (unas 5 verificaciones por segundo: del orden de una quinta parte de un núcleo). Un
 *   intento rechazado por este tope tampoco cuenta.
 * - Una IP que ya entró con un cliente (30 min) no se ve frenada por la cuota de FALLOS de ese cliente: quien
 *   no tiene el secreto no puede estar en esa lista, así que repartir fallos desde otras IP no deja sin token a
 *   quien ya trabaja. Una IP nueva espera, como mucho, lo que queda de una ventana.
 *
 * Concurrencia: el intento se anota ANTES de verificar (reserva su plaza de fallo y de trabajo) y se devuelve si
 * sale bien o si falla la base. Mil peticiones a la vez no pasan del tope aunque ninguna haya terminado.
 *
 * Los intentos RECHAZADOS (429) no se cuentan ni alargan la ventana: quien insiste no prolonga su bloqueo ni el de
 * nadie. Un intento solo se anota si todos los límites lo dejan pasar: no se gasta cuota de uno con intentos que
 * otro ya ha frenado. Detrás de una puerta sin `TRUST_PROXY`, todas las peticiones llegan con la IP de la puerta
 * y los límites por IP se comparten: por eso la puerta debe configurarse como proxy de confianza. Con varias
 * réplicas, cada una lleva su cuenta; un límite compartido (en la base) sería el cambio para más.
 *
 * Memoria acotada: como mucho `maxClaves` claves por tabla. Al llenarse se descartan las vencidas y, si aun así no
 * cabe, la más antigua: perder una cuenta solo da un margen extra, nunca bloquea a nadie.
 */

export type Limite = { max: number; ventanaMs: number };

export type OpcionesLimite = {
  /** Intentos fallidos por IP. */
  ip: Limite;
  /** Intentos fallidos por cliente. */
  cliente: Limite;
  /** Intentos admitidos por IP, salgan como salgan. */
  trabajoIp: Limite;
  /** Cuánto tiempo una IP que entró con un cliente queda libre de la cuota de fallos de ese cliente. */
  confianzaMs: number;
  maxClaves: number;
};

export const LIMITES_POR_DEFECTO: OpcionesLimite = {
  ip: { max: 20, ventanaMs: 60_000 },
  cliente: { max: 30, ventanaMs: 60_000 },
  trabajoIp: { max: 300, ventanaMs: 60_000 },
  confianzaMs: 30 * 60_000,
  maxClaves: 10_000,
};

export type Veredicto =
  | {
      ok: true;
      /** El secreto era bueno y se emitió el token: devuelve la plaza de fallo y recuerda la IP para ese cliente. */
      acierto(): void;
      /** Ha fallado el servicio, no el cliente: devuelve la plaza de fallo, sin recordar la IP. La de trabajo, no. */
      anular(): void;
    }
  | { ok: false; reintentarEnSegundos: number };

type Cuenta = { desde: number; n: number };

/** IPv4 tal cual; IPv6 por su prefijo /64, para que rotar de dirección dentro de una red no esquive el límite. */
export function claveIp(ip: string): string {
  const sinZona = (ip.split("%")[0] ?? ip).toLowerCase();
  const mapeada = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(sinZona);
  if (mapeada?.[1]) return mapeada[1];
  if (!sinZona.includes(":")) return sinZona;
  const [cabeza = "", cola, ...mas] = sinZona.split("::");
  const delante = cabeza ? cabeza.split(":") : [];
  const detras = cola ? cola.split(":") : [];
  if (mas.length > 0 || (cola !== undefined && delante.length + detras.length > 7)) return sinZona;
  const grupos =
    cola === undefined
      ? delante
      : [...delante, ...Array<string>(8 - delante.length - detras.length).fill("0"), ...detras];
  if (grupos.length !== 8) return sinZona;
  return `${grupos
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/** Cuentas por clave con ventana fija y memoria acotada. */
function crearCuentas(limite: Limite, maxClaves: number) {
  const tabla = new Map<string, Cuenta>();
  /** La cuenta vigente de `clave`, o `undefined` si no hay o su ventana ya acabó. */
  const vigente = (clave: string, t: number) => {
    const cuenta = tabla.get(clave);
    return cuenta && t < cuenta.desde + limite.ventanaMs ? cuenta : undefined;
  };
  return {
    vigente,
    /** Segundos que faltan para que `clave` vuelva a pasar, o `undefined` si ahora pasa. */
    espera(clave: string, t: number): number | undefined {
      const cuenta = vigente(clave, t);
      if (!cuenta || cuenta.n < limite.max) return undefined;
      return Math.max(1, Math.ceil((cuenta.desde + limite.ventanaMs - t) / 1000));
    },
    anotar(clave: string, t: number): Cuenta {
      const cuenta = vigente(clave, t);
      if (cuenta) {
        cuenta.n += 1;
        return cuenta;
      }
      tabla.delete(clave);
      if (tabla.size >= maxClaves) {
        for (const [k, c] of tabla) if (t >= c.desde + limite.ventanaMs) tabla.delete(k);
        const masAntigua = tabla.keys().next();
        if (tabla.size >= maxClaves && !masAntigua.done) tabla.delete(masAntigua.value);
      }
      const nueva = { desde: t, n: 1 };
      tabla.set(clave, nueva);
      return nueva;
    },
    size: () => tabla.size,
  };
}

export function crearLimitador(ahora: () => Date, opciones: OpcionesLimite = LIMITES_POR_DEFECTO) {
  const fallosIp = crearCuentas(opciones.ip, opciones.maxClaves);
  const fallosCliente = crearCuentas(opciones.cliente, opciones.maxClaves);
  const trabajoIp = crearCuentas(opciones.trabajoIp, opciones.maxClaves);
  /** `cliente\n IP` → hasta cuándo esa IP queda libre de la cuota de fallos del cliente. */
  const confiables = new Map<string, number>();
  const parConfiable = (cliente: string, ip: string) => `${cliente}\n${ip}`;

  function recordar(clave: string, t: number) {
    confiables.delete(clave);
    if (confiables.size >= opciones.maxClaves) {
      for (const [k, hasta] of confiables) if (t >= hasta) confiables.delete(k);
      const masAntigua = confiables.keys().next();
      if (confiables.size >= opciones.maxClaves && !masAntigua.done) {
        confiables.delete(masAntigua.value);
      }
    }
    confiables.set(clave, t + opciones.confianzaMs);
  }

  return {
    /**
     * Decide un intento y, solo si pasa, lo anota como fallo y como trabajo. `cliente` es `undefined` cuando el
     * cuerpo no trae un `client_id` utilizable: entonces solo cuenta la IP.
     */
    admitir(ip: string, cliente?: string): Veredicto {
      const t = ahora().getTime();
      const claveDeIp = claveIp(ip);
      const libreDeCliente =
        cliente !== undefined && (confiables.get(parConfiable(cliente, claveDeIp)) ?? 0) > t;
      const esperas = [
        trabajoIp.espera(claveDeIp, t),
        fallosIp.espera(claveDeIp, t),
        cliente !== undefined && !libreDeCliente ? fallosCliente.espera(cliente, t) : undefined,
      ].filter((e): e is number => e !== undefined);
      if (esperas.length > 0) return { ok: false, reintentarEnSegundos: Math.max(...esperas) };
      trabajoIp.anotar(claveDeIp, t);
      const fallo = fallosIp.anotar(claveDeIp, t);
      const falloCliente = cliente === undefined ? undefined : fallosCliente.anotar(cliente, t);
      let resuelto = false;
      const devolver = () => {
        if (resuelto) return false;
        resuelto = true;
        // Si la ventana ya cambió, estas cuentas ya no están en la tabla y devolverlas no toca la nueva.
        fallo.n = Math.max(0, fallo.n - 1);
        if (falloCliente) falloCliente.n = Math.max(0, falloCliente.n - 1);
        return true;
      };
      return {
        ok: true,
        acierto() {
          if (devolver() && cliente !== undefined) {
            recordar(parConfiable(cliente, claveDeIp), ahora().getTime());
          }
        },
        anular: () => void devolver(),
      };
    },
    /** Cuántas claves hay en cada tabla (para comprobar la cota de memoria). */
    tamanos: () => ({
      ip: fallosIp.size(),
      cliente: fallosCliente.size(),
      trabajo: trabajoIp.size(),
      confiables: confiables.size,
    }),
  };
}

export type Limitador = ReturnType<typeof crearLimitador>;
