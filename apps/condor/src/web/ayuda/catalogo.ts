import {
  type ArticuloAyuda,
  type CapturaAyuda,
  coincideRutaAyuda,
  type NovedadAyuda,
  type SoporteAyuda,
} from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolCondor = Me["rol"];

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

export const ARTICULOS_CONDOR: readonly ArticuloAyuda<RolCondor>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en Condor",
    resumen: "Cómo moverse por el menú lateral, el inicio y las opciones comunes de la cabecera.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["inicio", "menu lateral", "lanzadera", "navegacion", "atajos", "tema"],
    capturas: [
      captura(
        "inicio.webp",
        "Pantalla de inicio de Condor con el menú lateral y las tarjetas de gestión",
        "La pantalla «Inicio», con el menú lateral según su perfil, las secciones abiertas y las próximas.",
      ),
    ],
    pasos: [
      "Use el menú lateral o las tarjetas de «Inicio» para abrir una sección. «Tareas pendientes» abre la misma lista que «Solicitudes» («Mis solicitudes» con el perfil Técnico), pero solo con lo pendiente.",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "En «Inicio» están las secciones de Condor para su perfil. Ya puede abrir la lista de solicitudes, las tareas pendientes y las peticiones de sub-suministradores.",
      "Las secciones marcadas como «Próximamente» todavía no se pueden abrir. Se activarán de forma progresiva.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "713e6cfde963",
      "src/web/Menu.tsx": "b2b22a9ad3e5",
      "src/web/Cabecera.tsx": "0ecd22878fe3",
    },
  },
  {
    id: "buscar-solicitudes",
    titulo: "Buscar solicitudes",
    resumen: "Cómo usar la lista de solicitudes, sus filtros y las tareas pendientes.",
    categoria: "como-hacer",
    rutas: ["/solicitudes"],
    palabrasClave: [
      "solicitudes",
      "mis solicitudes",
      "tareas pendientes",
      "filtros",
      "estado",
      "tipo",
      "suministrador",
      "responsable",
      "paginas",
    ],
    capturas: [
      captura(
        "solicitudes.webp",
        "Lista de solicitudes de Condor con los filtros a la izquierda y la tabla de resultados",
        "La lista de solicitudes, con los filtros y el número de resultados.",
      ),
    ],
    pasos: [
      "Abra «Solicitudes» en el menú lateral. Con el perfil Técnico se llama «Mis solicitudes».",
      "Escriba parte del código, del nemotécnico o del expediente y pulse «Buscar». Si escribe varias palabras, busca las solicitudes que las tienen todas.",
      "Marque o elija los demás filtros: se aplican al momento y se suman. En «Estado» puede marcar varios.",
      "Pulse «Quitar filtros» para volver a la lista completa.",
      "Si hay más de una página, use «Anterior» y «Siguiente», debajo de la tabla.",
    ],
    contenido: [
      "La lista empieza por las solicitudes creadas más recientemente y enseña su código, estado, tipo, nemotécnico, responsable técnico y responsable de calidad. «N/A» indica que falta el dato.",
      "«Solo tareas pendientes» enseña lo pendiente para su perfil. Con Administrador y Calidad son todas, salvo las que están en desarrollo técnico y las aprobadas. Con Técnico son las que están en desarrollo técnico. Al marcarlo se quitan los estados elegidos.",
      "Con el perfil Técnico solo aparecen las solicitudes de los expedientes de los que usted es responsable, y los filtros son el texto y «Solo tareas pendientes».",
      "Con Administrador y Calidad, «Solo mis solicitudes» enseña las de los expedientes de los que usted es responsable de calidad. Mientras está marcado, los filtros de responsable no se aplican.",
      "Los filtros se guardan en la dirección de la página: puede recargarla, volver atrás o compartirla.",
      "Para ver una solicitud, pulse su fila. Mientras está abierta, los filtros quedan en el botón «Filtros». Con la tecla Escape se vuelven a recoger.",
    ],
    revisado: {
      "src/web/PanelFiltros.tsx": "577221f1c6ac",
      "src/web/solicitudes/PaginaSolicitudes.tsx": "e8d6f8297c2f",
      "src/web/solicitudes/FiltrosSolicitudes.tsx": "8806da1d8626",
      "src/web/solicitudes/TablaSolicitudes.tsx": "4132447906a2",
    },
  },
  {
    id: "consultar-solicitud",
    titulo: "Consultar una solicitud",
    resumen: "Cómo abrir la ficha de una solicitud y qué enseña.",
    categoria: "como-hacer",
    rutas: ["/solicitudes/:id"],
    palabrasClave: [
      "ficha",
      "resumen",
      "requisitos",
      "rechazada",
      "motivo de rechazo",
      "tiempo de ciclo",
      "datos especificos",
      "motivos",
      "suministrador",
      "historial",
      "estados",
      "cambios",
      "rac",
      "no conformidad",
      "enlace",
    ],
    capturas: [
      captura(
        "ficha.webp",
        "Ficha de una solicitud de Condor junto a la lista, con su resumen, su estado y sus requisitos",
        "La ficha de una solicitud, a la derecha de la lista.",
      ),
    ],
    pasos: [
      "En la lista de solicitudes, pulse la fila que quiera ver. Con el teclado, sitúese en su código y pulse Intro.",
      "Para compartir la ficha, copie la dirección de la página. También puede abrir la fila en otra pestaña.",
      "En «Datos específicos», pulse una pestaña para ver sus datos. Con el teclado, sitúese en la pestaña elegida y use las flechas, Inicio o Fin.",
      "Pulse el título de «Datos específicos» o de una parte del historial para abrirla o cerrarla. Con el teclado, sitúese en él y pulse Intro o Espacio. En una pantalla estrecha empiezan cerradas.",
      "Pulse «Cerrar la ficha», o vuelva atrás, para seguir en la lista con los mismos filtros.",
    ],
    contenido: [
      "En una pantalla ancha, la ficha sale a la derecha de la lista, y los filtros se recogen en el botón «Filtros», encima de la lista, que dice cuántos hay puestos. Púlselo para verlos o cambiarlos. En una pantalla más estrecha, la ficha ocupa toda la página.",
      "«Resumen» enseña el tipo, las fechas, el expediente, las empresas, las personas responsables y el tiempo de ciclo, que cuenta los días (d), las horas (h) y los minutos (m) desde que se creó. «En curso» indica que sigue abierta. «N/A» indica que falta el dato.",
      "«Estado actual» explica en qué punto está. Si Calidad la ha devuelto a desarrollo técnico, enseña también el motivo de rechazo.",
      "«Requisitos» enseña lo que pide el estado actual: «Cumplido», «Pendiente» o «Manual», que es lo que la aplicación no comprueba.",
      "«Datos específicos» enseña los datos propios de las propuestas de cambio, también las de subcontratista, en seis pestañas: «General», «Detalle y descripción», «Motivos», «Aprobación del suministrador», «RAC» y «Autoridad competente». Se abre en la que corresponde al estado actual.",
      "En esas pestañas, «Sí» y «No» dicen si cada casilla está marcada. Si lo guardado no es una de las opciones previstas, lo dice y enseña el texto guardado.",
      "Si todavía no hay datos específicos guardados, un aviso lo dice: los valores de «General» son entonces una propuesta que calcula la aplicación.",
      "Si Calidad ha rechazado la propuesta de cambio y está en modificación, sus comentarios salen en «Datos específicos», encima de las pestañas.",
      "«Estados y tiempos» enseña todos los estados en orden y dice si cada uno es «Pasado», «Actual» o «Futuro», y el tiempo que ha estado en él, sumando todas las veces. «No aplica» marca el final que no le corresponde: el rechazo o la aprobación. De los pasados enseña también cuándo empezó y terminó la última vez, quién lo cerró y las vueltas: los rechazos de Calidad en desarrollo técnico y modificación, y la última vuelta con el RAC en validación y revisión.",
      "«Rechazos de Calidad» los enseña todos, del más reciente al más antiguo, con su fecha, persona, motivo y comentarios. El título dice cuántos tienen cambios: pulse «Ver cambios» debajo de cada uno para ver cada dato antes y después, quién lo cambió y cuándo.",
      "«Envíos al RAC» enseña cada vuelta, de la última a la primera, con su resultado, sus fechas, la persona y los comentarios.",
      "Si la solicitud está rechazada, un aviso al principio dice cuándo, quién y por qué.",
      "Con el perfil Técnico también puede abrir, con su enlace, una solicitud que no esté en su lista.",
      "La ficha es solo de consulta. Todavía no están disponibles los adjuntos, tampoco los documentos de un estado o de un envío al RAC, ni los datos específicos de las concesiones y desviaciones.",
    ],
    revisado: {
      "src/web/solicitudes/FichaSolicitud.tsx": "55f9eead3fdf",
      "src/web/solicitudes/Resumen.tsx": "bb8079103c27",
      "src/web/solicitudes/Requisitos.tsx": "04e4c5e2f2c7",
      "src/web/solicitudes/Datos.tsx": "dba9bce26dd4",
      "src/web/solicitudes/campos.tsx": "1a883a195246",
      "src/web/solicitudes/Historial.tsx": "5c00a57b1a21",
    },
  },
  {
    id: "buscar-peticiones",
    titulo: "Buscar peticiones de sub-suministradores",
    resumen: "Cómo usar la lista de peticiones y sus filtros.",
    categoria: "como-hacer",
    rutas: ["/peticiones"],
    palabrasClave: [
      "peticiones",
      "sub-suministrador",
      "subcontratista",
      "expediente",
      "fecha de alta",
      "aprobada",
      "rechazada",
      "vinculada",
      "pendiente",
      "responsable",
    ],
    capturas: [
      captura(
        "peticiones.webp",
        "Lista de peticiones de sub-suministradores con los filtros a la izquierda y la tabla de resultados",
        "La lista de peticiones, con los filtros y el número de resultados.",
      ),
    ],
    pasos: [
      "Abra «Peticiones de sub-suministradores» en el menú lateral.",
      "Elija el sub-suministrador, el expediente u otro filtro: se aplican al momento y se suman. En una pantalla estrecha, pulse «Más filtros» para ver los demás.",
      "Para buscar por fecha de alta, escriba una fecha o las dos y pulse «Buscar». También se aplican al salir del campo. Los dos días cuentan.",
      "Pulse «Quitar filtros» para volver a la lista completa.",
      "Si hay más de una página, use «Anterior» y «Siguiente», debajo de la tabla.",
    ],
    contenido: [
      "Con cualquier perfil aparecen todas las peticiones, también las de expedientes de los que usted no es responsable. La lista empieza por las más recientes. «N/A» indica que falta el dato.",
      "«Resultado» es el de la evaluación interna: «Aprobada» o «Rechazada».",
      "«ID Solicitud» es el número interno de la solicitud de Condor vinculada a la petición. «Pendiente» indica que todavía no tiene ninguna. Con el filtro «Vinculación a Condor» puede ver solo las vinculadas o solo las pendientes.",
      "«Sub-suministrador» y «Expediente» solo ofrecen los que tienen alguna petición.",
      "Si la fecha desde es posterior a la fecha hasta, un aviso lo dice junto a las fechas y la lista no sale hasta que las corrija.",
      "Los filtros se guardan en la dirección de la página: puede recargarla, volver atrás o compartirla.",
      "Para ver una petición, pulse su fila. Mientras está abierta, los filtros quedan en el botón «Filtros». Con la tecla Escape se vuelven a recoger.",
      "La lista es solo de consulta. Todavía no se puede registrar una petición nueva.",
    ],
    revisado: {
      "src/web/PanelFiltros.tsx": "577221f1c6ac",
      "src/web/peticiones/PaginaPeticiones.tsx": "84d08fe1c849",
      "src/web/peticiones/FiltrosPeticiones.tsx": "369cbcbfca21",
      "src/web/peticiones/TablaPeticiones.tsx": "0226a32a42a5",
    },
  },
  {
    id: "consultar-peticion",
    titulo: "Consultar una petición de sub-suministrador",
    resumen: "Cómo abrir la ficha de una petición, su solicitud y su expediente.",
    categoria: "como-hacer",
    rutas: ["/peticiones/:id"],
    palabrasClave: [
      "peticiones",
      "ficha",
      "sub-suministrador",
      "cadena de contratacion",
      "documento original",
      "solicitud vinculada",
      "expediente",
      "pendiente",
      "enlace",
    ],
    capturas: [
      captura(
        "peticion.webp",
        "Ficha de una petición de sub-suministrador junto a la lista, con sus datos y el botón «Ver expediente»",
        "La ficha de una petición, a la derecha de la lista.",
      ),
    ],
    pasos: [
      "En la lista de peticiones, pulse la fila que quiera ver. Con el teclado, sitúese en su expediente y pulse Intro.",
      "Pulse el número de «ID Solicitud» para abrir la solicitud vinculada. Para volver a la petición, vuelva atrás.",
      "Pulse «Ver expediente» para consultar los datos de su expediente.",
      "Para compartir la ficha, copie la dirección de la página. También puede abrir la fila en otra pestaña.",
      "Pulse «Cerrar la ficha», o vuelva atrás, para seguir en la lista con los mismos filtros.",
    ],
    contenido: [
      "En una pantalla ancha, la ficha sale a la derecha de la lista. En una más estrecha, ocupa toda la página. Con cualquier perfil puede abrir todas las peticiones.",
      "«Cadena de contratación» enseña las empresas en orden, separadas por flechas, desde la primera hasta la del grupo. Si hay varias cadenas, salen en una lista numerada. «N/A» indica que falta el dato.",
      "«ID Solicitud» es el número interno de la solicitud de Condor vinculada. «Pendiente» indica que todavía no tiene ninguna.",
      "Si la petición no se abre porque falta su expediente, un aviso lo dice, aunque salga en la lista.",
      "La ficha es solo de consulta. De «Documento original» enseña el nombre, pero todavía no se puede descargar. Tampoco se puede cambiar la petición, vincularla a una solicitud ni eliminarla.",
    ],
    revisado: {
      "src/web/peticiones/FichaPeticion.tsx": "e188c16a9ef4",
      "src/web/peticiones/DatosPeticion.tsx": "7b5879e83342",
      "src/web/Campos.tsx": "9c41e31b0422",
    },
  },
  {
    id: "consultar-expediente",
    titulo: "Consultar un expediente",
    resumen: "Cómo ver los datos del expediente de una petición.",
    categoria: "como-hacer",
    rutas: ["/expedientes/:id"],
    palabrasClave: [
      "expediente",
      "ficha",
      "contratistas",
      "subcontratistas",
      "rac",
      "responsable",
      "contrato",
      "garantia",
      "fechas",
    ],
    capturas: [
      captura(
        "expediente.webp",
        "Ficha de un expediente de Condor con sus códigos, empresas, personas responsables y fechas",
        "La ficha de un expediente.",
      ),
    ],
    pasos: [
      "Abra una petición de sub-suministrador y pulse «Ver expediente».",
      "Pulse «Volver a la petición» para seguir donde estaba. Si ha entrado con un enlace, el botón es «Ir a las peticiones».",
      "Para compartir la ficha, copie la dirección de la página.",
    ],
    contenido: [
      "Enseña el título, los códigos, las empresas, el responsable técnico, el de calidad, el RAC y las fechas del contrato y de la garantía. «N/A» indica que falta el dato.",
      "Con los perfiles Administrador y Calidad puede abrir los expedientes con PECAL y los que tienen alguna petición. Con Técnico, solo los que tienen alguna petición. Si no puede abrirlo, el aviso es el mismo que si no existiera.",
      "La ficha es solo de consulta. Todavía no se pueden buscar expedientes ni abrir esta ficha desde una solicitud.",
    ],
    revisado: {
      "src/web/expedientes/PaginaExpediente.tsx": "966a2c451fa4",
      "src/web/expedientes/DatosExpediente.tsx": "11d30f603ba4",
      "src/web/Campos.tsx": "9c41e31b0422",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en Condor",
    resumen: "Qué perfiles acceden a la aplicación: Administrador, Calidad y Técnico.",
    categoria: "explicacion",
    rutas: ["/", "/ayuda"],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "administrador",
      "calidad",
      "tecnico",
      "lanzadera",
    ],
    contenido: [
      "El acceso a Condor se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación distingue tres perfiles: «Administrador» (acceso completo, incluida «Administración»), «Calidad» (todas las solicitudes) y «Técnico» (en su lista, las solicitudes de los expedientes de los que es responsable). Los tres ven todas las «Peticiones de sub-suministradores».",
      "Los tres perfiles acceden a la ayuda integrada y a los módulos comunes de «Catálogo de funciones» y «Mejoras y propuestas».",
      "En esta primera fase, el acceso viendo o actuando como otra persona no está disponible: salga antes de ese modo en la Lanzadera para entrar en Condor.",
    ],
    revisado: {
      "src/web/App.tsx": "ffaa18f837b2",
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
      "src/web/PaginaAyuda.tsx": "775d3edd3f9d",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

export const NOVEDADES_CONDOR: readonly NovedadAyuda[] = [
  {
    fecha: "2027-01",
    titulo: "Ficha de la petición y de su expediente",
    resumen:
      "Ya puede abrir una petición desde la lista y, desde ella, su solicitud vinculada y su expediente.",
  },
  {
    fecha: "2027-01",
    titulo: "Datos específicos de la solicitud",
    resumen:
      "La ficha ya enseña los datos propios de las propuestas de cambio, en sus seis pestañas.",
  },
  {
    fecha: "2027-01",
    titulo: "Peticiones de sub-suministradores",
    resumen: "Ya puede buscar y filtrar todas las peticiones, con cualquier perfil.",
  },
  {
    fecha: "2027-01",
    titulo: "Historial de la solicitud",
    resumen:
      "La ficha ya enseña el tiempo en cada estado, los rechazos de Calidad con sus cambios y los envíos al RAC.",
  },
  {
    fecha: "2027-01",
    titulo: "Ficha de la solicitud",
    resumen: "Ya puede abrir una solicitud desde la lista y ver su resumen y sus requisitos.",
  },
  {
    fecha: "2027-01",
    titulo: "Lista de solicitudes",
    resumen: "Ya puede buscar y filtrar las solicitudes, y ver solo sus tareas pendientes.",
  },
  {
    fecha: "2026-12",
    titulo: "Armazón inicial de Condor con ayuda integrada",
    resumen:
      "Ya dispone del acceso desde la Lanzadera, la cabecera corporativa con modo oscuro compartido, el menú adaptado por perfil y el Centro de Ayuda.",
  },
];

export function soporteCondor(tablero: boolean): SoporteAyuda {
  return {
    canal: "Mejoras y propuestas",
    indicaciones: tablero
      ? "Para avisar de un fallo o proponer una mejora, regístrela en el tablero de mejoras y propuestas indicando en qué pantalla estaba y qué esperaba ver."
      : "Para avisar de un fallo o proponer una mejora, comuníquelo a quien administra Condor indicando en qué pantalla estaba y qué esperaba ver.",
    ...(tablero
      ? {
          enlacePropuestas: {
            destino: "/desarrollo/tareas/condor",
            texto: "Abrir el tablero de mejoras y propuestas",
          },
        }
      : {}),
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/", "Inicio"],
  ["/solicitudes", "Solicitudes"],
  ["/solicitudes/:id", "Ficha de la solicitud"],
  ["/peticiones", "Peticiones de sub-suministradores"],
  ["/peticiones/:id", "Ficha de la petición"],
  ["/expedientes/:id", "Ficha del expediente"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaCondor(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Condor";
}
