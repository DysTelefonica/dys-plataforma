import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import { AvisoRevisar } from "./AvisoRevisar";
import { fetchExcelNc, fetchInforme, fetchNcProyecto, fetchOpcionesNc } from "./api";
import { BuscarExpediente } from "./BuscarExpediente";
import { BuscarTabla } from "./BuscarTabla";
import { useExportarExcel, useInformeWord } from "./ExportarExcel";
import { BUSQUEDA_NC, conmigo } from "./filtros-nc";
import { HechoAlLlegar } from "./Hecho";
import { Icon } from "./Icon";
import { ListaBusqueda } from "./ListaBusqueda";

/** «Buscar no conformidad» de proyecto. */
export function Buscar({ me, caducada }: { me: Me; caducada: boolean }) {
  const [params] = useSearchParams();
  const valores = useQuery({
    queryKey: ["opciones-nc"],
    queryFn: ({ signal }) => fetchOpcionesNc(signal),
  });
  const opciones = valores.data && conmigo(valores.data, me.nombre);
  const inicial = opciones?.inicial;

  // Todas las del resultado, no solo la página que se ve.
  const todas = () => {
    const { consulta } = BUSQUEDA_NC.leer(params, inicial);
    return BUSQUEDA_NC.aPeticion({ ...consulta, page: undefined, size: undefined });
  };
  const excel = useExportarExcel(() => fetchExcelNc(todas()));
  const informe = useInformeWord(() => fetchInforme("nc-proyecto", todas()));

  return (
    <>
      <HechoAlLlegar />
      <ListaBusqueda
        titulo="No conformidades de proyecto"
        busqueda={BUSQUEDA_NC}
        valores={valores}
        opciones={opciones}
        inicial={inicial}
        clave="nc-proyecto"
        pedir={fetchNcProyecto}
        Tabla={BuscarTabla}
        caducada={caducada}
        acciones={(total) => (
          <>
            {excel.boton(Boolean(total))}
            {informe.boton(Boolean(total))}
            {me.rol !== "tecnico" && (
              <Link className="btn" to="/nueva">
                <Icon nombre="plus" />
                Nueva
              </Link>
            )}
          </>
        )}
        avisos={
          <>
            {excel.aviso}
            {informe.aviso}
          </>
        }
        trasFiltros={(filtrar) => (
          <BuscarExpediente
            calidad={opciones?.calidad ?? []}
            alElegir={(expediente) => filtrar({ expediente })}
          />
        )}
        trasRecuento={<AvisoRevisar consulta={BUSQUEDA_NC.leer(params, inicial).consulta} />}
        recuento={({ jefe }, enlazar) =>
          jefe !== undefined && jefe === inicial?.jefe
            ? {
                sigue: " en las que usted es jefe de proyecto",
                enlace: enlazar({ jefe: undefined }, "Ver las de todos"),
              }
            : {}
        }
      />
    </>
  );
}
