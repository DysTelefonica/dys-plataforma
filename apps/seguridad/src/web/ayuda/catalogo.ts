import {
  type ArticuloAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolSeguridad = Me["rol"];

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

export const ARTICULOS_SEGURIDAD: readonly ArticuloAyuda<RolSeguridad>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en Seguridad",
    resumen: "Cómo moverse por el menú lateral, el inicio y las opciones comunes de la cabecera.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["inicio", "menu lateral", "lanzadera", "navegacion", "atajos", "tema"],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de Seguridad con el menú lateral y las tarjetas de consulta",
        "La pantalla «Inicio», con el menú lateral y el acceso a las próximas secciones de consulta.",
      ),
    ],
    pasos: [
      "Use el menú lateral para abrir «Inicio», consultar el estado de las próximas secciones o entrar en «Ayuda».",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "En «Inicio» encontrará una vista general de las próximas pantallas de consulta de Seguridad: «Buscador unificado», «Búsqueda avanzada por tipo», «Registros con relaciones» y «Anexos inalcanzables».",
      "Las secciones marcadas como «Próximamente» muestran la estructura prevista de trabajo y se activarán de forma progresiva.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "a28b32ffd547",
      "src/web/Menu.tsx": "303866a201d3",
      "src/web/Cabecera.tsx": "8f1d76b205cb",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en Seguridad",
    resumen: "Qué perfiles acceden a la aplicación: Administrador y Miembro de Seguridad.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: ["perfiles", "roles", "permisos", "administrador", "miembro", "lanzadera"],
    contenido: [
      "El acceso a Seguridad se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación distingue dos perfiles: «Administrador» y «Miembro de Seguridad». Ambos perfiles acceden al marco de consulta, a la ayuda integrada y a los módulos comunes de «Catálogo de funciones» y «Mejoras y propuestas».",
      "Cuando se entra desde la Lanzadera en modo «Ver como» otra persona, la aplicación muestra una franja superior de aviso, funciona en solo lectura y registra cada consulta en la auditoría.",
    ],
    revisado: {
      "src/web/App.tsx": "354d9af399f6",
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
      "En la parte inferior de «Centro de Ayuda» tiene acceso directo al canal de «Mejoras y propuestas» para comunicar incidencias o sugerir nuevas consultas.",
    ],
    revisado: {
      "src/web/PaginaAyuda.tsx": "4378fec448b1",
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

export const NOVEDADES_SEGURIDAD: readonly NovedadAyuda[] = [
  {
    fecha: "2026-12",
    titulo: "Armazón inicial de Seguridad con ayuda integrada",
    resumen:
      "Ya dispone del acceso desde la Lanzadera, la cabecera corporativa con modo oscuro compartido y el Centro de Ayuda.",
  },
];

export function soporteSeguridad(tablero: boolean): SoporteAyuda {
  return {
    canal: "Mejoras y propuestas",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, regístrela en el tablero de mejoras y propuestas indicando en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, comuníquelo a quien administra Seguridad indicando en qué pantalla estaba y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/seguridad",
            texto: "Abrir el tablero de mejoras y propuestas",
          },
        }
      : {}),
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/", "Inicio"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaSeguridad(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Seguridad";
}
