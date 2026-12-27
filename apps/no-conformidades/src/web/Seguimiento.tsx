import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { TITULOS_ESTADO } from "../shared/estado";
import type { Me } from "../shared/me";
import type { OpcionesNc } from "../shared/nc-proyecto";
import {
  type PaginaRevision,
  type PaginaTareas,
  PENDIENTES,
  REVISIONES,
} from "../shared/seguimiento";
import { ErrorApi, fetchInicialSeguimiento, fetchOpcionesNc, fetchSeguimiento } from "./api";
import { Celda, Estado } from "./BuscarTabla";
import { conNombre, fecha } from "./definir-busqueda";
import { EstadoTarea, Pestanas } from "./FichaPartes";
import { conmigo } from "./filtros-nc";
import { Icon } from "./Icon";
import { Proximamente } from "./Proximamente";
import { SesionCaducada } from "./SesionCaducada";

type Lista = "tareas" | "revision";
type Opcion = { valor: string | number; texto: string };

/** Lo que lleva la dirección cuando no se filtra por estado; sin nada, son las pendientes. */
const TODAS = "todas";
// Los de los desplegables del Access (Form_FormNCProyectoSeguimientoTareas.cls:479-483 y
// Form_FormNCProyectoSeguimientoNC.cls:441-448), más «Todas», que allí es dejarlo vacío.
const ESTADOS: Record<Lista, Opcion[]> = {
  tareas: [
    { valor: "", texto: "Pendientes" },
    { valor: "ACTIVA", texto: "Activa" },
    { valor: "PTEREPLANIFICAR", texto: "Pendiente de replanificar" },
    { valor: TODAS, texto: "Todas" },
  ],
  revision: [
    { valor: "", texto: "Pendientes" },
    ...REVISIONES.map((r) => ({ valor: r, texto: TITULOS_ESTADO[r] })),
    { valor: TODAS, texto: "Todas" },
  ],
};

/** Los filtros que comparten las dos listas. */
const COMUNES = ["responsable", "calidad", "expediente"] as const;
const COMUN: Record<
  (typeof COMUNES)[number],
  { etiqueta: string; valores: (o: OpcionesNc) => Opcion[] }
> = {
  responsable: { etiqueta: "Responsable", valores: (o) => conNombre(o.jefes) },
  calidad: { etiqueta: "Responsable de Calidad", valores: (o) => conNombre(o.calidad) },
  expediente: { etiqueta: "Expediente", valores: (o) => conNombre(o.expedientes) },
};

const n = (x: number) => x.toLocaleString("es-ES");

/** La fecha y, si ya ha llegado, cuánto hace. */
function Prevista({ dia }: { dia: string }) {
  const hoy = new Date();
  const dias = Math.round(
    (Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()) - Date.parse(dia)) / 86_400_000,
  );
  return (
    <>
      {fecha(dia)}
      {dias >= 0 && (
        <div className="sub">
          {dias === 0 ? "Hoy" : `Hace ${n(dias)} ${dias === 1 ? "día" : "días"}`}
        </div>
      )}
    </>
  );
}

function Nc({ fila: f }: { fila: { ncId: number; nc: string; expediente: string } }) {
  const { pathname, search } = useLocation();
  return (
    <td>
      <Link to={`/proyecto/${f.ncId}`} state={{ volver: pathname + search }}>
        <b>{f.nc}</b>
      </Link>
      <div className="sub">{f.expediente}</div>
    </td>
  );
}

const Tabla = ({ columnas, children }: { columnas: string[]; children: ReactNode }) => (
  <table className="tabla">
    <thead>
      <tr>
        {columnas.map((c) => (
          <th key={c} scope="col">
            {c}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>{children}</tbody>
  </table>
);

const TablaTareas = ({ filas }: { filas: PaginaTareas["items"] }) => (
  <Tabla
    columnas={[
      "No conformidad",
      "Tarea",
      "Responsable",
      "Responsable de Calidad",
      "Estado de la NC",
      "Estado de la tarea",
      "Cierre previsto",
    ]}
  >
    {filas.map((t) => (
      <tr key={t.id}>
        <Nc fila={t} />
        <td>
          <b>
            {t.numeroAccion}.{t.numero}
          </b>{" "}
          {t.texto}
          <div className="sub">{t.tipo}</div>
        </td>
        <Celda rotulo="Responsable" valor={t.responsable} />
        <Celda rotulo="Responsable de Calidad" valor={t.calidad} />
        <td data-l="Estado de la NC">
          <Estado estado={t.estadoNc} />
        </td>
        <td data-l="Estado de la tarea">
          <EstadoTarea estado={t.estado} />
        </td>
        <td data-l={t.prevista ? "Cierre previsto" : undefined}>
          {t.prevista && <Prevista dia={t.prevista} />}
        </td>
      </tr>
    ))}
  </Tabla>
);

const TablaRevision = ({ filas }: { filas: PaginaRevision["items"] }) => (
  <Tabla
    columnas={["No conformidad", "Descripción", "Responsable", "Responsable de Calidad", "Estado"]}
  >
    {filas.map((r) => (
      <tr key={r.id}>
        <Nc fila={r} />
        <td>{r.descripcion}</td>
        <Celda rotulo="Responsable" valor={r.responsable} />
        <Celda rotulo="Responsable de Calidad" valor={r.calidad} />
        <td>
          <Estado estado={r.estado} />
        </td>
      </tr>
    ))}
  </Tabla>
);

/** «Seguimiento» de proyecto. La pestaña, los filtros y las páginas van en la dirección. */
export function Seguimiento({ me, caducada }: { me: Me; caducada: boolean }) {
  const [params, setParams] = useSearchParams();
  const inicial = useQuery({
    queryKey: ["seguimiento-inicial"],
    queryFn: ({ signal }) => fetchInicialSeguimiento(signal),
  });
  const valores = useQuery({
    queryKey: ["opciones-nc"],
    queryFn: ({ signal }) => fetchOpcionesNc(signal),
  });
  const opciones = valores.data && conmigo(valores.data, me.nombre);

  // Una dirección vacía empieza por lo de cada uno; con todo quitado lleva `de=todos`.
  const actuales =
    params.size > 0
      ? params
      : new URLSearchParams(
          Object.entries(inicial.data ?? {}).map(([clave, valor]) => [clave, String(valor)]),
        );
  const cambiar = (cambios: Record<string, string>) => {
    const nuevos = new URLSearchParams(actuales);
    nuevos.delete("de");
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor) nuevos.set(clave, valor);
      else nuevos.delete(clave);
    }
    if (nuevos.size === 0) nuevos.set("de", "todos");
    setParams(nuevos);
  };
  const filtrar = (cambios: Record<string, string>) =>
    cambiar({ ...cambios, "pagina-tareas": "", "pagina-revision": "" });

  const peticion = (lista: Lista) => {
    const p = new URLSearchParams();
    const estado = actuales.get(lista) ?? PENDIENTES;
    if (estado !== TODAS) p.set("estado", estado);
    for (const clave of COMUNES) {
      const valor = actuales.get(clave);
      if (valor) p.set(clave, valor);
    }
    const pagina = actuales.get(`pagina-${lista}`);
    if (pagina) p.set("page", pagina);
    return p;
  };
  const listo = params.size > 0 || inicial.data !== undefined;
  const pt = peticion("tareas");
  const pr = peticion("revision");
  const tareas = useQuery({
    queryKey: ["seguimiento", "tareas", pt.toString()],
    queryFn: ({ signal }) => fetchSeguimiento.tareas(pt, signal),
    enabled: listo,
    placeholderData: keepPreviousData,
  });
  const revision = useQuery({
    queryKey: ["seguimiento", "revision", pr.toString()],
    queryFn: ({ signal }) => fetchSeguimiento.revision(pr, signal),
    enabled: listo,
    placeholderData: keepPreviousData,
  });

  const consultas = [inicial, valores, tareas, revision];
  const error = consultas.find((c) => c.error)?.error;
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const enRevision = actuales.get("vista") === "revision";
  const lista: Lista = enRevision ? "revision" : "tareas";
  const datos = enRevision ? revision.data : tareas.data;

  const chips = COMUNES.flatMap((clave) => {
    const valor = actuales.get(clave);
    if (!valor || !opciones) return [];
    const { etiqueta, valores } = COMUN[clave];
    const opcion = valores(opciones).find((o) => String(o.valor) === valor);
    return [{ clave, texto: `${etiqueta}: ${opcion?.texto ?? valor}` }];
  });
  const campo = (clave: string, etiqueta: string, lista: Opcion[]) => (
    <div className="cp" key={clave}>
      <label htmlFor={`f-${clave}`}>{etiqueta}</label>
      <select
        id={`f-${clave}`}
        value={actuales.get(clave) ?? ""}
        onChange={(e) => filtrar({ [clave]: e.target.value })}
      >
        {lista.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
    </div>
  );
  const pasar = (a: number) => cambiar({ [`pagina-${lista}`]: String(a) });

  const contenido = (
    <>
      <section className="card filtros-seg" aria-label="Filtros">
        {campo(lista, "Estado", ESTADOS[lista])}
        {opciones &&
          COMUNES.map((clave) =>
            campo(clave, COMUN[clave].etiqueta, [
              { valor: "", texto: "Todos" },
              ...COMUN[clave].valores(opciones),
            ]),
          )}
      </section>
      {chips.length > 0 && (
        <ul className="chips" aria-label="Filtros aplicados">
          {chips.map((c) => (
            <li key={c.clave}>
              <button
                type="button"
                aria-label={`Quitar el filtro ${c.texto}`}
                onClick={() => filtrar({ [c.clave]: "" })}
              >
                {c.texto}
                <Icon nombre="x" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!datos ? (
        !error && !caducada && <p role="status">Cargando…</p>
      ) : datos.total === 0 ? (
        <div className="card vacio">
          <h2>
            {enRevision
              ? "No hay nada por revisar con esos filtros"
              : "No hay tareas con esos filtros"}
          </h2>
          {chips.length > 0 && (
            <button
              type="button"
              className="btn pri"
              onClick={() => filtrar({ responsable: "", calidad: "", expediente: "" })}
            >
              Quitar los filtros
            </button>
          )}
        </div>
      ) : (
        <div className="card">
          {enRevision
            ? revision.data && <TablaRevision filas={revision.data.items} />
            : tareas.data && <TablaTareas filas={tareas.data.items} />}
          <nav className="pie" aria-label="Páginas">
            <span>
              Página {n(datos.page)} de {n(datos.paginas)}
            </span>
            <span className="acciones">
              <button
                type="button"
                className="btn"
                disabled={datos.page <= 1}
                onClick={() => pasar(datos.page - 1)}
              >
                Anterior
              </button>
              <button
                type="button"
                className="btn"
                disabled={datos.page >= datos.paginas}
                onClick={() => pasar(datos.page + 1)}
              >
                Siguiente
              </button>
            </span>
          </nav>
        </div>
      )}
    </>
  );

  return (
    <>
      <div className="ph">
        <div>
          <h1>Seguimiento de proyecto</h1>
          {listo && (
            <p className="sub">
              {actuales.has("responsable") || actuales.has("calidad")
                ? "Empieza por lo suyo. Quite el filtro para ver lo de todo el equipo."
                : actuales.has(lista)
                  ? "Lo de todo el equipo."
                  : "Lo pendiente de todo el equipo."}
            </p>
          )}
        </div>
        {!enRevision && (
          <div className="acciones">
            <Proximamente texto="Exportar a Excel" icono="file" />
          </div>
        )}
      </div>
      {caducada || estado === 401 ? (
        <SesionCaducada />
      ) : estado === 400 ? (
        <p className="note amb" role="alert">
          <b>La dirección no es válida.</b> <Link to="/seguimiento">Empezar de nuevo</Link>
        </p>
      ) : (
        error && (
          <p className="note red" role="alert">
            <b>{estado === 503 && texto ? texto : "No se ha podido cargar el seguimiento."}</b>{" "}
            <button
              type="button"
              className="btn"
              onClick={() => {
                for (const c of consultas) if (c.error) void c.refetch();
              }}
            >
              Reintentar
            </button>
          </p>
        )
      )}
      <Pestanas
        nombre="Qué está pendiente"
        elegida={enRevision ? 1 : 0}
        alElegir={(i) => cambiar({ vista: i === 1 ? "revision" : "" })}
        pestanas={[
          { id: "tareas", titulo: "Tareas", cuantas: tareas.data?.total, contenido },
          {
            id: "revision",
            titulo: "Revisión de estados",
            cuantas: revision.data?.total,
            contenido,
          },
        ]}
      />
    </>
  );
}
