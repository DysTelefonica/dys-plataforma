import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import type { RiesgoPriorizacionItem } from "../shared/planes-escritura";
import { ErrorApi, fetchPriorizacion, guardarPriorizacion } from "./api";
import { invalidarCachesRiesgo } from "./FormularioRiesgo";

type FilaBorrador = {
  idRiesgo: number;
  valorTexto: string;
};

function analizarBorrador(
  riesgos: readonly RiesgoPriorizacionItem[],
  valores: Readonly<Record<number, string>>,
): {
  valido: boolean;
  errores: string[];
  propuestas: { idRiesgo: number; priorizacion: number | null }[];
} {
  const total = riesgos.length;
  const errores: string[] = [];
  const usados = new Map<number, string[]>();
  const propuestas: { idRiesgo: number; priorizacion: number | null }[] = [];
  let hayInvalido = false;

  for (const r of riesgos) {
    const raw = (valores[r.idRiesgo] ?? "").trim();
    if (!raw) {
      hayInvalido = true;
      propuestas.push({ idRiesgo: r.idRiesgo, priorizacion: null });
      continue;
    }
    if (!/^\d+$/.test(raw)) {
      hayInvalido = true;
      propuestas.push({ idRiesgo: r.idRiesgo, priorizacion: null });
      continue;
    }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > total) {
      hayInvalido = true;
      propuestas.push({ idRiesgo: r.idRiesgo, priorizacion: n });
      continue;
    }
    const codigos = usados.get(n) ?? [];
    codigos.push(r.codigo);
    usados.set(n, codigos);
    propuestas.push({ idRiesgo: r.idRiesgo, priorizacion: n });
  }

  if (total > 0 && hayInvalido) {
    errores.push(`Todos los riesgos activos deben tener un número entero entre 1 y ${total}.`);
  }

  for (const [num, codigos] of usados.entries()) {
    if (codigos.length > 1) {
      errores.push(`La prioridad ${num} está repetida en: ${codigos.join(", ")}.`);
    }
  }

  return { valido: errores.length === 0, errores, propuestas };
}

export function PriorizacionRiesgos({ me }: { me: Me }) {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const idProyecto = Number(id);
  const valido = Number.isInteger(idProyecto) && idProyecto > 0;
  const edicionParam = searchParams.get("edicion");
  const edicionIdParam = searchParams.get("edicionId");
  const edicionSolicitada = edicionParam ? Number(edicionParam) : undefined;
  const edicionIdSolicitada = edicionIdParam ? Number(edicionIdParam) : undefined;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["priorizacion", idProyecto, edicionSolicitada ?? null, edicionIdSolicitada ?? null],
    queryFn: ({ signal }) =>
      fetchPriorizacion(idProyecto, edicionSolicitada, signal, edicionIdSolicitada),
    enabled: valido,
  });

  const [valores, setValores] = useState<Record<number, string>>({});
  const [ordenIds, setOrdenIds] = useState<number[]>([]);
  const [mensajeOk, setMensajeOk] = useState<string | null>(null);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    const inicial: Record<number, string> = {};
    for (const r of data.riesgos) {
      inicial[r.idRiesgo] = r.priorizacion != null ? String(r.priorizacion) : "";
    }
    setValores(inicial);
    setOrdenIds(data.riesgos.map((r) => r.idRiesgo));
  }, [data]);

  const riesgosOrdenados = useMemo(() => {
    if (!data) return [];
    const porId = new Map(data.riesgos.map((r) => [r.idRiesgo, r]));
    const lista: RiesgoPriorizacionItem[] = [];
    for (const idRiesgo of ordenIds) {
      const r = porId.get(idRiesgo);
      if (r) lista.push(r);
    }
    for (const r of data.riesgos) {
      if (!ordenIds.includes(r.idRiesgo)) lista.push(r);
    }
    return lista;
  }, [data, ordenIds]);

  const analisis = useMemo(
    () => analizarBorrador(riesgosOrdenados, valores),
    [riesgosOrdenados, valores],
  );

  const mutacionGuardar = useMutation({
    mutationFn: (propuestas: { idRiesgo: number; priorizacion: number | null }[]) =>
      guardarPriorizacion(idProyecto, { priorizaciones: propuestas }),
    onSuccess: (res) => {
      setErrorEnvio(null);
      setMensajeOk(
        res.actualizados > 0
          ? `Priorización guardada correctamente (${res.actualizados} riesgos actualizados).`
          : "La priorización es válida y no presentaba cambios respecto a la guardada.",
      );
      invalidarCachesRiesgo(queryClient, idProyecto);
    },
    onError: (err) => {
      setMensajeOk(null);
      setErrorEnvio(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido guardar la priorización de riesgos.",
      );
    },
  });

  if (!valido) {
    return (
      <div className="gestiones-page">
        <p className="note amb" role="alert">
          El identificador de la gestión de riesgo no es válido.
        </p>
        <p>
          <Link to="/gestiones">Volver a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="gestiones-page">
        <p role="status">Cargando priorización de riesgos…</p>
      </div>
    );
  }

  if (error || !data) {
    const estado = error instanceof ErrorApi ? error.estado : undefined;
    const texto =
      error instanceof ErrorApi && error.texto
        ? error.texto
        : "No se ha podido cargar la priorización de riesgos.";
    return (
      <div className="gestiones-page">
        <div className={`note ${estado === 403 ? "amb" : "red"}`} role="alert">
          <b>{texto}</b>{" "}
          {estado !== 403 && estado !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
        <p>
          <Link to={`/gestiones/${idProyecto}/arbol`}>Volver al árbol de riesgos</Link>
        </p>
      </div>
    );
  }

  const puedeEditar = data.puedeEditar && !me.suplantacion;

  const asignarSecuencial = () => {
    const siguiente: Record<number, string> = {};
    riesgosOrdenados.forEach((r, idx) => {
      siguiente[r.idRiesgo] = String(idx + 1);
    });
    setValores(siguiente);
    setMensajeOk(null);
    setErrorEnvio(null);
  };

  const moverFila = (indice: number, delta: -1 | 1) => {
    const destino = indice + delta;
    if (destino < 0 || destino >= riesgosOrdenados.length) return;
    const nuevosIds = riesgosOrdenados.map((r) => r.idRiesgo);
    const actualId = nuevosIds[indice];
    const otroId = nuevosIds[destino];
    if (actualId == null || otroId == null) return;
    nuevosIds[indice] = otroId;
    nuevosIds[destino] = actualId;
    setOrdenIds(nuevosIds);

    // Also swap numeric priorities if both rows have values, or assign sequential values cleanly.
    setValores((prev) => {
      const next = { ...prev };
      const vA = next[actualId] ?? "";
      const vB = next[otroId] ?? "";
      if (vA || vB) {
        next[actualId] = vB;
        next[otroId] = vA;
      }
      return next;
    });
    setMensajeOk(null);
    setErrorEnvio(null);
  };

  const restablecer = () => {
    const inicial: Record<number, string> = {};
    for (const r of data.riesgos) {
      inicial[r.idRiesgo] = r.priorizacion != null ? String(r.priorizacion) : "";
    }
    setValores(inicial);
    setOrdenIds(data.riesgos.map((r) => r.idRiesgo));
    setMensajeOk(null);
    setErrorEnvio(null);
  };

  const alGuardar = (e: FormEvent) => {
    e.preventDefault();
    setMensajeOk(null);
    if (!analisis.valido) {
      setErrorEnvio(analisis.errores.join(" "));
      return;
    }
    setErrorEnvio(null);
    mutacionGuardar.mutate(analisis.propuestas);
  };

  const filas: FilaBorrador[] = riesgosOrdenados.map((r) => ({
    idRiesgo: r.idRiesgo,
    valorTexto: valores[r.idRiesgo] ?? "",
  }));

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <Link
              to={`/gestiones/${data.proyecto.idProyecto}/arbol?edicion=${data.edicion.edicion}`}
            >
              {data.proyecto.proyecto} · Ed. {data.edicion.edicion}
            </Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Priorización de riesgos</span>
          </nav>
          <h1>Priorización de riesgos</h1>
          <p className="sub">
            {data.proyecto.proyecto} — {data.proyecto.nombreProyecto} · Edición{" "}
            {data.edicion.edicion} ({puedeEditar ? "Activa · Editable" : "Solo lectura"})
          </p>
          <div className="det-badges">
            <span className={`gr-badge ${data.edicion.publicada ? "ok" : "info"}`}>
              {data.edicion.publicada ? "Edición publicada" : "Edición activa"}
            </span>
            <span className="gr-badge neu">{data.totalActivos} riesgos activos</span>
          </div>
        </div>
        <div className="page-actions">
          <Link
            className="btn"
            to={`/gestiones/${data.proyecto.idProyecto}/arbol?edicion=${data.edicion.edicion}`}
          >
            Volver al árbol
          </Link>
        </div>
      </header>

      {data.edicion.propuestaEsUltimaEdicion && (
        <p className="note info" role="status">
          <b>Edición marcada como última publicación:</b> en modo cierre la priorización queda
          dispensada al publicar (los riesgos sin priorizar heredarán automáticamente la prioridad
          de la edición anterior). Si lo desea, puede revisar o actualizar igualmente el orden antes
          de publicar.
        </p>
      )}

      {!puedeEditar && (
        <p className="note amb" role="status">
          {me.suplantacion
            ? "En modo «Ver como» o suplantación la priorización se muestra únicamente para consulta."
            : "Esta edición no está activa o el proyecto está cerrado: la priorización se muestra en modo de solo lectura."}
        </p>
      )}

      {mensajeOk && (
        <p className="note ok" role="status">
          {mensajeOk}
        </p>
      )}

      {errorEnvio && (
        <p className="note red" role="alert">
          <b>{errorEnvio}</b>
        </p>
      )}

      {puedeEditar && !analisis.valido && data.totalActivos > 0 && (
        <div className="alert-box err" role="status">
          <span>
            <strong>Validación en curso:</strong> {analisis.errores.join(" ")}
          </span>
        </div>
      )}

      {data.totalActivos === 0 ? (
        <section className="sec-box">
          <p className="sub">
            No existen riesgos activos (no retirados) en la edición {data.edicion.edicion}.
          </p>
        </section>
      ) : (
        <form className="sec-box" onSubmit={alGuardar} noValidate>
          <div className="plan-head">
            <div>
              <h2>Orden de riesgos activos (1 a {data.totalActivos})</h2>
              <p className="sub">
                Asigne un número único del 1 al {data.totalActivos} a cada riesgo activo (incluye
                riesgos aceptados y materializados; excluye riesgos retirados). La prioridad de la
                edición anterior se muestra solo como referencia.
              </p>
            </div>
            {puedeEditar && (
              <div className="form-actions">
                <button type="button" className="btn" onClick={asignarSecuencial}>
                  Asignar orden secuencial (1..{data.totalActivos})
                </button>
                <button type="button" className="btn" onClick={restablecer}>
                  Restablecer
                </button>
              </div>
            )}
          </div>

          <div className="tabla-wrap">
            <table className="hist">
              <thead>
                <tr>
                  <th scope="col">Código</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Valoración</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Prioridad ed. anterior</th>
                  <th scope="col">Prioridad (1..{data.totalActivos})</th>
                  {puedeEditar && <th scope="col">Orden</th>}
                </tr>
              </thead>
              <tbody>
                {riesgosOrdenados.map((riesgo, idx) => {
                  const valorActual = filas[idx]?.valorTexto ?? "";
                  return (
                    <tr key={riesgo.idRiesgo}>
                      <td>
                        <Link
                          to={`/gestiones/${data.proyecto.idProyecto}/riesgos/${riesgo.idRiesgo}`}
                        >
                          {riesgo.codigo}
                        </Link>
                      </td>
                      <td>
                        <div>{riesgo.descripcion || "—"}</div>
                        {riesgo.causaRaiz && <span className="tabla-sub">{riesgo.causaRaiz}</span>}
                      </td>
                      <td>
                        <span
                          className={`gr-badge ${
                            riesgo.valoracion === "Alto" || riesgo.valoracion === "Muy Alto"
                              ? "warn"
                              : "neu"
                          }`}
                        >
                          {riesgo.valoracion ?? "Sin valorar"}
                        </span>
                      </td>
                      <td>
                        <span className="gr-badge info">{riesgo.estado}</span>
                      </td>
                      <td>{riesgo.priorizacionEdicionAnterior ?? "—"}</td>
                      <td>
                        {puedeEditar ? (
                          <input
                            type="number"
                            className="prio-input"
                            min={1}
                            max={data.totalActivos}
                            step={1}
                            aria-label={`Prioridad para ${riesgo.codigo}`}
                            value={valorActual}
                            onChange={(e) => {
                              const val = e.target.value;
                              setValores((prev) => ({ ...prev, [riesgo.idRiesgo]: val }));
                              setMensajeOk(null);
                              setErrorEnvio(null);
                            }}
                          />
                        ) : (
                          (riesgo.priorizacion ?? "Sin asignar")
                        )}
                      </td>
                      {puedeEditar && (
                        <td>
                          <div className="acciones-celda">
                            <button
                              type="button"
                              className="btn tarea-accion"
                              disabled={idx === 0}
                              aria-label={`Subir ${riesgo.codigo}`}
                              onClick={() => moverFila(idx, -1)}
                            >
                              Subir
                            </button>
                            <button
                              type="button"
                              className="btn tarea-accion"
                              disabled={idx === riesgosOrdenados.length - 1}
                              aria-label={`Bajar ${riesgo.codigo}`}
                              onClick={() => moverFila(idx, 1)}
                            >
                              Bajar
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {puedeEditar && (
            <div className="form-actions">
              <button type="submit" className="btn pri" disabled={mutacionGuardar.isPending}>
                {mutacionGuardar.isPending ? "Guardando priorización…" : "Guardar priorización"}
              </button>
              <Link
                className="btn"
                to={`/gestiones/${data.proyecto.idProyecto}/arbol?edicion=${data.edicion.edicion}`}
              >
                Cancelar
              </Link>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
