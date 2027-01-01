import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  descargarExcel,
  ErrorApi,
  fetchConsulta,
  fetchOpcionesEstado,
  rutaExportarConsulta,
} from "./api";
import {
  ESPECIALIDADES,
  ESTADOS_HPS,
  GRADOS_POR_TIPO,
  POBLACIONES_WEB,
  PRESETS_WEB,
  type PresetDef,
  type PresetId,
} from "./consultas";

type Parametros = Record<string, string>;

const PARAMS_VACIOS: Parametros = {};

const PARAMETROS_INICIALES: Parametros = {
  poblacion: "activo",
  nacional: "cualquiera",
  otan: "cualquiera",
  ue: "cualquiera",
  esa: "cualquiera",
  ambito: "",
  situacion: "proximas",
  meses: "9",
  q: "",
  idexpediente: "",
  idempresa: "",
  estado: "todos",
  nombre: "",
  dni: "",
  empresausuario: "",
  empresatramitadora: "",
  motivo: "",
  referenciabaja: "",
  cadenacontratistas: "",
  especialidad: "",
  operador: "",
};

/** Query-string parameters that each preset accepts; the rest are dropped. */
const CAMPOS_POR_PRESET: Record<PresetId, readonly string[]> = {
  grado: ["poblacion", "nacional", "otan", "ue", "esa", "ambito"],
  caducidades: ["poblacion", "situacion", "meses"],
  persona: ["q", "poblacion"],
  expediente: ["idexpediente"],
  empresa: ["idempresa"],
  cursos: ["poblacion", "estado"],
  observaciones: ["q"],
  global: ["q"],
  indicadores: [],
  estado: [
    ...["estado", "nombre", "dni", "idexpediente", "empresausuario"],
    ...["empresatramitadora", "motivo", "referenciabaja", "cadenacontratistas"],
    ...["nacional", "otan", "ue", "esa", "especialidad", "operador"],
  ],
};

const CAMPOS_OBLIGATORIOS: Partial<Record<PresetId, readonly string[]>> = {
  persona: ["q"],
  observaciones: ["q"],
  global: ["q"],
  expediente: ["idexpediente"],
  empresa: ["idempresa"],
};

/** Only the persona search covers every population by default (empty value). */
const poblacionInicial = (preset: PresetId) => (preset === "persona" ? "" : "activo");

/** The state query gives other values to `estado` and to the grades: they restart on entry and exit. */
const reiniciarEstado = (preset: PresetId): Parametros => ({
  estado: preset === "estado" ? "cualquiera" : "todos",
  ...{ nacional: "cualquiera", otan: "cualquiera", ue: "cualquiera", esa: "cualquiera" },
});

/** Text and number inputs of the state query. */
const CAMPOS_ESTADO = [
  { id: "nombre", etiqueta: "Nombre y apellidos", tipo: "text" },
  { id: "dni", etiqueta: "DNI exacto", tipo: "text" },
  { id: "idexpediente", etiqueta: "Número de expediente", tipo: "number" },
  { id: "empresausuario", etiqueta: "Nombre exacto de la empresa del usuario", tipo: "text" },
  { id: "referenciabaja", etiqueta: "Referencia de baja", tipo: "text" },
  { id: "especialidad", etiqueta: "Especialidad", tipo: "text" },
] as const;

/** Dropdowns of the state query whose options come from the server. */
const DESPLEGABLES_ESTADO = [
  { id: "empresatramitadora", etiqueta: "Jurídica que tramita" },
  { id: "motivo", etiqueta: "Motivo" },
  { id: "cadenacontratistas", etiqueta: "Cadena de contratistas" },
] as const;

/** Keeps the filled-in parameters that the preset accepts. */
const limpiar = (preset: PresetId, parametros: Parametros): Parametros => {
  const limpios: Parametros = {};
  for (const campo of CAMPOS_POR_PRESET[preset]) {
    // Stored values are compared exactly, so the chosen option keeps its spaces.
    const elegido = DESPLEGABLES_ESTADO.some((d) => d.id === campo);
    const valor = elegido ? parametros[campo] : parametros[campo]?.trim();
    if (valor && !(preset === "estado" && valor === "cualquiera")) limpios[campo] = valor;
  }
  return limpios;
};

const faltantes = (preset: PresetId, parametros: Parametros) =>
  (CAMPOS_OBLIGATORIOS[preset] ?? []).filter((c) => !parametros[c]?.trim());

/** Restores the form and the query from a shared link; falls back to the indicators. */
const leerUrl = (busqueda: URLSearchParams) => {
  const preset = PRESETS_WEB.find((p) => p.id === busqueda.get("preset"))?.id;
  const params = preset ? limpiar(preset, Object.fromEntries(busqueda)) : PARAMS_VACIOS;
  const formulario = preset ?? "grado";
  return {
    preset: formulario,
    parametros: {
      ...PARAMETROS_INICIALES,
      ...reiniciarEstado(formulario),
      poblacion: poblacionInicial(formulario),
      ...params,
    },
    ejecutar:
      preset && faltantes(preset, params).length === 0
        ? { preset, params }
        : { preset: "indicadores" as PresetId, params: PARAMS_VACIOS },
  };
};

const valorCelda = (valor: unknown): string => {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (valor instanceof Date) return valor.toLocaleDateString("es-ES");
  const texto = String(valor);
  // PostgreSQL dates arrive as ISO strings through JSON.
  if (/^\d{4}-\d{2}-\d{2}T?\d{0,2}:?\d{0,2}/.test(texto)) return texto.slice(0, 10);
  return texto;
};

const SEMAFORO: Record<string, string> = {
  Sí: "grn",
  Vigente: "grn",
  Confidencial: "amb",
  Reservado: "amb",
  Secreto: "red",
  No: "gry",
  Caducado: "red",
  Pendiente: "blu",
  Verde: "grn",
  Rojo: "red",
};

/** Rail of specialized queries plus the results table (approved design 02-rail-consultas-lateral). */
export function PaginaConsultas() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [inicial] = useState(() => leerUrl(searchParams));
  const [preset, setPreset] = useState<PresetId>(inicial.preset);
  const [parametros, setParametros] = useState<Parametros>(inicial.parametros);
  const [ejecutar, setEjecutar] = useState(inicial.ejecutar);
  const [aviso, setAviso] = useState<string | undefined>(undefined);
  const [exportando, setExportando] = useState(false);
  const [errorExportar, setErrorExportar] = useState<string | undefined>(undefined);

  const consulta = useQuery({
    queryKey: ["consultas", ejecutar.preset, ejecutar.params],
    queryFn: () => fetchConsulta(ejecutar.preset, ejecutar.params),
    staleTime: 30_000,
  });

  const opciones = useQuery({
    queryKey: ["consultas", "estado", "opciones"],
    queryFn: fetchOpcionesEstado,
    enabled: preset === "estado",
  });
  /** Options of one dropdown, with the value of a shared link even if it is not among them. */
  const opcionesDe = (id: (typeof DESPLEGABLES_ESTADO)[number]["id"]) => {
    const lista = opciones.data?.[id] ?? [];
    const valor = parametros[id];
    return valor && !lista.includes(valor) ? [valor, ...lista] : lista;
  };

  const def = PRESETS_WEB.find((p) => p.id === preset) as PresetDef;
  const faltan = faltantes(preset, parametros);

  const lanzar = (nuevoPreset: PresetId, nuevosParams: Parametros) => {
    const limpios = limpiar(nuevoPreset, nuevosParams);
    setEjecutar({ preset: nuevoPreset, params: limpios });
    setSearchParams({ preset: nuevoPreset, ...limpios });
  };

  const cambiarPreset = (id: PresetId) => {
    setPreset(id);
    if (id !== preset) {
      setParametros({
        ...parametros,
        ...(id === "persona" || !parametros.poblacion ? { poblacion: poblacionInicial(id) } : {}),
        ...(id === "estado" || preset === "estado" ? reiniciarEstado(id) : {}),
      });
    }
    setAviso(undefined);
    if (!CAMPOS_POR_PRESET[id].length) lanzar(id, parametros);
  };

  const enviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (faltan.length > 0) {
      setAviso("Complete los parámetros obligatorios antes de ejecutar la consulta.");
      return;
    }
    setAviso(undefined);
    lanzar(preset, parametros);
  };

  const copiarFiltros = async () => {
    const qs = new URLSearchParams({ preset: ejecutar.preset, ...ejecutar.params });
    const url = `${location.origin}${location.pathname}?${qs}`;
    await navigator.clipboard.writeText(url);
    setAviso("Filtros copiados al portapapeles como URL.");
  };

  const exportarExcel = async () => {
    setExportando(true);
    setErrorExportar(undefined);
    try {
      await descargarExcel(
        rutaExportarConsulta(ejecutar.preset, ejecutar.params),
        `hps-consulta-${ejecutar.preset}.xlsx`,
      );
    } catch (e) {
      setErrorExportar(
        e instanceof ErrorApi && e.texto
          ? e.texto
          : "No se pudo exportar el resultado a Excel. Inténtelo de nuevo.",
      );
    } finally {
      setExportando(false);
    }
  };

  const resultado = consulta.data;
  const error = consulta.error instanceof ErrorApi ? consulta.error : undefined;
  const clavesFilas = useMemo(() => {
    if (!resultado) return [];
    const vistas = new Map<string, number>();
    return resultado.filas.map((fila) => {
      const base = resultado.columnas.map((c) => valorCelda(fila[c.id])).join("|");
      const cuenta = (vistas.get(base) ?? 0) + 1;
      vistas.set(base, cuenta);
      return `${base}#${cuenta}`;
    });
  }, [resultado]);

  return (
    <>
      <p className="eyebrow">HPS · Consultas especializadas</p>
      <h1>Consultas</h1>
      <div className="consultas">
        <aside className="rail" aria-label="Selector de consulta especializada">
          <p className="rail-titulo">Consultas</p>
          <div className="rail-lista">
            {PRESETS_WEB.map((p) => (
              <button
                key={p.id}
                type="button"
                className="preset-btn"
                aria-current={p.id === preset}
                onClick={() => cambiarPreset(p.id)}
              >
                <span>
                  {p.numero}. {p.etiqueta}
                </span>
              </button>
            ))}
          </div>

          {def.conFormulario && (
            <form className="rail-form" onSubmit={enviar}>
              <p className="eyebrow">Parámetros · {def.etiqueta}</p>
              {(preset === "grado" || preset === "caducidades" || preset === "cursos") && (
                <div className="fld">
                  <label htmlFor="c-pob">Población</label>
                  <select
                    id="c-pob"
                    value={parametros.poblacion}
                    onChange={(e) => setParametros({ ...parametros, poblacion: e.target.value })}
                  >
                    {POBLACIONES_WEB.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.etiqueta}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {preset === "estado" && (
                <div className="fld">
                  <label htmlFor="c-estado">Estado</label>
                  <select
                    id="c-estado"
                    value={parametros.estado}
                    onChange={(e) => setParametros({ ...parametros, estado: e.target.value })}
                  >
                    <option value="cualquiera">Cualquiera</option>
                    {ESTADOS_HPS.map((e) => (
                      <option key={e} value={e}>
                        {e}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {preset === "estado" &&
                CAMPOS_ESTADO.map((c) => (
                  <div className="fld" key={c.id}>
                    <label htmlFor={`c-${c.id}`}>{c.etiqueta}</label>
                    <input
                      id={`c-${c.id}`}
                      type={c.tipo}
                      list={c.id === "especialidad" ? "c-especialidades" : undefined}
                      min={c.tipo === "number" ? 1 : undefined}
                      value={parametros[c.id]}
                      onChange={(e) => setParametros({ ...parametros, [c.id]: e.target.value })}
                    />
                  </div>
                ))}
              {preset === "estado" && (
                <datalist id="c-especialidades">
                  {ESPECIALIDADES.map((e) => (
                    <option key={e} value={e} />
                  ))}
                </datalist>
              )}
              {preset === "estado" &&
                DESPLEGABLES_ESTADO.map((d) => (
                  <div className="fld" key={d.id}>
                    <label htmlFor={`c-${d.id}`}>{d.etiqueta}</label>
                    <select
                      id={`c-${d.id}`}
                      value={parametros[d.id]}
                      onChange={(e) => setParametros({ ...parametros, [d.id]: e.target.value })}
                    >
                      <option value="">Cualquiera</option>
                      {opcionesDe(d.id).map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              {preset === "estado" && opciones.isError && (
                <p className="note red" role="alert">
                  No se pudieron cargar las opciones de jurídica, motivo y cadena. Recargue la
                  página.
                </p>
              )}
              {(preset === "grado" || preset === "estado") &&
                (Object.keys(GRADOS_POR_TIPO) as (keyof typeof GRADOS_POR_TIPO)[]).map((clave) => (
                  <div className="fld" key={clave}>
                    <label htmlFor={`c-${clave}`}>{GRADOS_POR_TIPO[clave].etiqueta}</label>
                    <select
                      id={`c-${clave}`}
                      value={parametros[clave]}
                      onChange={(e) => setParametros({ ...parametros, [clave]: e.target.value })}
                    >
                      <option value="cualquiera">Cualquiera</option>
                      {GRADOS_POR_TIPO[clave].valores.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                      {preset === "estado" && <option value="No Posee">No Posee</option>}
                    </select>
                  </div>
                ))}
              {preset === "estado" && (
                <div className="fld">
                  <label htmlFor="c-operador">Grados y especialidad</label>
                  <select
                    id="c-operador"
                    value={parametros.operador}
                    onChange={(e) => setParametros({ ...parametros, operador: e.target.value })}
                  >
                    <option value="">O: basta con uno</option>
                    <option value="Y">Y: se exigen todos</option>
                  </select>
                </div>
              )}
              {preset === "grado" && (
                <div className="fld">
                  <label htmlFor="c-ambito">Ámbito</label>
                  <input
                    id="c-ambito"
                    type="text"
                    value={parametros.ambito}
                    onChange={(e) => setParametros({ ...parametros, ambito: e.target.value })}
                    placeholder="Por ejemplo: Nacional"
                  />
                </div>
              )}
              {preset === "caducidades" && (
                <div className="fld">
                  <label htmlFor="c-situacion">Situación</label>
                  <select
                    id="c-situacion"
                    value={parametros.situacion}
                    onChange={(e) => setParametros({ ...parametros, situacion: e.target.value })}
                  >
                    <option value="proximas">A punto de caducar</option>
                    <option value="caducadas">Caducadas</option>
                  </select>
                </div>
              )}
              {preset === "caducidades" && parametros.situacion !== "caducadas" && (
                <div className="fld">
                  <label htmlFor="c-meses">Meses hacia delante</label>
                  <input
                    id="c-meses"
                    type="number"
                    min={1}
                    max={120}
                    value={parametros.meses}
                    onChange={(e) => setParametros({ ...parametros, meses: e.target.value })}
                  />
                </div>
              )}
              {(preset === "persona" || preset === "observaciones" || preset === "global") && (
                <div className="fld">
                  <label htmlFor="c-q">
                    {preset === "observaciones"
                      ? "Texto de la observación"
                      : "Nombre, apellidos o DNI"}
                  </label>
                  <input
                    id="c-q"
                    type="text"
                    value={parametros.q}
                    onChange={(e) => setParametros({ ...parametros, q: e.target.value })}
                    required
                  />
                </div>
              )}
              {preset === "persona" && (
                <div className="fld">
                  <label htmlFor="c-pob">Población</label>
                  <select
                    id="c-pob"
                    value={parametros.poblacion}
                    onChange={(e) => setParametros({ ...parametros, poblacion: e.target.value })}
                  >
                    <option value="">Todas</option>
                    {POBLACIONES_WEB.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.etiqueta}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {preset === "expediente" && (
                <div className="fld">
                  <label htmlFor="c-exp">Número de expediente</label>
                  <input
                    id="c-exp"
                    type="number"
                    min={1}
                    value={parametros.idexpediente}
                    onChange={(e) => setParametros({ ...parametros, idexpediente: e.target.value })}
                    required
                  />
                </div>
              )}
              {preset === "empresa" && (
                <div className="fld">
                  <label htmlFor="c-emp">Número de empresa</label>
                  <input
                    id="c-emp"
                    type="number"
                    min={1}
                    value={parametros.idempresa}
                    onChange={(e) => setParametros({ ...parametros, idempresa: e.target.value })}
                    required
                  />
                </div>
              )}
              {preset === "cursos" && (
                <div className="fld">
                  <label htmlFor="c-est">Estado del curso</label>
                  <select
                    id="c-est"
                    value={parametros.estado}
                    onChange={(e) => setParametros({ ...parametros, estado: e.target.value })}
                  >
                    <option value="todos">Todos</option>
                    <option value="vigente">Vigente</option>
                    <option value="caducado">Caducado</option>
                    <option value="pendiente">Pendiente</option>
                  </select>
                </div>
              )}
              <button className="btn pri" type="submit" style={{ justifyContent: "center" }}>
                Ejecutar consulta
              </button>
            </form>
          )}
        </aside>

        <section className="results" aria-label="Resultados de consulta">
          <div className="results-head">
            <div>
              <h2 id="resTitulo">
                {resultado ? resultado.titulo : `Consulta ${def.numero}: ${def.etiqueta}`}
              </h2>
              {resultado && (
                <p className="sub num">
                  {resultado.filas.length} registro{resultado.filas.length === 1 ? "" : "s"}{" "}
                  encontrado{resultado.filas.length === 1 ? "" : "s"}
                </p>
              )}
              {!resultado && <p className="sub">{def.descripcion}</p>}
            </div>
            <div className="results-acciones">
              <button
                type="button"
                className="btn sm"
                onClick={copiarFiltros}
                disabled={!resultado}
              >
                Copiar filtros (URL)
              </button>
              <button
                type="button"
                className="btn sm pri"
                onClick={exportarExcel}
                disabled={!resultado || exportando}
              >
                {exportando ? "Exportando…" : "Exportar resultado a Excel"}
              </button>
            </div>
          </div>

          {aviso && (
            <p className="note blu" role="status">
              {aviso}
            </p>
          )}
          {faltan.length > 0 && !aviso && (
            <p className="note amb" role="status">
              Complete los parámetros obligatorios antes de ejecutar la consulta.
            </p>
          )}
          {(error || errorExportar) && (
            <p className="note red" role="alert">
              {errorExportar ??
                error?.texto ??
                "La consulta no se pudo ejecutar. Inténtelo de nuevo."}
            </p>
          )}

          {resultado && (
            <div className="tbl-wrap">
              <table>
                <thead>
                  <tr>
                    {resultado.columnas.map((c) => (
                      <th key={c.id} scope="col">
                        {c.etiqueta}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {resultado.filas.length === 0 && (
                    <tr>
                      <td colSpan={resultado.columnas.length}>Sin registros para estos filtros.</td>
                    </tr>
                  )}
                  {resultado.filas.map((fila, idx) => (
                    <tr key={clavesFilas[idx]}>
                      {resultado.columnas.map((c) => {
                        const valor = valorCelda(fila[c.id]);
                        // «Sí» is not good news in this column: plain text, without a coloured badge.
                        const sem = c.id === "requiereCurso" ? undefined : SEMAFORO[valor];
                        return (
                          <td key={c.id}>
                            {sem ? <span className={`badge b-${sem}`}>● {valor}</span> : valor}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
