import { coincideRutaAyuda } from "@dys/ui/ayuda";
import { CentroAyuda } from "@dys/ui/CentroAyuda";
import type { Me } from "../shared/me";
import { ARTICULOS_DESARROLLO, NOVEDADES_DESARROLLO, soporteDesarrollo } from "./ayuda/catalogo";
import { CLAVE, NOMBRE, papel } from "./marco";
import { capacidades } from "./permisos";
import { RUTAS } from "./rutas";

/** La pantalla desde la que se llegó (`?desde=`): solo si es una de las de la aplicación, no un texto cualquiera. */
function rutaDeOrigen(busqueda: string): string | undefined {
  const desde = new URLSearchParams(busqueda).get("desde");
  return desde && RUTAS.some((patron) => coincideRutaAyuda(patron, desde)) ? desde : undefined;
}

export function PaginaAyuda({ me }: { me: Me }) {
  return (
    <CentroAyuda
      aplicacion={NOMBRE}
      articulos={ARTICULOS_DESARROLLO}
      novedades={NOVEDADES_DESARROLLO}
      soporte={soporteDesarrollo(me, CLAVE)}
      rol={capacidades(me).papel}
      etiquetaRol={papel(me)}
      rutaOrigen={rutaDeOrigen(window.location.search)}
    />
  );
}
