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
];
