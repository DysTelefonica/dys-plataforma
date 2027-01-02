import {
  type ArticuloAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";
import { SECCIONES } from "../pendientes/lista";

export type RolApgedys = Me["rol"];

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

export const ARTICULOS_APGEDYS: readonly ArticuloAyuda<RolApgedys>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en AGEDYS",
    resumen:
      "Cómo moverse por el menú lateral, el inicio y la cabecera, y qué significa «Próximamente».",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: [
      "inicio",
      "menu lateral",
      "dpd",
      "ofertas",
      "pedidos",
      "facturas",
      "suministradores",
      "proximamente",
      "lanzadera",
      "navegacion",
      "tema",
    ],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de AGEDYS con el menú lateral y una tarjeta para cada apartado",
        "La pantalla «Inicio», con el menú lateral y los apartados.",
      ),
    ],
    pasos: [
      "Abra un apartado desde el menú lateral o desde las tarjetas de «Inicio». Puede plegar el menú a una barra de iconos con el botón situado junto al título «Menú».",
      "En cada apartado verá cómo será su pantalla y, debajo, lo que se podrá hacer en él. Lo marcado como «Próximamente» todavía no está disponible.",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "AGEDYS reúne en una sola aplicación la parte técnica y la económica, ordenada por lo que se hace: tareas pendientes, DPD, ofertas, pedidos y cestas, compras generales, facturas de proveedor y a clientes, provisiones, suministradores, consultas, datos para cartas e histórico.",
      "Algunos apartados y acciones solo aparecen para los perfiles que pueden usarlos; por ejemplo, «Visado de Calidad» solo lo ven «Administrador» y «Calidad», e «Histórico», solo «Administrador». Bajo algunas acciones se indica la condición en la que estarán disponibles.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "9e899dddbc63",
      "src/web/Menu.tsx": "daa2b9809cde",
      "src/web/Cabecera.tsx": "2318960fe3e5",
    },
  },
  {
    id: "apartados-y-proximamente",
    titulo: "Qué hay en cada apartado",
    resumen: "Cómo leer las acciones y las pantallas marcadas como «Próximamente».",
    categoria: "explicacion",
    rutas: [
      "/tareas",
      "/dpd",
      "/ofertas",
      "/visado",
      "/pedidos",
      "/compras-generales",
      "/facturas",
      "/facturas-cliente",
      "/provisiones",
      "/suministradores",
      "/consultas",
      "/datos-cartas",
      "/historico",
      "/pantallas/:clave",
    ],
    palabrasClave: ["proximamente", "apartado", "pendiente", "condicion"],
    contenido: [
      "Cada apartado enseña cómo será su pantalla y, debajo, agrupadas, las acciones que tendrá. Lo marcado como «Próximamente» todavía no está disponible.",
      "Las acciones que dicen «Ver la pantalla» llevan a la pantalla en la que estarán, con la acción señalada. Las demás no hacen nada al pulsarlas: completan «Inicio», que ya funciona.",
      "Una pantalla con el aviso «Próximamente» enseña sus pestañas, campos, listas y botones. No se puede escribir en ella ni enseña datos. Solo funcionan las pestañas y los botones que abren otra pantalla; si se abre como ventana, se cierra con «Cerrar» o con la tecla Esc.",
      "Cuando una acción depende de algo, como el estado de un DPD o de una factura, la condición aparece debajo de su nombre.",
    ],
    revisado: {
      "src/web/PaginaSeccion.tsx": "1506b138817c",
      "src/web/pendientes/Pendientes.tsx": "6a40917c11af",
      "src/web/PaginaPendiente.tsx": "6d214baaf2ec",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en AGEDYS",
    resumen:
      "Qué perfiles acceden a la aplicación unificada: Administrador, Calidad, Economía, Secretaría y Técnico.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "administrador",
      "calidad",
      "economia",
      "secretaria",
      "tecnico",
      "lanzadera",
    ],
    contenido: [
      "El acceso a AGEDYS se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación reconoce cinco perfiles: «Administrador», «Calidad», «Economía», «Secretaría» y «Técnico». Todos consultan la aplicación unificada; las futuras operaciones de edición y visado quedarán acotadas a la capacidad de cada perfil.",
      "Todos los perfiles autorizados acceden a la ayuda integrada y a los módulos comunes de «Catálogo de funciones» y «Mejoras y propuestas» en el bloque «Plataforma».",
      "En esta primera fase, el acceso viendo o actuando como otra persona no está disponible: salga antes de ese modo en la Lanzadera para entrar en AGEDYS.",
    ],
    revisado: {
      "src/web/App.tsx": "ab522a600f3c",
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
      "src/web/PaginaAyuda.tsx": "d057d88cbbc1",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_APGEDYS: readonly NovedadAyuda[] = [
  {
    fecha: "2027-01",
    titulo: "Todo lo que tendrá AGEDYS, a la vista",
    resumen:
      "El menú se ordena por lo que se hace y cada apartado enseña cómo serán sus pantallas y sus acciones, marcadas como «Próximamente».",
  },
  {
    fecha: "2026-12",
    titulo: "Armazón inicial de AGEDYS con ayuda integrada",
    resumen:
      "Ya dispone del acceso desde la Lanzadera, la cabecera corporativa con modo oscuro compartido, el menú lateral unificado de los ámbitos técnico y económico y el Centro de Ayuda.",
  },
];

export function soporteApgedys(tablero: boolean): SoporteAyuda {
  return {
    canal: "Mejoras y propuestas",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, regístrela en el tablero de mejoras y propuestas indicando en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, comuníquelo a quien administra AGEDYS indicando en qué pantalla estaba y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/apgedys",
            texto: "Abrir el tablero de mejoras y propuestas",
          },
        }
      : {}),
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/", "Inicio"],
  ["/ayuda", "Centro de Ayuda"],
  ["/pantallas/:clave", "Próximamente"],
  ...SECCIONES.map(({ ruta, titulo }): [string, string] => [ruta, titulo]),
];

export function etiquetaPantallaApgedys(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "AGEDYS";
}
