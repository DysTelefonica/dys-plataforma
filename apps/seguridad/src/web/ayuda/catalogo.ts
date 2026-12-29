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
        "La pantalla «Inicio», con el menú lateral y las tarjetas de consulta de Seguridad.",
      ),
    ],
    pasos: [
      "Use el menú lateral para abrir «Inicio», «Buscador unificado», «Búsqueda avanzada por tipo» o «Ayuda».",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "En «Inicio» encontrará acceso directo a «Buscador unificado» y «Búsqueda avanzada por tipo», así como una vista de las próximas secciones: «Registros con relaciones» y «Anexos inalcanzables».",
      "Las secciones marcadas como «Próximamente» muestran la estructura prevista de trabajo y se activarán de forma progresiva.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "e698696744de",
      "src/web/Menu.tsx": "2c4f28960ea1",
      "src/web/Cabecera.tsx": "8f1d76b205cb",
    },
  },
  {
    id: "buscador-unificado-y-avanzado",
    titulo: "Buscador unificado, búsqueda avanzada por tipo y exportación a Excel",
    resumen:
      "Cómo buscar en los 21 tipos de Seguridad, desplegar filtros específicos, usar la vista rápida lateral y exportar listados a Excel.",
    categoria: "primeros-pasos",
    rutas: ["/buscador"],
    palabrasClave: [
      "buscador",
      "unificado",
      "avanzada",
      "tipos",
      "filtros",
      "juridicas",
      "vista rapida",
      "excel",
      "exportar",
      "catalogo",
    ],
    capturas: [
      captura(
        "buscador.webp",
        "Pantalla de Buscador unificado de Seguridad con barra de filtros y tabla de resultados",
        "La pantalla «Buscador unificado», con selector de los 21 tipos, filtros jurídicos y tabla con vista rápida.",
      ),
    ],
    pasos: [
      "Escriba palabras clave de asunto o notas, o un número de registro, en el cuadro principal y pulse «Buscar».",
      "Marque una o varias entidades jurídicas («TdE», «TME», «TSOL», «TIS») o despliegue «Más filtros» para acotar por asunto, notas o intervalo de fechas.",
      "Escoja uno de los 21 tipos en el selector (o desde el botón «Catálogo de tipos») para listar sus registros y desplegar automáticamente sus filtros específicos.",
      "Pulse cualquier fila de la tabla para abrir la vista rápida lateral con notas, campos específicos, adjuntos y registros relacionados.",
      "Pulse «Exportar Excel» para descargar el listado filtrado actual, o abra «Catálogo de tipos» para exportar los 21 tipos con su descripción.",
    ],
    contenido: [
      "Cuando no ha seleccionado ningún tipo ni ningún filtro, el buscador evita recorrer las 21 tablas completas y le pide indicar al menos un criterio o escoger un tipo concreto.",
      "La búsqueda de texto no distingue mayúsculas ni tildes. Los filtros de fechas incluyen el día completo indicado en «Fecha desde» y «Fecha hasta», excluyendo los registros sin fecha cuando alguno de los dos límites está activo.",
      "Desde el panel lateral de vista rápida puede descargar los archivos adjuntos, abrir directamente cualquier registro relacionado o pulsar «Abrir ficha completa» para consultar el detalle íntegro.",
    ],
    revisado: {
      "src/web/PaginaBuscador.tsx": "4938c6436965",
      "src/web/buscador/BarraFiltros.tsx": "bab94850e2ed",
      "src/web/buscador/TablaResultados.tsx": "b1d828098c0c",
      "src/web/buscador/PanelVistaRapida.tsx": "88a5b717ae06",
      "src/web/buscador/ModalCatalogoTipos.tsx": "6f3791330e86",
    },
  },
  {
    id: "ficha-registro-y-adjuntos",
    titulo: "Ficha completa de registro, adjuntos, relaciones y ayuda documental",
    resumen:
      "Cómo consultar en solo lectura los datos tipados de cualquiera de los 21 tipos, descargar documentos adjuntos, navegar entre registros relacionados y abrir guías contextuales.",
    categoria: "primeros-pasos",
    rutas: ["/registros/:idTipo/:id"],
    palabrasClave: [
      "ficha",
      "detalle",
      "adjuntos",
      "descargar",
      "cifrado",
      "relaciones",
      "documentacion",
      "ayuda documental",
      "solo lectura",
    ],
    capturas: [
      captura(
        "ficha.webp",
        "Ficha completa de un registro de Seguridad con el panel lateral izquierdo de adjuntos y relaciones y los datos del registro a la derecha",
        "La pantalla «Ficha de registro», con el panel contextual a la izquierda y los campos específicos y notas a la derecha.",
      ),
    ],
    pasos: [
      "Abra cualquier registro desde «Abrir ficha completa» en la vista rápida del buscador o desde un registro relacionado.",
      "Revise en la cabecera el tipo, el número de registro, el asunto, las fechas, la persona que registró el apunte y el estado de las cuatro entidades jurídicas («TdE», «TME», «TSOL», «TIS»).",
      "Consulte en la columna izquierda los documentos adjuntos (con su nombre original, código interno, fecha y distintivo «Cifrado» cuando corresponda) y pulse «Descargar» para bajar cada archivo.",
      "Navegue desde la misma columna izquierda a cualquier registro relacionado en ambos sentidos o descargue la documentación de ayuda asociada al tipo.",
      "Revise en la columna derecha todos los campos específicos del tipo de registro y el bloque completo de notas.",
    ],
    contenido: [
      "La ficha muestra la información íntegra de los 21 tipos de Seguridad en modo de solo lectura. Si un campo no tiene valor registrado, se muestra un guion («—»).",
      "Cuando un documento adjunto figura marcado como «Cifrado», la etiqueta ámbar le advierte de esa condición antes de iniciar la descarga.",
      "Si el almacén de documentos no está disponible temporalmente en el entorno, la ficha mantiene accesibles todos los metadatos y relaciones e indica que las descargas no están disponibles en ese momento.",
    ],
    revisado: {
      "src/web/PaginaFicha.tsx": "08628121b0d3",
      "src/web/ficha/PanelContextoFicha.tsx": "1e91d2a22928",
      "src/web/ficha/DatosFicha.tsx": "7bf18fdab631",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en Seguridad",
    resumen: "Qué perfiles acceden a la aplicación: Administrador y Miembro de Seguridad.",
    categoria: "explicacion",
    rutas: ["/", "/buscador", "/registros/:idTipo/:id", "/ayuda"],
    palabrasClave: ["perfiles", "roles", "permisos", "administrador", "miembro", "lanzadera"],
    contenido: [
      "El acceso a Seguridad se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación distingue dos perfiles: «Administrador» y «Miembro de Seguridad». Ambos perfiles acceden al buscador unificado, a las búsquedas avanzadas por tipo, a la ficha completa de registros con descarga de adjuntos, a la ayuda integrada y a los módulos comunes de «Catálogo de funciones» y «Mejoras y propuestas».",
      "Cuando se entra desde la Lanzadera en modo «Ver como» otra persona, la aplicación muestra una franja superior de aviso, funciona en solo lectura y registra cada consulta en la auditoría.",
    ],
    revisado: {
      "src/web/App.tsx": "a277137d9187",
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
  "src/web/LimiteError.tsx":
    "Límite de error transversal de React que protege las pantallas con opción de reintento.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_SEGURIDAD: readonly NovedadAyuda[] = [
  {
    fecha: "2026-12",
    titulo: "Ficha completa de registro, descarga de adjuntos y ayuda documental",
    resumen:
      "Ya puede abrir la ficha en solo lectura de cualquiera de los 21 tipos, descargar documentos adjuntos y documentación contextual de ayuda, y navegar entre registros relacionados.",
  },
  {
    fecha: "2026-12",
    titulo: "Buscador unificado, búsquedas avanzadas por tipo y exportación a Excel",
    resumen:
      "Ya puede consultar los 21 tipos de Seguridad desde un único buscador, desplegar filtros específicos por categoría, abrir la vista rápida lateral y exportar listados a Excel.",
  },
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
  ["/buscador", "Buscador unificado"],
  ["/registros/:idTipo/:id", "Ficha de registro"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaSeguridad(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Seguridad";
}
