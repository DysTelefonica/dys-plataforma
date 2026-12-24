import type { FastifyRequest } from "fastify";
import { CABECERA_PASE } from "./pase-esquema.js";
import type { NotaPase, PaseVerificado, VerificadorPase } from "./pase-verificador.js";
import type { IdentidadBase, ResolverIdentidad } from "./puerto.js";

/** Cuántas veces trae la petición la cabecera del pase, según las cabeceras crudas. */
const vecesEnCabeceras = (request: FastifyRequest): number =>
  request.raw.rawHeaders.filter((texto, i) => i % 2 === 0 && texto.toLowerCase() === CABECERA_PASE)
    .length;

/**
 * `ResolverIdentidad` que verifica el pase y deja a la aplicación convertirlo en su identidad.
 * Todo fallo devuelve `null` (401 sin detalle en `registrarAcceso`); el motivo solo va a `alAnotar`,
 * junto a la petición para que la aplicación lo escriba en su log. Nunca se anota el pase.
 */
export function crearAdaptadorPase<I extends IdentidadBase>({
  verificador,
  aIdentidad,
  suplantacionPermitida,
  alAnotar,
}: {
  verificador: VerificadorPase;
  aIdentidad: (pase: PaseVerificado) => I;
  /** En producción puede desactivarse: con `suplantacion` en el pase y esto en `false`, no hay identidad. */
  suplantacionPermitida: boolean;
  alAnotar?: (nota: NotaPase, request: FastifyRequest) => void;
}): ResolverIdentidad<I> {
  return async (request) => {
    const rechazar = (motivo: string) => {
      alAnotar?.({ motivo }, request);
      return null;
    };
    const valor = request.headers[CABECERA_PASE];
    if (valor === undefined) return null;
    if (vecesEnCabeceras(request) > 1) return rechazar("cabecera_repetida");
    if (typeof valor !== "string" || valor.includes(",")) return rechazar("cabecera_con_coma");

    const resultado = await verificador.verificar(valor);
    if (!resultado.ok) return rechazar(resultado.motivo);
    const { pase } = resultado;
    if (pase.suplantacion) {
      if (!suplantacionPermitida) return rechazar("suplantacion_desactivada");
      if (pase.admin_general) return rechazar("suplantacion_de_administrador");
    }
    return aIdentidad(pase);
  };
}
