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
    palabrasClave: [
      "inicio",
      "menu lateral",
      "lanzadera",
      "navegacion",
      "atajos",
      "tema",
      "proximamente",
      "lo que falta",
    ],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de Seguridad con el menú lateral y las tarjetas de consulta",
        "La pantalla «Inicio», con el menú lateral y las cuatro tarjetas de consulta de Seguridad.",
      ),
    ],
    pasos: [
      "Use el menú lateral para abrir «Inicio», «Buscador unificado», «Búsqueda avanzada por tipo», «Registros con relaciones», «Anexos inalcanzables» o «Ayuda».",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "En «Inicio» encontrará acceso directo a las cuatro secciones de Seguridad: «Buscador unificado», «Búsqueda avanzada por tipo», «Registros con relaciones» y «Anexos inalcanzables».",
      "Desde el buscador y la ficha puede consultar, dar de alta, editar, copiar y eliminar registros de los 21 tipos respetando los permisos asignados desde la Lanzadera.",
      "Lo que la aplicación todavía no hace se ve, en la pantalla en la que se usará, con la etiqueta «Próximamente»: puede leer qué será, pero pulsarlo no hace nada. En «Lo que falta», dentro de «Inicio», está lo que no tendrá pantalla propia porque se hará solo.",
    ],
    revisado: {
      "src/web/pendientes/Pendientes.tsx": "44c9baebeb30",
      "src/web/pendientes/lista.ts": "ba76b7c1e0ae",
      "src/web/Inicio.tsx": "e3d209a9dcbc",
      "src/web/Menu.tsx": "a475c5daffd6",
      "src/web/Cabecera.tsx": "8f1d76b205cb",
    },
  },
  {
    id: "buscador-unificado-y-avanzado",
    titulo: "Buscador unificado, búsqueda avanzada por tipo, alta y exportación a Excel",
    resumen:
      "Cómo buscar en los 21 tipos de Seguridad, desplegar filtros específicos, crear un nuevo registro, usar la vista rápida lateral y exportar listados a Excel.",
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
      "nuevo",
      "alta",
      "crear",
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
      "Pulse «Nuevo registro» en la cabecera para abrir el formulario de alta, escoger cualquiera de los 21 tipos, completar los campos obligatorios (asunto, fecha principal y al menos una entidad jurídica) y abrir directamente la ficha creada.",
      "Pulse cualquier fila de la tabla para abrir la vista rápida lateral con notas, campos específicos, adjuntos y registros relacionados.",
      "Pulse «Exportar Excel» para descargar el listado filtrado actual, o abra «Catálogo de tipos» para exportar los 21 tipos con su descripción.",
    ],
    contenido: [
      "Cuando no ha seleccionado ningún tipo ni ningún filtro, el buscador evita recorrer las 21 tablas completas y le pide indicar al menos un criterio o escoger un tipo concreto.",
      "La búsqueda de texto no distingue mayúsculas ni tildes. Los filtros de fechas incluyen el día completo indicado en «Fecha desde» y «Fecha hasta», excluyendo los registros sin fecha cuando alguno de los dos límites está activo.",
      "En los filtros específicos de texto que suelen repetirse, como «Remitente», «Destinatario» o «Ubicación», se le sugieren los valores ya usados en ese tipo. Puede elegir uno o escribir solo una parte: se buscan los registros que la contienen.",
      "El botón para poner la fecha de hoy en la búsqueda de «Correspondencia», «ENS Servicios de Telefónica» y «Normativas» está todavía en «Próximamente»: indique mientras tanto las fechas en «Más filtros».",
      "Al abrir «Nuevo registro» con un tipo ya filtrado, el formulario preselecciona ese tipo automáticamente. Si cambia de tipo dentro del formulario, los campos específicos se adaptan al instante. Si cierra el formulario con datos sin guardar, se le pregunta antes de perderlos.",
      "Desde el panel lateral de vista rápida puede descargar los archivos adjuntos, abrir directamente cualquier registro relacionado o pulsar «Abrir ficha completa» para consultar o editar el detalle íntegro.",
    ],
    revisado: {
      "src/web/PaginaBuscador.tsx": "33d36ba109b0",
      "src/web/buscador/BarraFiltros.tsx": "c9edfcbd6a88",
      "src/web/buscador/TablaResultados.tsx": "b1d828098c0c",
      "src/web/buscador/PanelVistaRapida.tsx": "88a5b717ae06",
      "src/web/buscador/ModalCatalogoTipos.tsx": "6f3791330e86",
    },
  },
  {
    id: "ficha-registro-y-adjuntos",
    titulo: "Ficha completa: edición en sitio, copia, baja, adjuntos y relaciones",
    resumen:
      "Cómo consultar y editar en sitio cualquiera de los 21 tipos, copiar un registro a uno nuevo, eliminarlo con sus adjuntos y relaciones, subir, descargar o quitar adjuntos y gestionar relaciones bidireccionales.",
    categoria: "primeros-pasos",
    rutas: ["/registros/:idTipo/:id"],
    palabrasClave: [
      "ficha",
      "detalle",
      "editar",
      "edicion",
      "copiar",
      "copia",
      "eliminar",
      "baja",
      "adjuntos",
      "subir",
      "descargar",
      "quitar",
      "cifrado",
      "relaciones",
      "vincular",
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
      "Pulse «Editar» para modificar el asunto, la fecha principal, las entidades jurídicas, los campos específicos y las notas directamente en la columna derecha, manteniendo visibles a la izquierda los documentos adjuntos y las relaciones. Solo se guarda lo que usted cambia; si no cambia nada, no se guarda nada.",
      "Pulse «Copiar registro» para crear un nuevo registro del mismo tipo con todos los campos de datos copiados literalmente (sin añadir prefijos al asunto ni copiar adjuntos ni relaciones).",
      "En el panel izquierdo de «Documentos adjuntos», pulse «Subir adjunto» para arrastrar o seleccionar uno o varios archivos (hasta 50 MB cada uno), «Descargar» para abrirlo o «Quitar» para eliminar definitivamente tanto sus metadatos como el archivo guardado en el almacén.",
      "En el panel izquierdo de «Registros relacionados», pulse «Añadir relación» para buscar registros en cualquiera de los 21 tipos y pulsar «Vincular», navegue a un registro relacionado pulsando su tarjeta o pulse «Quitar» para retirar el vínculo sin modificar los registros.",
      "Pulse «Eliminar» en la cabecera para borrar el registro. Antes de confirmar, la aplicación le dice cuántos documentos adjuntos y cuántas relaciones se eliminarán con él; pulse «Eliminar definitivamente» para borrarlo todo de una vez.",
    ],
    contenido: [
      "La ficha valida antes de guardar que el asunto y la fecha principal estén informados, que haya al menos una entidad jurídica marcada y que cada campo respete la longitud máxima del tipo (por ejemplo, el límite de 255 caracteres en notas cuando aplica). En un registro nuevo la fecha empieza vacía: indíquela usted.",
      "Al rellenar campos que suelen repetirse, como «Remitente», «Destinatario» o «Ubicación», se le sugieren los valores ya usados en ese tipo de registro. Puede elegir uno o escribir otro; una vez guardado, también se sugerirá.",
      "Si ha cambiado algo en una edición, una copia o un alta y va a salir sin guardar, la aplicación le pregunta «¿Desea guardar los cambios antes de salir?». Pulse «Guardar» para guardarlos (si falta algún dato, seguirá en el formulario con el aviso), «Salir sin guardar» para descartarlos o «Seguir editando» para volver a lo que estaba escribiendo. Si cierra o recarga la pestaña, es el navegador quien le avisa.",
      "En registros antiguos puede haber una entidad jurídica sin indicar. La ficha la muestra marcada; las listas y los filtros solo tienen en cuenta las que constan como «Sí», así que ahí no aparece.",
      "Cada registro guarda el usuario de red de quien lo crea o lo edita por última vez. Si su cuenta no lo tiene, la aplicación se lo dice y no guarda nada: pida a la administración de la Lanzadera que lo complete.",
      "Un registro no puede tener relacionados dos registros con el mismo número, aunque sean de distinto tipo. Si lo intenta, la aplicación le explica por qué no se añade la relación.",
      "Al subir documentos adjuntos, la aplicación valida que cada archivo no esté vacío, no supere los 50 MB y no repita el nombre de otro adjunto del mismo registro ni de otro de los elegidos. Se suben de uno en uno, y mientras tanto no se puede pasar a otra página. Si uno no se puede subir, también cuando el servidor está ocupado con otras subidas, los demás siguen: junto a él se le dice el motivo, y puede quitarlo o pulsar «Reintentar», que no repite los ya subidos. La extensión se conserva tal cual; si no se puede guardar, se lo dice y no se sube. Si el almacén de documentos no está disponible temporalmente, las acciones de subida, descarga y eliminación de adjuntos quedan deshabilitadas de forma segura mientras los metadatos y relaciones permanecen accesibles.",
      "El servidor recibe como máximo tres archivos a la vez, contando los de todas las personas: si ya hay tres, el suyo no se guarda y se le pide que espere unos segundos. Una subida que tarda más de 5 minutos se corta; la aplicación se lo dice y le explica qué hacer.",
      "La eliminación de un registro es definitiva e incluye sus documentos adjuntos y sus relaciones en ambos sentidos; los registros relacionados se conservan. Si los adjuntos o las relaciones no coinciden con los que se mostraban, no se elimina nada: la aplicación le enseña los recuentos nuevos y le pide que marque que los ha revisado. Si en ese momento se están guardando otros adjuntos o relaciones, tampoco se elimina nada y se le pide que lo intente de nuevo. Si el registro tiene adjuntos y el almacén de documentos no está disponible, tampoco se elimina nada.",
      "Cuando un documento adjunto figura marcado como «Cifrado», la etiqueta ámbar le advierte de esa condición antes de iniciar la descarga.",
      "Lleva la etiqueta «Próximamente» lo que todavía no está: poner la fecha de hoy con un botón, elegir los documentos adjuntos en un alta o una copia antes de guardarla (mientras tanto, añádalos en la ficha ya guardada), abrir un archivo elegido antes de subirlo y, en «Añadir relación», filtrar por entidad jurídica, abrir la ficha o el adjunto de un registro encontrado y exportar a Excel los encontrados.",
    ],
    revisado: {
      "src/web/PaginaFicha.tsx": "b6d4aee9b9a5",
      "src/web/ficha/PanelContextoFicha.tsx": "233901f04017",
      "src/web/ficha/DatosFicha.tsx": "7bf18fdab631",
      "src/web/ficha/FormularioRegistro.tsx": "8144e162a414",
      "src/web/ficha/PreguntaSalir.tsx": "b44a075a09a0",
      "src/web/ficha/ModalRegistro.tsx": "1b7e3395580d",
      "src/web/ficha/ModalEliminarRegistro.tsx": "3f1a90f7c46a",
      "src/web/ficha/AdjuntosElegidos.tsx": "99047c9795be",
      "src/web/ficha/ModalSubirAdjunto.tsx": "91bbb2f977e2",
      "src/web/ficha/ModalEliminarAdjunto.tsx": "72210515561e",
      "src/web/ficha/ModalAnadirRelacion.tsx": "d68f454b684d",
      "src/web/ficha/ModalEliminarRelacion.tsx": "f4bdb334977d",
    },
  },
  {
    id: "registros-con-relaciones",
    titulo: "Registros con relaciones: consulta, alta, baja y exportación de vínculos",
    resumen:
      "Cómo consultar todos los registros vinculados entre sí en los 21 tipos, añadir o quitar relaciones desde el panel derecho, revisar sus adjuntos y exportar listados a Excel.",
    categoria: "primeros-pasos",
    rutas: ["/relaciones"],
    palabrasClave: [
      "relaciones",
      "vinculos",
      "relacionados",
      "vincular",
      "quitar",
      "bidireccional",
      "adjuntos",
      "excel",
      "exportar",
      "vista dividida",
    ],
    capturas: [
      captura(
        "relaciones.webp",
        "Pantalla de Registros con relaciones en vista dividida con listado a la izquierda y detalle de vínculos y adjuntos a la derecha",
        "La pantalla «Registros con relaciones», con filtros superiores, tabla principal y panel derecho de vínculos y adjuntos.",
      ),
    ],
    pasos: [
      "Abra «Registros con relaciones» desde el menú lateral o desde la tarjeta correspondiente en «Inicio».",
      "Acote el listado mediante el cuadro de texto, el selector de los 21 tipos o los botones de entidades jurídicas («TdE», «TME», «TSOL», «TIS») y pulse «Filtrar».",
      "Pulse cualquier fila de la tabla izquierda para desplegar en el panel derecho sus registros relacionados en ambos sentidos y sus documentos adjuntos.",
      "Desde el panel derecho, pulse «Añadir relación» para buscar y vincular otro registro de cualquiera de los 21 tipos, o pulse «Quitar» junto a un vínculo existente para eliminarlo sin borrar ninguno de los dos registros.",
      "Pulse «Abrir ficha principal» o cualquiera de las tarjetas relacionadas para abrir directamente la ficha completa de ese registro.",
      "Pulse «Exportar Excel» en la barra superior para exportar el listado general filtrado, o «Exportar relacionados» dentro del panel derecho para descargar únicamente los vínculos del registro seleccionado.",
    ],
    contenido: [
      "El listado principal reúne todos los registros distintos que participan en alguna relación, tanto si actúan como origen como si actúan como destino, ordenados por tipo y número de registro.",
      "La aplicación impide relacionar un registro consigo mismo y evita duplicar un vínculo ya existente en cualquiera de los dos sentidos.",
      "Los libros Excel exportados incluyen las nueve columnas habituales: identificador de registro, identificador de tipo, nombre del tipo, asunto, fecha y las cuatro entidades jurídicas («TdE», «TME», «TSOL», «TIS»).",
      "Si el almacén de documentos no está disponible temporalmente, el panel derecho conserva la lista de adjuntos y sus fechas e indica que la descarga no está disponible en ese momento.",
      "Abrir desde el panel derecho el adjunto de un registro relacionado está todavía en «Próximamente»: mientras tanto, abra su ficha y descárguelo desde ella.",
    ],
    revisado: {
      "src/web/PaginaRelaciones.tsx": "be97fcc1cad6",
      "src/web/relaciones/BarraFiltrosRelaciones.tsx": "ebe96a28b8fb",
      "src/web/relaciones/PanelDetalleRelaciones.tsx": "2e176b6024b1",
    },
  },
  {
    id: "anexos-inalcanzables",
    titulo: "Comprobación bajo demanda de anexos inalcanzables",
    resumen:
      "Cómo comprobar cuándo usted lo solicite qué archivos adjuntos registrados no están disponibles en el almacén y cómo exportar el informe a Excel.",
    categoria: "primeros-pasos",
    rutas: ["/anexos-inalcanzables"],
    palabrasClave: [
      "anexos",
      "adjuntos",
      "inalcanzables",
      "comprobar",
      "bajo demanda",
      "almacen",
      "excel",
      "exportar",
      "huérfanos",
    ],
    capturas: [
      captura(
        "anexos-inalcanzables.webp",
        "Pantalla de Anexos inalcanzables con tarjetas de resumen KPI y tabla de documentos no localizados",
        "La pantalla «Anexos inalcanzables», con tarjetas de indicadores tras la comprobación y listado con enlace a cada ficha.",
      ),
    ],
    pasos: [
      "Abra «Anexos inalcanzables» desde el menú lateral o desde «Inicio». Al entrar no se lanza ninguna comprobación automática.",
      "Pulse «Comprobar anexos ahora» para revisar todos los adjuntos registrados frente al almacén de documentos.",
      "Consulte las tres tarjetas superiores con el total de adjuntos revisados, los accesibles en almacén y los inalcanzables, junto con la fecha y hora de la comprobación.",
      "Use el botón «Abrir ficha» en cada fila para revisar el registro asociado, o pulse «Exportar Excel» para descargar el informe completo.",
      "Si necesita repetir el análisis tras corregir archivos en el almacén, pulse «Volver a comprobar ahora».",
    ],
    contenido: [
      "La comprobación se ejecuta estrictamente bajo demanda cuando usted lo solicita, sin lanzarse al iniciar sesión ni al abrir la pantalla, y no modifica ningún registro ni archivo.",
      "Si el almacén de documentos no está montado o devuelve un error de lectura, la pantalla muestra un aviso claro y detiene la comprobación para evitar falsos avisos de archivos ausentes.",
      "Cuando un adjunto corresponde a un registro cuyo titular ya no figura en su tabla, la fila se conserva en el informe indicando «Registro no encontrado». La exportación a Excel incluye únicamente el código interno del archivo y nunca expone rutas internas del servidor.",
    ],
    revisado: {
      "src/web/PaginaInalcanzables.tsx": "e09acc0e8fb7",
      "src/web/inalcanzables/TablaInalcanzables.tsx": "d1274ce8d91a",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en Seguridad",
    resumen: "Qué perfiles acceden a la aplicación: Administrador y Miembro de Seguridad.",
    categoria: "explicacion",
    rutas: [
      "/",
      "/buscador",
      "/registros/:idTipo/:id",
      "/relaciones",
      "/anexos-inalcanzables",
      "/ayuda",
    ],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "administrador",
      "miembro",
      "lanzadera",
      "ver como",
      "actuar como",
    ],
    contenido: [
      "El acceso a Seguridad se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación distingue dos perfiles: «Administrador» y «Miembro de Seguridad». Ambos perfiles acceden al buscador unificado, a las búsquedas avanzadas por tipo, a la ficha completa con alta, edición en sitio, copia, baja y gestión de documentos adjuntos y relaciones, a «Registros con relaciones», a «Anexos inalcanzables», a la ayuda integrada y a los módulos comunes de «Catálogo de funciones» y «Mejoras y propuestas».",
      "Cuando se entra desde la Lanzadera en modo «Ver como» otra persona, la aplicación muestra la franja superior de aviso, funciona estrictamente en solo lectura (ocultando los botones de alta, edición, copia, eliminación y gestión de adjuntos y relaciones) y registra cada consulta en la auditoría.",
      "Cuando se entra en modo «Actuar como» otra persona, cada operación de escritura sobre registros, documentos adjuntos o relaciones exige marcar antes la casilla de confirmación explícita y queda auditada indicando quién actúa y en nombre de qué persona.",
    ],
    revisado: {
      "src/web/App.tsx": "2bcfd497f22b",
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
    fecha: "2027-01",
    titulo: "Lo que falta, a la vista",
    resumen:
      "Las acciones que todavía no están se ven con la etiqueta «Próximamente» en la pantalla en la que se usarán, para que sepa qué llegará y dónde.",
  },
  {
    fecha: "2026-12",
    titulo: "Subida y baja de documentos adjuntos y gestión de relaciones bidireccionales",
    resumen:
      "Ya puede subir y eliminar documentos adjuntos desde el panel izquierdo de la ficha, así como buscar y vincular o quitar registros relacionados tanto desde la ficha como desde «Registros con relaciones».",
  },
  {
    fecha: "2026-12",
    titulo: "Alta, edición en sitio, copia literal y baja segura en los 21 tipos",
    resumen:
      "Ya puede dar de alta nuevos registros desde el buscador, editar en sitio manteniendo visibles adjuntos y relaciones a la izquierda, copiar registros a uno nuevo sin prefijos y eliminar de forma segura registros sin dependencias.",
  },
  {
    fecha: "2026-12",
    titulo: "Registros con relaciones y comprobación bajo demanda de anexos inalcanzables",
    resumen:
      "Ya dispone de la vista dividida de registros con relaciones con exportación a Excel de nueve columnas y de la comprobación bajo demanda de anexos inalcanzables con tarjetas de resumen e informe descargable.",
  },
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
  ["/relaciones", "Registros con relaciones"],
  ["/anexos-inalcanzables", "Anexos inalcanzables"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaSeguridad(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Seguridad";
}
