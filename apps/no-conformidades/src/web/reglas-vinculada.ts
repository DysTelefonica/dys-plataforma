import type { InicioVinculada } from "../shared/vinculada-proyecto";
import {
  type AltaVinculada,
  CAMPOS_ALTA_VINCULADA,
  descripcionVinculada,
} from "../shared/vinculada-proyecto";
import { comprobarAlta, type ErroresAlta, type ValoresAlta, valoresIniciales } from "./alta";
import { fecha } from "./definir-busqueda";

/* Las reglas del alta de una vinculada, sin nada de React. */

/** Los cuatro campos que se eligen, como empiezan. Si el expediente de la original ya no existe, hay que elegir otro. */
export const valoresVinculada = ({ valores: v, expediente }: InicioVinculada): ValoresAlta => ({
  ...valoresIniciales(),
  ...v,
  idExpediente: expediente ? String(expediente.id) : "",
});

/** Lo que se envía, o lo que falta o no vale de esos cuatro campos. */
export function comprobarVinculada(
  valores: ValoresAlta,
  { original, valores: iniciales }: InicioVinculada,
): { alta?: AltaVinculada; errores: ErroresAlta } {
  const { errores: todos } = comprobarAlta(valores);
  const { idExpediente, descripcion, fechaApertura, detectadoPor } = valores;
  if (descripcionVinculada.safeParse(descripcion).success) delete todos.descripcion;
  // El de la original vale aunque ya no se ofrezca.
  if (detectadoPor && detectadoPor === iniciales.detectadoPor) delete todos.detectadoPor;
  if (fechaApertura && original.fechaApertura && fechaApertura < original.fechaApertura) {
    todos.fechaApertura = `No puede ser anterior a la de la original, ${fecha(original.fechaApertura)}`;
  }
  const errores: ErroresAlta = {};
  for (const c of CAMPOS_ALTA_VINCULADA) if (todos[c]) errores[c] = todos[c];
  if (Object.keys(errores).length > 0) return { errores };
  const alta = { idExpediente: Number(idExpediente), descripcion, fechaApertura, detectadoPor };
  return { alta, errores };
}

const contar = (n: number, uno: string, varias: string) => `${n} ${n === 1 ? uno : varias}`;

/** Lo que se copia de la original, como se lee. */
export function textosCopiados(c: InicioVinculada["copiado"]) {
  const previsto = fecha(c.fechaPrevistaControlEficacia);
  return {
    control:
      c.requiereControlEficacia === "Sí" && previsto
        ? `Sí, previsto para el ${previsto}`
        : c.requiereControlEficacia,
    acciones:
      c.acciones === 0
        ? "Ninguna"
        : `${contar(c.acciones, "acción", "acciones")} y ${contar(c.tareas, "tarea", "tareas")}`,
  };
}
