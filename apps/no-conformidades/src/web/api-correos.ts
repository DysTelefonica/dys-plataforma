import {
  type AvisoAlta,
  avisoAltaSchema,
  type PropuestaCorreo,
  propuestaCorreoSchema,
} from "../shared/correos";
import type { Me } from "../shared/me";
import { escribir, pedir, urlApi } from "./api";
import type { Base } from "./Detalle";

/* Los correos de una no conformidad. El servidor solo los pone en la cola: los envía el programa de siempre. */

type Cual = { base: Base; id: number };
const de = ({ base, id }: Cual) => `/api/${base}/${id}`;

export const fetchPropuesta = (nc: Cual, signal?: AbortSignal) =>
  pedir<PropuestaCorreo>(`${de(nc)}/correo`, propuestaCorreoSchema, signal);
export const enviarCorreo = (
  me: Me,
  nc: Cual,
  correo: { para: string; copia: string; asunto: string; intento: string },
) => escribir<AvisoAlta>(me, "POST", `${de(nc)}/correo`, correo, avisoAltaSchema);

const rutaAviso = (nc: Cual) => `${de(nc)}/aviso-alta`;
export const avisarDelAlta = (me: Me, nc: Cual) =>
  escribir<AvisoAlta>(me, "POST", rutaAviso(nc), undefined, avisoAltaSchema);
/** Al cerrar la página: sale aunque ya no quede nadie para ver la respuesta. */
export const avisarAlCerrar = (me: Me, nc: Cual) =>
  void fetch(urlApi(rutaAviso(nc)), {
    method: "POST",
    keepalive: true,
    headers: me.suplantacion?.modo === "actuar" ? { "X-Confirmar-Actuar": "1" } : {},
  });
