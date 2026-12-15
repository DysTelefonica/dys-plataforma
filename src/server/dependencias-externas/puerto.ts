/**
 * Puerto «dependencias externas del expediente»: lo que otras aplicaciones guardan sobre un
 * expediente y que, en el legacy, impide eliminarlo (`ExpedienteOperaciones.MotivoEliminarNoOK`,
 * :2203-2264). Cada aplicación tiene su propia base, así que Expedientes no las puede consultar
 * con sus propias tablas: el puerto separa la regla (qué bloquea y con qué mensaje, en
 * `eliminar.ts`) de cómo se leen esos datos (el adaptador).
 */

/** El expediente por el que se pregunta: su id y los dos códigos con los que lo conocen las otras aplicaciones. */
export type ExpedienteConsultado = {
  id: number;
  /** `TbExpedientes.CodExp`; cadena vacía si no tiene. */
  codExp: string;
  /** `TbExpedientes.CodS4H`; cadena vacía si no tiene. */
  codS4H: string;
};

/**
 * Los elementos que cada aplicación tiene vinculados al expediente, ya con el texto que el legacy
 * lista en el mensaje (una línea por elemento, en el orden que daría el legacy):
 *  - `dpds`: `TbProyectos_AGEDYS.CODPROYECTOS` donde `IDExpediente` es el expediente
 *    (`getDPDsParaExpediente`, FUNCIONES UTILES.bas:2337).
 *  - `gestionesDeRiesgo`: `TbProyectos_Riesgos.IDProyecto` donde `Proyecto` es CodExp y después
 *    donde es CodS4H (`getGestionesDeRiesgoParaExpediente`, :2379). Las dos listas se suman: el
 *    legacy pisa la de CodExp con la de CodS4H (`Expediente.cls:1257-1262`, defecto anotado en
 *    docs/defectos-legacy.md).
 *  - `usuariosHps`: «Nombre Apellido_1 Apellido_2» de `TbUsuarios_HPS` donde `IDExpediente` es el
 *    expediente (`getHPSParaExpediente`, :2422).
 *  - `noConformidades`: `TbNoConformidades.CodigoNoConformidad` donde `EXPEDIENTE` es CodExp y
 *    después donde es CodS4H (`getNCParaExpediente`, :2538).
 */
export type DependenciasExternas = {
  dpds: string[];
  gestionesDeRiesgo: string[];
  usuariosHps: string[];
  noConformidades: string[];
};

export type PuertoDependenciasExternas = {
  /** Si no se puede leer una aplicación, lanza: la eliminación falla y no se borra nada. */
  de(expediente: ExpedienteConsultado): Promise<DependenciasExternas>;
};
