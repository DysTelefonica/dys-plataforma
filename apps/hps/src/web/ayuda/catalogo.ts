import {
  type ArticuloAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolHps = Me["rol"];

export const FUENTE_RUTAS = {
  tipo: "react-router",
  archivo: "src/web/App.tsx",
  sinPermiso: [],
} as const;

const captura = (archivo: string, alt: string, pie: string): CapturaAyuda => ({
  src: `${import.meta.env.BASE_URL}ayuda-capturas/${archivo}`,
  alt,
  pie,
});

export const ARTICULOS_HPS: readonly ArticuloAyuda<RolHps>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en HPS",
    resumen:
      "Cómo alternar entre HPS y Solicitudes en el menú lateral, usar el inicio y cambiar el tema.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["inicio", "menu lateral", "solicitudes", "conmutador", "lanzadera", "tema"],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de HPS con el conmutador de módulos, buscador unificado y paneles de acceso",
        "La pantalla «Inicio», con el conmutador «HPS» y «Solicitudes» en el menú lateral y el buscador unificado.",
      ),
    ],
    pasos: [
      "Use el conmutador «HPS» y «Solicitudes» en la parte superior del menú lateral para alternar entre las secciones de personal habilitado y las de solicitudes.",
      "Seleccione el ámbito en el bloque de búsqueda de «Inicio» para preparar consultas sobre personal activo, histórico, SICA, subcontratas o solicitudes.",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
    ],
    contenido: [
      "En «Inicio» dispone de una vista unificada de «Personal y habilitaciones» y «Solicitudes HPS», organizada en dos paneles de acceso rápido.",
      "Las secciones marcadas como «Próximamente» enseñan cómo será su pantalla y las acciones que tendrán, y se activarán de forma progresiva.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "454dbec2919c",
      "src/web/Menu.tsx": "e49f6a0b822d",
      "src/web/Cabecera.tsx": "9d668541eb23",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en HPS",
    resumen: "Qué perfiles acceden a la aplicación: Administrador y Calidad en solo lectura.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: ["perfiles", "roles", "permisos", "administrador", "calidad", "solo lectura"],
    contenido: [
      "El acceso a HPS se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación admite dos perfiles: «Administrador», con acceso completo, y «Calidad (solo lectura)», orientado a la consulta y exportación sin permisos de modificación. El resto de perfiles no dispone de acceso a esta aplicación.",
      "Cuando se entra desde la Lanzadera en modo «Ver como» otra persona, la aplicación muestra una franja superior de aviso, funciona en solo lectura y registra cada consulta en la auditoría.",
    ],
    revisado: {
      "src/web/App.tsx": "785787cd3618",
    },
  },
  {
    id: "consultas-especializadas",
    titulo: "Consultas especializadas",
    resumen:
      "Ejecute las consultas de HPS por estado, grado, caducidad, persona, expediente, empresa, curso, observaciones o búsqueda global.",
    categoria: "como-hacer",
    rutas: ["/consultas"],
    palabrasClave: [
      "consultas",
      "estado",
      "irregular",
      "no posee",
      "grado",
      "ambito",
      "caducidades",
      "dni",
      "expediente",
      "empresa",
      "cursos",
      "observaciones",
      "busqueda global",
      "indicadores",
      "excel",
    ],
    capturas: [
      captura(
        "consultas.webp",
        "Pantalla de consultas con el selector lateral de consultas y la tabla de resultados",
        "La pantalla «Consultas», con el selector de consulta en el lateral, los parámetros debajo y la tabla de resultados a la derecha.",
      ),
    ],
    pasos: [
      "Seleccione en el lateral la consulta que necesita; las «Indicadores agregados» se ejecutan de inmediato y las demás piden parámetros.",
      "Complete los parámetros debajo del selector (población, grados, meses, texto o número) y pulse «Ejecutar consulta».",
      "Lea los resultados en la tabla de la derecha: el título recuerda los filtros aplicados y el contador indica los registros hallados.",
      "Use «Copiar filtros (URL)» para compartir la consulta exacta por correo o mensajería.",
    ],
    contenido: [
      "Las consultas son de solo lectura y están disponibles para los perfiles Administrador y Calidad por igual.",
      "La consulta «Por grado y ámbito» filtra las habilitaciones por cada tipo (Nacional, OTAN, UE y ESA) según el catálogo certificado de grados, y admite además un filtro por ámbito del expediente.",
      "La consulta «Caducidades próximas» muestra las habilitaciones que caducan desde hoy hasta los meses elegidos (9 si no los cambia). Elija «Caducadas» en «Situación» para ver las que ya vencieron. No incluye a las personas de baja: tampoco a quien tiene alguna HPS dada de baja o caducada sin renovación.",
      "La lista de «Caducadas» y el indicador «Personas con HPS caducada» pueden dar números distintos, porque la lista deja fuera a las personas de baja y el indicador las cuenta.",
      "La consulta «Personal activo por estado» muestra el estado de cada HPS (Nacional, OTAN, UE y ESA), si la persona requiere curso y su semáforo. Puede combinar el estado con el nombre, el DNI exacto, el número de expediente o de empresa del usuario, los grados y la especialidad; si no rellena nada, lista a todo el personal activo.",
      "En esa consulta, «Grados y especialidad» decide si basta con cumplir uno de los grados o la especialidad («O») o si se exigen todos («Y»); los demás filtros se exigen siempre.",
      "El grado «No Posee» devuelve a las personas que no tienen HPS en ese ámbito; es distinto del estado «No Posee».",
      "El estado «No Posee» significa que a la persona le falta la HPS Nacional, la de OTAN o la de UE; la de ESA no cuenta.",
      "El estado «Sin Orden de Renovación» devuelve a las personas que tienen alguna HPS con la renovación en «Sí», aunque el nombre parezca decir lo contrario.",
      "El estado «Irregular» incluye las HPS con una solicitud anterior a la concesión, porque es una solicitud ya resuelta que no se limpió.",
      "El estado del curso de seguridad se toma del propio registro de la persona: «Vigente» si el curso está en vigor, «Caducado» si tiene fecha de curso sin vigor y «Pendiente» si lo requiere sin haberlo realizado.",
      "Las búsquedas de texto no distinguen mayúsculas de minúsculas ni acentos iniciales; puede buscar por fragmentos de nombre, apellidos o DNI.",
      "Pulse «Exportar resultado a Excel» para descargar un libro .xlsx con el título de los filtros aplicados, las mismas columnas y hasta 10 000 registros.",
    ],
    revisado: {
      "src/web/PaginaConsultas.tsx": "866b155a888a",
      "src/web/consultas.ts": "c741b1caf32e",
      "src/web/api.ts": "d0bce334a53c",
    },
  },
  {
    id: "lo-que-llegara",
    titulo: "Lo que todavía no está disponible",
    resumen: "Cómo reconocer las acciones de HPS y Solicitudes que llegarán próximamente.",
    categoria: "explicacion",
    rutas: [
      "/",
      "/consultas",
      "/personal",
      "/historico",
      "/sica",
      "/subcontratas",
      "/indicadores",
      "/solicitudes",
      "/tareas",
      "/responsables",
      "/justificaciones",
      "/informe-control",
      "/motivos-plantillas",
      "/correos",
      "/configuracion",
      "/pantallas/:clave",
    ],
    palabrasClave: [
      "proximamente",
      "pendiente",
      "alertas",
      "historico",
      "sica",
      "subcontratas",
      "solicitudes",
      "correos",
      "configuracion",
    ],
    contenido: [
      "Las acciones marcadas como «Próximamente» todavía no están disponibles. Aparecen donde las buscaría, para que vea todo lo que tendrá la aplicación.",
      "Las que dicen «Ver la pantalla» llevan a la pantalla en la que estarán, con la acción señalada. Las demás no hacen nada al pulsarlas: completan una pantalla que ya funciona o, bajo «Sin pulsar nada», ocurrirán solas.",
      "Una pantalla con el aviso «Próximamente» enseña cómo será: sus pestañas, campos, listas y botones. No se puede escribir en ella ni enseña datos. Solo funcionan las pestañas y los botones que abren otra pantalla; si se abre como ventana, se cierra con «Cerrar» o con la tecla Esc.",
      "En el menú lateral, bajo «HPS», están las «Alertas de personal». En «Consultas» están, junto a la lista, las consultas que faltan; bajo los parámetros, lo que falta de la consulta elegida; y sobre el resultado, las acciones sobre las personas.",
      "Las entradas del menú marcadas como «Próximamente» abren su pantalla y, debajo, las acciones que tendrá, agrupadas por apartados.",
      "Con el perfil «Calidad (solo lectura)» solo se anuncian las acciones de consulta: no las altas, los cambios ni las eliminaciones.",
    ],
    revisado: {
      "src/web/PaginaPendiente.tsx": "31d496f27a06",
      "src/web/PaginaSeccion.tsx": "dd4b74c880de",
      "src/web/pendientes/Pendientes.tsx": "51b0f9feff22",
      "src/web/pendientes/lista.ts": "588eef5b0712",
      "src/web/secciones.ts": "de29134d4bab",
    },
  },
  {
    id: "referencia-centro-ayuda",
    titulo: "Uso del Centro de Ayuda y atajos",
    resumen: "Cómo buscar artículos, filtrar por categoría y usar el panel lateral de ayuda.",
    categoria: "referencia",
    rutas: ["/ayuda"],
    palabrasClave: ["ayuda", "buscador", "atajo", "soporte", "mejoras", "propuestas"],
    pasos: [
      "Escriba una palabra clave en el buscador de «Centro de Ayuda» para localizar guías relacionadas.",
      "Filtre por categoría («Primeros pasos», «Explicación» o «Referencia») para acotar los resultados.",
      "Pulse «?» en cualquier pantalla para abrir o cerrar el panel de ayuda contextual; si lo prefiere, puede desactivar ese atajo desde el propio panel.",
    ],
    contenido: [
      "En la parte inferior de «Centro de Ayuda» tiene acceso directo al canal de «Mejoras y propuestas» para comunicar incidencias o sugerir mejoras.",
    ],
    revisado: {
      "src/web/PaginaAyuda.tsx": "ddc97e206565",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Banner.tsx":
    "Franja común de aviso cuando otra persona consulta o actúa en nombre de un usuario.",
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_HPS: readonly NovedadAyuda[] = [
  {
    fecha: "2027-01",
    titulo: "Todo lo que tendrá HPS, a la vista",
    resumen:
      "Las acciones y las pantallas de HPS y Solicitudes que faltan se ven ya en su sitio, marcadas como «Próximamente».",
  },
  {
    fecha: "2026-12",
    titulo: "Armazón inicial unificado de HPS con ayuda integrada",
    resumen:
      "Ya dispone del acceso desde la Lanzadera para Administrador y Calidad (solo lectura), el conmutador lateral HPS y Solicitudes, el modo oscuro compartido y el Centro de Ayuda.",
  },
];

export function soporteHps(tablero: boolean): SoporteAyuda {
  return {
    canal: "Mejoras y propuestas",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, regístrela en el tablero de mejoras y propuestas indicando en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, comuníquelo a quien administra HPS indicando en qué pantalla estaba y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/hps",
            texto: "Abrir el tablero de mejoras y propuestas",
          },
        }
      : {}),
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/", "Inicio"],
  ["/ayuda", "Centro de Ayuda"],
  ["/consultas", "Consultas"],
  ["/personal", "Personal activo"],
  ["/historico", "Histórico"],
  ["/sica", "Personal SICA"],
  ["/subcontratas", "Subcontratas"],
  ["/indicadores", "Indicadores"],
  ["/solicitudes", "Bandeja general"],
  ["/tareas", "Tareas pendientes"],
  ["/responsables", "Responsables"],
  ["/justificaciones", "Justificaciones"],
  ["/informe-control", "Informe de control"],
  ["/motivos-plantillas", "Motivos y plantillas"],
  ["/correos", "Correos"],
  ["/configuracion", "Configuración"],
  ["/pantallas/:clave", "Próximamente"],
];

export function etiquetaPantallaHps(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "HPS";
}
