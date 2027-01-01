import type { ArticuloAyuda, NovedadAyuda, SoporteAyuda } from "@dys/ui/ayuda";
import { coincideRutaAyuda } from "@dys/ui/ayuda";
import type { Me } from "../../shared/auth";

/** El perfil con el que se enseña la ayuda: el de la persona vista, también durante «Ver como» y «Actuar como». */
export type RolLanzadera = "persona" | "administrador";

export const ETIQUETAS_ROL: Record<RolLanzadera, string> = {
  persona: "Persona usuaria",
  administrador: "Administrador global",
};

/** `me` es siempre el de la persona vista: durante una suplantación, el de la persona suplantada. */
export const rolDeAyuda = ({ esAdmin }: Pick<Me, "esAdmin">): RolLanzadera =>
  esAdmin ? "administrador" : "persona";

export const FUENTE_RUTAS = {
  tipo: "react-router",
  archivo: "src/web/App.tsx",
  sinPermiso: [],
} as const;

export const EXCEPCION_PERFILES = {
  motivo:
    "La Lanzadera no tiene un campo rol en Me: el perfil sale de esAdmin (RolLanzadera) y las rutas de administración no lo declaran en App.tsx, sino que cada pantalla muestra SinAcceso. catalogo.test.ts comprueba cada ruta de App.tsx contra los dos perfiles.",
} as const;

const SOLO_ADMINISTRACION: readonly RolLanzadera[] = ["administrador"];

export const ARTICULOS_LANZADERA: readonly ArticuloAyuda<RolLanzadera>[] = [
  {
    id: "primeros-pasos",
    titulo: "Primeros pasos en la Lanzadera",
    resumen: "Cómo entrar, moverse por el menú y encontrar la ayuda.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: ["inicio", "entrar", "menu lateral", "aplicaciones", "ayuda", "atajo"],
    pasos: [
      "Inicie sesión con su correo electrónico y su contraseña. Si es la primera vez, elija antes su contraseña con el enlace de acceso que le haya hecho llegar quien administra la Lanzadera.",
      "En «Inicio» verá una tarjeta por cada una de sus aplicaciones. Pulse el nombre de una para abrirla; las que no tienen enlace todavía no se abren desde la Lanzadera.",
      "Para moverse, use el menú lateral: «Sus aplicaciones», «Mi cuenta» y, si administra la Lanzadera, «Administración».",
      "Pulse el botón de la interrogación de la cabecera, o la tecla «?», para ver la ayuda de la pantalla abierta. «Abrir Centro de Ayuda completo» o la entrada «Ayuda» del menú muestran todos los artículos.",
      "Al terminar, pulse «Cerrar sesión» en la cabecera, junto a su nombre.",
    ],
    contenido: [
      "La Lanzadera es la puerta de entrada a las aplicaciones de Defensa y Seguridad: le dice cuáles puede abrir y cuánto tiene pendiente en cada una. El detalle de cada tarea está en su aplicación.",
      "La tecla «?» no hace nada mientras escribe en un campo o con un cuadro de diálogo abierto. Si le estorba, desmarque en el pie del panel de ayuda la casilla que activa el atajo de teclado.",
    ],
    revisado: {
      "src/web/App.tsx": "a1cd86909588",
      "src/web/Cabecera.tsx": "9cb10c72feed",
      "src/web/Layout.tsx": "9c04ef4649af",
      "src/web/Lateral.tsx": "d9be38226a11",
    },
  },
  {
    id: "perfiles-y-permisos",
    titulo: "Perfiles y permisos",
    resumen: "Qué puede hacer una persona usuaria y qué añade la administración global.",
    categoria: "explicacion",
    rutas: ["/perfil", "/ayuda"],
    palabrasClave: ["perfiles", "roles", "permisos", "administrador global", "persona usuaria"],
    contenido: [
      "En la Lanzadera hay dos perfiles. La «Persona usuaria» entra, ve las aplicaciones en las que tiene permisos, consulta su perfil y cambia su contraseña. El «Administrador global», además, gestiona personas y permisos, consulta y modifica las fichas de las aplicaciones, revisa el historial de suplantaciones y puede ver la Lanzadera como otra persona. Ve todas las aplicaciones, tenga o no permisos guardados en ellas.",
      "Los permisos son por aplicación. Cada aplicación tiene seis casillas: «Tramita todas las funciones», «Calidad», «Economía», «Secretaría», «Técnico» y «Avisos de calidad». Qué permite cada una lo decide la propia aplicación. Sin ningún permiso, la persona entra en la Lanzadera pero no puede abrir ninguna aplicación; con solo «Avisos de calidad» tampoco.",
      "Las aplicaciones que no puede abrir aparecen en «Otras aplicaciones», marcadas «Sin acceso». Si abre una pantalla de administración sin serlo, la pantalla dice «Solo para personas administradoras». Para pedir un permiso, hable con quien administra la Lanzadera.",
      "Esta ayuda solo enseña lo que su perfil puede abrir. Que un artículo esté oculto no da ni quita ningún permiso: quien decide es el servidor.",
    ],
    revisado: {
      "src/web/Perfil.tsx": "87448de7991c",
      "src/web/SinAcceso.tsx": "2d9e0d015a91",
      "src/web/ficha.ts": "be33a26009cd",
      "src/server/menu.ts": "0401423402a1",
    },
  },
  {
    id: "iniciar-sesion",
    titulo: "Iniciar sesión",
    resumen: "Cómo entrar y qué hacer si no le deja.",
    categoria: "como-hacer",
    palabrasClave: [
      "entrar",
      "acceso",
      "login",
      "correo",
      "contrasena",
      "bloqueo",
      "bloqueada",
      "caducada",
    ],
    pasos: ["Escriba su «Correo electrónico» y su «Contraseña».", "Pulse «Entrar»."],
    contenido: [
      "Si el correo o la contraseña no son correctos, la pantalla dice «Correo o contraseña incorrectos.» sin indicar cuál de los dos falla. Compruebe las mayúsculas y vuelva a escribirlos.",
      "Tras cinco intentos fallidos seguidos desde la misma conexión, esa persona no puede entrar desde ella durante 15 minutos. La pantalla sigue diciendo «Correo o contraseña incorrectos.» aunque ya escriba la contraseña buena: espere y vuelva a intentarlo. Con muchos fallos de una misma persona desde varios sitios se bloquea la cuenta entera durante otros 15 minutos.",
      "Una cuenta desactivada o bloqueada recibe el mismo mensaje. Si ha olvidado la contraseña, lea «He olvidado mi contraseña»; si cree que su cuenta no debería estar desactivada, hable con quien administra la Lanzadera.",
      "La contraseña es la de la Lanzadera web, distinta de la de la Lanzadera anterior. Si la instalación tiene un plazo y la suya ha caducado, al pulsar «Entrar» aparece «Elija una contraseña nueva»: escríbala, repítala en «Repita la contraseña nueva» y pulse «Guardar y entrar». No hace falta volver a escribir la anterior. Con «Volver a iniciar sesión» no cambia nada. Si no recuerda la anterior, necesita un enlace de acceso.",
      "Si aparece un mensaje que dice que no se ha podido iniciar sesión, espere unos minutos y vuelva a intentarlo; si sigue, avise a quien administra la Lanzadera.",
      "La sesión se cierra sola tras 60 minutos sin actividad, y en todo caso a las 8 horas de haber entrado. Son los plazos habituales; la instalación puede tener otros.",
    ],
    revisado: {
      "src/web/Login.tsx": "fa485ee66b1e",
      "src/server/auth.ts": "a75fad7e8b73",
      "src/server/sesiones.ts": "1850f391e2b5",
    },
  },
  {
    id: "olvido-contrasena",
    titulo: "He olvidado mi contraseña",
    resumen: "Cómo pedir por correo un enlace para elegir una contraseña nueva.",
    categoria: "como-hacer",
    palabrasClave: [
      "olvido",
      "olvidado",
      "recuperar",
      "restablecer",
      "contrasena",
      "enlace",
      "correo",
    ],
    pasos: [
      "En la pantalla de iniciar sesión, pulse «He olvidado mi contraseña».",
      "Escriba su «Correo electrónico» y pulse «Enviar enlace».",
      "Abra el mensaje que reciba y siga el enlace: lleva a «Elija su contraseña».",
      "Para volver sin pedir nada, pulse «Volver a iniciar sesión».",
    ],
    contenido: [
      "El botón solo aparece en las instalaciones que tienen activado el envío del enlace por correo. Si no lo ve, pida el enlace a quien administra la Lanzadera.",
      "La respuesta es siempre la misma, tenga o no cuenta esa dirección: «Si hay una cuenta activa con ese correo, recibirá un mensaje con un enlace para elegir una contraseña nueva. Si no le llega en unos minutos, pídalo a quien administra la Lanzadera.» Revise también la carpeta de correo no deseado.",
      "Se envían como mucho tres mensajes por hora y cuenta, y cada enlace nuevo cancela el anterior. Las personas administradoras globales no reciben este correo.",
    ],
    revisado: {
      "src/web/Login.tsx": "fa485ee66b1e",
      "src/server/rutas-olvido.ts": "644dbf2b19cb",
      "src/server/enlace-correo.ts": "9da94c0852a8",
    },
  },
  {
    id: "elegir-contrasena-enlace",
    titulo: "Elegir su contraseña con el enlace de acceso",
    resumen: "Qué hacer cuando le han dado un enlace para fijar su contraseña.",
    categoria: "como-hacer",
    palabrasClave: [
      "enlace",
      "acceso",
      "primera vez",
      "contrasena",
      "elija su contrasena",
      "caducado",
    ],
    pasos: [
      "Abra el enlace que le hayan hecho llegar, por correo o a mano. Se abre «Elija su contraseña».",
      "Escriba su «Contraseña nueva» y repítala en «Repita la contraseña».",
      "Pulse «Guardar contraseña». Aparece «Contraseña guardada».",
      "Pulse «Ir al inicio de sesión» y entre con su correo y la contraseña que ha elegido.",
    ],
    contenido: [
      "El enlace solo sirve una vez y es válido 24 horas. La contraseña lleva entre 12 y 200 caracteres y no puede ser solo espacios. Evite palabras comunes, secuencias, repeticiones, su correo y el nombre de la aplicación: si es demasiado fácil de adivinar, la pantalla lo dice y puede elegir otra.",
      "Si ve «Enlace no válido», o el mensaje dice que el enlace no es válido o ha caducado, solicite uno nuevo a quien administra la Lanzadera. Al guardar la contraseña se cierran todas las sesiones abiertas de esa cuenta y usted recibe un aviso.",
    ],
    revisado: {
      "src/web/Acceso.tsx": "a5bc57670ef6",
      "src/server/enlaces.ts": "7229bf0c72d6",
      "src/shared/personas.ts": "e49d76de5971",
    },
  },
  {
    id: "inicio-y-totales",
    titulo: "El inicio, los totales y «Reintentar»",
    resumen:
      "Qué enseña cada tarjeta, de dónde sale la frase de totales y qué hacer si un número no se lee.",
    categoria: "referencia",
    rutas: ["/"],
    palabrasClave: [
      "inicio",
      "tarjetas",
      "totales",
      "pendientes",
      "urgentes",
      "reintentar",
      "ejemplo",
    ],
    pasos: [
      "Abra «Inicio». Cada tarjeta es una aplicación: pulse su nombre, o «Abrir», para entrar en ella.",
      "Si una tarjeta dice «Sin lectura», pulse «Reintentar» para volver a leer solo esa aplicación. Si dice «No disponible», «Reintentar» vuelve a pedir todos los números de ejemplo.",
    ],
    contenido: [
      "Cada tarjeta enseña los asuntos pendientes de una aplicación y, si los hay, cuántos son urgentes. «Al día» indica que no hay pendientes. Algunos números son los de todo el departamento y otros son los suyos: la frase que acompaña al número de cada tarjeta dice cuál es. Salen primero las tarjetas con más urgentes leídos de verdad; una tarjeta que falla o aún se lee conserva su sitio.",
      "La frase «Hay … pendientes en … aplicaciones con datos reales, … urgentes» suma solo lo que se ha leído de verdad. Las tarjetas marcadas «Ejemplo» son de demostración y no suman. Si ninguna se ha podido leer, en su lugar aparece «No se han podido leer los datos reales.», nunca un cero. Si usted no tiene ninguna aplicación con datos reales, no hay frase.",
      "Si una aplicación no contesta, su tarjeta dice «No se ha podido leer el número» sin poner otro en su lugar. Si otra sí se ha leído, la frase añade «Sin contar …» con el nombre de la que falta. La aplicación se puede abrir igualmente. El número no se actualiza solo: se lee al abrir «Inicio» y al pulsar «Reintentar». Una tarjeta sin enlace es de una aplicación que todavía no se abre desde la Lanzadera.",
      "Si falla el resumen de ejemplo, un aviso con su propio «Reintentar» lo indica. En un entorno de pruebas, una franja avisa de que las tarjetas «Ejemplo» no son datos reales.",
    ],
    revisado: {
      "src/web/Home.tsx": "cd66d77bc56a",
      "src/web/lecturas.ts": "b425fd7a4d5f",
      "src/web/resumen.ts": "171a9c6605a0",
      "src/shared/resumen.ts": "652029495d12",
    },
  },
  {
    id: "avisos",
    titulo: "Avisos",
    resumen:
      "Para qué sirve la campana de la cabecera, cómo confirmar solicitudes pendientes y cómo marcar un aviso como leído.",
    categoria: "referencia",
    rutas: ["/"],
    palabrasClave: ["avisos", "campana", "notificaciones", "leido", "confirmar", "rechazar"],
    pasos: [
      "Pulse la campana «Notificaciones» de la cabecera. Si tiene confirmaciones pendientes o avisos sin leer, un número indica el total.",
      "Si aparece la sección «Pendientes de confirmar», revise cada solicitud y pulse «Confirmar» o «Rechazar».",
      "En el bloque de avisos, pulse «Marcar como leído» en cada aviso que ya haya visto.",
      "Para cerrar el panel, pulse fuera de él o la tecla Escape.",
    ],
    contenido: [
      "El panel muestra arriba las solicitudes pendientes de confirmar con su fecha de creación y caducidad, y debajo los avisos más recientes, hasta 50, con su fecha. Los avisos informan, por ejemplo, de que se ha fijado su contraseña con un enlace de acceso o de que una persona administradora ha hecho un cambio en su nombre. Si no ha sido usted ni lo esperaba, avise a quien administra la Lanzadera.",
      "Si una confirmación ha caducado, ya no está vigente o no se ha podido tramitar, el panel lo indica y actualiza la lista. Si no se ha podido marcar un aviso, el panel lo dice: vuelva a pulsar «Marcar como leído». Mientras una persona administradora ve la Lanzadera como usted, no se muestran confirmaciones pendientes, el panel va vacío y no se pueden marcar avisos.",
    ],
    revisado: {
      "src/web/Avisos.tsx": "809f5d40d4c4",
      "src/server/rutas-avisos.ts": "14cee8812c0f",
    },
  },
  {
    id: "menu-aplicaciones",
    titulo: "El menú y el botón de aplicaciones",
    resumen: "Cómo cambiar de aplicación y qué significan los números y los símbolos del menú.",
    categoria: "referencia",
    rutas: ["/"],
    palabrasClave: [
      "menu",
      "aplicaciones",
      "cambiar de aplicacion",
      "sin acceso",
      "leyenda",
      "insignias",
    ],
    pasos: [
      "Pulse el botón de la esquina izquierda de la cabecera, «Cambiar de aplicación». Se abre el panel «Aplicaciones».",
      "Pulse «Inicio de la Lanzadera» o el nombre de una aplicación para ir a ella. Las que no tienen enlace todavía no se abren desde aquí.",
      "Para cerrar el panel sin elegir, pulse la tecla Escape o haga clic fuera.",
    ],
    contenido: [
      "El menú lateral tiene «Sus aplicaciones» (con «Inicio» y una entrada por aplicación), «Otras aplicaciones» (las que no puede abrir, con «Sin acceso»), «Mi cuenta» y, solo para el administrador global, «Administración». Debajo, una leyenda explica los símbolos: rojo, tareas urgentes; «Ej.», número de ejemplo; reloj, datos en caché; aviso, sin contadores pero se puede abrir; candado, sin acceso.",
      "El número junto a una aplicación son sus pendientes. Con «Ej.» es de demostración y no suma en «Inicio». Con un guion, los contadores no están disponibles, y la aplicación se puede abrir igualmente.",
      "Una aplicación que esta instalación todavía no tiene dada de alta no aparece en el menú, tampoco para el administrador global.",
    ],
    revisado: {
      "src/web/Lateral.tsx": "d9be38226a11",
      "src/web/Cabecera.tsx": "9cb10c72feed",
      "src/server/menu.ts": "0401423402a1",
    },
  },
  {
    id: "mi-perfil",
    titulo: "Mi perfil",
    resumen: "Sus datos y sus permisos por aplicación, de solo lectura.",
    categoria: "referencia",
    rutas: ["/perfil"],
    palabrasClave: ["perfil", "datos", "permisos", "cuenta", "ficha", "caducidad"],
    pasos: [
      "Entre en «Mi perfil» desde «Mi cuenta» del menú lateral, o con el botón «Mi perfil» de la cabecera.",
    ],
    contenido: [
      "Los datos se muestran bloqueados para que no se puedan editar: «Nombre», «Correo electrónico», «Matrícula», «Teléfono», «Móvil», «Usuario de red», «Administrador global», «Activado», «Contraseña: nunca caduca», las fechas de alta, de baja y de bloqueo, y «Responsable». Lo que no tiene valor sale como «Sin datos». Si necesita corregir algo, pídalo a quien administra la Lanzadera.",
      "Si la instalación tiene un plazo para las contraseñas, «Caducidad de la contraseña» dice cuántos días faltan para que caduque la de la Lanzadera web, o cuántos hace que caducó. Cuenta desde la última vez que la cambió y el último día todavía vale. Con la contraseña caducada, al iniciar sesión se pide elegir otra para entrar. Las sesiones abiertas no se cortan. Es distinta de la contraseña de la Lanzadera anterior. Para cambiarla antes, pulse «Cambiar contraseña», arriba en esta pantalla.",
      "«Permisos por aplicación» lista cada aplicación con el nombre de sus permisos o «Sin permisos». Si es administrador global lo indica, porque ve todas las aplicaciones tenga o no permisos guardados en ellas. Si no se puede cargar, la pantalla dice el motivo o, si no lo conoce, «No se ha podido cargar el perfil.»; recargue la página.",
      "Con «Ver como», la persona administradora ve aquí el perfil de la persona vista.",
    ],
    revisado: {
      "src/web/Perfil.tsx": "87448de7991c",
      "src/web/DatosFicha.tsx": "da84e28b5db9",
      "src/web/ficha.ts": "be33a26009cd",
    },
  },
  {
    id: "cambiar-contrasena",
    titulo: "Cambiar mi contraseña",
    resumen: "Cómo poner una contraseña nueva sin salir de la Lanzadera.",
    categoria: "como-hacer",
    rutas: ["/perfil"],
    palabrasClave: ["cambiar", "contrasena", "clave", "password", "seguridad"],
    pasos: [
      "Pulse el candado «Cambiar contraseña» de la cabecera, junto a su nombre, o el botón «Cambiar contraseña» de «Mi perfil». Se abre el diálogo «Cambiar contraseña».",
      "Escriba su «Contraseña actual», la «Contraseña nueva» y repítala en «Repita la contraseña nueva».",
      "Pulse «Cambiar contraseña». Aparece «Contraseña cambiada» y puede cerrar el diálogo con «Cerrar».",
    ],
    contenido: [
      "La contraseña nueva lleva entre 12 y 200 caracteres, debe ser distinta de la actual y las dos copias deben coincidir. Evite palabras comunes, secuencias, repeticiones, su correo y el nombre de la aplicación: si es demasiado fácil de adivinar, el diálogo lo dice y puede escribir otra. Debajo de cada campo, un mensaje dice qué falla.",
      "Cambia solo la contraseña de la Lanzadera web: la de la Lanzadera anterior no cambia. Quien administra la Lanzadera tiene el mismo botón en su propia ficha, en «Personas».",
      "Esta sesión sigue abierta; las que tuviera abiertas en otro sitio se cierran. Si se equivoca con la contraseña actual, el diálogo dice «La contraseña actual no es correcta.»; los fallos cuentan igual que al iniciar sesión y, si son muchos, bloquean el acceso un tiempo.",
      "Para salir sin cambiar nada, pulse «Cancelar» o la tecla Escape. Mientras se envía el cambio el diálogo no se cierra: espere a que diga si se ha cambiado, 20 segundos como mucho. Si no hay conexión, no se envía nada y la contraseña no cambia. Si la respuesta no llega, dice «No sabemos si la contraseña ha cambiado.»: la próxima vez, pruebe a entrar con la nueva y, si no funciona, con la anterior. Ninguno de esos botones aparece cuando una persona administradora ve la Lanzadera como otra: nadie cambia una contraseña ajena.",
    ],
    revisado: {
      "src/web/CambiarContrasena.tsx": "9f0cc18ff643",
      "src/web/Cabecera.tsx": "9cb10c72feed",
      "src/server/contrasena.ts": "825e03ec13ca",
    },
  },
  {
    id: "tokens",
    titulo: "Tokens para su asistente",
    resumen:
      "Cómo dar a un programa permiso para usar las aplicaciones en su nombre, y quitárselo.",
    categoria: "como-hacer",
    rutas: ["/tokens"],
    palabrasClave: ["token", "asistente", "permiso", "crear", "retirar", "caducidad", "copiar"],
    pasos: [
      "Entre en «Tokens», en «Mi cuenta» del menú lateral, y pulse «Crear token».",
      "Escriba un «Nombre» para reconocerlo y elija cuándo «Caduca»: en 30 días, en 90 días o en un año.",
      "En «Qué puede hacer», elija para cada aplicación «Sin acceso», «Leer» o «Leer y cambiar». Con «Elegir por partes» lo decide parte por parte.",
      "Compruebe «Este token podrá» y pulse «Crear token». Confirme con su contraseña.",
      "Pulse «Copiar» y guarde el valor en el programa que lo vaya a usar. No se vuelve a enseñar: si lo pierde, retírelo y cree otro.",
      "Para quitarle el permiso, pulse «Retirar» en la lista y confírmelo en el mismo botón.",
    ],
    contenido: [
      "Un token es como una llave: quien lo tenga puede hacer en su nombre lo que usted haya elegido. No lo envíe por correo ni lo comparta. Nunca puede hacer más que usted: si pierde un permiso, el token también. Tampoco puede crear otros tokens, cambiar contraseñas ni actuar como otra persona.",
      "Puede tener hasta 10 tokens a la vez. La lista dice qué puede hacer cada uno, cuándo se usó por última vez y cuándo caduca, y avisa cuando le quedan 30 días o menos. Los que han caducado o se han retirado dejan de salir.",
      "Al cambiar su contraseña se retiran todos sus tokens, salvo si la cambia porque ha caducado: tendrá que crearlos de nuevo. También se retiran si se desactiva su cuenta.",
      "«Tokens» solo sale en el menú de las personas que los tienen activados. Las opciones marcadas «Todavía no» no se pueden elegir. Quien administra la Lanzadera puede ver los de todas las personas, nunca su valor, y retirarlos.",
    ],
    revisado: {
      "src/web/Tokens.tsx": "b837b8131f91",
      "src/web/CrearToken.tsx": "94c34d20249a",
      "src/server/tokens.ts": "12c6ecf1e888",
      "src/shared/tokens.ts": "dd573d9b8230",
    },
  },
  {
    id: "sesion-caducada",
    titulo: "La sesión ha caducado",
    resumen: "Qué ocurre cuando se cierra su sesión con la página abierta y cómo seguir.",
    categoria: "referencia",
    palabrasClave: ["sesion", "caducada", "caducado", "expirada", "volver a entrar", "inactividad"],
    pasos: [
      "Cuando aparezca «La sesión ha caducado», escriba su correo y su contraseña, y pulse «Entrar».",
      "Siga donde estaba: la página no se ha cerrado y no se pierde lo que tuviera escrito.",
    ],
    contenido: [
      "La sesión caduca tras 60 minutos sin actividad, o a las 8 horas de haber entrado; son los plazos habituales y la instalación puede tener otros. El cuadro no se cierra con Escape: hay que volver a entrar.",
      "Si entra otra persona, o la sesión que caducó era la de «Ver como», la página se recarga y no queda nada de lo anterior en pantalla.",
      "Si en su lugar ve «Servidor no disponible», espere unos minutos y recargue la página.",
    ],
    revisado: {
      "src/web/SesionCaducada.tsx": "c11b132c1d9b",
      "src/web/sesion-caducada.ts": "fafc136d1f61",
      "src/server/sesiones.ts": "1850f391e2b5",
    },
  },
  {
    id: "personas-lista",
    titulo: "Personas: buscar y ver la lista",
    resumen: "Cómo encontrar a una persona y qué se puede hacer con ella desde la lista.",
    categoria: "referencia",
    rutas: ["/admin/personas"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: [
      "personas",
      "buscar",
      "lista",
      "ficha",
      "administracion",
      "desactivada",
      "sin cuenta",
    ],
    pasos: [
      "Entre en «Personas», en «Administración» del menú lateral.",
      "Escriba en «Buscar por nombre»: la lista se filtra sola, sin distinguir mayúsculas ni tildes. Con «Borrar búsqueda» vuelve a verlas todas.",
      "Pulse el botón de la fila que necesite: «Ficha», «Permisos», «Enlace de acceso» o «Ver como».",
    ],
    contenido: [
      "Con el campo vacío salen todas las personas, también las desactivadas, marcadas «Desactivada». La columna «Rol» dice «Administrador global» o «Persona usuaria», y el cargo si lo tiene. Bajo el campo, un mensaje dice cuántas se han encontrado.",
      "No todos los botones salen en todas las filas. «Permisos» sale en todas: en personas activas que no son administradoras globales sirve para cambiarlos; en las demás, solo para verlos. «Enlace de acceso», en personas activas que no son administradoras globales. «Ver como» está desactivado en las administradoras globales, con el texto «No disponible: es administrador global». En una persona desactivada el botón aparece, pero al usarlo se rechaza con «Esa persona no está activa.».",
      "Al final de la lista están las personas que figuran en la Lanzadera anterior y no tienen cuenta en la web, marcadas «Sin cuenta en la web»: también las desactivadas, las dadas de baja y las administradoras. Se buscan igual que las demás, pero solo tienen los botones «Ficha» y «Permisos», los dos de solo lectura. Si no tienen nombre, sale su correo; si no tienen correo, «Sin correo».",
      "Para dar de alta a alguien, pulse «Registrar a una persona». Si no se puede cargar la lista, la pantalla lo dice: recargue la página.",
    ],
    revisado: {
      "src/web/Personas.tsx": "b11149de2bf9",
      "src/web/PersonasSinCuenta.tsx": "f5630c72f45a",
      "src/web/buscar.ts": "fc1c2f60da47",
    },
  },
  {
    id: "personas-registrar",
    titulo: "Registrar a una persona",
    resumen: "Cómo dar de alta a una persona con sus datos y permisos de una sola vez.",
    categoria: "como-hacer",
    rutas: ["/admin/personas"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: ["alta", "registrar", "nueva persona", "crear", "permisos"],
    pasos: [
      "En «Personas», pulse «Registrar a una persona».",
      "Escriba el «Correo electrónico» y el «Nombre y apellidos», que son obligatorios.",
      "Rellene «Matrícula» y «Usuario de red», también obligatorios salvo que la persona ya figure en la Lanzadera anterior: en ese caso, déjelos vacíos.",
      "Si los conoce, rellene «Teléfono» y «Móvil», y elija el «Responsable» entre las personas con usuario de red.",
      "En «Permisos por aplicación», despliegue cada aplicación y use sus casillas. Sin ninguna, la persona entra pero no abre ninguna aplicación.",
      "Pulse «Registrar». Se abre el diálogo del enlace de acceso para que se lo haga llegar (vea el artículo sobre el enlace de acceso).",
    ],
    contenido: [
      "O se guarda todo o no se guarda nada. El correo admite hasta 254 caracteres y el nombre hasta 200; la matrícula, el teléfono y el móvil, hasta 255; el usuario de red, hasta 50. Cada fallo se explica bajo su campo y el cursor va al primero.",
      "Salvo que la persona ya figure en la Lanzadera anterior, el nombre, la matrícula y el usuario de red no pueden ser los de otra persona y, si su instalación lo exige, el correo debe ser corporativo: el aviso indica el formato esperado.",
      "La persona entra por primera vez con el enlace de un solo uso y elige ella misma su contraseña. El correo no se puede cambiar después: si estuviera mal, registre la cuenta nueva y desactive la anterior.",
      "Para salir sin guardar, pulse «Cancelar» o Escape. Si no se puede registrar, el diálogo dice el motivo; si no lo conoce, dice «No se ha podido registrar a la persona»: inténtelo de nuevo.",
    ],
    revisado: {
      "src/web/Personas.tsx": "b11149de2bf9",
      "src/web/editar.ts": "b8976e722a13",
      "src/shared/personas.ts": "e49d76de5971",
    },
  },
  {
    id: "personas-modificar",
    titulo: "Modificar una persona, desactivarla y desbloquearla",
    resumen:
      "Cómo cambiar sus datos, quitarle o devolverle el acceso y qué hacer con una cuenta bloqueada.",
    categoria: "como-hacer",
    rutas: ["/admin/personas"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: [
      "modificar",
      "editar",
      "ficha",
      "desactivar",
      "reactivar",
      "bloqueo",
      "desbloquear",
      "baja",
      "administrador global",
      "nunca caduca",
    ],
    pasos: [
      "En «Personas», pulse «Ficha» en la fila de la persona. Se abre «Ficha de …», de solo lectura.",
      "Pulse «Modificar». En «Modificar a …» cambie lo que necesite. «Guardar» solo se activa cuando hay algún cambio.",
      "Pulse «Guardar». Si el cambio es importante, aparece «Confirmar el cambio»: lea el aviso y pulse «Sí, guardar», o «No» para volver.",
      "Para desactivar a la persona, ponga «Activado» en «No» y guarde. Para reactivarla o desbloquearla, ponga «Activado» en «Sí» y guarde.",
    ],
    contenido: [
      "Puede cambiar «Nombre», «Matrícula», «Usuario de red», «Teléfono», «Móvil», «Responsable», «Administrador global», «Activado» y «Contraseña: nunca caduca». El correo no se puede modificar. El «Usuario de red», una vez asignado, no se puede cambiar ni vaciar. El nombre, la matrícula y el usuario de red son obligatorios: si alguno estaba sin valor, hay que indicarlo para guardar cualquier cambio. Para solo desactivar a la persona no se exigen la matrícula ni el usuario de red.",
      "Se pide confirmación al cambiar el nombre, «Administrador global» o «Activado». Desactivar a alguien cierra sus sesiones abiertas y no podrá entrar hasta que se la reactive. Quitar la administración global le deja solo con las aplicaciones en las que tenga permisos. Darla le permite ver todas las aplicaciones, gestionar personas y permisos y ver la Lanzadera como otra persona.",
      "En su propia ficha, «Administrador global» y «Activado» están bloqueados, y «Cambiar contraseña» abre el cambio de la suya; en las demás ese botón no sale. Si una persona tiene fecha de baja, también se reactiva poniendo «Activado» en «Sí»: la confirmación enseña esa fecha y avisa de que volverá a recibir los correos automáticos y a salir en las listas de responsables de las demás aplicaciones. Al confirmar, la fecha de baja se quita y queda registrada. Reactivar no cambia la contraseña ni los permisos. Si una persona está bloqueada, la ficha dice «Bloqueada desde el …», y al pulsar «Modificar» se explica que no puede entrar; se desbloquea poniendo «Activado» en «Sí» y guardando.",
      "«Contraseña: nunca caduca» vale para las dos Lanzaderas, la web y la anterior. Si está marcada, la contraseña no caduca en ninguna. Sin marcar, la de la web solo caduca si la instalación tiene un plazo: entonces la ficha enseña «Caducidad de la contraseña», con los días que faltan o que han pasado. Con la contraseña caducada, al iniciar sesión se pide elegir otra para entrar. Las sesiones abiertas no se cortan. Si al guardar se le dice que la pantalla está desactualizada, no se ha guardado nada: recargue la página y repita el cambio.",
      "Si otra persona ha cambiado los datos mientras usted editaba, el formulario muestra los nuevos y un aviso: revise y vuelva a guardar. Los cambios quedan registrados con su usuario.",
    ],
    revisado: {
      "src/web/Personas.tsx": "b11149de2bf9",
      "src/web/ReactivarConBaja.tsx": "c07ff1b0668d",
      "src/web/editar.ts": "b8976e722a13",
      "src/web/ficha.ts": "be33a26009cd",
    },
  },
  {
    id: "personas-permisos",
    titulo: "Ver, dar y quitar permisos a una persona",
    resumen: "Cómo ver y cambiar lo que una persona puede abrir en cada aplicación.",
    categoria: "como-hacer",
    rutas: ["/admin/personas"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: [
      "permisos",
      "aplicaciones",
      "calidad",
      "tecnico",
      "secretaria",
      "economia",
      "quitar permisos",
      "desactivada",
      "solo lectura",
    ],
    pasos: [
      "En «Personas», pulse «Permisos» en la fila de la persona. Se abre «Permisos de …», con un bloque por aplicación.",
      "En la aplicación que quiera cambiar, use las casillas: «Tramita todas las funciones», «Calidad», «Economía», «Secretaría», «Técnico» y «Avisos de calidad».",
      "Pulse «Guardar» en ese bloque. Debajo aparece «Permisos guardados.».",
      "Para retirarlos todos, pulse «Quitar permisos» y confirme con «Sí, quitar»; con «No» no se cambia nada.",
    ],
    contenido: [
      "Cada aplicación se guarda por separado, y el cambio se ve en el menú de la persona en su siguiente petición. «Guardar» necesita al menos una casilla; para dejar a la persona sin permisos, use «Quitar permisos». Con solo «Avisos de calidad», la persona no podrá abrir la aplicación, y el diálogo lo avisa.",
      "En las personas desactivadas, dadas de baja, administradoras globales o sin cuenta en la web, «Permisos» solo enseña lo guardado: no hay casillas ni «Guardar». Una frase dice qué significan. En una persona desactivada, son los que tendría si se reactivara, porque ahora no puede entrar. Una administradora global entra en todas las aplicaciones aunque no tenga ninguno marcado. En una persona sin cuenta en la web, son los de la Lanzadera anterior.",
      "Si otra persona cambió los permisos mientras usted editaba, las casillas se actualizan a lo guardado: revise y guarde de nuevo.",
    ],
    revisado: {
      "src/web/Personas.tsx": "b11149de2bf9",
      "src/web/PermisosLectura.tsx": "6f35868b00d4",
      "src/web/personas-lista.ts": "285200551a89",
      "src/server/rutas-personas.ts": "5c8443e065c9",
      "src/server/permisos-personas.ts": "a4d171ef61c4",
    },
  },
  {
    id: "personas-enlace",
    titulo: "Enlace de acceso: a mano y por correo",
    resumen: "Cómo dar a una persona un enlace de un solo uso para que elija su contraseña.",
    categoria: "como-hacer",
    rutas: ["/admin/personas"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: ["enlace", "acceso", "contrasena", "copiar", "enviar por correo", "primera vez"],
    pasos: [
      "En «Personas», pulse «Enlace de acceso» en la fila de la persona.",
      "Para darlo a mano, pulse «Crear enlace», después «Copiar dirección» y haga llegar la dirección a la persona por un medio seguro.",
      "Para enviarlo por correo, pulse «Enviar enlace por correo»; el diálogo pasa a «Enlace enviado por correo».",
      "Pulse «Cerrar».",
    ],
    contenido: [
      "El enlace sirve una sola vez y es válido 24 horas. Al crear uno nuevo se cancela cualquier otro que la persona tuviera sin usar, y por correo se envían como mucho tres por hora y cuenta.",
      "Creado a mano, la dirección se muestra solo esta vez: si la pierde, cree otra. Enviado por correo, la dirección no se muestra. «Enviar enlace por correo» solo existe donde la instalación lo tiene activado, y no se ofrece para personas administradoras globales.",
      "Para las personas administradoras globales no se crean enlaces desde la web: deben usar la orden de administración en el servidor. En un entorno de pruebas no se envían correos: el diálogo lo dice y puede crear el enlace y mostrarlo en pantalla. La persona lo usa en «Elija su contraseña».",
    ],
    revisado: {
      "src/web/Personas.tsx": "b11149de2bf9",
      "src/server/enlaces.ts": "7229bf0c72d6",
      "src/server/enlace-correo.ts": "9da94c0852a8",
    },
  },
  {
    id: "ver-como",
    titulo: "«Ver como» y «Actuar como»",
    resumen:
      "Cómo ver la Lanzadera con los ojos de otra persona y, si hace falta, actuar en su nombre.",
    categoria: "como-hacer",
    rutas: ["/admin/personas"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: [
      "ver como",
      "actuar como",
      "suplantacion",
      "motivo",
      "solo lectura",
      "salir",
      "banner",
    ],
    pasos: [
      "En «Personas», pulse «Ver como» en la fila de la persona. Se abre «Ver como …».",
      "Escriba el motivo (al menos 10 caracteres) y elija la «Duración máxima»: 15, 30 o 60 minutos. Puede partir de uno de los motivos frecuentes.",
      "Pulse «Empezar a ver como …». Verá la Lanzadera tal como la ve esa persona, con una franja fija que indica a quién está viendo, el motivo, «Solo lectura» y el tiempo que queda.",
      "Para actuar en su nombre, pulse «Actuar como …» en la franja, escriba el segundo motivo, también de al menos 10 caracteres, y pulse «Empezar a actuar como …».",
      "Para terminar, pulse «Salir». El resumen «Ha salido de la vista de …» tiene «Volver a las personas» y «Ver el historial».",
    ],
    contenido: [
      "«Ver como» es de solo lectura: no se puede modificar nada y la franja no se puede cerrar. En «Actuar como», cada cambio queda registrado como hecho por usted actuando como esa persona, y ella recibe un aviso.",
      "No se puede ver como uno mismo, ni como una persona administradora global o desactivada, ni empezar otra sesión mientras hay una en curso. La sesión termina sola al agotarse el tiempo: entonces aparece «Sesión terminada». Quedan avisos para el lector de pantalla a los 5 minutos y a 1 minuto.",
      "Durante la sesión no se cambia ninguna contraseña. La franja tiene dos pestañas: «Vista de …» y «Historial de suplantaciones». La ayuda de esta pantalla, mientras tanto, es la de la persona vista. Toda sesión, con su motivo, queda en el historial.",
    ],
    revisado: {
      "src/web/Personas.tsx": "b11149de2bf9",
      "src/web/Banner.tsx": "cf15324a657b",
      "src/web/DialogoSalida.tsx": "286995a8fc18",
      "src/web/FormularioMotivo.tsx": "031f78af4a0e",
      "src/web/SoloLectura.tsx": "3ebfd6ce3fc6",
      "src/server/rutas-suplantacion.ts": "f9a9bb947a0d",
    },
  },
  {
    id: "historial-suplantaciones",
    titulo: "Historial de suplantaciones",
    resumen: "Quién vio la Lanzadera como quién, por qué y qué aplicaciones abrió.",
    categoria: "referencia",
    rutas: ["/admin/suplantaciones"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: [
      "historial",
      "suplantaciones",
      "auditoria",
      "sensibles",
      "sesiones",
      "ver como",
    ],
    pasos: [
      "Entre en «Historial de suplantaciones», en «Administración» del menú lateral.",
      "Para ver solo las sesiones que abrieron HPS o Seguridad, active «Solo sesiones con aplicaciones sensibles».",
    ],
    contenido: [
      "La tabla tiene una fila por sesión: «Quién», «A quién», «Motivo» (con «Actuó: …» si hubo «Actuar como»), «Modo», «Inicio – fin», «Duración» y «Aplicaciones abiertas». Una sesión en curso lleva «En curso» y se actualiza sola; una agotada, «Terminó por tiempo». «Escrituras sin resultado», bajo el modo, dice cuántos cambios empezaron sin que conste su respuesta: no se sabe si llegaron a hacerse. Si la sesión sigue en curso, alguno puede estar terminando.",
      "Arriba hay tres totales: sesiones registradas, con aplicaciones sensibles y personas administradoras. HPS y Seguridad son sensibles: abrirlas durante una suplantación señala la sesión como «Marcada para revisión», para que otra persona administradora la revise.",
      "El historial no se puede editar ni borrar. Enseña las 200 sesiones más recientes. Las aplicaciones abiertas constan desde la fecha que dice la pantalla; antes de ella sale «Sin datos». Si no se puede cargar, la pantalla lo dice: recargue la página.",
    ],
    revisado: {
      "src/web/Historial.tsx": "467f03be517a",
      "src/server/rutas-suplantacion.ts": "f9a9bb947a0d",
    },
  },
  {
    id: "fichas-aplicaciones",
    titulo: "Fichas de aplicaciones",
    resumen:
      "Cómo consultar y modificar los datos que la Lanzadera guarda de cada aplicación, y quién la usa.",
    categoria: "referencia",
    rutas: ["/admin/aplicaciones"],
    roles: SOLO_ADMINISTRACION,
    palabrasClave: [
      "aplicaciones",
      "fichas",
      "catalogo",
      "datos",
      "buscar",
      "modificar",
      "quien la usa",
    ],
    pasos: [
      "Entre en «Fichas de aplicaciones», en «Administración» del menú lateral.",
      "Escriba en «Buscar por nombre»; la lista se filtra sin distinguir mayúsculas ni tildes. Con una sola coincidencia, Intro abre su ficha.",
      "Pulse «Ficha» en la fila de la aplicación. Se abre «Ficha de …». Ciérrela con «Cerrar» o Escape.",
      "Para cambiar sus datos, pulse «Modificar» en la ficha, cambie lo que necesite y pulse «Guardar», que solo se activa cuando hay algún cambio. Si aparece «Confirmar el cambio», lea el efecto de cada dato y pulse «Sí, guardar», o «No» para volver sin guardar.",
      "Pulse «Quién la usa» para ver quién ha entrado en ella y tiene la sesión abierta.",
    ],
    contenido: [
      "La tabla muestra «Aplicación», «Nombre corto» y «Título». La ficha enseña nombre, carpetas, iconos, comando, función de publicación y las marcas «En pruebas», «En oficina» y «Con icono en la Lanzadera». Lo que no tiene valor sale como «Sin datos». La ficha no enseña ninguna contraseña.",
      "En «Modificar …» están los datos que se pueden cambiar: los nombres, el ejecutable, el archivo de datos, las carpetas, los directorios de iconos y de recursos, los iconos y las tres marcas. «Título», «Directorio de ayuda», «Dirección de los iconos de la aplicación», «Comando» y «Función de publicación» solo se consultan. Todos son obligatorios salvo «Carpeta de documentación»: si alguno estaba sin valor, hay que indicarlo para guardar cualquier cambio. El nombre de algunas aplicaciones está bloqueado y debajo se explica el motivo.",
      "Se pide confirmación si cambia algún dato que afecta a la Lanzadera anterior, la de escritorio. Por cada dato verá «Valor anterior», «Valor nuevo» y «Efecto»: «Puede dejar de funcionar» señala los que impiden abrir o reconocer la aplicación si el valor no es correcto, y «Funcionará distinto», los que solo cambian la forma de trabajar. Si alguien tiene abierta allí esa ficha, al guardarla repondrá los datos anteriores; y el cambio de un botón se ve al volver a abrir esa Lanzadera.",
      "Si otra persona ha cambiado los datos mientras usted editaba, no se guarda nada: el formulario muestra los actuales y un aviso. Revíselos y repita su cambio. Con cualquier otro error, lo que ha escrito sigue en el formulario. «Cancelar», la cruz y Escape cierran el formulario sin guardar. Los cambios quedan registrados con su usuario.",
      "«Quién la usa» enseña el nombre, el correo y la «Última entrada» (hora de Madrid) de cada persona con la sesión abierta en la Lanzadera que ha entrado en esa aplicación; no asegura que la esté usando en ese instante. La hora es la de la primera vez que entró con su sesión más reciente: volver a entrar con la misma sesión no la cambia. Quien ve o actúa como otra persona sale con su propio nombre y, debajo, «Viendo como …» o «Actuando por …»; al dejar de hacerlo, lo que abrió así deja de contar. El uso con un token no cuenta. Si la aplicación todavía no está en la web, la pantalla dice dónde se consulta.",
      "Si el catálogo está vacío, la pantalla dice «No hay aplicaciones». Si no se puede cargar, la pantalla lo indica: recargue la página.",
    ],
    revisado: {
      "src/web/Aplicaciones.tsx": "86c70347de76",
      "src/web/ModificarAplicacion.tsx": "e01a95ad8a8c",
      "src/web/UsoAplicacion.tsx": "68c8485fd9a3",
      "src/server/aplicaciones-uso.ts": "c1116085e369",
      "src/web/filas-aplicacion.ts": "ddee2c5467f7",
      "src/web/buscar.ts": "fc1c2f60da47",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Dialogo.tsx":
    "Contenedor modal reutilizable: lo usan los diálogos que ya describen sus artículos.",
  "src/web/Icon.tsx": "Catálogo de trazos SVG de la interfaz; no tiene pantalla propia.",
  "src/web/PaginaAyuda.tsx":
    "Contenedor del propio Centro de Ayuda; no requiere artículo dedicado.",
  "src/web/main.tsx": "Punto de entrada de React y rutas de montaje; sin interfaz propia.",
};

export const NOVEDADES_LANZADERA: readonly NovedadAyuda[] = [
  {
    fecha: "2026-12",
    titulo: "Ayuda contextual y Centro de Ayuda integrado",
    resumen:
      "Pulse la interrogación de la cabecera para ver la ayuda de la pantalla abierta, o entre en «Ayuda» en el menú para verla toda.",
  },
];

/** La Lanzadera no tiene un tablero propio de mejoras y propuestas: no hay enlace que ofrecer. */
export function soporteLanzadera(): SoporteAyuda {
  return {
    canal: "Quien administra la Lanzadera",
    indicaciones:
      "Para avisar de un fallo o pedir un cambio, dígaselo a quien administra la Lanzadera. Cuéntele en qué pantalla estaba, qué hizo y qué esperaba ver.",
  };
}

const ETIQUETAS_PANTALLA: readonly [string, string][] = [
  ["/", "Inicio"],
  ["/perfil", "Mi perfil"],
  ["/tokens", "Tokens"],
  ["/admin/personas", "Personas"],
  ["/admin/aplicaciones", "Fichas de aplicaciones"],
  ["/admin/suplantaciones", "Historial de suplantaciones"],
  ["/ayuda", "Centro de Ayuda"],
];

export function etiquetaPantallaLanzadera(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "Lanzadera";
}
