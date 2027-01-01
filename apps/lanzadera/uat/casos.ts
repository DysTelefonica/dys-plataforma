export type Caso = { id: string; titulo: string; criterio: string };

/** Los criterios de aceptación. Cada prueba lleva su `id` en el título y en sus capturas. */
export const CASOS: readonly Caso[] = [
  {
    id: "UAT-01",
    titulo: "Menú de quien tramita tareas",
    criterio:
      "DADA una persona que tramita alguna aplicación y puede responder un catálogo, CUANDO entra en la Lanzadera, ENTONCES el menú tiene «Mejoras y propuestas» y «Catálogo de funciones», y cada una lleva a su pantalla.",
  },
  {
    id: "UAT-02",
    titulo: "Menú de quien solo responde el catálogo",
    criterio:
      "DADA una persona que no tramita ninguna aplicación, CUANDO entra, ENTONCES el menú tiene «Catálogo de funciones» y no «Mejoras y propuestas».",
  },
  {
    id: "UAT-03",
    titulo: "Menú de quien no puede abrir ninguno de los dos",
    criterio:
      "DADA una persona sin tareas ni catálogos, CUANDO entra, ENTONCES el menú no tiene ninguna de las dos entradas ni se explica nada.",
  },
  {
    id: "UAT-04",
    titulo: "Servicios comunes sin instalar",
    criterio:
      "DADA una instalación sin servicios comunes, CUANDO se entra, ENTONCES el menú sale completo sin esas entradas, sin avisos y sin volver a preguntar.",
  },
  {
    id: "UAT-05",
    titulo: "Servicios comunes caídos, lentos o que rechazan la sesión",
    criterio:
      "DADO el servicio caído, sin contestar o con un 401, CUANDO se entra, ENTONCES el menú se pinta sin esperar, no aparecen las entradas y la sesión de la Lanzadera sigue abierta.",
  },
  {
    id: "UAT-06",
    titulo: "Ver como otra persona",
    criterio:
      "DADA una administradora que ve la Lanzadera como otra persona, CUANDO mira el menú, ENTONCES las entradas son las de esa persona; y al salir, sin recargar, vuelven las suyas.",
  },
  {
    id: "UAT-07",
    titulo: "La bombilla de la cabecera",
    criterio:
      "DADA una persona que puede abrir el tablero, CUANDO pulsa la bombilla, ENTONCES llega a él; quien no puede, no la ve. Sale de la misma pregunta que el menú. En una pantalla estrecha no cabe, y se llega por el menú.",
  },
  {
    id: "UAT-08",
    titulo: "El botón de aplicaciones de la cabecera",
    criterio:
      "DADA una persona con aplicaciones, CUANDO pulsa el botón de la cabecera, ENTONCES se abre un panel con «Inicio de la Lanzadera» y «Tus aplicaciones», las que tienen web primero como enlaces y las que solo están en Access como texto sin enlace; al elegir una se va a esa aplicación y el menú lateral sigue siendo el de siempre.",
  },
  {
    id: "UAT-09",
    titulo: "El botón de aplicaciones con teclado y ratón",
    criterio:
      "DADA una persona que usa el teclado, CUANDO abre el botón con Intro, recorre el panel con Tab, pulsa Escape, sale del panel con Tab o pulsa fuera, ENTONCES el panel se cierra, y con Escape el foco vuelve al botón.",
  },
  {
    id: "UAT-10",
    titulo: "El botón de aplicaciones en pantalla ancha y estrecha",
    criterio:
      "DADA cualquier persona, CUANDO abre el panel en una pantalla ancha y en una estrecha, ENTONCES el panel cabe entero en la pantalla y la página no se desborda.",
  },
  {
    id: "UAT-11",
    titulo: "El botón de aplicaciones al ver como otra persona",
    criterio:
      "DADA una administradora que ve la Lanzadera como una persona sin aplicaciones, CUANDO abre el botón, ENTONCES solo ofrece «Inicio de la Lanzadera»; y al salir, sin recargar, vuelven las suyas.",
  },
  {
    id: "UAT-12",
    titulo: "Buscar personas por el nombre",
    criterio:
      "DADA una administradora en la lista de personas, CUANDO escribe parte de un nombre sin acentos o con otras mayúsculas, ENTONCES se listan las personas cuyo nombre lo contiene, también las desactivadas, y se anuncia cuántas hay.",
  },
  {
    id: "UAT-13",
    titulo: "Buscar sin resultados y borrar la búsqueda",
    criterio:
      "DADA una búsqueda que no coincide con nadie, CUANDO se escribe, ENTONCES se dice con claridad que no hay resultados; y al pulsar «Borrar búsqueda» vuelve la lista completa y el foco queda en el campo.",
  },
  {
    id: "UAT-14",
    titulo: "Ficha de una persona activa, desactivada y administradora",
    criterio:
      "DADA una administradora, CUANDO abre la ficha de una persona activa, de una desactivada y de otra administradora, ENTONCES ve en cada una sus datos de solo lectura, con «Sin datos» donde no hay valor, «Administrador global» solo en quien lo es (no en quien únicamente tramita todas las funciones de una aplicación) y sin datos propios de Access; y al cerrarla vuelve a la lista con el foco en el botón de esa persona.",
  },
  {
    id: "UAT-15",
    titulo: "Mi perfil",
    criterio:
      "DADA cualquier persona, CUANDO pulsa «Mi perfil» en la cabecera, ENTONCES ve sus datos, con «Administrador global» para la persona, y sus permisos en cada aplicación, con «Tramita todas las funciones» para el permiso de aplicación, todo bloqueado para que no se pueda editar.",
  },
  {
    id: "UAT-16",
    titulo: "Una persona no administradora no puede abrir la ficha de nadie",
    criterio:
      "DADA una persona que no es administradora global, también si tramita todas las funciones de una aplicación, CUANDO entra en la página de personas o pide la ficha de otra persona a la API, ENTONCES la página dice que es solo para personas administradoras y la API responde que no tiene permiso, sin enseñar ningún dato.",
  },
  {
    id: "UAT-17",
    titulo: "Mi perfil al ver como otra persona",
    criterio:
      "DADA una administradora que ve la Lanzadera como otra persona, CUANDO abre «Mi perfil», ENTONCES ve el perfil de esa persona; y al salir, sin recargar, el suyo.",
  },
  {
    id: "UAT-18",
    titulo: "Ficha y perfil en una pantalla estrecha",
    criterio:
      "DADA una pantalla estrecha, CUANDO se abre la ficha de una persona y la página «Mi perfil», ENTONCES el contenido cabe y la página no se desborda.",
  },
  {
    id: "UAT-19",
    titulo: "Entrar desde la página de acceso",
    criterio:
      "DADA una persona registrada, CUANDO escribe su correo y su contraseña en la página de acceso y pulsa «Entrar», ENTONCES entra en la Lanzadera, el servidor le abre una sesión con una cookie que la página no puede leer y los datos que ve son los suyos.",
  },
  {
    id: "UAT-20",
    titulo: "Contraseña incorrecta y correo desconocido",
    criterio:
      "DADA la página de acceso, CUANDO se escribe una contraseña equivocada o un correo que no es de nadie, ENTONCES se dice lo mismo en los dos casos («Correo o contraseña incorrectos.»), el servidor responde igual, no se abre ninguna sesión y después la contraseña correcta sigue entrando.",
  },
  {
    id: "UAT-21",
    titulo: "Campos vacíos e Intro en el acceso",
    criterio:
      "DADA la página de acceso, CUANDO se pulsa «Entrar» con el correo o la contraseña vacíos o con un correo mal escrito, ENTONCES el formulario se detiene en el campo que falta sin llamar al servidor, que además rechaza esos datos si se le envían; y con los datos correctos, pulsar Intro en la contraseña equivale a pulsar «Entrar».",
  },
  {
    id: "UAT-22",
    titulo: "Bloqueo tras los intentos fallidos",
    criterio:
      "DADA una persona que falla su contraseña cinco veces seguidas desde una misma dirección, CUANDO escribe después la contraseña correcta, ENTONCES el servidor la rechaza con el mismo mensaje que a una contraseña equivocada y no abre sesión; otra persona sigue entrando desde esa dirección y, con un enlace nuevo de contraseña, la persona bloqueada vuelve a entrar. El fin del bloqueo por tiempo (15 minutos) no se comprueba aquí: el navegador no gobierna el reloj del servidor.",
  },
  {
    id: "UAT-23",
    titulo: "Cerrar sesión",
    criterio:
      "DADA una persona dentro de la Lanzadera, CUANDO pulsa «Cerrar sesión», ENTONCES el servidor termina esa sesión (la cookie anterior ya no sirve para ninguna llamada), la página vuelve al acceso, al volver atrás en el navegador no se ve ningún dato y las demás sesiones de la persona siguen abiertas.",
  },
  {
    id: "UAT-24",
    titulo: "Cambiar la propia contraseña",
    criterio:
      "DADA una persona dentro de la Lanzadera, CUANDO cambia su contraseña desde la cabecera, ENTONCES se le avisa si la actual no es correcta o si la nueva es corta, igual a la actual, distinta de su repetición o fácil de adivinar (sin llamar al servidor cuando el fallo se ve en la página); con datos correctos la contraseña cambia, la anterior deja de entrar, la nueva entra, su sesión sigue abierta y las otras se cierran.",
  },
  {
    id: "UAT-25",
    titulo: "Registrar a una persona y que elija su contraseña",
    criterio:
      "DADA una administradora global, CUANDO registra a una persona sin permisos, crea su enlace y la persona lo abre, elige su contraseña (con avisos si no es válida) y entra, ENTONCES la persona aparece en la lista, entra sin ninguna aplicación y la dirección del enlace deja de verse en la barra del navegador.",
  },
  {
    id: "UAT-26",
    titulo: "El enlace de acceso sirve una sola vez",
    criterio:
      "DADO un enlace de acceso, CUANDO se usa, se pide otro después, caduca o falta en la dirección, ENTONCES solo vale el último, una sola vez y antes de caducar; con un enlace que no vale se dice «El enlace no es válido o ha caducado» y la contraseña de la persona no cambia.",
  },
  {
    id: "UAT-27",
    titulo: "Altas rechazadas",
    criterio:
      "DADA una administradora global, CUANDO registra a una persona con un correo ya registrado (también con otras mayúsculas) o no válido, sin nombre, o, si no está ya en la Lanzadera de Access, con un correo que no es corporativo o sin matrícula ni usuario de red, ENTONCES el servidor lo rechaza con su mensaje y no se crea a nadie; y una persona que no es administradora no puede registrar a nadie.",
  },
  {
    id: "UAT-28",
    titulo: "Alta con permisos",
    criterio:
      "DADA una administradora global, CUANDO registra a una persona con permisos en varias aplicaciones, ENTONCES quedan guardados por aplicación y el menú de la persona los refleja al entrar; un alta con permisos no válidos se rechaza sin crear a la persona.",
  },
  {
    id: "UAT-29",
    titulo: "Enlace nuevo para una persona existente y ninguno para otra administradora",
    criterio:
      "DADA una persona que ya entra, CUANDO una administradora global le crea un enlace nuevo y la persona lo usa, ENTONCES su contraseña anterior deja de entrar, la nueva entra y sus sesiones abiertas se cierran; y para otra persona administradora no se ofrece enlace ni el servidor lo crea.",
  },
  {
    id: "UAT-30",
    titulo: "Permisos: ver, conceder, cambiar y quitar",
    criterio:
      "DADA una administradora global, CUANDO abre los permisos de una persona, elige una aplicación y concede, cambia y quita permisos, ENTONCES cada aplicación se guarda por separado, lo guardado coincide con lo marcado y el menú de la persona lo refleja al refrescar o volver a entrar.",
  },
  {
    id: "UAT-31",
    titulo: "Permisos: no se guarda sin nada marcado",
    criterio:
      "DADA una aplicación con o sin permisos de una persona, CUANDO no queda ninguno marcado, ENTONCES no se puede guardar y se indica que se use «Quitar permisos»; el servidor también lo rechaza con su mensaje y lo guardado no cambia.",
  },
  {
    id: "UAT-32",
    titulo: "Permisos: cambio simultáneo",
    criterio:
      "DADA una administradora con los permisos de una persona en pantalla, CUANDO otra administradora los cambia antes de que guarde, ENTONCES el servidor no pisa el cambio ajeno, la pantalla avisa y muestra los valores actuales, y después se puede guardar sobre ellos.",
  },
  {
    id: "UAT-33",
    titulo: "Menú de una persona administradora global",
    criterio:
      "DADA una administradora global, CUANDO entra, ENTONCES su menú tiene «Administración» con «Personas» y «Historial de suplantaciones», que llevan a su pantalla, ve todas las aplicaciones como accesibles y el servidor le contesta las llamadas de administración.",
  },
  {
    id: "UAT-34",
    titulo: "Menú de una persona sin administración y aplicaciones sin acceso",
    criterio:
      "DADA una persona que no es administradora global, CUANDO entra, ENTONCES su menú no tiene «Administración», las páginas de administración le dicen que son solo para administradoras y la API se las rechaza; las aplicaciones sin permiso salen como «Sin acceso», no se pueden abrir y el servidor no las incluye en su marco.",
  },
  {
    id: "UAT-35",
    titulo: "Modificar los datos de una persona",
    criterio:
      "DADA una administradora global en la ficha de una persona, CUANDO pulsa «Modificar», cambia los datos, confirma el aviso del nombre y guarda, ENTONCES el correo se muestra sin poder editarse, la ficha y la lista enseñan los datos nuevos sin recargar la página, el foco vuelve al botón «Modificar», la persona ve los suyos en «Mi perfil» (que dice «Cargando…» mientras llegan) y lo guardado coincide con lo escrito.",
  },
  {
    id: "UAT-36",
    titulo: "Datos obligatorios, matrícula y usuario de red, y datos repetidos",
    criterio:
      "DADA una administradora global con el formulario de datos abierto, CUANDO deja el nombre vacío o vacía una matrícula que tenía, ENTONCES el error sale junto a su campo sin enviar nada al servidor; el usuario de red ya asignado no se puede editar, ni en la pantalla ni en el servidor; y un nombre, usuario de red o matrícula ya usados por otra persona se rechazan nombrando el campo, sin decir de quién son. A una persona sin matrícula ni usuario de red no se le guarda ningún cambio hasta que se indican los dos, salvo desactivarla.",
  },
  {
    id: "UAT-37",
    titulo: "Dar y quitar la administración global",
    criterio:
      "DADA una administradora global, CUANDO cambia a «Sí» o a «No» el «Administrador global» de una persona, ENTONCES se pide confirmar diciendo qué podrá hacer o qué dejará de poder hacer, con «No» enfocado; con «No» no cambia nada; al confirmar queda guardado como «Sí» o «No» y el menú de esa persona, con la sesión que ya tenía abierta, gana o pierde «Administración».",
  },
  {
    id: "UAT-38",
    titulo: "Nadie cambia su propia administración ni su propia activación",
    criterio:
      "DADA una administradora global con su propio formulario abierto, CUANDO lo mira, ENTONCES «Administrador global» y «Activado» no se pueden cambiar y se dice por qué, el resto de sus datos sí se guardan, y el servidor rechaza los dos cambios sobre ella misma sin modificar nada.",
  },
  {
    id: "UAT-39",
    titulo: "Desactivar y reactivar a una persona",
    criterio:
      "DADA una persona con la sesión abierta, CUANDO una administradora global la desactiva y confirma, ENTONCES queda con «Activado» a «No» y fecha de bloqueo, su sesión se cierra, no puede volver a entrar y la lista la marca como desactivada; al reactivarla vuelve a entrar y la fecha de bloqueo desaparece. Si tiene fecha de baja, el servidor no la reactiva sin la confirmación que enseña esa fecha.",
  },
  {
    id: "UAT-40",
    titulo: "Datos cambiados por otra persona mientras se editan",
    criterio:
      "DADA una administradora global con el formulario de una persona abierto, CUANDO otra administradora cambia sus datos antes de que guarde, ENTONCES el servidor no pisa el cambio ajeno, la pantalla avisa y muestra los datos actuales, y después se puede guardar sobre ellos.",
  },
  {
    id: "UAT-41",
    titulo: "Quien no administra no modifica datos",
    criterio:
      "DADA una persona que no es administradora global, también si administra una aplicación, CUANDO entra en la página de personas o pide o envía datos de otra persona al servidor, ENTONCES la página no ofrece nada, el servidor responde que no tiene permiso (o que falta la sesión) y los datos no cambian.",
  },
  {
    id: "UAT-42",
    titulo: "La última administradora global activa no se quita",
    criterio:
      "DADAS dos personas administradoras globales y ninguna más activa, CUANDO cada una intenta a la vez quitar la administración a la otra, o desactivarla, ENTONCES solo prospera una de las dos peticiones y queda exactamente una administradora activa.",
  },
  {
    id: "UAT-43",
    titulo: "Presentación de Personas en pantalla ancha y estrecha",
    criterio:
      "DADA una administradora global, CUANDO abre «Personas», ENTONCES la página explica primero para qué sirve, los botones de cada persona (Ficha, Permisos, Enlace de acceso, Ver como) llevan textos cortos y nombre accesible con la persona, ninguno queda tapado por la tabla a 1024, 1280 y 1440 px (a 1280 y más, en una línea), la frase de solo lectura aparece una sola vez y quien no se puede suplantar lleva su motivo en una línea; y a 390 px los botones se parten en filas separadas, de altura táctil y sin desplazamiento horizontal, también en la búsqueda y en el formulario de datos.",
  },
  {
    id: "UAT-44",
    titulo: "Ver y buscar las aplicaciones del catálogo",
    criterio:
      "DADA una administradora global, CUANDO abre «Fichas de aplicaciones» en «Administración» (junto a «Personas») y escribe parte de un nombre, sin acentos o con otras mayúsculas, ENTONCES ve la lista con el aviso de que sus datos los usa la versión de Access y de que se modifican desde la ficha, el número de resultados se anuncia en una región viva, y si queda una sola aplicación esa queda elegida sin abrirse y su ficha se abre con Intro.",
  },
  {
    id: "UAT-45",
    titulo: "Borrar la búsqueda de aplicaciones",
    criterio:
      "DADA una administradora global con una búsqueda sin resultados, CUANDO pulsa «Borrar búsqueda», ENTONCES se dice que ninguna aplicación coincide, el campo queda vacío con el foco y vuelven todas las aplicaciones con su recuento.",
  },
  {
    id: "UAT-46",
    titulo: "Ficha de una aplicación, sin contraseña",
    criterio:
      "DADA una administradora global, CUANDO abre la ficha de una aplicación, ENTONCES ve sus nombres, título, ejecutable, carpetas, comando e indicadores con «Sin datos» donde falta el valor, sin nada editable ni rastro de ninguna contraseña, tampoco en la respuesta del servidor; un identificador desconocido da 404 y uno mal formado, 400; al cerrarla el foco vuelve a su botón.",
  },
  {
    id: "UAT-47",
    titulo: "Quien no es administradora global no ve las aplicaciones",
    criterio:
      "DADA una persona que solo administra una aplicación, CUANDO entra, ENTONCES su menú no tiene «Fichas de aplicaciones», la página dice que es solo para personas administradoras y la API le responde que no tiene permiso (y sin sesión, que falta la sesión).",
  },
  {
    id: "UAT-48",
    titulo: "Aplicaciones en una pantalla estrecha",
    criterio:
      "DADA una administradora global en una pantalla de 390 píxeles, CUANDO ve la lista y abre la ficha de una aplicación con una ruta muy larga, ENTONCES la ruta se parte en varias líneas y ni la página ni el diálogo tienen desplazamiento horizontal.",
  },
  {
    id: "UAT-49",
    titulo: "Los errores del servidor se enseñan en la lista y en la ficha de aplicaciones",
    criterio:
      "DADA una administradora global, CUANDO el servidor rechaza la lista de aplicaciones o su ficha con un mensaje, ENTONCES la pantalla muestra ese mismo mensaje y no un texto genérico.",
  },
  {
    id: "UAT-50",
    titulo: "Desactivar avisa de Access y se desbloquea a quien Access bloqueó",
    criterio:
      "DADA una administradora global, CUANDO desactiva a una persona, ENTONCES la confirmación avisa de que, mientras se siga usando la Lanzadera de Access, esa persona podría seguir entrando en ella desde algunos equipos (y la de reactivar no lo dice); y DADA una persona bloqueada desde Access (con «Activado» todavía a «Sí» en Access), CUANDO se abre su formulario, ENTONCES dice que está bloqueada y desde qué fecha, «Guardar» se activa al marcar «Sí», se pide confirmación y, en un solo paso, la persona queda activada sin fecha de bloqueo y puede entrar, cosa que antes no podía; con fecha de baja no se puede.",
  },
  {
    id: "UAT-51",
    titulo: "Registrar a una persona con todos sus datos y permisos en un solo paso",
    criterio:
      "DADA una administradora global, CUANDO en «Registrar a una persona» escribe el correo, el nombre, la matrícula, el usuario de red, los teléfonos y el responsable, y marca permisos en dos aplicaciones, ENTONCES el diálogo dice cuántas aplicaciones recibirán permisos, se guarda todo a la vez, aparece el enlace de un solo uso como siempre y la persona, al entrar, ve exactamente esas aplicaciones y los datos que se escribieron.",
  },
  {
    id: "UAT-52",
    titulo: "Registrar sin permisos",
    criterio:
      "DADA una administradora global en «Registrar a una persona», CUANDO no marca ningún permiso, ENTONCES el diálogo dice «Sin permisos, podrá entrar en la Lanzadera pero no abrir ninguna aplicación.», se puede registrar y la persona entra sin ninguna aplicación.",
  },
  {
    id: "UAT-53",
    titulo: "Un dato repetido en el alta no guarda nada",
    criterio:
      "DADA una administradora global que registra a una persona con permisos y un usuario de red o un nombre que ya tiene otra, CUANDO pulsa «Registrar», ENTONCES el error sale junto a ese campo sin decir de quién es, el foco va a él, lo escrito se conserva, no se crea ni cuenta, ni fila, ni permisos, ni enlace, y al corregirlo se registra; la ayuda de «Modificar» explica cómo cambiar el correo de una persona.",
  },
  {
    id: "UAT-54",
    titulo: "Registrar en una pantalla estrecha",
    criterio:
      "DADA una pantalla de 390 px, CUANDO se abre «Registrar a una persona», ENTONCES no hay desplazamiento horizontal, el cuerpo del diálogo se desplaza con los botones siempre a la vista, los permisos van plegados por aplicación y un error de un campo lleva el foco a ese campo, que queda a la vista.",
  },
  {
    id: "UAT-55",
    titulo: "El acceso está preparado para escribir y la aplicación no guarda el correo",
    criterio:
      "DADA la página de acceso sin nada escrito, CUANDO se abre, a 1366 y a 390 píxeles, ENTONCES el foco está en el correo y los campos se identifican para que el navegador pueda ofrecer lo que la persona haya decidido guardar en él; CUANDO la sesión caduca, ENTONCES el correo ya está escrito y el foco está en la contraseña, salvo viendo a otra persona, que sale vacío y con el foco en el correo; y tras entrar y salir, la aplicación no ha guardado el correo ni la contraseña en el navegador.",
  },
  {
    id: "UAT-56",
    titulo: "Cerrar y volver a abrir el navegador",
    criterio:
      "DADA una persona que ha entrado, CUANDO cierra el navegador y lo vuelve a abrir dentro del plazo de la sesión, ENTONCES sigue dentro sin escribir la contraseña; y CUANDO pulsa «Cerrar sesión» y lo cierra y lo abre otra vez, ENTONCES la página de acceso le pide la contraseña.",
  },
  {
    id: "UAT-57",
    titulo: "Cerrar el cambio de contraseña sin guardar",
    criterio:
      "DADA una persona que ha escrito en los tres campos de «Cambiar contraseña», CUANDO cierra con «Cancelar», con la cruz o con Escape, a 1366 y a 390 píxeles, ENTONCES no se envía nada, la contraseña de antes sigue entrando, la que había escrito no entra, su sesión sigue abierta y, al volver a abrir el diálogo, los campos están vacíos.",
  },
  {
    id: "UAT-58",
    titulo: "El cambio de contraseña no se cierra mientras se envía",
    criterio:
      "DADA una persona que ha enviado el cambio de contraseña y espera la respuesta, CUANDO pulsa «Cancelar», la cruz o Escape, a 1366 y a 390 píxeles, ENTONCES el diálogo sigue abierto y acaba diciendo si la contraseña se ha cambiado; después de la respuesta, también si es un error, se puede cerrar.",
  },
  {
    id: "UAT-102",
    titulo: "El cambio de contraseña sin conexión o sin respuesta",
    criterio:
      "DADA una persona que cambia su contraseña, a 1366 y a 390 píxeles, CUANDO no hay conexión, ENTONCES se dice al momento que no ha cambiado y no se envía nada tampoco al volver la red; y CUANDO la petición sale pero la puerta responde con un 503, se corta la conexión o la respuesta no llega en 20 segundos aunque el servidor haya hecho el cambio, ENTONCES se dice que no se sabe y con qué contraseñas probar, sin ofrecer repetirlo; en todos los casos la ventana se puede cerrar.",
  },
  {
    id: "UAT-71",
    titulo: "Los totales reales de Expedientes en su tarjeta",
    criterio:
      "DADA una persona que puede abrir Expedientes, CUANDO abre el inicio, ENTONCES su navegador pregunta una sola vez a la aplicación (GET /expedientes/api/resumen, sin consulta y de fondo) y su tarjeta y su entrada del menú enseñan esos pendientes y esos urgentes, la frase que dice que las listas son las del departamento y no las de cada persona como texto visible, y ningún destacado inventado. La cifra es la que contesta la aplicación, que es la suma de las cinco listas de su panel; en esta prueba la respuesta de la aplicación es de mentira, porque no hay otra detrás.",
  },
  {
    id: "UAT-72",
    titulo: "Las demás tarjetas son de ejemplo y se ve",
    criterio:
      "DADA una persona con otras aplicaciones, CUANDO mira el inicio y el menú, ENTONCES cada tarjeta que no tiene datos reales lleva la palabra «Ejemplo» junto a su número, su entrada del menú lleva «Ej.» y se lee como ejemplo en voz alta, la leyenda lo explica, y el aviso del entorno de pruebas y el pie hablan solo de las tarjetas marcadas «Ejemplo».",
  },
  {
    id: "UAT-73",
    titulo: "Los totales solo suman datos reales",
    criterio:
      "DADA una persona con datos reales y de ejemplo, CUANDO mira el inicio, ENTONCES la frase y la cifra de «Inicio» suman solo lo leído de la aplicación real; y sin ningún dato real (porque no tiene Expedientes o porque falla) no hay frase de totales ni cifra, ni siquiera un cero.",
  },
  {
    id: "UAT-74",
    titulo: "Una aplicación que falla o tarda",
    criterio:
      "DADA una aplicación que contesta con un error, con otra forma de respuesta o no contesta en 3 segundos, CUANDO se abre el inicio, ENTONCES su tarjeta dice que no se ha podido leer el número y ofrece «Reintentar», sin poner en su lugar el número de ejemplo; el resto de tarjetas ni esperan ni cambian, y al reintentar solo se vuelve a preguntar a esa aplicación.",
  },
  {
    id: "UAT-75",
    titulo: "Quien no puede abrir una aplicación no la pregunta",
    criterio:
      "DADA una persona sin acceso a Expedientes, a No Conformidades o a ninguna de las dos, CUANDO abre el inicio, ENTONCES el navegador solo pregunta a la que puede abrir, no hace ninguna petición a la otra ni a ninguna si no tiene ninguna, y el inicio sale completo, con tarjetas de ejemplo para el resto y totales solo de lo leído.",
  },
  {
    id: "UAT-76",
    titulo: "Una lectura por visita, de fondo y sin sondeo",
    criterio:
      "DADA una persona que puede abrir Expedientes, CUANDO abre el inicio y espera, ENTONCES se lee una sola vez, sin repetir al cambiar de ventana ni cada cierto tiempo, y todo lo que pide el inicio lleva la marca de petición de fondo para que mirarlo no alargue la sesión; al volver de Expedientes con «Atrás» se lee de nuevo.",
  },
  {
    id: "UAT-77",
    titulo: "Los datos reales al ver como otra persona",
    criterio:
      "DADA una administradora que ve la Lanzadera como otra persona, CUANDO mira el inicio, ENTONCES se pregunta a las aplicaciones de la persona vista, no a las de la administradora: a Expedientes y a No Conformidades si esa persona las abre, con los números de esa persona, y a ninguna si no; y al salir vuelve a leer las suyas.",
  },
  {
    id: "UAT-78",
    titulo: "Sin saltos al cargar y sin desbordes en pantalla estrecha",
    criterio:
      "DADA una persona que puede abrir Expedientes, CUANDO el número tarda en llegar, ENTONCES la tarjeta y la frase ocupan su sitio desde el principio y nada se mueve cuando llega, la lectura se anuncia con cortesía a quien usa un lector de pantalla, y a 390 y a 1280 píxeles la página no se desborda.",
  },
  {
    id: "UAT-79",
    titulo: "Normal, con fallo y sin datos reales, a 390 y 1280 píxeles",
    criterio:
      "DADAS las tres situaciones del inicio (con datos reales, con un fallo y sin datos reales), CUANDO se abren a 390 y a 1280 píxeles, ENTONCES cada una se ve completa, con el menú lateral, y quedan las capturas para revisarlas.",
  },
  {
    id: "UAT-61",
    titulo: "Una cuenta se bloquea por fallos y se avisa a quienes administran",
    criterio:
      "DADA una persona a un fallo del tope de contraseñas equivocadas sumando direcciones, CUANDO falla una vez más, ENTONCES recibe el mismo mensaje de siempre («Correo o contraseña incorrectos.»), la cuenta queda bloqueada (tampoco entra con la contraseña buena) y se pone en la cola de correo un solo mensaje, aunque sigan los intentos; el límite por dirección de cinco intentos no pone ninguno.",
  },
  {
    id: "UAT-62",
    titulo:
      "El bloqueo termina a los 15 minutos, salvo para quien está desactivado o bloqueado en Access",
    criterio:
      "DADA una cuenta bloqueada por fallos, CUANDO pasan los 15 minutos, ENTONCES la persona entra con su contraseña, la cuenta queda sin fallos y no se pone ningún correo más; y si en Access está desactivada o con fecha de bloqueo, sigue sin poder entrar con el mismo mensaje, y la web no escribe nada en su fila de Access.",
  },
  {
    id: "UAT-63",
    titulo: "El correo del bloqueo de una cuenta",
    criterio:
      "DADO el aviso de un bloqueo en la cola de correo, CUANDO lo lee quien administra la base, ENTONCES es de la aplicación «Lanzadera», va solo a las personas administradoras generales activas con la copia oculta de la instalación, dice en castellano formal quién es la persona, cuándo se bloqueó y hasta cuándo (hora de Madrid), y no lleva contraseñas, direcciones IP ni nada de lo probado.",
  },
  {
    id: "UAT-64",
    titulo: "Pedir el enlace desde el inicio de sesión y recibirlo por correo",
    criterio:
      "DADA una persona activa que ha olvidado su contraseña, CUANDO pulsa «He olvidado mi contraseña» en el inicio de sesión, escribe su correo y envía el formulario, ENTONCES ve un único mensaje fijo, con el foco en él y sin poder enviar otra vez; y en la cola de correo queda un solo mensaje de la aplicación «Lanzadera», solo para ella, sin copia oculta aunque la instalación la tenga, sin HTML y con el enlace en una línea propia cuya dirección es la configurada.",
  },
  {
    id: "UAT-65",
    titulo: "Abrir el enlace dos veces y usarlo una",
    criterio:
      "DADO el enlace recibido por correo, CUANDO se abre dos veces (como hace un filtro de correo antes que la persona) y después se elige la contraseña, ENTONCES abrirlo no lo gasta, la contraseña se guarda una sola vez, con ella se entra, el mismo enlace ya no sirve; y un enlace pedido después cancela el anterior.",
  },
  {
    id: "UAT-66",
    titulo: "La misma respuesta para cualquier correo, sin dejar nada",
    criterio:
      "DADOS un correo que no es de nadie, una persona desactivada y una persona administradora general, CUANDO piden el enlace, ENTONCES reciben exactamente la misma respuesta y el mismo mensaje en pantalla que una persona activa, y no se encola ningún correo ni se crea ningún enlace para las tres primeras.",
  },
  {
    id: "UAT-67",
    titulo: "La administradora envía el enlace por correo desde la ficha",
    criterio:
      "DADA una administradora que abre el enlace de acceso de una persona, CUANDO pulsa «Enviar enlace por correo», ENTONCES la pantalla dice que se ha enviado y no muestra el enlace; en la cola queda un solo mensaje para esa persona, el enlace sirve para elegir contraseña, la auditoría anota quién lo envió y que fue por correo, y a una persona administradora general no se le envía.",
  },
  {
    id: "UAT-68",
    titulo: "Enviar el enlace a 390 píxeles",
    criterio:
      "DADA una pantalla de 390 píxeles, CUANDO se abren «He olvidado mi contraseña» y el diálogo del enlace con el botón de enviar, ENTONCES ninguno se desborda en horizontal, Intro envía el formulario y quedan las capturas para revisarlas.",
  },
  {
    id: "UAT-69",
    titulo: "Con la función apagada no existe",
    criterio:
      "DADA una instalación sin la función encendida, CUANDO se abre el inicio de sesión y el diálogo del enlace, ENTONCES no hay «He olvidado mi contraseña» ni «Enviar enlace por correo», los dos servicios responden 404 y no se encola nada; el enlace en pantalla sigue funcionando.",
  },
  {
    id: "UAT-70",
    titulo: "Como mucho tres correos por hora y cuenta",
    criterio:
      "DADA una persona activa, CUANDO se pide cuatro veces su enlace en una hora, ENTONCES solo se encolan tres correos, la cuarta respuesta es igual a la primera y la auditoría guarda tres envíos por correo sin datos personales.",
  },
  {
    id: "UAT-89",
    titulo: "Un error inesperado avisa a quien administra, como mucho una vez por hora",
    criterio:
      "DADA una instalación con la dirección de avisos de errores configurada, CUANDO una ruta de lectura falla de verdad por un error de la base de datos, ENTONCES la persona recibe un error del servidor con su identificador de correlación y se pone en la cola de correo un solo mensaje de la aplicación «Lanzadera», con el asunto «Error inesperado en la Lanzadera», para esa dirección, en castellano formal, con el momento, el método y la plantilla de la ruta (no la dirección recibida), el identificador de correlación y el código de error de PostgreSQL, y sin el mensaje del error, la traza, datos personales ni nada de lo enviado; y un segundo error en la misma hora no pone otro mensaje.",
  },
  {
    id: "UAT-90",
    titulo: "El botón de ayuda abre y cierra con ratón y con teclado",
    criterio:
      "DADA una persona que ha entrado, CUANDO pulsa el botón de la interrogación de la cabecera, ENTONCES se abre el panel «Ayuda de esta pantalla» con los artículos de la pantalla; se cierra con su botón, con Escape y con un clic fuera, y el foco vuelve al botón que lo abrió; con Intro en el botón y con la tecla «?» se abre y se cierra igual.",
  },
  {
    id: "UAT-91",
    titulo: "La tecla «?» no estorba y se puede desactivar",
    criterio:
      "DADA una persona con la página abierta, CUANDO pulsa «?» mientras escribe en un campo o con un diálogo abierto, ENTONCES no se abre la ayuda y el campo recibe el carácter; al cerrar el diálogo, «?» vuelve a abrirla; y si desmarca «Activar atajo de teclado» en el panel, «?» no hace nada, tampoco al recargar, aunque el botón sigue abriéndola.",
  },
  {
    id: "UAT-92",
    titulo: "La búsqueda ignora las tildes y cada perfil ve solo sus artículos",
    criterio:
      "DADAS una persona usuaria y una administradora global, CUANDO buscan en la ayuda «contrasena» sin tilde, ENTONCES sale el artículo de la contraseña; la persona usuaria no ve ningún artículo de administración, ni en el Centro ni en el panel; la administradora los ve; y cuando la administradora ve la Lanzadera como una persona usuaria, ve solo los de esa persona, con su perfil.",
  },
  {
    id: "UAT-93",
    titulo: "La página /ayuda se abre directamente y está en el menú",
    criterio:
      "DADA cualquier persona, CUANDO escribe la dirección /ayuda en el navegador, ENTONCES el servidor la sirve (y sin sesión pide entrar y después muestra la ayuda); el menú tiene «Ayuda» para todos; el Centro se abre desde el panel con «Abrir Centro de Ayuda completo» y dice desde qué pantalla se llegó; y el bloque de soporte no enlaza con ningún tablero, porque la Lanzadera no tiene el suyo.",
  },
  {
    id: "UAT-94",
    titulo: "La ayuda no desplaza la página a lo ancho a 360, 390 y 1366 píxeles",
    criterio:
      "DADAS pantallas de 360, 390 y 1366 píxeles y una persona usuaria y una administradora, CUANDO abren el inicio con el panel de ayuda y el Centro de Ayuda, ENTONCES ninguno desborda en horizontal, el botón de la ayuda cabe en la cabecera y quedan las capturas del panel y del Centro a 1366 y 390 píxeles para el propietario.",
  },
  {
    id: "UAT-80",
    titulo: "Crear un token y ver su valor una sola vez",
    criterio:
      "DADA una persona con tokens activados, CUANDO elige un nombre, una caducidad y un nivel, confirma con su contraseña y lo crea, ENTONCES ve «Token creado» con el valor, «Copiar» y el aviso de que no se vuelve a enseñar; al volver a la lista solo ve cómo empieza, y ni la lista, ni recargar la página ni ninguna respuesta posterior del servidor lo enseñan de nuevo.",
  },
  {
    id: "UAT-81",
    titulo: "Una contraseña equivocada no crea nada",
    criterio:
      "DADA la confirmación con la contraseña, CUANDO se escribe una equivocada, ENTONCES el error sale junto al campo («La contraseña no es correcta.»), el diálogo sigue abierto, no se crea ningún token y la sesión no se cierra; con la correcta se crea.",
  },
  {
    id: "UAT-82",
    titulo: "Por aplicación, por partes y «Personalizado»",
    criterio:
      "DADA la pantalla de crear, CUANDO se elige «Leer» para una aplicación, ENTONCES aprobar queda sin acceso y el resto en leer sin verse «Personalizado»; con «Leer y cambiar» el resumen dice con claridad que incluye aprobar y rechazar, e informes queda en leer sin verse «Personalizado»; si se cambia una parte suelta, la aplicación pasa a «Personalizado» y el resumen enumera las partes; Expedientes, en solo lectura, solo ofrece «Sin acceso» y «Leer»; «Nunca podrá» dice crear otros tokens, cambiar contraseñas ni actuar como otra persona; y el token creado guarda exactamente esas partes.",
  },
  {
    id: "UAT-83",
    titulo: "Aviso rojo si el token puede cambiar personas o permisos",
    criterio:
      "DADA una persona administradora, CUANDO abre la pantalla de crear antes de simular nada, ENTONCES No Conformidades sale apagada con «Todavía no»; y con todo disponible, CUANDO elige «Leer y cambiar» en Personas o en Permisos, ENTONCES el resumen enseña el aviso rojo «Token muy potente», que no sale con «Leer» ni con «Leer y cambiar» en otras aplicaciones ni con «Leer» en Expedientes; «Leer todo» solo lee y «Quitar todo» lo deja todo sin acceso.",
  },
  {
    id: "UAT-84",
    titulo: "Retirar un token con confirmación",
    criterio:
      "DADA la lista de tokens, CUANDO se pulsa «Retirar», ENTONCES el botón pide confirmación («¿Seguro? Retirar ya»), salir de él lo deja como estaba y un doble clic solo pregunta, sin retirar nada; al confirmar, el token desaparece de la lista con un aviso, repetirlo por la API no da error y la fila queda retirada en el servidor.",
  },
  {
    id: "UAT-85",
    titulo: "Quien administra ve los tokens de todas las personas, sin su valor",
    criterio:
      "DADA una persona administradora, CUANDO elige «De todas las personas», ENTONCES ve los tokens de las demás con su nombre, cómo empiezan y sus permisos, nunca su valor; quien no administra no tiene esa opción ni puede pedir esa lista.",
  },
  {
    id: "UAT-86",
    titulo: "Una persona que no está en la lista no ve los tokens",
    criterio:
      "DADA una persona que no está en la lista de personas con tokens, CUANDO entra, ENTONCES el menú no tiene «Tokens», la página dice que no están activados para su cuenta y el servidor le responde 403 en todas las rutas de tokens.",
  },
  {
    id: "UAT-87",
    titulo: "Con «Ver como» no hay tokens",
    criterio:
      "DADA una administradora que ve la Lanzadera como una persona con tokens, CUANDO mira el menú y abre la página, ENTONCES no ve la entrada «Tokens», la página no los enseña ni deja crear o retirar, y el servidor responde 403; al salir, vuelve a verlos.",
  },
  {
    id: "UAT-88",
    titulo: "Los tokens en pantalla estrecha, a 390 y 1280 píxeles",
    criterio:
      "DADAS la lista, la pantalla de crear y el token creado, CUANDO se abren a 390 y a 1280 píxeles, ENTONCES se ven completas y sin desplazamiento horizontal, se manejan con el teclado, el foco pasa al título al cambiar de vista y quedan las capturas para revisarlas.",
  },
  {
    id: "UAT-95",
    titulo: "Dos aplicaciones con datos reales, una de ellas falla o tarda",
    criterio:
      "DADA una persona que abre Expedientes y No Conformidades, CUANDO una de las dos contesta con un error, con otra forma de respuesta o no contesta en 3 segundos, ENTONCES la otra enseña su número sin esperarla, la frase suma solo la que se ha leído y dice «Sin contar» la que falla, la que falla no enseña ningún número y ofrece «Reintentar», y al reintentar solo se vuelve a preguntar a esa; quedan las capturas del inicio y del menú a 1280 y 390 píxeles.",
  },
  {
    id: "UAT-96",
    titulo: "El número de No Conformidades es de cada persona y nadie ve el de otra",
    criterio:
      "DADAS dos personas con dos números distintos en No Conformidades (una de Calidad y un técnico), CUANDO cada una abre el inicio, ENTONCES ve el suyo con la frase que envía la aplicación; y CUANDO una administradora empieza o termina «Ver como», pasa de «Ver como» a «Actuar como», caduca la sesión y entra otra persona, o la página guardada vuelve con «Atrás» tras entrar otra persona, ENTONCES nunca se ve en pantalla el número de la otra: mientras la aplicación no contesta no hay número, cada cambio vuelve a preguntar y, si la persona del navegador ya no es la de la página, la página se recarga; quedan las capturas del inicio y del menú de cada una a 1280 y 390 píxeles.",
  },
  {
    id: "UAT-97",
    titulo: "Una escritura pedida con token espera confirmación en la campana",
    criterio:
      "DADA una administradora global con un token de «personas.registro:cambiar», CUANDO pide el alta de una persona con el token, ENTONCES responde 202 con «confirmacion_pendiente» y la persona no se crea; la campana muestra «1 pendiente de confirmar» con el resumen que redacta el servidor (nombre, correo y nombre del token, nunca el valor), al confirmar la persona queda registrada y la pendiente desaparece, y al rechazar otra no se crea y queda rechazada.",
  },
  {
    id: "UAT-98",
    titulo: "Las confirmaciones pendientes no se ven desde otra persona ni con «Ver como»",
    criterio:
      "DADA una confirmación pendiente de la administradora, CUANDO otra persona que no administra entra o la administradora ve la Lanzadera como otra persona, ENTONCES la campana no la enseña y el servidor responde 403; al salir de «Ver como» vuelve a verse; y en pantalla de 390 píxeles la campana abierta no tiene desplazamiento horizontal y quedan las capturas.",
  },
  {
    id: "UAT-99",
    titulo: "Personas de Access sin cuenta en la web",
    criterio:
      "DADAS tres personas que están en Access y no tienen cuenta en la web (una activa, una de baja y una administradora), CUANDO una administradora global las busca en «Personas», ENTONCES salen en la misma lista con «Sin cuenta en la web», con su estado y con «Ficha» y «Permisos» como únicos botones; la ficha es de solo lectura, no ofrece «Modificar» ni enseña ninguna contraseña, y nada se desborda a 1280 ni a 390 píxeles.",
  },
  {
    id: "UAT-104",
    titulo: "Escrituras sin resultado en el historial",
    criterio:
      "DADA una sesión de «Actuar como» ya terminada, CUANDO una administradora global abre el «Historial de suplantaciones», ENTONCES su fila no dice nada de resultados si no falta ninguno; y si una petición de escritura empezó y no consta su respuesta, dice «Escrituras sin resultado: 1», sin desplazamiento horizontal a 1366 ni a 390 píxeles.",
  },
  {
    id: "UAT-101",
    titulo: "Permisos guardados de quien no se le pueden cambiar",
    criterio:
      "DADAS una persona desactivada y una administradora global con cuenta, y una persona que solo está en Access, las tres con permisos guardados en Expedientes, CUANDO una administradora global pulsa «Permisos» en cada una, ENTONCES ve los permisos guardados de cada aplicación, sin casillas ni «Guardar», y una frase que dice qué significan: que ahora no puede entrar y son los que tendría, que entra en todas las aplicaciones aunque no tenga ninguno marcado, o que son los del Access; el servidor rechaza cambiarlos y no cambia nada; en una persona activa, «Permisos» sigue teniendo sus casillas; y nada se desborda a 1280 ni a 390 píxeles.",
  },
  {
    id: "UAT-100",
    titulo: "Quién usa una aplicación",
    criterio:
      "DADA una administradora global, CUANDO pulsa «Quién la usa» en una aplicación con versión web, ENTONCES ve una vez a cada persona con la sesión abierta que ha entrado en ella, con su nombre, su correo y su última entrada en hora de Madrid, y la frase que explica que no asegura que la estén usando en ese instante; quien ve o actúa como otra persona sale con su propio nombre y «Viendo como …» o «Actuando por …»; si no hay nadie, lo dice; en una aplicación que sigue en Access dice que se consulta en la Lanzadera de Access; quien no es administradora global recibe un 403; y a 390 píxeles no hay desplazamiento horizontal.",
  },
  {
    id: "UAT-103",
    titulo: "Reactivar a una persona con fecha de baja",
    criterio:
      "DADA una persona con fecha de baja y además bloqueada, CUANDO una administradora global pone «Activado» en «Sí» y guarda, ENTONCES la confirmación enseña la fecha de baja y avisa de que volverá a recibir los correos automáticos y a salir en las listas de responsables de las demás aplicaciones, con «No» enfocado; con «No» no cambia nada; si la fecha ha cambiado mientras tanto, no se guarda y se enseña la nueva; al confirmar, queda activada, sin fecha de baja ni de bloqueo, la auditoría guarda los tres valores anteriores y la persona entra con su contraseña de siempre; a 1280 y a 390 píxeles la confirmación se ve entera, sin desplazamiento horizontal.",
  },
  {
    id: "UAT-105",
    titulo: "Modificar la ficha de una aplicación",
    criterio:
      "DADA una administradora global en la ficha de una aplicación, CUANDO pulsa «Modificar», ENTONCES ve los 15 datos que se modifican y lo que pasa si alguien tiene la ficha abierta en Access; un dato que falta se dice junto a su campo sin enviar nada; un cambio sin efecto en Access se guarda sin preguntar y la lista y la ficha enseñan lo nuevo; con algún efecto se pide confirmación, con «No» enfocado, el valor anterior, el nuevo y el efecto de cada dato, y marcado con palabras lo que puede dejar de funcionar; con «No» no cambia nada y se conserva lo escrito, igual que con un nombre repetido, un servidor ocupado o sin red; si otra persona ha cambiado los datos, no se guarda y se enseñan los actuales; el nombre de una aplicación protegida no se puede cambiar y se dice por qué, pero lo demás sí; la auditoría guarda el valor anterior y el nuevo; al ver o actuar como otra persona la pantalla no está disponible; y a 1280 y a 390 píxeles no hay desplazamiento horizontal.",
  },
  {
    id: "UAT-106",
    titulo: "Guardar sin conexión no se envía después solo",
    criterio:
      "DADA una administradora global con los datos de una persona cambiados en el formulario, CUANDO pulsa «Guardar» sin conexión, ENTONCES el formulario dice que no se ha podido guardar y conserva lo escrito; al volver la conexión no se envía nada hasta que pulsa «Guardar» de nuevo.",
  },
  {
    id: "UAT-110",
    titulo: "Con la contraseña caducada, elegir otra y entrar",
    criterio:
      "DADA una persona con la contraseña caducada, CUANDO la escribe y pulsa «Entrar», ENTONCES la pantalla le pide otra, con su correo a la vista, sin pedirle otra vez la anterior y con el foco en el primer campo; al guardarla entra en la página a la que iba, y la contraseña no queda en la dirección ni en el navegador; lo mismo cuando la sesión caduca con la página abierta; y si está exenta, entra sin cambiarla.",
  },
  {
    id: "UAT-111",
    titulo: "Lo que puede fallar al elegir otra contraseña",
    criterio:
      "DADA la pantalla que pide otra contraseña, CUANDO la nueva es corta, no coincide con su repetición, es la misma o es fácil de adivinar, ENTONCES el error sale en su campo, con el foco en él; sin conexión, con el límite de intentos agotado o con un error del servidor lo dice y se puede seguir, y al volver la red no se envía nada; y si ya no ha caducado, si la anterior ya no vale o si no se sabe qué ha pasado, vuelve al inicio de sesión con el motivo, el correo escrito y la contraseña vacía.",
  },
  {
    id: "UAT-112",
    titulo: "Con la contraseña caducada y sin recordarla",
    criterio:
      "DADA una persona con la contraseña caducada que no la recuerda, CUANDO abre el inicio de sesión, ENTONCES ve «He olvidado mi contraseña» si la instalación envía enlaces por correo y, si no, a quién pedir uno; y con un enlace elige otra y entra.",
  },
  {
    id: "UAT-113",
    titulo: "Volver sin cambiar la contraseña caducada",
    criterio:
      "DADA la pantalla que pide otra contraseña con algo escrito, CUANDO se pulsa «Volver a iniciar sesión» o se recarga, ENTONCES no se envía nada, el inicio de sesión sale con la contraseña vacía y lo escrito se ha olvidado.",
  },
  {
    id: "UAT-114",
    titulo: "Cambiar la contraseña desde «Mi perfil» y desde la ficha propia",
    criterio:
      "DADA una persona en «Mi perfil», o una administradora global en su propia ficha, CUANDO pulsa «Cambiar contraseña», ENTONCES se abre el mismo diálogo que desde la cabecera, y al cambiarla dice que la de la Lanzadera de Access no cambia; en la ficha de otra persona y al ver como otra persona el botón no sale.",
  },
  {
    id: "UAT-109",
    titulo: "Cuántos días le quedan a la contraseña de la web",
    criterio:
      "DADA una instalación con CONTRASENA_CADUCA_DIAS=90, CUANDO se abren la ficha de una persona y su «Mi perfil», ENTONCES las dos dicen los días que faltan, que caduca hoy el último día, cuántos hace que caducó o que nunca caduca si está exenta, de usted en «Mi perfil» y de «esta persona» en la ficha, y la sesión que ya tenía abierta no se corta al caducar; en una instalación sin plazo no se dice nada; y a 1280 y a 390 píxeles no hay desplazamiento horizontal.",
  },
  {
    id: "UAT-108",
    titulo: "Contraseña: nunca caduca",
    criterio:
      "DADA una administradora global en la ficha de una persona, CUANDO marca o quita «Contraseña: nunca caduca» en «Modificar» y guarda, ENTONCES el Access guarda -1 o 0, y la ficha y «Mi perfil» dicen «Sí» o «No»; el formulario explica que vale para las dos Lanzaderas; si otra persona cambió la casilla mientras tanto, no se guarda y se enseñan los valores actuales; tras guardar, el aviso queda separado de la primera línea de la ficha; y a 1280 y a 390 píxeles no hay desplazamiento horizontal.",
  },
];
