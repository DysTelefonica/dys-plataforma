import type { PuertoDependenciasExternas } from "./puerto.js";

/**
 * Adaptador del MVP: responde siempre «sin dependencias».
 *
 * NO ES VÁLIDO CONTRA DATOS REALES. Es lo que respondería el legacy sobre la base sintética, donde
 * no existen `TbProyectos_AGEDYS`, `TbProyectos_Riesgos`, `TbUsuarios_HPS` ni `TbNoConformidades`
 * (tablas de otras aplicaciones). Con datos reales, este adaptador dejaría eliminar un expediente
 * que AGEDYS, Gestión de Riesgos, HPS o No Conformidades están usando: antes de publicar contra
 * ellos hay que sustituirlo por uno que lea las otras aplicaciones de verdad. Cómo se leen (cada
 * una tiene su propia base) es un diseño de la convivencia con SANEAMIENTO; hasta entonces no se
 * publica contra datos reales. Eliminar tampoco borra ni actualiza filas de otras aplicaciones.
 */
export const adaptadorSinDependencias: PuertoDependenciasExternas = {
  async de() {
    return { dpds: [], gestionesDeRiesgo: [], usuariosHps: [], noConformidades: [] };
  },
};
