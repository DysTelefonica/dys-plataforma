import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import { AvisoRevisar } from "./AvisoRevisar";
import { fetchExcelNc, fetchNcProyecto, fetchOpcionesNc } from "./api";
import { BuscarTabla } from "./BuscarTabla";
import { useExportarExcel } from "./ExportarExcel";
import { BUSQUEDA_NC, conmigo } from "./filtros-nc";
import { HechoAlLlegar } from "./Hecho";
import { Icon } from "./Icon";
import { ListaBusqueda } from "./ListaBusqueda";
import { Proximamente } from "./Proximamente";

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
  const excel = useExportarExcel(() => {
    const { consulta } = BUSQUEDA_NC.leer(params, inicial);
    return fetchExcelNc(BUSQUEDA_NC.aPeticion({ ...consulta, page: undefined, size: undefined }));
  });
  // Solo vuelve a pedir lo que se ve: el estado y las fechas ya se calculan al leer (D-03).
  const cliente = useQueryClient();
  const pidiendo = useIsFetching({ queryKey: ["nc-proyecto"] }) > 0;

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
            <button
              type="button"
              className="btn"
              disabled={pidiendo}
              onClick={() => void cliente.invalidateQueries({ queryKey: ["nc-proyecto"] })}
            >
              Actualizar
            </button>
            {excel.boton(Boolean(total))}
            <Proximamente texto="Informe Word" icono="file" />
            {me.rol !== "tecnico" && (
              <Link className="btn" to="/nueva">
                <Icon nombre="plus" />
                Nueva
              </Link>
            )}
          </>
        )}
        avisos={excel.aviso}
        trasRecuento={<AvisoRevisar consulta={BUSQUEDA_NC.leer(params, inicial).consulta} />}
        recuento={({ jefe }, con, enfocar) =>
          jefe !== undefined && jefe === inicial?.jefe
            ? {
                sigue: " en las que usted es jefe de proyecto",
                enlace: (
                  <Link to={{ search: con({ jefe: undefined }).toString() }} onClick={enfocar}>
                    Ver las de todos
                  </Link>
                ),
              }
            : {}
        }
      />
    </>
  );
}
