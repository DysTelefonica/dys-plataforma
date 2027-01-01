import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import {
  COLUMNAS_NC_AUDITORIA,
  type ColumnaNcAuditoria,
  type ConsultaNcAuditoria,
  consultaNcAuditoriaSchema,
  type OpcionesNcAuditoria,
  type PaginaNcAuditoria,
  TITULOS_TIPO,
} from "../shared/auditorias";
import type { Me } from "../shared/me";
import { fetchInforme, fetchNcAuditoria, fetchOpcionesNcAuditoria } from "./api";
import { CabeceraOrdenable, Celda, Estado, type PropsTabla } from "./BuscarTabla";
import { conNombre, conTitulo, definirBusqueda, ESTADO, fecha, SI_NO } from "./definir-busqueda";
import { useInformeWord } from "./ExportarExcel";
import { conPersona } from "./filtros-nc";
import { Icon } from "./Icon";
import { ListaBusqueda } from "./ListaBusqueda";

const BUSQUEDA = definirBusqueda<ConsultaNcAuditoria, OpcionesNcAuditoria>({
  esquema: consultaNcAuditoriaSchema,
  principales: ["q", "estado", "auditoria", "responsable"],
  filtros: {
    q: { etiqueta: "Descripción, causa, acciones o tareas" },
    estado: ESTADO,
    auditoria: { etiqueta: "Auditoría", vacio: "Todas", valores: (o) => conNombre(o.auditorias) },
    responsable: {
      etiqueta: "Responsable de implantación",
      vacio: "Todos",
      valores: (o) => conNombre(o.responsables),
    },
    descripcion: { etiqueta: "Descripción" },
    tipo: { etiqueta: "Tipo", vacio: "Todos", valores: () => conTitulo(TITULOS_TIPO) },
    requiereControl: { etiqueta: "Con control de eficacia", ...SI_NO },
    controlDescrito: { etiqueta: "Control de eficacia relleno", ...SI_NO },
  },
});

const COLUMNAS: Record<ColumnaNcAuditoria, string> = {
  auditoria: "Auditoría y número",
  descripcion: "Descripción",
  tipo: "Tipo",
  responsable: "Responsable",
  estado: "Estado",
  apertura: "Apertura",
  cierre: "Cierre",
};

function Tabla({ filas, busqueda, ...orden }: PropsTabla<PaginaNcAuditoria["items"][number]>) {
  return (
    <table>
      <CabeceraOrdenable columnas={COLUMNAS_NC_AUDITORIA.map((c) => [c, COLUMNAS[c]])} {...orden} />
      <tbody>
        {filas.map((f) => (
          <tr key={f.id}>
            <td>
              <Link className="codigo" to={`/nc-auditoria/${f.id}`} state={{ busqueda }}>
                {f.auditoria} · {f.numero}
              </Link>
            </td>
            <td>{f.descripcion}</td>
            <Celda
              rotulo={COLUMNAS.tipo}
              valor={(TITULOS_TIPO as Record<string, string>)[f.tipo] ?? f.tipo}
            />
            <Celda rotulo={COLUMNAS.responsable} valor={f.responsable} />
            <td>
              <Estado estado={f.estado} />
            </td>
            <Celda rotulo={COLUMNAS.apertura} valor={fecha(f.apertura)} />
            <Celda rotulo={COLUMNAS.cierre} valor={fecha(f.cierre)} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** «Buscar NC auditorías». */
export function BuscarNcAuditoria({ me, caducada }: { me: Me; caducada: boolean }) {
  const valores = useQuery({
    queryKey: ["opciones-nc-auditoria"],
    queryFn: ({ signal }) => fetchOpcionesNcAuditoria(signal),
  });
  const inicial = valores.data?.inicial;
  // Quien no está en la lista de responsables también empieza por las suyas, como en el Access.
  const opciones = valores.data && {
    ...valores.data,
    responsables: conPersona(valores.data.responsables, inicial?.responsable, me.nombre),
  };
  const [params] = useSearchParams();
  // Todas las del resultado, no solo la página que se ve.
  const informe = useInformeWord(() => {
    const { consulta } = BUSQUEDA.leer(params, inicial);
    return fetchInforme(
      "nc-auditoria",
      BUSQUEDA.aPeticion({ ...consulta, page: undefined, size: undefined }),
    );
  });
  return (
    <ListaBusqueda
      titulo="No conformidades de auditoría"
      busqueda={BUSQUEDA}
      valores={valores}
      opciones={opciones}
      inicial={inicial}
      clave="nc-auditoria"
      pedir={fetchNcAuditoria}
      Tabla={Tabla}
      // Al cambiar la auditoría se vacía el estado (Form_FormNCAuditoriaGestion.cls:13-16).
      alCambiar={(c) => ("auditoria" in c ? { ...c, estado: undefined } : c)}
      caducada={caducada}
      avisos={informe.aviso}
      acciones={(total) => (
        <>
          {informe.boton(Boolean(total))}
          <Link className="btn" to="/nueva-nc-auditoria">
            <Icon nombre="plus" />
            Nueva
          </Link>
        </>
      )}
    />
  );
}
