import { type AjustesCorreo, ahoraEnMadrid, destinatarios, encolar } from "@dys/correos";
import type { StructuredLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import type { Database } from "./db.js";

/*
 * Los correos de la Lanzadera, por la cola común (`@dys/correos`): la web añade una fila y nada más; la envía el programa
 * de siempre. Aquí solo está lo que es de la Lanzadera: su nombre, la copia oculta de la instalación y las negativas.
 */

export const APLICACION_CORREO = "Lanzadera";

/** Lo que el registro necesita: el suceso se dice por su nombre y nunca con la dirección, el asunto ni el cuerpo. */
export type RegistroCorreo = Pick<StructuredLogger, "warn" | "error">;

export type MensajeLanzadera = {
  /** A quién iría en una instalación real; varias direcciones, separadas por punto y coma. */
  para: string;
  /** La dirección de quien lo provoca: en pruebas, el único destino. Sin ella, en pruebas no hay a quién enviarlo. */
  propio?: string;
  /** El usuario de red de la persona conectada que lo provoca, como en el Access; sin él, la fila no lleva originador. */
  originador?: string | null;
  asunto: string;
  cuerpo: string;
  /** Sin la copia oculta de la instalación: para lo que solo debe leer su destinatario, como un enlace de acceso. */
  sinCopiaOculta?: boolean;
};

export type ResultadoCorreo = "encolado" | "sin_destinatario" | "sin_asunto" | "pruebas";

/** Solo las que llevan «@»; el resto no es una dirección. */
const direcciones = (lista: string): string =>
  lista
    .split(";")
    .map((d) => d.trim())
    .filter((d) => d.includes("@"))
    .join(";");

/**
 * Pone un mensaje en la cola. No lo hace sin destinatario con «@» ni sin asunto: lo dice en el registro por el nombre del
 * suceso y devuelve por qué, sin lanzar. Si la base falla, lanza. Con la transacción de quien llama, se confirma o se
 * deshace con ella; ojo: un fallo de la base la deja abortada, y quien no quiera perderla la protege con un punto de guardado.
 */
export async function encolarCorreo(
  db: Kysely<Database>,
  ajustes: AjustesCorreo,
  log: RegistroCorreo,
  { para, propio = "", originador, asunto, cuerpo, sinCopiaOculta = false }: MensajeLanzadera,
): Promise<ResultadoCorreo> {
  const destino = direcciones(destinatarios(ajustes, para, "", propio).para);
  if (destino === "") {
    // En pruebas el destino es quien lo provoca: sin él, no hay nadie a quien enviárselo con seguridad.
    if (ajustes.enPruebas) {
      log.warn("correo.no_encolado_pruebas", "Mail not queued: test mode and nobody to send it to");
      return "pruebas";
    }
    log.warn("correo.sin_destinatario", "Mail not queued: no recipient with an address");
    return "sin_destinatario";
  }
  if (asunto.trim() === "") {
    log.warn("correo.sin_asunto", "Mail not queued: no subject");
    return "sin_asunto";
  }
  await encolar(db, {
    aplicacion: APLICACION_CORREO,
    // La columna admite 50 caracteres.
    originador: originador?.trim().slice(0, 50) || null,
    para: destino,
    copia: "",
    oculta: ajustes.enPruebas || sinCopiaOculta ? "" : ajustes.copiaOculta,
    asunto,
    cuerpo,
    momento: ahoraEnMadrid(),
  });
  return "encolado";
}
