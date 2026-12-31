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
        "La pantalla «Inicio», con el menú lateral y las cuatro tarjetas de consulta de Seguridad.",
      ),
    ],
    pasos: [
      "Use el menú lateral para abrir «Inicio», «Buscador unificado», «Búsqueda avanzada por tipo», «Registros con relaciones», «Anexos inalcanzables» o «Ayuda».",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
      "Pulse «Nuevo registro» en «Inicio» para dar de alta un registro: empiece por elegir su tipo. El botón no aparece en «Ver como».",
    ],
    contenido: [
      "En «Inicio» encontrará acceso directo a las cuatro secciones de Seguridad: «Buscador unificado», «Búsqueda avanzada por tipo», «Registros con relaciones» y «Anexos inalcanzables».",
      "Desde el buscador y la ficha puede consultar, dar de alta, editar, copiar y eliminar registros de los 21 tipos respetando los permisos asignados desde la Lanzadera.",
      "La tarjeta «Anexos inalcanzables» dice entre paréntesis cuántos documentos adjuntos no están accesibles en el almacén. El número puede tardar un poco en aparecer y se mantiene durante diez minutos, o hasta que usted los compruebe en su pantalla. Si no se puede saber, la tarjeta se lo dice.",
      "Si ve bajo la cabecera «Entorno de pruebas: los datos no son reales.», está en una instalación de pruebas: lo que consulte o cambie en ella no afecta a los datos reales.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "d52d879b6090",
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
      "Pulse «Nuevo registro» en la cabecera para abrir el formulario de alta, escoger uno de los 21 tipos, completar los campos obligatorios (asunto, fecha principal y al menos una entidad jurídica) y abrir directamente la ficha creada.",
      "Pulse cualquier fila de la tabla para abrir la vista rápida lateral con notas, campos específicos, adjuntos y registros relacionados.",
      "Pulse «Exportar Excel» para descargar el listado filtrado actual, o abra «Catálogo de tipos» para exportar los tipos que vea en ese momento, buscar en uno de ellos o pulsar su «Nuevo registro».",
    ],
    contenido: [
      "Cuando no ha seleccionado ningún tipo ni ningún filtro, el buscador evita recorrer las 21 tablas completas y le pide indicar al menos un criterio o escoger un tipo concreto.",
      "La búsqueda encuentra lo que contiene el texto que escribe, sin distinguir mayúsculas ni tildes. Si escribe varias palabras, pueden estar sueltas y en cualquier orden, pero tienen que estar todas. Por eso «12» encuentra el registro n.º 12 y también los que tienen «120» en el asunto o en las notas.",
      "La columna «Fecha» muestra la fecha principal del registro. Si está vacía, muestra otra fecha propia de su tipo y, si no hay ninguna, la fecha de registro. La vista rápida, el orden por fecha y los libros Excel usan esa misma fecha.",
      "Los filtros de fechas miran solo la fecha principal: incluyen el día completo indicado en «Fecha desde» y «Fecha hasta», excluyendo los registros sin fecha principal cuando alguno de los dos límites está activo.",
      "En los filtros específicos de texto que suelen repetirse, como «Remitente», «Destinatario» o «Ubicación», se le sugieren los valores ya usados en ese tipo. Puede elegir uno o escribir solo una parte: se buscan los registros que contienen ese texto tal como lo escribe, seguido. En los desplegables se busca el valor exacto que elija.",
      "En los libros Excel, la columna del tipo lleva su nombre corto, como en los listados.",
      "Al abrir «Nuevo registro» con un tipo ya filtrado, el formulario trae ese tipo elegido; si no lo hay, trae el de la fila seleccionada. En otro caso empieza en «Seleccione un tipo»: hasta que elija uno, no se muestran los campos específicos ni se puede guardar. Si cambia de tipo dentro del formulario, los campos específicos se adaptan al instante. Si cierra el formulario con datos sin guardar, se le pregunta antes de perderlos.",
      "La búsqueda avanzada le ofrece bajo los filtros sus documentos de ayuda y, al elegir un tipo, también los de la búsqueda de ese tipo. En «Nuevo registro», los del tipo elegido aparecen debajo de él. Pulse uno para descargarlo. Si no hay ninguno, no se muestra nada.",
      "Desde el panel lateral de vista rápida puede descargar los archivos adjuntos, abrir directamente cualquier registro relacionado o pulsar «Abrir ficha completa» para consultar o editar el detalle íntegro.",
    ],
    revisado: {
      "src/web/PaginaBuscador.tsx": "9def38249cc6",
      "src/web/DocumentosAyuda.tsx": "6c35f28ed499",
      "src/web/buscador/BarraFiltros.tsx": "06b787a109cb",
      "src/web/buscador/TablaResultados.tsx": "b1d828098c0c",
      "src/web/buscador/PanelVistaRapida.tsx": "e76dd1657a94",
      "src/web/buscador/ModalCatalogoTipos.tsx": "fb5f8b91e1e7",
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
      "En un registro nuevo o en una copia, añada en «Documentos adjuntos» los archivos que quiera: puede arrastrar o seleccionar varios a la vez y en varias veces. Se suben al pulsar «Crear registro» o «Crear copia».",
      "En el panel izquierdo de «Documentos adjuntos», pulse «Subir adjunto» para arrastrar o seleccionar uno o varios archivos (hasta 50 MB cada uno), «Descargar» para abrirlo o «Quitar» para eliminar definitivamente tanto sus metadatos como el archivo guardado en el almacén.",
      "En el panel izquierdo de «Registros relacionados», pulse «Añadir relación» para buscar el otro registro y pulsar «Vincular», navegue a un registro relacionado pulsando su tarjeta o pulse «Quitar» para retirar el vínculo sin modificar los registros.",
      "Pulse «Eliminar» en la cabecera para borrar el registro. Antes de confirmar, la aplicación le dice cuántos documentos adjuntos y cuántas relaciones se eliminarán con él; pulse «Eliminar definitivamente» para borrarlo todo de una vez.",
    ],
    contenido: [
      "La ficha valida antes de guardar que el asunto y la fecha principal estén informados, que haya al menos una entidad jurídica marcada y que cada campo respete la longitud máxima del tipo (por ejemplo, el límite de 255 caracteres en notas cuando aplica).",
      "Al rellenar campos que suelen repetirse, como «Remitente», «Destinatario» o «Ubicación», se le sugieren los valores ya usados en ese tipo de registro. Puede elegir uno o escribir otro; una vez guardado, también se sugerirá.",
      "Si ha cambiado algo en una edición, una copia o un alta y va a salir sin guardar, la aplicación le pregunta «¿Desea guardar los cambios antes de salir?». Pulse «Guardar» para guardarlos (si falta algún dato, seguirá en el formulario con el aviso), «Salir sin guardar» para descartarlos o «Seguir editando» para volver a lo que estaba escribiendo. Los archivos elegidos para adjuntar también cuentan como cambios. Si cierra o recarga la pestaña, es el navegador quien le avisa.",
      "Al subir documentos adjuntos, la aplicación valida que cada archivo no esté vacío, no supere los 50 MB y no repita el nombre de otro adjunto del mismo registro ni de otro de los elegidos. Si uno no se puede subir, los demás siguen: junto a él se le dice el motivo, y puede quitarlo o pulsar «Reintentar», que no repite los ya subidos. Si se pierde la conexión y el archivo había llegado, se da por subido. Si ocurre al crear un registro o una copia, el registro queda creado y su ficha le dice qué archivos no se han adjuntado y por qué, para que los suba desde el panel izquierdo. La extensión se conserva tal cual; si no se puede guardar, se lo dice y no se sube. Si el almacén de documentos no está disponible temporalmente, las acciones de subida, descarga y eliminación de adjuntos quedan deshabilitadas de forma segura mientras los metadatos y relaciones permanecen accesibles.",
      "En «Añadir relación», busque por tipo de registro, por entidad jurídica o por texto (asunto, notas o número); basta con uno de los tres y, si usa varios, se muestran los registros que cumplen todos. El texto se busca como en el buscador: encuentra lo que contiene el texto que escribe, sin distinguir mayúsculas ni tildes. Si escribe varias palabras, pueden estar sueltas y en cualquier orden, pero tienen que estar todas. La entidad jurídica empieza en «Todas»; al escoger una, solo aparecen los registros que la tienen marcada. Con «Anterior» y «Siguiente» recorre todas las páginas, «Abrir» muestra la ficha del registro y sus adjuntos en otra pestaña sin cerrar la búsqueda, y «Exportar Excel» descarga todos los resultados, no solo la página que ve.",
      "El origen de una relación es el registro desde el que se añadió. La relación se ve en los dos registros, cada uno le dice cuál es el origen, y puede quitarla desde cualquiera de ellos. Si estaba repetida, se quitan todas las repeticiones con el mismo origen; si también existe la relación en sentido contrario, se conserva. Un registro no puede ser el origen de dos relaciones con registros del mismo número, aunque sean de distinto tipo: la aplicación se lo dice y no la añade.",
      "La eliminación de un registro es definitiva e incluye sus documentos adjuntos y sus relaciones en ambos sentidos; los registros relacionados se conservan. Si los adjuntos o las relaciones no coinciden con los que se mostraban, no se elimina nada: la aplicación le enseña los recuentos nuevos y le pide que marque que los ha revisado. Si en ese momento se están guardando otros adjuntos o relaciones, tampoco se elimina nada y se le pide que lo intente de nuevo. Si el registro tiene adjuntos y el almacén de documentos no está disponible, tampoco se elimina nada.",
      "Cuando un documento adjunto figura marcado como «Cifrado», la etiqueta ámbar le advierte de esa condición antes de iniciar la descarga.",
    ],
    revisado: {
      "src/web/PaginaFicha.tsx": "f4330ba550a3",
      "src/web/ficha/PanelContextoFicha.tsx": "f8b5716d0869",
      "src/web/ficha/DatosFicha.tsx": "7bf18fdab631",
      "src/web/ficha/FormularioRegistro.tsx": "c928d7da3dcb",
      "src/web/ficha/PreguntaSalir.tsx": "b2ca58bc1b15",
      "src/web/ficha/ModalRegistro.tsx": "8774896f5c6a",
      "src/web/ficha/ModalEliminarRegistro.tsx": "6b6477ba9b62",
      "src/web/ficha/AdjuntosElegidos.tsx": "7c349498f0be",
      "src/web/ficha/ModalSubirAdjunto.tsx": "82db603945b0",
      "src/web/ficha/ModalEliminarAdjunto.tsx": "8b8c68b3c6ed",
      "src/web/ficha/ModalAnadirRelacion.tsx": "edcf0e35c0b1",
      "src/web/ficha/ModalEliminarRelacion.tsx": "08fe88341ee3",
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
      "Desde el panel derecho, pulse «Añadir relación» para buscar y vincular otro registro (por tipo, entidad jurídica o texto), o pulse «Quitar» junto a un vínculo existente para eliminarlo sin borrar ninguno de los dos registros.",
      "Pulse «Abrir ficha principal» o cualquiera de las tarjetas relacionadas para abrir directamente la ficha completa de ese registro.",
      "Pulse «Exportar Excel» en la barra superior para exportar el listado general filtrado, o «Exportar relacionados» dentro del panel derecho para descargar únicamente los vínculos del registro seleccionado.",
    ],
    contenido: [
      "El listado principal reúne todos los registros distintos que participan en alguna relación, tanto si actúan como origen como si actúan como destino, ordenados por tipo y número de registro.",
      "El origen de una relación es el registro desde el que se añadió. El panel derecho le dice en cada relación cuál de los dos registros es el origen; la relación se ve y se puede quitar desde ambos. Si estaba repetida, se quitan todas las repeticiones con el mismo origen; si también existe en sentido contrario, esa se conserva.",
      "El cuadro de texto encuentra lo que contiene el texto que escribe, sin distinguir mayúsculas ni tildes. Si escribe varias palabras, pueden estar sueltas y en cualquier orden, pero tienen que estar todas.",
      "La fecha es la principal del registro; si está vacía, otra fecha propia de su tipo y, si no hay ninguna, la fecha de registro.",
      "La aplicación impide relacionar un registro consigo mismo y evita duplicar un vínculo ya existente en cualquiera de los dos sentidos.",
      "Los libros Excel exportados incluyen las nueve columnas habituales: identificador de registro, identificador de tipo, nombre corto del tipo, asunto, fecha y las cuatro entidades jurídicas («TdE», «TME», «TSOL», «TIS»), con «Sí» o «No» según lo guardado y la celda vacía si no hay dato. «Exportar relacionados» añade al final la columna «Origen», con el número y el nombre corto del tipo del registro de origen.",
      "Si el almacén de documentos no está disponible temporalmente, el panel derecho conserva la lista de adjuntos y sus fechas e indica que la descarga no está disponible en ese momento.",
    ],
    revisado: {
      "src/web/PaginaRelaciones.tsx": "be97fcc1cad6",
      "src/web/relaciones/BarraFiltrosRelaciones.tsx": "ebe96a28b8fb",
      "src/web/relaciones/PanelDetalleRelaciones.tsx": "720840ff6b00",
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
      "Abra «Anexos inalcanzables» desde el menú lateral o desde «Inicio». Al entrar en esta pantalla no se lanza ninguna comprobación.",
      "Pulse «Comprobar anexos ahora» para revisar todos los adjuntos registrados frente al almacén de documentos.",
      "Consulte las tres tarjetas superiores con el total de adjuntos revisados, los accesibles en almacén y los inalcanzables, junto con la fecha y hora de la comprobación.",
      "Use el botón «Abrir ficha» en cada fila para revisar el registro asociado, o pulse «Exportar Excel» para descargar el informe completo.",
      "Si necesita repetir el análisis tras corregir archivos en el almacén, pulse «Volver a comprobar ahora».",
    ],
    contenido: [
      "La comprobación de esta pantalla se ejecuta solo cuando usted lo solicita y no modifica ningún registro ni archivo. Al abrir «Inicio» solo se cuentan los anexos inalcanzables, para mostrar cuántos hay en su tarjeta; después de comprobarlos aquí, la tarjeta muestra el número de esa comprobación.",
      "Si el almacén de documentos no está montado o devuelve un error de lectura, la pantalla muestra un aviso claro y detiene la comprobación para evitar falsos avisos de archivos ausentes.",
      "Cuando un adjunto corresponde a un registro cuyo titular ya no figura en su tabla, la fila se conserva en el informe indicando «Registro no encontrado». La exportación a Excel incluye únicamente el código interno del archivo y nunca expone rutas internas del servidor.",
    ],
    revisado: {
      "src/web/PaginaInalcanzables.tsx": "400182b5b84f",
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
  "src/web/FondoModal.tsx":
    "Fondo común de los diálogos, que retiene el foco del teclado; sin textos propios.",
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/LimiteError.tsx":
    "Límite de error transversal de React que protege las pantallas con opción de reintento.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_SEGURIDAD: readonly NovedadAyuda[] = [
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
