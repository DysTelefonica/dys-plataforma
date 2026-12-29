import type { FastifyInstance } from "fastify";

export type GrupoOperacion =
  | "exportacion"
  | "informe_unificado"
  | "anexo_subida"
  | "e2e"
  | "usuario_tecnico";

export type CuotaOperacion = {
  /** Peticiones permitidas por actor en cada ventana. */
  max: number;
  /** Duración de la ventana en milisegundos. */
  ventanaMs: number;
};

export type OpcionesLimitesOperacion = {
  cuotas?: Partial<Record<GrupoOperacion, CuotaOperacion>>;
  /** Máximo de entradas `(grupo, actor)` retenidas en memoria. */
  maxEntradas?: number;
};

export const VENTANA_OPERACION_MS = 60_000;
export const MAX_ENTRADAS_LIMITE = 2_000;

export const LIMITES_OPERACION_DEFECTO: Readonly<Record<GrupoOperacion, CuotaOperacion>> = {
  exportacion: { max: 20, ventanaMs: VENTANA_OPERACION_MS },
  informe_unificado: { max: 15, ventanaMs: VENTANA_OPERACION_MS },
  anexo_subida: { max: 30, ventanaMs: VENTANA_OPERACION_MS },
  e2e: { max: 15, ventanaMs: VENTANA_OPERACION_MS },
  usuario_tecnico: { max: 10, ventanaMs: VENTANA_OPERACION_MS },
};

export const MENSAJE_LIMITE_OPERACION =
  "Demasiadas peticiones de esta operación. Inténtelo de nuevo en unos instantes.";

const RUTAS_LIMITADAS: ReadonlyMap<string, GrupoOperacion> = new Map([
  ["GET /api/expedientes/exportar.xlsx", "exportacion"],
  ["GET /api/busqueda/exportar", "exportacion"],
  ["GET /api/expedientes/tecnica/exportar.xlsx", "exportacion"],
  ["GET /api/busqueda/informe-unificado", "informe_unificado"],
  ["POST /api/expedientes/:id/anexos", "anexo_subida"],
  ["POST /api/expedientes/:id/e2e/exportar", "e2e"],
  ["POST /api/expedientes/:id/e2e/json", "e2e"],
  ["POST /api/usuarios-tecnicos", "usuario_tecnico"],
]);

export function grupoDeOperacion(
  metodo: string,
  ruta: string | undefined,
): GrupoOperacion | undefined {
  if (!ruta) return undefined;
  return RUTAS_LIMITADAS.get(`${metodo.toUpperCase()} ${ruta}`);
}

export type ResultadoLimite = { ok: true } | { ok: false; reintentarEnSegundos: number };

export type LimitadorOperaciones = {
  consumir(grupo: GrupoOperacion, actor: string, ahoraMs: number): ResultadoLimite;
};

/**
 * Contadores acotados por actor autenticado y grupo de operación (LRU sobre un solo mapa).
 * Agrupa por actor y no por dirección IP para no penalizar sesiones detrás de Citrix o NAT compartido.
 */
export function crearLimitadorOperaciones(
  opciones: OpcionesLimitesOperacion = {},
): LimitadorOperaciones {
  const cuotas: Record<GrupoOperacion, CuotaOperacion> = {
    ...LIMITES_OPERACION_DEFECTO,
    ...opciones.cuotas,
  };
  const maxEntradas = Math.max(1, opciones.maxEntradas ?? MAX_ENTRADAS_LIMITE);
  const contadores = new Map<string, { desde: number; total: number }>();

  return {
    consumir(grupo, actor, ahoraMs) {
      const cuota = cuotas[grupo];
      const clave = `${grupo}:${actor}`;
      const previo = contadores.get(clave);
      const vigente = previo !== undefined && ahoraMs - previo.desde < cuota.ventanaMs;
      if (vigente && previo.total >= cuota.max) {
        contadores.delete(clave);
        contadores.set(clave, previo);
        const restanteMs = Math.max(1, previo.desde + cuota.ventanaMs - ahoraMs);
        return { ok: false, reintentarEnSegundos: Math.ceil(restanteMs / 1000) };
      }
      const actual = vigente
        ? { desde: previo.desde, total: previo.total + 1 }
        : { desde: ahoraMs, total: 1 };
      contadores.delete(clave);
      if (contadores.size >= maxEntradas) {
        const masAntigua = contadores.keys().next().value;
        if (masAntigua !== undefined) contadores.delete(masAntigua);
      }
      contadores.set(clave, actual);
      return { ok: true };
    },
  };
}

/**
 * Limita la frecuencia de operaciones costosas por actor autenticado. Debe registrarse después de
 * `registrarAcceso` y de `identidad.registrar(app)` para que las peticiones sin sesión o rechazadas
 * por origen/suplantación no consuman cuota.
 */
export function registrarLimitesOperacion(
  app: FastifyInstance,
  ahora: () => Date,
  opciones: OpcionesLimitesOperacion = {},
): void {
  const limitador = crearLimitadorOperaciones(opciones);

  app.addHook("onRequest", async (request, reply) => {
    const grupo = grupoDeOperacion(request.method, request.routeOptions.url);
    if (!grupo) return;
    const identidad = request.identidad;
    if (!identidad) return;
    const actor = identidad.suplantacion?.actor.id ?? identidad.usuarioId;
    const resultado = limitador.consumir(grupo, actor, ahora().getTime());
    if (resultado.ok) return;
    app.observability?.audit({
      action: `operacion.limite.${grupo}`,
      outcome: "failure",
      resource: { type: "operacion", id: grupo },
      message: "Operation rate limit exceeded",
      details: { group: grupo, retry_after_s: resultado.reintentarEnSegundos },
    });
    return reply
      .code(429)
      .header("Retry-After", String(resultado.reintentarEnSegundos))
      .send({ error: MENSAJE_LIMITE_OPERACION });
  });
}
