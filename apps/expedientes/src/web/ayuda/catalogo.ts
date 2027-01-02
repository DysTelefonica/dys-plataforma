import type { ArticuloAyuda, NovedadAyuda, SoporteAyuda } from "@dys/ui/ayuda";
import { coincideRutaAyuda } from "@dys/ui/ayuda";
import type { Me } from "../../shared/auth";
import { esTramitador } from "../../shared/perfil";

/**
 * El perfil con el que se muestra la ayuda: el de la persona vista, también durante «Ver como» y «Actuar como».
 * Combina el perfil funcional (`Consulta`, `Tramitación`, `Responsable`) con la marca de administración (`esAdmin`).
 */
export type RolExpedientes =
  | "consulta"
  | "tramitacion"
  | "responsable"
  | "consulta-administrador"
  | "administrador";

export const ETIQUETAS_ROL: Record<RolExpedientes, string> = {
  consulta: "Consulta",
  tramitacion: "Tramitación",
  responsable: "Responsable",
  "consulta-administrador": "Consulta · Administración",
  administrador: "Administrador",
};

/** `me` es siempre el de la persona vista: durante una suplantación, el de la persona suplantada. */
export const rolDeAyuda = ({ perfil, esAdmin }: Pick<Me, "perfil" | "esAdmin">): RolExpedientes => {
  if (esAdmin) return esTramitador(perfil) ? "administrador" : "consulta-administrador";
  if (perfil === "Consulta") return "consulta";
  if (perfil === "Tramitación") return "tramitacion";
  return "responsable";
};

export const FUENTE_RUTAS = {
  tipo: "react-router",
  archivo: "src/web/App.tsx",
  sinPermiso: [],
} as const;

export const EXCEPCION_PERFILES = {
  motivo:
    "Expedientes no define un campo rol en src/shared/me.ts: los permisos combinan me.perfil y me.esAdmin (RolExpedientes) y cada pantalla muestra SinAcceso. catalogo.test.ts comprueba cada ruta de App.tsx contra todos los perfiles.",
} as const;

const SOLO_TRAMITADOR: readonly RolExpedientes[] = ["tramitacion", "responsable", "administrador"];
const SOLO_ADMINISTRACION: readonly RolExpedientes[] = ["consulta-administrador", "administrador"];

export const ARTICULOS_EXPEDIENTES: readonly ArticuloAyuda<RolExpedientes>[] = [
  {
    id: "primeros-pasos",
    titulo: "Primeros pasos en Expedientes",
    resumen: "Cómo moverse por el panel inicial, el menú lateral, los próximos plazos y la ayuda.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: [
      "inicio",
      "panel",
      "tareas",
      "proximos",
      "busqueda rapida",
      "menu lateral",
      "ayuda",
      "atajo",
      "tema",
      "modo oscuro",
    ],
    pasos: [
      "Al entrar se abre «Panel de Expedientes», con la búsqueda rápida, las «Listas de trabajo» ordenadas por urgencia y «Próximos 30 días».",
      "Pulse la tecla «/» para llevar el cursor a la búsqueda rápida y buscar por código, título u órgano de contratación.",
      "Pulse cualquiera de las tarjetas de «Listas de trabajo» para abrir la bandeja ya filtrada por esa lista.",
      "Use el menú lateral para abrir «Tareas», «Búsqueda de expedientes», «Abrir como técnico», «Catálogo de funciones» y, si tiene permiso de tramitación, «Alta AM/Lote/Exp», «Entidades» y «Gestor E2E».",
      "Pulse el botón de la interrogación de la cabecera, o la tecla «?», para ver la ayuda de la pantalla abierta. «Abrir Centro de Ayuda completo» o la entrada «Ayuda» del menú muestran todos los artículos.",
    ],
    contenido: [
      "En «Próximos 30 días» aparecen los hitos, fines de contrato y vencimientos de garantía del mes siguiente, agrupados en «Esta semana», «Próximas dos semanas» y «Más adelante». Pulse cualquier fila para abrir la ficha del expediente.",
      "En la cabecera, el selector de aplicaciones permite cambiar a otra aplicación o volver a la Lanzadera. Si la Lanzadera no contesta, aparece el enlace «Volver a la Lanzadera».",
      "El selector de tema de la cabecera (y de la pantalla de inicio de sesión) permite alternar entre «Como el equipo», «Claro» y «Oscuro»; la preferencia se recuerda en el navegador.",
      "La tecla «?» no actúa mientras escribe en un campo o con un cuadro de diálogo abierto. Si le estorba, desmarque en el pie del panel de ayuda la casilla «Activar atajo de teclado «?» ».",
    ],
    revisado: {
      "src/web/App.tsx": "0631cff480b1",
      "src/web/Cabecera.tsx": "579534bd468d",
      "src/web/Layout.tsx": "1994287448eb",
      "src/web/Sidebar.tsx": "f38025c82285",
      "src/web/Home.tsx": "ba98406112b1",
      "src/web/BusquedaRapida.tsx": "eb320e291e53",
      "src/web/Proximos.tsx": "a7f487dcdc6b",
    },
  },
  {
    id: "perfiles-y-permisos",
    titulo: "Perfiles y permisos",
    resumen: "Qué puede hacer cada perfil en Expedientes y cómo actúan «Ver como» y «Actuar como».",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "consulta",
      "tramitacion",
      "responsable",
      "administrador",
      "solo lectura",
      "sesion",
    ],
    contenido: [
      "Con el perfil «Consulta» puede ver el panel de tareas, la bandeja, los informes de tarea, «Búsqueda de expedientes», «Búsqueda Simplificada», las fichas de expedientes y el «Catálogo de funciones», todo en solo lectura.",
      "Con los perfiles «Tramitación» y «Responsable», además de consultar, puede dar de alta expedientes («Alta AM/Lote/Exp»), editar fichas, cambiar el tipo o eliminar expedientes desde la búsqueda, gestionar «Entidades» y trabajar en el «Gestor E2E».",
      "Quien administra puede consultar «Resultados del catálogo», filtrar por «Post AGEDO» en la búsqueda y, cuando procede, ver o actuar como otra persona. Durante «Ver como», las pantallas de escritura pasan a solo lectura y el alta queda bloqueada.",
      "Si entra en una pantalla para la que no tiene permiso, la aplicación muestra «Solo para personas tramitadoras» o «Solo para personas administradoras». Si la sesión caduca o cambia la persona con la página abierta, aparece un aviso fijo para copiar lo escrito antes de pulsar «Recargar».",
      "Esta ayuda solo muestra los artículos que su perfil puede abrir. Que un artículo esté oculto no concede ni retira permisos: quien decide es el servidor.",
    ],
    revisado: {
      "src/web/SinAcceso.tsx": "d1910c58c5ee",
      "src/web/AvisoSesion.tsx": "b188de287a83",
      "src/web/Login.tsx": "def9eb965c36",
    },
  },
  {
    id: "bandeja-expedientes",
    titulo: "Bandeja de expedientes",
    resumen: "Cómo buscar, filtrar por lista de trabajo, ordenar y exportar expedientes a Excel.",
    categoria: "como-hacer",
    rutas: ["/bandeja"],
    palabrasClave: ["bandeja", "filtros", "listas de trabajo", "ordenar", "paginacion", "excel"],
    pasos: [
      "Escriba un código, título u órgano de contratación en el buscador y pulse «Buscar».",
      "Pulse «Filtros» para acotar por «Lista de trabajo», «Estado», «Órgano de contratación», «Tipo», «Adjudicado» o rangos de fechas.",
      "Quite cualquier filtro desde su etiqueta o con «Quitar todos».",
      "Si tiene una lista de trabajo seleccionada, pulse «Ver informe» para abrir el informe imprimible completo de esa tarea.",
      "Pulse «Exportar a Excel» para descargar todos los expedientes que cumplen los filtros y el orden actuales.",
    ],
    contenido: [
      "Los filtros, la búsqueda y la página se reflejan en la dirección del navegador, de modo que al volver desde una ficha conserva exactamente la consulta que tenía abierta.",
      "El botón «Ver informe» abre el informe completo de la lista de trabajo seleccionada, independientemente del resto de filtros aplicados en la bandeja.",
    ],
    revisado: {
      "src/web/Bandeja.tsx": "51e3523b36db",
      "src/web/BandejaFiltros.tsx": "8f55b99a55a1",
      "src/web/BandejaTabla.tsx": "ca49c3951ef2",
    },
  },
  {
    id: "informe-tarea",
    titulo: "Informe de la tarea",
    resumen: "Cómo consultar e imprimir la tabla completa de una lista de trabajo.",
    categoria: "referencia",
    rutas: ["/tareas/:tipo/informe"],
    palabrasClave: ["informe", "tarea", "imprimir", "tabla", "lista de trabajo"],
    pasos: [
      "Abra una lista de trabajo en «Bandeja de expedientes» y pulse «Ver informe».",
      "Revise la tabla en pantalla y pulse «Imprimir» para imprimirla o guardarla en PDF desde el navegador.",
      "Pulse «Volver a la bandeja» para regresar a la bandeja filtrada por esa misma tarea.",
    ],
    contenido: [
      "El informe es de solo lectura y muestra todas las filas que cumplen hoy las condiciones de la tarea seleccionada, con las columnas propias de cada tipo.",
      "Si ningún expediente cumple las condiciones en esa fecha, la pantalla indica «Sin expedientes».",
    ],
    revisado: {
      "src/web/InformeTarea.tsx": "3754b8541dca",
    },
  },
  {
    id: "busqueda-expedientes",
    titulo: "Búsqueda de expedientes",
    resumen:
      "Cómo filtrar y recorrer el árbol de Acuerdos Marco, Lotes y Basados, exportar Excel y ejecutar acciones.",
    categoria: "como-hacer",
    rutas: ["/expedientes"],
    palabrasClave: [
      "busqueda",
      "criterios",
      "acuerdo marco",
      "lote",
      "basado",
      "mostrar estado",
      "informe unificado",
      "cambio de tipo",
      "eliminar",
      "e2e",
      "excel",
    ],
    pasos: [
      "Entre en «Búsqueda de expedientes» en el menú lateral y combine los criterios del panel «Criterios de búsqueda». Puede plegar el panel para ganar espacio en las listas.",
      "Seleccione una fila en «Acuerdos Marco e individuales» o en «Lotes» para ver sus derivados en las columnas siguientes y su resumen en «Elemento seleccionado».",
      "Pulse «Abrir ficha» (o haga doble clic en una fila) para abrir el expediente. Con la tecla Escape o «Quitar selección» limpia la selección.",
      "Use «Mostrar estado» («Sí» o «No») para mostrar u ocultar la columna de estado; la preferencia se guarda para su usuario.",
      "Pulse «Informe Unificado» o el botón de exportación de una lista y elija «Consulta Simple» o «Consulta Completa» en «Tipo de consulta», seguido de «Ejecutar consulta».",
    ],
    contenido: [
      "Con permiso de tramitación (fuera de «Ver como»), cada lista ofrece además acciones sobre la fila seleccionada: alta derivada, «Cambio de tipo», «Eliminar» y enlace o desvinculación con E2E.",
      "No se puede cambiar el tipo de un expediente que tenga derivados, ni eliminar un expediente que esté referenciado en otras aplicaciones o tenga derivados; el aviso indica todos los motivos. En «Cambio de tipo», «Buscar padre» muestra todos los expedientes que contienen la palabra clave, con su tipo, código, título y fechas. En la parte inferior, las personas tramitadoras ven quién realizó la última modificación.",
      "En «Tipo de consulta», «Consulta Simple» exporta 13 columnas y «Consulta Completa» exporta todas las del expediente.",
    ],
    revisado: {
      "src/web/Busqueda.tsx": "6ea0d6abfa26",
      "src/web/BusquedaCriterios.tsx": "7a89062c32af",
      "src/web/BusquedaListas.tsx": "3a3076261526",
      "src/web/BusquedaSeleccion.tsx": "7ba609298a78",
      "src/web/CambiarTipo.tsx": "aa3d2921964c",
      "src/web/DialogoConsulta.tsx": "93c6a5c5c71d",
    },
  },
  {
    id: "busqueda-simplificada",
    titulo: "Búsqueda Simplificada",
    resumen:
      "Cómo consultar todos los expedientes en una lista plana de solo lectura y exportarlos.",
    categoria: "como-hacer",
    rutas: ["/expedientes/tecnico"],
    palabrasClave: [
      "tecnico",
      "abrir como tecnico",
      "busqueda simplificada",
      "solo lectura",
      "excel",
    ],
    pasos: [
      "Entre en «Abrir como técnico» en el menú lateral para abrir «Búsqueda Simplificada».",
      "Combine cualquiera de los cinco criterios; los desplegables filtran al cambiar y la palabra clave al dejar de escribir o al pulsar Intro.",
      "Use «Ver Todos» junto a un criterio para quitarlo sin borrar el resto.",
      "Seleccione una fila y haga doble clic o pulse Intro para abrir su ficha en solo lectura.",
      "Pulse «Exportar» y elija «Consulta Simple» o «Consulta Completa» para descargar el Excel de las filas mostradas.",
    ],
    contenido: [
      "«Búsqueda Simplificada» está disponible para cualquier perfil y es siempre de solo lectura.",
      "Los criterios elegidos permanecen en la dirección del navegador, de modo que «Volver a la búsqueda simplificada» en la ficha recupera exactamente la lista anterior.",
    ],
    revisado: {
      "src/web/BusquedaTecnica.tsx": "91c836d8ce34",
      "src/web/BusquedaTecnicaLista.tsx": "44f0c3b58f1f",
    },
  },
  {
    id: "alta-expediente",
    titulo: "Alta de expediente",
    resumen:
      "Cómo registrar un nuevo Acuerdo Marco, Lote, Expediente individual o Contrato basado.",
    categoria: "como-hacer",
    rutas: ["/expedientes/nuevo"],
    roles: SOLO_TRAMITADOR,
    palabrasClave: ["alta", "nuevo", "acuerdo marco", "lote", "individual", "basado", "registrar"],
    pasos: [
      "Entre en «Alta AM/Lote/Exp» en el menú lateral (o use el alta derivada desde «Búsqueda de expedientes»).",
      "Elija el tipo de expediente: «Acuerdo Marco», «Lote» o «Expediente individual» (o «Lote» y «Contrato basado» cuando deriva de un padre).",
      "Rellene las pestañas «General» y «Fechas» a partir de los valores propuestos.",
      "Pulse «Registrar» para guardar ambas pestañas a la vez, o «Cancelar» para volver atrás sin guardar.",
    ],
    contenido: [
      "Solo las personas tramitadoras pueden dar de alta expedientes, y la pantalla queda desactivada durante «Ver como».",
      "Al registrar se abre la ficha del expediente nuevo para completar el resto de pestañas. Si el servidor devuelve algún aviso, se muestra antes de pulsar «Abrir la ficha».",
    ],
    revisado: {
      "src/web/AltaExpediente.tsx": "9810c769d95d",
    },
  },
  {
    id: "ficha-expediente",
    titulo: "Ficha del expediente",
    resumen:
      "Qué contiene cada pestaña de la ficha y cómo editar los datos con permiso de tramitación.",
    categoria: "referencia",
    rutas: ["/expedientes/:id"],
    palabrasClave: [
      "ficha",
      "general",
      "fechas",
      "entidades",
      "suministradores",
      "anexos",
      "hitos",
      "modificados",
      "editar",
      "registrar",
    ],
    pasos: [
      "Abra un expediente desde el panel, la bandeja, «Búsqueda de expedientes» o «Búsqueda Simplificada».",
      "Recorra las siete pestañas: «General», «Fechas», «Entidades», «Suministradores», «Anexos», «Hitos» y «Modificados» (también con las teclas de flecha, Inicio y Fin).",
      "Si tiene permiso de tramitación y no está en «Ver como», pulse «Editar» en «General» o «Fechas» para modificar la cabecera y pulse «Registrar» para guardar ambas pestañas juntas.",
      "En «Entidades», «Suministradores», «Anexos», «Hitos» y «Modificados», use los botones de alta, edición y baja propios de cada pestaña.",
    ],
    contenido: [
      "La cabecera muestra el código, el título, el estado, el tipo y el enlace de vuelta a la pantalla desde la que llegó («Volver a la bandeja», «Volver a la búsqueda» o «Volver a la búsqueda simplificada»).",
      "En «Hitos», si ya hay alguno en la fecha escrita, se muestra cuáles se van a sustituir, con su descripción, fin de garantía e importe, y se pide confirmación. Si cambian entre tanto, no se guarda nada y se vuelve a preguntar.",
      "Durante la edición de «General» y «Entidades» dispone de alta rápida para añadir valores a los catálogos sin salir de la ficha, así como el alta de usuario técnico en «Entidades».",
      "En «Entidades» también puede asignar varios responsables de calidad y de seguridad, indicar cuál es el principal o quitarlos. La pestaña «General» solo los muestra: registrar la cabecera no los cambia.",
      "Las personas con perfil «Consulta», o quienes están en «Ver como», ven todas las pestañas en solo lectura.",
    ],
    revisado: {
      "src/web/Expediente.tsx": "e33765273a09",
      "src/web/FichaPestana.tsx": "5df64c611f7f",
      "src/web/FichaEdicion.tsx": "2e9c50bd58ad",
      "src/web/FichaRegistrar.tsx": "fe6b5291b8c2",
      "src/web/FichaEntidades.tsx": "04f5c40132fc",
      "src/web/FichaSuministradores.tsx": "47ed3d92834b",
      "src/web/FichaAnexos.tsx": "4677531642d5",
      "src/web/FichaHitos.tsx": "79b88cc2436b",
      "src/web/FichaModificados.tsx": "c665c087bdf5",
      "src/web/AltaRapida.tsx": "fada494e2351",
      "src/web/AltaTecnico.tsx": "0bf7e373a055",
    },
  },
  {
    id: "entidades-catalogos",
    titulo: "Entidades y catálogos",
    resumen:
      "Cómo consultar, buscar, añadir, editar y eliminar registros en los catálogos auxiliares.",
    categoria: "como-hacer",
    rutas: ["/entidades", "/entidades/:clave"],
    roles: SOLO_TRAMITADOR,
    palabrasClave: [
      "entidades",
      "catalogos",
      "comerciales",
      "cpv",
      "ejercitos",
      "empresas",
      "lugares",
      "oficinas",
      "organos",
      "pecal",
      "rac",
      "grados",
    ],
    pasos: [
      "Entre en «Entidades» en el menú lateral y elija uno de los diez catálogos de la columna izquierda.",
      "Escriba en el buscador para filtrar por nombre (o por nombre y CIF en «Empresas») y pulse «Buscar»; use «Limpiar» para ver la lista completa.",
      "Pulse «Nuevo» para añadir un registro, «Editar» para modificar una fila o «Eliminar» para darla de baja.",
    ],
    contenido: [
      "Los catálogos disponibles son: «Comerciales», «CPV», «Ejércitos», «Empresas», «Lugares de ejecución», «Oficinas de programa», «Órganos de contratación», «PECAL», «RAC» y «Grados de clasificación».",
      "«Empresas» cuenta con su propio formulario con CIF, nemotécnico, dirección, código postal, ciudad y marca de tramitadora. «RAC» incluye además el correo electrónico.",
      "Solo las personas tramitadoras pueden abrir esta pantalla. Durante «Ver como», los catálogos se muestran en solo lectura sin botones de alta, edición ni baja.",
    ],
    revisado: {
      "src/web/Entidades.tsx": "74e6f7cca555",
      "src/web/EntidadesEdicion.tsx": "42a4df1bbeba",
    },
  },
  {
    id: "gestor-e2e",
    titulo: "Gestor E2E",
    resumen:
      "Cómo gestionar los enlaces con E2E, exportar familias, generar el JSON y revisar la cola.",
    categoria: "como-hacer",
    rutas: ["/e2e"],
    roles: SOLO_TRAMITADOR,
    palabrasClave: ["e2e", "enlaces", "cola", "exportar", "json", "desvincular", "familia"],
    pasos: [
      "Entre en «Gestor E2E» en el menú lateral y elija el modo de lista: «Activos», «Histórico» o «Todos».",
      "Filtre por título, nemotécnico, código exacto o identificador y seleccione una fila de la tabla de enlaces.",
      "Abra «Ver miembros» para revisar los expedientes que integran la familia del enlace seleccionado.",
      "Use «Exportar a E2E ahora» para encolar la exportación, «Generar JSON» para descargar el fichero o «Desvincular» para retirar el enlace previa confirmación.",
      "Revise debajo la cola de exportación y pulse refrescar para comprobar su estado actualizado.",
    ],
    contenido: [
      "Para enlazar un expediente nuevo con E2E hágalo desde «Búsqueda de expedientes»; una vez enlazado aparece en «Gestor E2E».",
      "Al enlazar una familia, al cambiar un expediente enlazado y al pulsar «Exportar a E2E ahora», la familia queda en la cola como «Pendiente». El proceso de Automatización la entrega a E2E y la pasa a «Enviado».",
      "En «Ahora», bajo los totales, se indica cuánto lleva esperando la fila pendiente más antigua. Si no hay ninguna pendiente, no aparece.",
      "Solo las personas tramitadoras pueden abrir esta pantalla. En «Ver como» se consulta toda la información sin ejecutar acciones.",
    ],
    revisado: {
      "src/web/GestorE2e.tsx": "e81f7a4c088c",
      "src/web/GestorE2eCola.tsx": "1f748834775a",
    },
  },
  {
    id: "catalogo-funciones",
    titulo: "Catálogo de funciones",
    resumen:
      "Cómo consultar sus respuestas guardadas del cuestionario de funciones y acceder al catálogo activo.",
    categoria: "explicacion",
    rutas: ["/catalogo"],
    palabrasClave: ["catalogo", "funciones", "cuestionario", "migracion", "respuestas"],
    pasos: [
      "Entre en «Catálogo de funciones» en el menú lateral.",
      "Si tiene respuestas guardadas, filtre por «Área» o escriba en «Buscar texto» para localizarlas.",
      "Pulse «Ir al catálogo de Expedientes en Desarrollo» para continuar el cuestionario en el catálogo común.",
    ],
    contenido: [
      "El cuestionario de esta pantalla está cerrado y es de solo lectura: sirve para consultar las respuestas que ya había guardado a su nombre y enlazar con el catálogo activo en «Desarrollo».",
      "Una función con el distintivo «Ya no existe…» se retiró después de preguntarla: su respuesta se conserva y sigue contando.",
      "Pulse «La descripción ha cambiado desde que se preguntó» o «El nombre ha cambiado desde que se preguntó», en las funciones que lo llevan, para leer el texto al que contestó.",
    ],
    revisado: {
      "src/web/Catalogo.tsx": "b2978e0842ad",
    },
  },
  {
    id: "resultados-catalogo",
    titulo: "Resultados del catálogo",
    resumen:
      "Cómo revisar el progreso por persona, las discrepancias por función y exportar los resultados.",
    categoria: "referencia",
    rutas: ["/catalogo/resultados"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: [
      "resultados",
      "catalogo",
      "discrepancias",
      "progreso",
      "excel",
      "administracion",
    ],
    pasos: [
      "Entre en «Resultados del catálogo» en el menú lateral.",
      "Revise la tabla «Progreso por persona» para ver cuántas funciones ha respondido cada participante y su estado.",
      "En «Resultados por función», filtre por «Área» o marque la casilla de discrepancias para centrarse en las funciones con opiniones opuestas.",
      "Pulse «Exportar a Excel» para descargar el informe completo.",
    ],
    contenido: [
      "Esta pantalla es exclusiva para personas administradoras. Las funciones con votos a la vez en «Se queda» y «Se depreca» aparecen destacadas con la marca «Discrepan».",
      "Las funciones que ya no existen conservan sus respuestas y llevan un distintivo, que en el Excel es la columna «Situación». Las de «Añadida después del cierre» van al final con «No se preguntó»: no cuentan en ningún total ni salen en el Excel.",
      "«La descripción ha cambiado desde que se preguntó», o «El nombre…», despliega el texto al que contestaron las personas; en el Excel es la columna «Descripción que se preguntó».",
    ],
    revisado: {
      "src/web/CatalogoResultados.tsx": "0f794c4fcb37",
    },
  },
  {
    id: "personas-ver-como",
    titulo: "Personas y «Ver como»",
    resumen:
      "Cómo iniciar una sesión de solo lectura como otra persona cuando se usa el acceso provisional.",
    categoria: "como-hacer",
    rutas: ["/admin/personas"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: ["personas", "ver como", "suplantacion", "administracion", "solo lectura"],
    pasos: [
      "Entre en «Personas» desde la cabecera (disponible únicamente en el acceso provisional sin Lanzadera).",
      "Pulse «Ver como …» en la fila de la persona cuya vista necesita comprobar.",
      "Indique el motivo y elija la «Duración máxima», y pulse «Empezar a ver como …».",
    ],
    contenido: [
      "La sesión de «Ver como» es de solo lectura, muestra una franja superior permanente y queda registrada con ambas identidades. Termina automáticamente al agotarse el tiempo o al salir antes.",
      "Las personas administradoras no se pueden suplantar. Cuando la aplicación funciona detrás de la Lanzadera, la gestión de personas y suplantaciones se realiza desde la propia Lanzadera.",
    ],
    revisado: {
      "src/web/Personas.tsx": "aceb6d98c272",
    },
  },
  {
    id: "pendientes",
    titulo: "Lo que todavía no está disponible",
    resumen: "Qué significa «Próximamente» y dónde aparece.",
    categoria: "primeros-pasos",
    rutas: ["/pantallas/:clave"],
    palabrasClave: ["proximamente", "pendiente", "usuarios registrados", "no disponible"],
    contenido: [
      "Lo marcado como «Próximamente» todavía no está disponible. Aparece donde lo buscaría, para que vea todo lo que tendrá la aplicación. Lo demás funciona como siempre.",
      "Si dice «Ver la pantalla», lleva a la pantalla en la que estará, con la acción señalada. Si no, completa una pantalla que ya funciona y pulsarlo no hace nada.",
      "Una pantalla con el aviso «Próximamente» enseña cómo será: sus campos, listas y botones. No se puede escribir en ella ni enseña datos.",
      "Lo encontrará en «Tareas», en las dos búsquedas, en la ficha del expediente, al pie del menú y, si tramita expedientes, también en «Entidades».",
    ],
    revisado: {
      "src/web/PaginaPantalla.tsx": "fdab916a3c34",
      "src/web/PaginaPendiente.tsx": "06b2ad4c23df",
      "src/web/pendientes/Pendientes.tsx": "ed7f0d5b5c13",
      "src/web/pendientes/lista.ts": "7f58bcc8796b",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Avisos.tsx": "Proveedor transversal de avisos de la cabecera; no tiene pantalla propia.",
  "src/web/Banner.tsx":
    "Franja común de aviso cuando una persona administradora ve o actúa como otra.",
  "src/web/ComboAnadir.tsx":
    "Control auxiliar de desplegable con alta rápida reutilizado en formularios de la ficha.",
  "src/web/Dialogo.tsx":
    "Contenedor modal reutilizable compartido por los diálogos que ya describen sus artículos.",
  "src/web/DialogoSalida.tsx":
    "Diálogo transversal al terminar o caducar una sesión de suplantación.",
  "src/web/FormularioMotivo.tsx":
    "Formulario auxiliar de motivo compartido por las ventanas de suplantación.",
  "src/web/Icon.tsx":
    "Catálogo local de trazos SVG compartidos por la interfaz; sin pantalla propia.",
  "src/web/PaginaAyuda.tsx":
    "Contenedor del propio Centro de Ayuda; no requiere artículo dedicado.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_EXPEDIENTES: readonly NovedadAyuda[] = [
  {
    fecha: "2027-01",
    titulo: "Lo que le falta a Expedientes, a la vista",
    resumen:
      "Lo que todavía no está disponible aparece ya en su sitio, marcado como «Próximamente».",
  },
  {
    fecha: "2026-12",
    titulo: "Ayuda contextual y Centro de Ayuda integrado",
    resumen:
      "Pulse la interrogación de la cabecera para ver la ayuda de la pantalla abierta, o entre en «Ayuda» en el menú para verla toda.",
  },
];

export function soporteExpedientes(tablero: boolean): SoporteAyuda {
  return {
    canal: tablero ? "Mejoras y propuestas" : "Quien administra Expedientes",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, propóngala en el tablero. Diga en qué pantalla estaba, qué hizo y qué esperaba ver."
      : "Para avisar de un fallo o pedir un cambio, dígaselo a quien administra Expedientes. Cuéntele en qué pantalla estaba, qué hizo y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/expedientes",
            texto: "Abrir el tablero de mejoras y propuestas",
          },
        }
      : {}),
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/", "Panel de Expedientes"],
  ["/bandeja", "Bandeja de expedientes"],
  ["/tareas/:tipo/informe", "Informe de la tarea"],
  ["/expedientes", "Búsqueda de expedientes"],
  ["/expedientes/tecnico", "Búsqueda Simplificada"],
  ["/expedientes/nuevo", "Alta de expediente"],
  ["/expedientes/:id", "Ficha del expediente"],
  ["/entidades", "Entidades"],
  ["/entidades/:clave", "Entidades"],
  ["/e2e", "Gestor E2E"],
  ["/catalogo", "Catálogo de funciones"],
  ["/catalogo/resultados", "Resultados del catálogo"],
  ["/admin/personas", "Personas"],
  ["/pantallas/:clave", "Próximamente"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaExpedientes(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Expedientes";
}
