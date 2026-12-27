import { useIsFetching, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import { AvisoRevisar } from "./AvisoRevisar";
import { ErrorApi, fetchExcelNc, fetchNcProyecto, fetchOpcionesNc } from "./api";
import { BuscarTabla } from "./BuscarTabla";
import { descargar } from "./descarga";
import { BUSQUEDA_NC, conmigo } from "./filtros-nc";
import { Icon } from "./Icon";
import { ListaBusqueda } from "./ListaBusqueda";
import { Proximamente } from "./Proximamente";
import { SesionCaducada } from "./SesionCaducada";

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
  const excel = useMutation({
    mutationFn: () => {
      const { consulta } = BUSQUEDA_NC.leer(params, inicial);
      return fetchExcelNc(BUSQUEDA_NC.aPeticion({ ...consulta, page: undefined, size: undefined }));
    },
    onSuccess: ({ blob, nombre }) => descargar(blob, nombre),
  });
  // Solo vuelve a pedir lo que se ve: el estado y las fechas ya se calculan al leer (D-03).
  const cliente = useQueryClient();
  const pidiendo = useIsFetching({ queryKey: ["nc-proyecto"] }) > 0;
  const errorExcel = excel.error instanceof ErrorApi ? excel.error : undefined;

  return (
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
          <button
            type="button"
            className="btn"
            disabled={excel.isPending || !total}
            onClick={() => excel.mutate()}
          >
            <Icon nombre="file" />
            {excel.isPending ? "Exportando…" : "Exportar a Excel"}
          </button>
          <Proximamente texto="Informe Word" icono="file" />
          {me.rol !== "tecnico" && <Proximamente texto="Nueva" icono="plus" />}
        </>
      )}
      avisos={
        errorExcel?.estado === 401 ? (
          <SesionCaducada />
        ) : (
          excel.error && (
            <p className="note red" role="alert">
              <b>
                {errorExcel?.estado === 400 && errorExcel.texto
                  ? errorExcel.texto
                  : "No se ha podido exportar. Vuelva a intentarlo."}
              </b>
            </p>
          )
        )
      }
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
  );
}
