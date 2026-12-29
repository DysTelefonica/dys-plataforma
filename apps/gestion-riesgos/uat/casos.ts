import arbol from "./datos/casos-arbol.json" with { type: "json" };
import entrada from "./datos/casos-entrada.json" with { type: "json" };
import fichaBiblioteca from "./datos/casos-ficha-biblioteca.json" with { type: "json" };
import proyecto from "./datos/casos-proyecto.json" with { type: "json" };
import tareas from "./datos/casos-tareas.json" with { type: "json" };

export const CASOS = [...entrada, ...arbol, ...fichaBiblioteca, ...proyecto, ...tareas];
