import type { IdentidadBase, Suplantacion } from "@dys/identidad";
import type { Perfil } from "../../shared/perfil.js";

/** Lo que Expedientes añade a la identidad común de `@dys/identidad`. */
export type Identidad = IdentidadBase & {
  perfil: Perfil;
  esAdmin: boolean;
  /** `TbUsuariosAplicaciones.ID` del sujeto en el legacy; `null` si no consta. */
  idLanzadera: number | null;
  /** `TbUsuariosAplicaciones.UsuarioRed` del sujeto: la clave del legacy en sus tablas de configuración; `null` si no consta. */
  usuarioRed: string | null;
  /** El adaptador provisional siempre da el motivo y el fin previsto. */
  suplantacion?: Suplantacion & Required<Pick<Suplantacion, "motivo" | "finPrevisto">>;
};

declare module "@dys/identidad" {
  interface Registro {
    identidad: Identidad;
  }
}
