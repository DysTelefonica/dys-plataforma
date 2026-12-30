import arbol from "./datos/casos-arbol.json" with { type: "json" };
import entrada from "./datos/casos-entrada.json" with { type: "json" };
import fase2Proyectos from "./datos/casos-fase2-proyectos.json" with { type: "json" };
import fase2bEdiciones from "./datos/casos-fase2b-ediciones.json" with { type: "json" };
import fase4a from "./datos/casos-fase4a.json" with { type: "json" };
import fase4b from "./datos/casos-fase4b.json" with { type: "json" };
import fase5a from "./datos/casos-fase5a.json" with { type: "json" };
import fase5b from "./datos/casos-fase5b.json" with { type: "json" };
import fichaBiblioteca from "./datos/casos-ficha-biblioteca.json" with { type: "json" };
import planesPriorizacion from "./datos/casos-planes-priorizacion.json" with { type: "json" };
import proyecto from "./datos/casos-proyecto.json" with { type: "json" };
import riesgosEscritura from "./datos/casos-riesgos-escritura.json" with { type: "json" };
import tareas from "./datos/casos-tareas.json" with { type: "json" };

export const CASOS = [
  ...entrada,
  ...arbol,
  ...fichaBiblioteca,
  ...proyecto,
  ...tareas,
  ...fase2Proyectos,
  ...fase2bEdiciones,
  ...riesgosEscritura,
  ...planesPriorizacion,
  ...fase4a,
  ...fase4b,
  ...fase5a,
  ...fase5b,
];
