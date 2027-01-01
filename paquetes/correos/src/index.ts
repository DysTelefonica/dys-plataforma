import type { Kysely } from "kysely";

/*
 * Los correos, como en el Access: la web añade una fila a la cola común (`correos_legacy.tbcorreosenviados`) y nada más;
 * la envía el programa de siempre. A quién se avisa, el asunto y el cuerpo son de cada aplicación.
 */

export type AjustesCorreo = {
  /** Las direcciones que el Access lleva en el código: la copia oculta de cada correo y a quién van los errores. */
  copiaOculta: string;
  errores: string;
  enPruebas: boolean;
};

/**
 * `CORREO_COPIA_OCULTA`, `CORREO_ERRORES` y `CORREO_DESTINATARIOS`. Solo con «reales» los correos van a sus
 * destinatarios: si falta o dice otra cosa, vale lo seguro.
 */
export function leerAjustesCorreo(env: Record<string, string | undefined>): AjustesCorreo {
  const valor = (clave: string) => env[clave]?.trim() ?? "";
  return {
    copiaOculta: valor("CORREO_COPIA_OCULTA"),
    errores: valor("CORREO_ERRORES"),
    enPruebas: valor("CORREO_DESTINATARIOS") !== "reales",
  };
}

/** En pruebas, solo a quien lo provoca (`propio`) y sin copia (modCorreoPruebas.bas:37-79). */
export const destinatarios = (
  { enPruebas }: Pick<AjustesCorreo, "enPruebas">,
  para: string,
  copia: string,
  propio: string,
) => (enPruebas ? { para: propio, copia: "" } : { para, copia });

const HORA_EN_MADRID = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Madrid",
  dateStyle: "short",
  timeStyle: "medium",
});

/** El día y la hora en Madrid, `AAAA-MM-DD HH:MM:SS`. */
export const ahoraEnMadrid = (): string => HORA_EN_MADRID.format(new Date());

/** Varias direcciones van separadas por punto y coma. */
export type Correo = {
  aplicacion: string;
  /** El usuario de red de quien lo provoca; `null` si no lo hay. */
  originador: string | null;
  para: string;
  copia: string;
  oculta: string;
  asunto: string;
  cuerpo: string;
  /** El día y la hora en Madrid, `AAAA-MM-DD HH:MM:SS`, como los guarda el Access. */
  momento: string;
  /** Enlace al fichero que se adjunta (`correos_legacy.tbcorreosenviados.urladjunto`). Sin el campo, la fila es la de siempre. */
  urlAdjunto?: string | null;
  /** La edición a la que se refiere (`correos_legacy.tbcorreosenviados.idedicion`). Sin el campo, la fila es la de siempre. */
  idEdicion?: number | null;
};

type Cola = {
  "correos_legacy.tbcorreosenviados": {
    aplicacion: string;
    originador: string | null;
    destinatarios: string | null;
    destinatariosconcopia: string | null;
    destinatariosconcopiaoculta: string | null;
    asunto: string;
    cuerpo: string;
    cuerpohtml: number;
    fechagrabacion: string;
    urladjunto: string | null;
    idedicion: number | null;
  };
};

/**
 * Correo.cls:95-113. `cuerpohtml` va a 0 aunque el cuerpo sea HTML, como lo deja el Access. Sin `RETURNING`: el rol solo
 * puede añadir, no leer. No comprueba que haya destinatario ni asunto: eso es de quien llama.
 *
 * `urlAdjunto` e `idEdicion` solo se nombran si quien llama los da (aunque sea en `null`): quien no los usa, como No
 * Conformidades, sigue dejando la misma fila que antes.
 */
export async function encolar<DB>(db: Kysely<DB>, correo: Correo): Promise<void> {
  const opcionales: { urladjunto?: string | null; idedicion?: number | null } = {};
  if (correo.urlAdjunto !== undefined) opcionales.urladjunto = correo.urlAdjunto;
  if (correo.idEdicion !== undefined) opcionales.idedicion = correo.idEdicion;
  await (db as unknown as Kysely<Cola>)
    .insertInto("correos_legacy.tbcorreosenviados")
    .values({
      aplicacion: correo.aplicacion,
      originador: correo.originador,
      destinatarios: correo.para || null,
      destinatariosconcopia: correo.copia || null,
      destinatariosconcopiaoculta: correo.oculta || null,
      asunto: correo.asunto.slice(0, 255),
      cuerpo: correo.cuerpo,
      cuerpohtml: 0,
      fechagrabacion: correo.momento,
      ...opcionales,
    })
    .execute();
}

/**
 * Lo que ya se ha puesto en la cola, por su clave: repetir una petición, por un doble clic o porque no llegó la respuesta,
 * no añade otra fila. En memoria, porque la cola no se puede leer: se olvida al reiniciar y solo vale con un servidor. Si
 * falla, se puede repetir.
 */
export function unaVez(maximo = 1_000) {
  const hechas = new Map<string, Promise<unknown>>();
  return async (clave: string, encolarla: () => Promise<unknown>): Promise<void> => {
    const antes = hechas.get(clave);
    const esta = antes ?? encolarla();
    if (!antes) {
      hechas.set(clave, esta);
      const [primera] = hechas.keys();
      if (hechas.size > maximo && primera) hechas.delete(primera);
    }
    try {
      await esta;
    } catch (error) {
      hechas.delete(clave);
      throw error;
    }
  };
}
