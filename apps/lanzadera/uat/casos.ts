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
];
