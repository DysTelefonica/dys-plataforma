import arbol from "./datos/casos-arbol.json" with { type: "json" };
import avisoPruebas from "./datos/casos-aviso-pruebas.json" with { type: "json" };
import buscador from "./datos/casos-buscador.json" with { type: "json" };
import entrada from "./datos/casos-entrada.json" with { type: "json" };
import fase2Proyectos from "./datos/casos-fase2-proyectos.json" with { type: "json" };
import fase2bEdiciones from "./datos/casos-fase2b-ediciones.json" with { type: "json" };
import fichaBiblioteca from "./datos/casos-ficha-biblioteca.json" with { type: "json" };
import pendientes from "./datos/casos-pendientes.json" with { type: "json" };
import proyecto from "./datos/casos-proyecto.json" with { type: "json" };
import tareas from "./datos/casos-tareas.json" with { type: "json" };

export const CASOS = [
  ...entrada,
  ...arbol,
  ...buscador,
  ...fichaBiblioteca,
  ...proyecto,
  ...tareas,
  ...fase2Proyectos,
  ...fase2bEdiciones,
  ...avisoPruebas,
  ...pendientes,
];
