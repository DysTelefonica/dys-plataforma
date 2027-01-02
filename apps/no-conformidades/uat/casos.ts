import alta from "./datos/casos-alta.json" with { type: "json" };
import auditorias from "./datos/casos-auditorias.json" with { type: "json" };
import busqueda from "./datos/casos-busqueda.json" with { type: "json" };
import capacidades from "./datos/casos-capacidades.json" with { type: "json" };
import correos from "./datos/casos-correos.json" with { type: "json" };
import edicion from "./datos/casos-edicion.json" with { type: "json" };
import edicionFicha from "./datos/casos-edicion-ficha.json" with { type: "json" };
import entrada from "./datos/casos-entrada.json" with { type: "json" };
import escribirAuditorias from "./datos/casos-escribir-auditorias.json" with { type: "json" };
import ficha from "./datos/casos-ficha.json" with { type: "json" };
import indicadores from "./datos/casos-indicadores.json" with { type: "json" };
import informes from "./datos/casos-informes.json" with { type: "json" };
import marco from "./datos/casos-marco.json" with { type: "json" };
import menu from "./datos/casos-menu.json" with { type: "json" };
import pendientes from "./datos/casos-pendientes.json" with { type: "json" };
import seguimiento from "./datos/casos-seguimiento.json" with { type: "json" };
import tipos from "./datos/casos-tipos.json" with { type: "json" };
import vinculada from "./datos/casos-vinculada.json" with { type: "json" };

/** Los criterios de aceptación. Cada prueba lleva su `id` en el título y en sus evidencias. */
export const CASOS = [
  ...entrada,
  ...menu,
  ...marco,
  ...busqueda,
  ...ficha,
  ...auditorias,
  ...seguimiento,
  ...alta,
  ...edicion,
  ...edicionFicha,
  ...vinculada,
  ...correos,
  ...escribirAuditorias,
  ...tipos,
  ...indicadores,
  ...informes,
  ...capacidades,
  ...pendientes,
];
