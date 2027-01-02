import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { TITULOS_TIPO } from "../shared/auditorias";
import { TITULOS_ESTADO } from "../shared/estado";
import type { Me } from "../shared/me";
import {
  type Ambito,
  type PaginaRevision,
  type PaginaTareas,
  PENDIENTES,
  REVISIONES,
} from "../shared/seguimiento";
import {
  ErrorApi,
  fetchExcelTareas,
  fetchInforme,
  fetchInicialSeguimiento,
  fetchOpcionesNc,
  fetchOpcionesNcAuditoria,
  fetchSeguimiento,
} from "./api";
import { BuscarExpediente } from "./BuscarExpediente";
import { Celda, Estado } from "./BuscarTabla";
import { conNombre, diasDesde, fecha } from "./definir-busqueda";
import { useExportarExcel, useInformeWord } from "./ExportarExcel";
import { EstadoTarea, Pestanas } from "./FichaPartes";
import { conmigo } from "./filtros-nc";
import { Icon } from "./Icon";
import { useParametros } from "./parametros";
import { Pendientes } from "./pendientes/Pendientes";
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

type Clave = "responsable" | "calidad" | "expediente" | "auditoria";
type Comun = { clave: Clave; etiqueta: string; vacio: string; valores: Opcion[] };

/** En qué se diferencian el de proyecto y el de auditorías. */
const AMBITO = {
  proyecto: { titulo: "Seguimiento de proyecto", ruta: "/seguimiento", ficha: "/proyecto" },
  auditoria: {
    titulo: "Seguimiento de auditorías",
    ruta: "/seguimiento-auditorias",
    ficha: "/nc-auditoria",
  },
} as const;

/** Los filtros que comparten las dos listas, con sus valores. */
async function leerFiltros(ambito: Ambito, me: Me, signal: AbortSignal): Promise<Comun[]> {
  const personas = (clave: Clave, etiqueta: string, xs: { id: number; nombre: string }[]) => ({
    clave,
    etiqueta,
    vacio: "Todos",
    valores: conNombre(xs),
  });
  if (ambito === "auditoria") {
    const o = await fetchOpcionesNcAuditoria(signal);
    return [
      personas("responsable", "Responsable", o.responsables),
      {
        clave: "auditoria",
        etiqueta: "Auditoría",
        vacio: "Todas",
        valores: conNombre(o.auditorias),
      },
    ];
  }
  const o = conmigo(await fetchOpcionesNc(signal), me.nombre);
  return [
    personas("responsable", "Responsable", o.jefes),
    personas("calidad", "Responsable de Calidad", o.calidad),
    personas("expediente", "Expediente", o.expedientes),
  ];
}

const n = (x: number) => x.toLocaleString("es-ES");

/** La fecha y, si ya ha llegado, cuánto hace. */
function Prevista({ dia }: { dia: string }) {
  const dias = diasDesde(dia);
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

function Nc({
  ambito,
  fila: f,
}: {
  ambito: Ambito;
  fila: { ncId: number; nc: string; expediente: string };
}) {
  const { pathname, search } = useLocation();
  return (
    <td>
      <Link to={`${AMBITO[ambito].ficha}/${f.ncId}`} state={{ volver: pathname + search }}>
        <b>{f.nc}</b>
      </Link>
      {f.expediente && <div className="sub">{f.expediente}</div>}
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

const TablaTareas = ({ ambito, filas }: { ambito: Ambito; filas: PaginaTareas["items"] }) => (
  <Tabla
    columnas={[
      "No conformidad",
      "Tarea",
      "Responsable",
      ...(ambito === "proyecto" ? ["Responsable de Calidad"] : []),
      "Estado de la NC",
      "Estado de la tarea",
      "Cierre previsto",
    ]}
  >
    {filas.map((t) => (
      <tr key={t.id}>
        <Nc ambito={ambito} fila={t} />
        <td>
          <b>
            {t.numeroAccion}.{t.numero}
          </b>{" "}
          {t.texto}
          <div className="sub">{(TITULOS_TIPO as Record<string, string>)[t.tipo] ?? t.tipo}</div>
        </td>
        <Celda rotulo="Responsable" valor={t.responsable} />
        {ambito === "proyecto" && <Celda rotulo="Responsable de Calidad" valor={t.calidad} />}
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

const TablaRevision = ({ ambito, filas }: { ambito: Ambito; filas: PaginaRevision["items"] }) => (
  <Tabla
    columnas={[
      "No conformidad",
      "Descripción",
      "Responsable",
      ...(ambito === "proyecto" ? ["Responsable de Calidad"] : []),
      "Estado",
    ]}
  >
    {filas.map((r) => (
      <tr key={r.id}>
        <Nc ambito={ambito} fila={r} />
        <td>{r.descripcion}</td>
        <Celda rotulo="Responsable" valor={r.responsable} />
        {ambito === "proyecto" && <Celda rotulo="Responsable de Calidad" valor={r.calidad} />}
        <td>
          <Estado estado={r.estado} />
        </td>
      </tr>
    ))}
  </Tabla>
);

/** «Seguimiento», de proyecto o de auditorías. La pestaña, los filtros y las páginas van en la dirección. */
export function Seguimiento({
  ambito,
  me,
  caducada,
}: {
  ambito: Ambito;
  me: Me;
  caducada: boolean;
}) {
  const { params, ultimos, cambiarParams } = useParametros();
  const inicial = useQuery({
    queryKey: ["seguimiento-inicial", ambito],
    queryFn: ({ signal }) => fetchInicialSeguimiento(ambito, signal),
  });
  const valores = useQuery({
    queryKey: ["seguimiento-filtros", ambito],
    queryFn: ({ signal }) => leerFiltros(ambito, me, signal),
  });
  const comunes = valores.data ?? [];

  // Una dirección vacía empieza por lo de cada uno; con todo quitado lleva `de=todos`.
  const oInicial = (p: URLSearchParams) =>
    p.size > 0
      ? p
      : new URLSearchParams(
          Object.entries(inicial.data ?? {}).map(([clave, valor]) => [clave, String(valor)]),
        );
  const actuales = oInicial(params);
  const cambiar = (cambios: Record<string, string>) => {
    const nuevos = new URLSearchParams(oInicial(ultimos()));
    nuevos.delete("de");
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor) nuevos.set(clave, valor);
      else nuevos.delete(clave);
    }
    if (nuevos.size === 0) nuevos.set("de", "todos");
    cambiarParams(nuevos);
  };
  const filtrar = (cambios: Record<string, string>) =>
    cambiar({ ...cambios, "pagina-tareas": "", "pagina-revision": "" });

  const peticion = (lista: Lista) => {
    const p = new URLSearchParams();
    const estado = actuales.get(lista) ?? PENDIENTES;
    if (estado !== TODAS) p.set("estado", estado);
    for (const clave of ["responsable", "calidad", "expediente", "auditoria"]) {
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
    queryKey: ["seguimiento", ambito, "tareas", pt.toString()],
    queryFn: ({ signal }) => fetchSeguimiento.tareas(ambito, pt, signal),
    enabled: listo,
    placeholderData: keepPreviousData,
  });
  const revision = useQuery({
    queryKey: ["seguimiento", ambito, "revision", pr.toString()],
    queryFn: ({ signal }) => fetchSeguimiento.revision(ambito, pr, signal),
    enabled: listo,
    placeholderData: keepPreviousData,
  });

  const consultas = [inicial, valores, tareas, revision];
  const error = consultas.find((c) => c.error)?.error;
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const enRevision = actuales.get("vista") === "revision";
  const lista: Lista = enRevision ? "revision" : "tareas";
  const datos = enRevision ? revision.data : tareas.data;

  const chips = comunes.flatMap(({ clave, etiqueta, valores }) => {
    const valor = actuales.get(clave);
    if (!valor) return [];
    const opcion = valores.find((o) => String(o.valor) === valor);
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
  const estados =
    ambito === "auditoria" && lista === "tareas"
      ? ESTADOS.tareas.toSpliced(-1, 0, { valor: "IRREGULAR", texto: "Estado irregular" })
      : ESTADOS[lista];
  // Todas las de los filtros, no solo la página que se ve.
  const todas = (peticion: URLSearchParams) => {
    const p = new URLSearchParams(peticion);
    p.delete("page");
    return p;
  };
  const excel = useExportarExcel(() => fetchExcelTareas(todas(pt)));
  const informe = useInformeWord(() =>
    fetchInforme(`seguimiento/proyecto/${lista}`, todas(enRevision ? pr : pt)),
  );
  const pasar = (a: number) => cambiar({ [`pagina-${lista}`]: String(a) });

  const contenido = (
    <>
      <section className="card filtros-seg" aria-label="Filtros">
        {campo(lista, "Estado", estados)}
        {comunes.map(({ clave, etiqueta, vacio, valores }) =>
          campo(clave, etiqueta, [{ valor: "", texto: vacio }, ...valores]),
        )}
      </section>
      {ambito === "proyecto" && valores.data && (
        <BuscarExpediente
          calidad={(comunes.find((c) => c.clave === "calidad")?.valores ?? []).map((o) => ({
            id: Number(o.valor),
            nombre: o.texto,
          }))}
          alElegir={(id) => filtrar({ expediente: String(id) })}
        />
      )}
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
              onClick={() =>
                filtrar({ responsable: "", calidad: "", expediente: "", auditoria: "" })
              }
            >
              Quitar los filtros
            </button>
          )}
        </div>
      ) : (
        <div className="card">
          {enRevision
            ? revision.data && <TablaRevision ambito={ambito} filas={revision.data.items} />
            : tareas.data && <TablaTareas ambito={ambito} filas={tareas.data.items} />}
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
          <h1>{AMBITO[ambito].titulo}</h1>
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
        {/* El Access solo exporta e imprime lo de proyecto. */}
        {ambito === "proyecto" && (
          <div className="acciones">
            {!enRevision && excel.boton((tareas.data?.total ?? 0) > 0)}
            {informe.boton((datos?.total ?? 0) > 0)}
          </div>
        )}
      </div>
      {caducada || estado === 401 ? (
        <SesionCaducada />
      ) : estado === 400 ? (
        <p className="note amb" role="alert">
          <b>La dirección no es válida.</b> <Link to={AMBITO[ambito].ruta}>Empezar de nuevo</Link>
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
      {excel.aviso}
      {informe.aviso}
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
      {ambito === "proyecto" && (
        <Pendientes etiqueta="Avisos por correo" lugar="seguimiento" rol={me.rol} />
      )}
    </>
  );
}
