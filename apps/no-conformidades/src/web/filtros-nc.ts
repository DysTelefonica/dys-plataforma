import {
  type ColumnaNc,
  type ConsultaNc,
  consultaNcSchema,
  type OpcionesNc,
} from "../shared/nc-proyecto";
import { conNombre, definirBusqueda, ESTADO, iguales, SI_NO } from "./definir-busqueda";

export const BUSQUEDA_NC = definirBusqueda<ConsultaNc, OpcionesNc>({
  esquema: consultaNcSchema,
  principales: ["q", "estado", "expediente", "calidad"],
  filtros: {
    q: { etiqueta: "Descripción, causa, acciones o tareas" },
    estado: ESTADO,
    expediente: {
      etiqueta: "Expediente",
      vacio: "Todos",
      valores: (o) =>
        o.expedientes.map((e) => ({
          valor: e.id,
          texto: [e.nombre, e.titulo].filter(Boolean).join(" · "),
        })),
    },
    calidad: {
      etiqueta: "Responsable de Calidad",
      vacio: "Todos",
      valores: (o) => conNombre(o.calidad),
    },
    codigo: { etiqueta: "Código", vacio: "Todos", valores: (o) => iguales(o.codigos) },
    descripcion: { etiqueta: "Descripción" },
    jefe: { etiqueta: "Jefe de proyecto", vacio: "Todos", valores: (o) => conNombre(o.jefes) },
    tipo: { etiqueta: "Tipo", vacio: "Todos", valores: (o) => conNombre(o.tipos) },
    juridica: { etiqueta: "Jurídica", vacio: "Todas", valores: (o) => iguales(o.juridicas) },
    requiereControl: { etiqueta: "Con control de eficacia", ...SI_NO },
    controlDescrito: { etiqueta: "Control de eficacia relleno", ...SI_NO },
    cerrada: { etiqueta: "Reg. cerrados", ...SI_NO },
    notas: { etiqueta: "Texto de las notas" },
  },
});

export const COLUMNAS: Record<ColumnaNc, string> = {
  codigo: "Código",
  descripcion: "Descripción",
  expediente: "Expediente",
  estado: "Estado",
  apertura: "Apertura",
  cierre: "Cierre",
};

type Persona = { id: number; nombre: string };
/** La lista, con esa persona delante si se filtra por ella y no está. */
export const conPersona = (personas: Persona[], id: number | undefined, nombre: string) =>
  id === undefined || personas.some((p) => p.id === id) ? personas : [{ id, nombre }, ...personas];

/** Las opciones, con quien entra entre los jefes de proyecto si empieza filtrando por las suyas y no lo es de ninguna. */
export function conmigo(opciones: OpcionesNc, nombre: string): OpcionesNc {
  return { ...opciones, jefes: conPersona(opciones.jefes, opciones.inicial.jefe, nombre) };
}
