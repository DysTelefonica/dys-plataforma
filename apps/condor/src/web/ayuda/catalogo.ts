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
    id: "guia-general",
    titulo: "Qué es Condor y cómo avanza una solicitud",
    resumen:
      "Guía general: para qué sirve, los tipos de solicitud, sus estados y quién actúa en cada uno.",
    categoria: "explicacion",
    rutas: ["/"],
    palabrasClave: [
      "manual",
      "guia",
      "tipos",
      "estados",
      "flujo",
      "pre-registro",
      "registro",
      "desarrollo tecnico",
      "modificacion",
      "validacion",
      "revision",
      "formalizacion",
      "aprobada",
      "rechazado",
      "devolver",
      "reiniciar",
      "subcontratista",
      "peticiones",
    ],
    contenido: [
      "Condor reúne las propuestas de cambio, las concesiones y las desviaciones de los expedientes. Cada una es una solicitud, con sus datos, sus documentos y su historial, desde que se crea hasta que se aprueba o se rechaza.",
      "Por ahora, aquí solo se consulta: todavía no se puede crear ni cambiar una solicitud, hacerla avanzar ni registrar una petición. Lo que falta sale donde se usará, con «Próximamente». Esta guía explica qué significa cada estado y quién actúa en él.",
      "Hay cuatro tipos de solicitud: «Propuesta de Cambio», «Concesión/Desviación», «Propuesta de Cambio de subcontratista» y «Concesión/Desviación de subcontratista». Los dos de subcontratista son para los expedientes en los que Telefónica no es el contratista principal.",
      "Una solicitud pasa por ocho estados, en este orden. Donde dice Calidad, también puede actuar un Administrador.",
      "1. «PREREGISTRO». Calidad crea la solicitud para un expediente y rellena los datos generales. Al guardarlos, pasa al estado siguiente.",
      "2. «REGISTRO». Calidad revisa el alcance y asigna la tarea al Técnico.",
      "3. «DESARROLLO TÉCNICO». El Técnico completa «Detalle y descripción» y «Motivos», y envía la solicitud a Calidad. Si esa parte ya está completa, también puede hacerla avanzar Calidad.",
      "4. «MODIFICACIÓN». Calidad revisa la parte técnica y completa «Aprobación del suministrador» y «RAC». Después la acepta o la devuelve al Técnico.",
      "5. «VALIDACIÓN». Calidad genera el borrador en Word y anota la fecha en que se envía al RAC.",
      "6. «REVISIÓN». Se espera la respuesta del RAC, y Calidad la registra. Si lo aprueba sin comentarios, la solicitud avanza. Si tiene comentarios, vuelve a «VALIDACIÓN» para preparar otra versión.",
      "7. «FORMALIZACIÓN». Calidad genera el PDF para la firma y adjunta el documento firmado. Con él, la solicitud se aprueba.",
      "8. «APROBADA». La solicitud queda cerrada.",
      "Devolver no es rechazar. En «MODIFICACIÓN», Calidad puede devolver la solicitud a «DESARROLLO TÉCNICO» con un motivo. El Técnico tiene que cambiar la parte técnica antes de enviarla otra vez.",
      "Calidad también puede reiniciar un estado, desde «DESARROLLO TÉCNICO» hasta «FORMALIZACIÓN»: la solicitud vuelve al anterior y se borran datos o documentos del que se reinicia.",
      "«Rechazado» es para la solicitud que no sigue adelante. Calidad puede rechazarla desde cualquiera de los ocho estados, también desde «APROBADA», con un motivo y una fecha. Desde entonces solo se puede consultar. Si Calidad deshace el rechazo, vuelve al estado en el que estaba y se borran el motivo, la fecha y el dictamen del RAC.",
      "Las peticiones de sub-suministradores van aparte. Calidad registra cada una con su expediente, su documento original y el resultado de la evaluación interna: «Aprobada» o «Rechazada». El Técnico solo las consulta.",
      "De una petición aprobada puede salir una solicitud del mismo expediente, que será una «Propuesta de Cambio» o una «Concesión/Desviación». También se puede vincular a una que ya exista. Cada petición tiene como mucho una solicitud, y cada solicitud, una petición. Si la petición se rechaza, hay que avisar al sub-suministrador fuera de Condor.",
      "Para seguir: «Buscar solicitudes» explica la lista y las tareas pendientes; «Consultar una solicitud», su ficha, sus requisitos y su historial; «Buscar peticiones de sub-suministradores» y «Consultar una petición de sub-suministrador», las peticiones; y «Perfiles y acceso en Condor», qué ve cada perfil.",
    ],
    revisado: {
      "src/web/solicitudes/FichaSolicitud.tsx": "b1118f6220ef",
      "src/web/peticiones/FichaPeticion.tsx": "b61394872f18",
    },
  },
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
        "La pantalla «Inicio», con el menú lateral y las secciones de su perfil.",
      ),
    ],
    pasos: [
      "Use el menú lateral o las tarjetas de «Inicio» para abrir una sección. «Tareas pendientes» abre la misma lista que «Solicitudes» («Mis solicitudes» con el perfil Técnico), pero solo con lo pendiente. El número de al lado dice cuántas son.",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "En «Inicio» están las secciones de Condor para su perfil. Ya puede abrir la lista de solicitudes, las tareas pendientes y las peticiones de sub-suministradores.",
      "Con el perfil Administrador, «Administración» tiene además el «Registro de cambios», el «Registro de errores» y «Expedientes», la búsqueda de expedientes con PECAL.",
      "El número de «Tareas pendientes», en el menú y en «Inicio», es el total de la lista que abre: lo pendiente para su perfil. Se actualiza al cambiar de pantalla, al volver a la pestaña y al pulsar «Buscar» en la lista. Si no hay ninguno, es que no tiene tareas pendientes o que no se han podido contar: abra la lista para comprobarlo.",
      "Las demás secciones se activarán de forma progresiva. Lo que todavía no se puede hacer sale donde se usará, con «Próximamente». Por ejemplo, «Nueva solicitud», para Administrador y Calidad, enseña cómo será su pantalla.",
    ],
    revisado: {
      "src/web/pendientes/Pendientes.tsx": "e8b633c9db8b",
      "src/web/Inicio.tsx": "6aaa9b8cf1e7",
      "src/web/Menu.tsx": "e8d6bd878d34",
      "src/web/ContadorPendientes.tsx": "598dac6eaf12",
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
      "Con Administrador y Calidad, encima de la lista salen, con «Próximamente», «Nueva solicitud», la elección de su expediente, la No Conformidad asociada y el cambio del número de orden. Todavía no se puede crear una solicitud, pero cada una enseña cómo será su pantalla.",
      "Los filtros se guardan en la dirección de la página: puede recargarla, volver atrás o compartirla.",
      "Para ver una solicitud, pulse su fila. Mientras está abierta, los filtros quedan en el botón «Filtros». Con la tecla Escape se vuelven a recoger.",
    ],
    revisado: {
      "src/web/PanelFiltros.tsx": "577221f1c6ac",
      "src/web/solicitudes/PaginaSolicitudes.tsx": "7b28d6bd01db",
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
      "adjuntos",
      "documentos",
      "descargar",
      "sub-suministrador",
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
      "Las fases salen una debajo de otra. Pulse la lupa de una fase terminada para ver cuándo empezó y terminó, quién la cerró y sus documentos.",
      "En el panel, «Ver Ficha Resumen», «Ver Tiempos», «Visor de Adjuntos» y «Ver Datos» llevan a su parte de la ficha.",
      "En «Datos específicos», pulse una pestaña para ver sus datos. Con el teclado, sitúese en la pestaña elegida y use las flechas, Inicio o Fin.",
      "Pulse el título de «Datos específicos», de una parte del historial o de «Adjuntos» para abrirla o cerrarla. Con el teclado, sitúese en él y pulse Intro o Espacio. En una pantalla estrecha empiezan cerradas.",
      "En «Adjuntos», pulse el nombre de un documento para descargarlo. En el detalle de una fase pulse «Abrir Word» y, en la lista de envíos al RAC, «[Word]», donde los haya.",
      "Pulse «Cerrar la ficha», o vuelva atrás, para seguir en la lista con los mismos filtros.",
    ],
    contenido: [
      "En una pantalla ancha, la ficha sale a la derecha de la lista, y los filtros se recogen en el botón «Filtros», encima de la lista, que dice cuántos hay puestos. Púlselo para verlos o cambiarlos. En una pantalla más estrecha, la ficha ocupa toda la página.",
      "«Resumen» enseña el tipo, las fechas, el expediente, las empresas, las personas responsables y el tiempo de ciclo, que cuenta los días (d), las horas (h) y los minutos (m) desde que se creó. «En curso» indica que sigue abierta. «N/A» indica que falta el dato.",
      "El panel dice el «Estado actual» y reúne los accesos. En una pantalla estrecha sale encima de las fases.",
      "La línea de fases las enseña en orden, cada una con una frase: las terminadas con una marca de hecho, la actual en verde y con una flecha, y las que no se han alcanzado en gris. Mientras Calidad revisa una corrección, la actual lleva un lápiz. Si la solicitud está rechazada, termina en «Rechazado» y no sale la aprobación.",
      "Solo la fase actual enseña lo que pide, con una marca si está cumplido y un aspa si no. Debajo están sus botones y, separado, «RESET FASE». «Avanzar» solo sale cuando la solicitud tiene lo que pide la fase siguiente. Si Calidad la ha devuelto a desarrollo técnico, «Ver Motivos Rechazo» enseña el motivo y «Ver cambios», lo que se ha cambiado desde entonces.",
      "En el panel, los botones que no corresponden a la fase o a su perfil salen en gris y sin «Próximamente».",
      "La lupa de una fase terminada enseña cuándo empezó y terminó la última vez, cuánto tiempo ha estado en total, quién la cerró y los ciclos: los rechazos de Calidad en desarrollo técnico y modificación, y la última vuelta con el RAC en validación y revisión.",
      "«Datos específicos» enseña los datos propios del tipo de solicitud en seis pestañas: «General», «Detalle y descripción», «Motivos», «Aprobación del suministrador», «RAC» y «Autoridad competente». Se abre en la que corresponde al estado actual.",
      "En esas pestañas, «Sí» y «No» dicen si cada casilla está marcada. Si lo guardado no es una de las opciones previstas, lo dice y enseña el texto guardado. «Sin contestar» indica que nadie ha respondido todavía. «Aplica» es «Sí» cuando esa firma tiene nombre.",
      "Si todavía no hay datos específicos guardados, un aviso lo dice: los valores de «General» son entonces una propuesta que calcula la aplicación.",
      "Si Calidad ha rechazado la solicitud y está en modificación, sus comentarios salen en «Datos específicos», encima de las pestañas.",
      "«Ver Tiempos» abre «Tiempos por Fase (Acumulado)»: el tiempo que la solicitud ha estado en cada estado, sumando todas las veces, y el tiempo total de ciclo.",
      "«Rechazos de Calidad» los enseña todos, del más reciente al más antiguo, con su fecha, persona, motivo y comentarios. Está en la lupa de modificación o, mientras no se ha terminado, en la fase actual. El título dice cuántos tienen cambios: pulse «Ver cambios» debajo de cada uno para ver cada dato antes y después, quién lo cambió y cuándo.",
      "«Envíos al RAC» enseña cada vuelta, de la última a la primera, con su resultado, sus fechas, la persona y los comentarios. Está en la lupa de validación y en la de revisión, como «Hitos RAC». En esas fases, mientras son la actual, se abre con «Ver historial de validación y revisión».",
      "«Adjuntos» enseña los documentos de la solicitud, del más reciente al más antiguo, con su nombre, su tipo, su etapa y su descripción. El título dice cuántos hay. «Sin nombre» indica que no se guardó el nombre del fichero: ese no se puede descargar.",
      "Los documentos no se abren en la página: se guardan en su equipo, como cualquier descarga del navegador. Si no se puede descargar uno, un aviso junto a él explica el motivo. Púlselo otra vez para volver a intentarlo.",
      "Si la solicitud viene de una petición de sub-suministrador, lo dice al principio. Pulse «Ver solicitud SUB» para abrirla, o «Ver documento original» para guardar su documento.",
      "Si la solicitud está rechazada, un aviso al principio dice cuándo, quién y por qué.",
      "Con el perfil Técnico también puede abrir, con su enlace, una solicitud que no esté en su lista.",
      "La ficha es solo de consulta. Las acciones que todavía no están, como hacer avanzar la solicitud, rechazarla, guardar sus datos o añadir y eliminar adjuntos, salen con «Próximamente». Las que dicen «Ver la pantalla» enseñan cómo será; las demás no hacen nada al pulsarlas. Aparecen según la fase y su perfil; si hay una condición que la pantalla no comprueba, la dice al lado. Debajo de todo, «Sin pulsar nada» reúne los correos que la aplicación enviará sola.",
    ],
    revisado: {
      "src/web/solicitudes/FichaSolicitud.tsx": "b1118f6220ef",
      "src/web/solicitudes/Resumen.tsx": "6ffc6b328807",
      "src/web/solicitudes/Requisitos.tsx": "2e3978c797c4",
      "src/web/solicitudes/FaseActual.tsx": "1fce52c992c1",
      "src/web/solicitudes/Fases.tsx": "52d0153cb3cd",
      "src/web/solicitudes/Panel.tsx": "c293ea983f8c",
      "src/web/solicitudes/Datos.tsx": "b1e9854df711",
      "src/web/solicitudes/campos.tsx": "29b585c8adba",
      "src/web/solicitudes/Historial.tsx": "8d2147b1d26d",
      "src/web/solicitudes/Adjuntos.tsx": "78c85538be96",
      "src/web/Descargar.tsx": "6abc460aed24",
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
      "La lista es solo de consulta. Todavía no se puede registrar una petición nueva: Administrador y Calidad ven «Nueva petición» con «Próximamente», que enseña cómo será su pantalla.",
    ],
    revisado: {
      "src/web/PanelFiltros.tsx": "577221f1c6ac",
      "src/web/peticiones/PaginaPeticiones.tsx": "76156dea7c1f",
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
      "descargar",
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
      "Pulse el nombre de «Documento original» para descargarlo.",
      "Pulse «Ver expediente» para consultar los datos de su expediente.",
      "Para compartir la ficha, copie la dirección de la página. También puede abrir la fila en otra pestaña.",
      "Pulse «Cerrar la ficha», o vuelva atrás, para seguir en la lista con los mismos filtros.",
    ],
    contenido: [
      "En una pantalla ancha, la ficha sale a la derecha de la lista. En una más estrecha, ocupa toda la página. Con cualquier perfil puede abrir todas las peticiones.",
      "«Cadena de contratación» enseña las empresas en orden, separadas por flechas, desde la primera hasta la del grupo. Si hay varias cadenas, salen en una lista numerada. «N/A» indica que falta el dato.",
      "«ID Solicitud» es el número interno de la solicitud de Condor vinculada. «Pendiente» indica que todavía no tiene ninguna.",
      "Si la petición no se abre porque falta su expediente, un aviso lo dice, aunque salga en la lista.",
      "El documento original se guarda en su equipo, como cualquier descarga del navegador. Si no se puede descargar, un aviso junto a él explica el motivo.",
      "La ficha es solo de consulta. Todavía no se puede cambiar la petición ni su documento, vincularla a una solicitud, quitarle la vinculada, dar de alta la solicitud ni eliminarla. Administrador y Calidad ven esas acciones con «Próximamente»: cada una enseña la pantalla en la que estará.",
    ],
    revisado: {
      "src/web/peticiones/FichaPeticion.tsx": "b61394872f18",
      "src/web/peticiones/DatosPeticion.tsx": "ebc6e7dfd702",
      "src/web/Descargar.tsx": "6abc460aed24",
      "src/web/Campos.tsx": "9c41e31b0422",
    },
  },
  {
    id: "buscar-expedientes",
    titulo: "Buscar expedientes con PECAL",
    resumen: "Cómo usar la búsqueda de expedientes y abrir su ficha.",
    categoria: "como-hacer",
    rutas: ["/expedientes"],
    roles: ["administrador"],
    palabrasClave: [
      "administracion",
      "expedientes",
      "pecal",
      "codigo",
      "nemotecnico",
      "palabra clave",
      "responsable",
      "rac",
      "filtros",
    ],
    capturas: [
      captura(
        "expedientes.webp",
        "Búsqueda de expedientes con PECAL, con los filtros arriba y la tabla de resultados debajo",
        "La búsqueda de expedientes, con sus filtros y el número de resultados.",
      ),
    ],
    pasos: [
      "En el menú lateral, dentro de «Administración», abra «Expedientes».",
      "Escriba en «Palabra clave» parte del código o del nemotécnico y pulse «Buscar». Si escribe varias palabras, busca los expedientes que las tienen todas.",
      "Elija el responsable de calidad o el responsable técnico: se aplican al momento y se suman.",
      "Pulse un expediente para abrir su ficha. Con el teclado, sitúese en su código y pulse Intro.",
      "En la ficha, pulse «Volver a la búsqueda» para seguir con los mismos filtros.",
      "Pulse «Quitar filtros» para volver a la lista completa.",
    ],
    contenido: [
      "Solo aparecen los expedientes con PECAL, del número interno más alto al más bajo. «N/A» indica que falta el dato.",
      "«Resp. Técnico» es el jefe de proyecto. Si un expediente tiene varios, el filtro «Responsable técnico» lo encuentra por cualquiera de ellos, pero la lista enseña siempre el mismo, que puede no ser el que ha elegido. Si tiene varios RAC, enseña también uno solo.",
      "Si hay más de una página, use «Anterior» y «Siguiente», debajo de la tabla.",
      "Los filtros se guardan en la dirección de la página: puede recargarla, volver atrás o compartirla.",
      "La búsqueda es solo de consulta.",
    ],
    revisado: {
      "src/web/expedientes/PaginaExpedientes.tsx": "fea6c73fd1f1",
      "src/web/expedientes/FiltrosExpedientes.tsx": "501ea536e0b2",
      "src/web/expedientes/TablaExpedientes.tsx": "9b7ee37a16ec",
    },
  },
  {
    id: "consultar-expediente",
    titulo: "Consultar un expediente",
    resumen: "Cómo abrir la ficha de un expediente y qué enseña.",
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
      "Abra una petición de sub-suministrador y pulse «Ver expediente». Con el perfil Administrador también puede buscarlo en «Administración», dentro de «Expedientes».",
      "Pulse «Volver a la petición» o «Volver a la búsqueda» para seguir donde estaba. Si ha entrado con un enlace, el botón es «Ir a las peticiones».",
      "Para compartir la ficha, copie la dirección de la página.",
    ],
    contenido: [
      "Enseña el título, los códigos, las empresas, el responsable técnico, el de calidad, el RAC y las fechas del contrato y de la garantía. «N/A» indica que falta el dato.",
      "Con los perfiles Administrador y Calidad puede abrir los expedientes con PECAL y los que tienen alguna petición. Con Técnico, solo los que tienen alguna petición. Si no puede abrirlo, el aviso es el mismo que si no existiera.",
      "La ficha es solo de consulta. Todavía no se puede abrir desde una solicitud.",
    ],
    revisado: {
      "src/web/expedientes/PaginaExpediente.tsx": "dd584edca7c5",
      "src/web/expedientes/DatosExpediente.tsx": "a4923d151bc5",
      "src/web/Campos.tsx": "9c41e31b0422",
    },
  },
  {
    id: "consultar-registros",
    titulo: "Consultar los registros de cambios y de errores",
    resumen: "Cómo buscar en los dos registros, ver una línea entera y copiar sus textos.",
    categoria: "como-hacer",
    rutas: ["/registros/cambios", "/registros/errores"],
    roles: ["administrador"],
    palabrasClave: [
      "administracion",
      "registro de cambios",
      "registro de errores",
      "auditoria",
      "log",
      "usuario",
      "tabla",
      "modulo",
      "procedimiento",
      "suplantado",
      "copiar",
    ],
    capturas: [
      captura(
        "registros.webp",
        "Registro de cambios de Condor con los filtros arriba y la tabla de cambios debajo",
        "El registro de cambios, con sus filtros y el número de resultados.",
      ),
    ],
    pasos: [
      "En el menú lateral, dentro de «Administración», abra «Registro de cambios» o «Registro de errores».",
      "Elija el usuario y la tabla, o el usuario y el módulo: se aplican al momento y se suman.",
      "En los cambios, escriba el «ID Registro»; en los errores, parte del nombre del procedimiento. Después pulse «Buscar».",
      "Pulse una línea para ver su detalle. Con el teclado, sitúese en su fecha y pulse Intro.",
      "Para copiar un texto largo entero, sitúese en su cuadro, pulse Ctrl+A y después Ctrl+C. Se copia con sus saltos de línea.",
      "Pulse «Cerrar», o la tecla Escape, para volver a la lista. «Quitar filtros» la deja completa.",
    ],
    contenido: [
      "Los dos registros empiezan por lo más reciente. «N/A» indica que falta el dato, y «…», que el texto sigue en el detalle.",
      "«ID Registro» es el número interno de la fila que se cambió, dentro de su tabla. Si no es un número válido, un aviso lo dice junto al campo y la lista no sale hasta que lo corrija.",
      "«Suplantado por» es la persona que actuaba en nombre del usuario. En los errores puede faltar aunque la hubiera, porque no siempre se guardó.",
      "Los registros pueden contener datos personales y rutas internas: revise el texto antes de copiarlo fuera de Condor.",
      "Los filtros se guardan en la dirección de la página: puede recargarla, volver atrás o compartirla. El detalle no tiene dirección propia.",
      "Los registros son solo de consulta. Debajo, «Sin pulsar nada» anuncia lo que la aplicación todavía no anota por sí sola.",
    ],
    revisado: {
      "src/web/registros/PaginaRegistro.tsx": "c03a85184de1",
      "src/web/registros/FiltrosRegistro.tsx": "21c3fbb922da",
      "src/web/registros/TablaRegistro.tsx": "770b6eb35863",
      "src/web/registros/DetalleRegistro.tsx": "a21de1e69735",
    },
  },
  {
    id: "pantallas-proximamente",
    titulo: "Pantallas que todavía no están disponibles",
    resumen: "Qué enseña una pantalla con el aviso «Próximamente» y cómo volver.",
    categoria: "explicacion",
    rutas: ["/pantallas/:clave"],
    palabrasClave: [
      "proximamente",
      "pendiente",
      "ver la pantalla",
      "señalado",
      "nueva solicitud",
      "nueva peticion",
      "rechazar",
    ],
    contenido: [
      "Las acciones marcadas como «Próximamente» todavía no están disponibles. Las que dicen «Ver la pantalla» llevan a la pantalla en la que estarán, con la acción señalada.",
      "Esa pantalla enseña cómo será: sus campos, listas y botones. No se puede escribir en ella ni enseña datos. Solo funcionan los botones que abren otra pantalla.",
      "«Volver a…» regresa a donde estaba. Si la pantalla se abre como ventana, se cierra con «Cerrar» o con la tecla Esc.",
      "Cada perfil ve solo las pantallas de lo que podrá hacer. El Técnico solo ve la de los comentarios del RAC.",
    ],
    revisado: {
      "src/web/PaginaPantalla.tsx": "cc9a694c85dd",
      "src/web/PaginaPendiente.tsx": "14b741ecb650",
      "src/web/pendientes/destinos.ts": "95038e9d479d",
      "src/web/pendientes/Pendientes.tsx": "e8b633c9db8b",
      "src/web/pendientes/pantallas.json": "9a88bc497346",
    },
  },
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en Condor",
    resumen: "Qué perfiles acceden a la aplicación: Administrador, Calidad y Técnico.",
    categoria: "explicacion",
    rutas: ["/", "/expedientes", "/registros/cambios", "/registros/errores", "/ayuda"],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "administrador",
      "calidad",
      "tecnico",
      "lanzadera",
      "ver como",
      "actuar como",
      "suplantacion",
      "solo lectura",
    ],
    contenido: [
      "El acceso a Condor se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación distingue tres perfiles: «Administrador» (todas las solicitudes y, en «Administración», los registros de cambios y de errores y la búsqueda de expedientes, que los demás perfiles no pueden abrir), «Calidad» (todas las solicitudes) y «Técnico» (en su lista, las solicitudes de los expedientes de los que es responsable). Los tres ven todas las «Peticiones de sub-suministradores».",
      "Los tres perfiles acceden a la ayuda integrada y a los módulos comunes de «Catálogo de funciones» y «Mejoras y propuestas».",
      "Quien administra la Lanzadera puede entrar en Condor con «Ver como» o «Actuar como» otra persona. Ese modo se empieza y se termina en la Lanzadera, no en Condor, y cada consulta queda registrada con las dos personas.",
      "Mientras dura, una franja fija dice, en todas las pantallas, a quién se ve o en nombre de quién se actúa, y quién es de verdad. El menú, las listas y la ayuda son los del perfil de esa persona. «Ver como» es de solo lectura.",
      "Para volver a su sesión, pulse «Salir desde la Lanzadera» en la franja y, ya en la Lanzadera, pulse «Salir».",
      "Si al entrar así un aviso dice que no se puede, es que esa instalación de Condor no tiene base de datos donde registrarlo: salga antes de ese modo en la Lanzadera.",
    ],
    revisado: {
      "src/web/App.tsx": "3cb185a6cc43",
      "src/web/Banner.tsx": "9f73378cd79f",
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
    titulo: "Todo lo que tendrá Condor, a la vista",
    resumen:
      "Las acciones y las pantallas que faltan se ven ya en su sitio, marcadas como «Próximamente».",
  },
  {
    fecha: "2027-01",
    titulo: "Guía general de Condor",
    resumen:
      "La ayuda ya explica para qué sirve Condor, los tipos de solicitud, sus estados y quién actúa en cada uno.",
  },
  {
    fecha: "2027-01",
    titulo: "«Ver como» y «Actuar como»",
    resumen:
      "Quien administra la Lanzadera ya puede entrar en Condor como otra persona. Una franja lo dice en todas las pantallas.",
  },
  {
    fecha: "2027-01",
    titulo: "Búsqueda de expedientes con PECAL",
    resumen: "Con el perfil Administrador ya puede buscarlos, filtrarlos y abrir su ficha.",
  },
  {
    fecha: "2027-01",
    titulo: "Adjuntos y descargas",
    resumen:
      "Ya puede ver los adjuntos de una solicitud y descargar sus documentos, los del historial y el original de una petición.",
  },
  {
    fecha: "2027-01",
    titulo: "Número de tareas pendientes",
    resumen: "El menú y el inicio ya dicen cuántas tareas pendientes tiene.",
  },
  {
    fecha: "2027-01",
    titulo: "Registros de cambios y de errores",
    resumen:
      "Con el perfil Administrador ya puede consultarlos, filtrarlos y ver cada línea entera.",
  },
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
      "La ficha ya enseña los datos propios de cada tipo de solicitud, en sus seis pestañas.",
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
  ["/expedientes", "Expedientes"],
  ["/expedientes/:id", "Ficha del expediente"],
  ["/registros/cambios", "Registro de cambios"],
  ["/registros/errores", "Registro de errores"],
  ["/pantallas/:clave", "Próximamente"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaCondor(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Condor";
}
