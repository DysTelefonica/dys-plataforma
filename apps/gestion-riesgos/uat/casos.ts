import arbol from "./datos/casos-arbol.json" with { type: "json" };
import entrada from "./datos/casos-entrada.json" with { type: "json" };

export const CASOS = [...entrada, ...arbol];
