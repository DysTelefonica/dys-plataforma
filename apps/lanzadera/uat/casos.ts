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
];
