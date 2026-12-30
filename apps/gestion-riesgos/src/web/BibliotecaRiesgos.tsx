import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useSearchParams } from "react-router";
import type {
  BibliotecaActivo,
  BibliotecaItem,
  BibliotecaUsoRespuesta,
} from "../shared/biblioteca";
import type { Me } from "../shared/me";
import { CODIGO_BIBLIOTECA_RETIPIFICAR } from "../shared/riesgos-escritura";
import {
  actualizarItemBiblioteca,
  crearItemBiblioteca,
  ErrorApi,
  eliminarItemBiblioteca,
  fetchBiblioteca,
  fetchUsoBiblioteca,
} from "./api";

function esCodigoReservado(codigo: string): boolean {
  return codigo.trim().toUpperCase() === CODIGO_BIBLIOTECA_RETIPIFICAR;
}

type ModalEditor = { modo: "crear" } | { modo: "editar"; item: BibliotecaItem };

export function BibliotecaRiesgos({ me }: { me?: Me }) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const qInicial = params.get("q") ?? "";
  const familiaInicial = params.get("familia") ?? "";
  const soloActivosInicial = params.get("soloActivos") !== "false";

  const [texto, setTexto] = useState(qInicial);
  const [familia, setFamilia] = useState(familiaInicial);
  const [soloActivos, setSoloActivos] = useState(soloActivosInicial);

  const [modalEditor, setModalEditor] = useState<ModalEditor | null>(null);
  const [formFamilia, setFormFamilia] = useState("");
  const [formTipo, setFormTipo] = useState("");
  const [formDescripcion, setFormDescripcion] = useState("");
  const [formActivo, setFormActivo] = useState<BibliotecaActivo>("Sí");
  const [errorForm, setErrorForm] = useState<string | null>(null);

  const [usoConsultado, setUsoConsultado] = useState<BibliotecaUsoRespuesta | null>(null);
  const [usosConocidos, setUsosConocidos] = useState<Record<number, BibliotecaUsoRespuesta>>({});
  const [cargandoUsoId, setCargandoUsoId] = useState<number | null>(null);
  const [itemPendienteEliminar, setItemPendienteEliminar] = useState<BibliotecaItem | null>(null);
  const [mensajeAccion, setMensajeAccion] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);

  const puedeEditar = !me?.suplantacion;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["biblioteca", qInicial, familiaInicial, soloActivosInicial],
    queryFn: ({ signal }) =>
      fetchBiblioteca(
        { q: qInicial, familia: familiaInicial, soloActivos: soloActivosInicial },
        signal,
      ),
  });

  const invalidarBiblioteca = () => {
    void queryClient.invalidateQueries({ queryKey: ["biblioteca"] });
    void queryClient.invalidateQueries({ queryKey: ["biblioteca-oferta"] });
    void queryClient.invalidateQueries({ queryKey: ["opciones-riesgo"] });
  };

  const mutacionCrear = useMutation({
    mutationFn: () =>
      crearItemBiblioteca({
        familia: formFamilia.trim(),
        descripcion: formDescripcion.trim(),
        tipo: formTipo.trim() || null,
        activo: formActivo,
      }),
    onSuccess: (creado) => {
      setModalEditor(null);
      setErrorForm(null);
      setErrorAccion(null);
      setMensajeAccion(`Riesgo de biblioteca ${creado.codigo} creado correctamente.`);
      invalidarBiblioteca();
    },
    onError: (err) => {
      setErrorForm(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido crear el riesgo en la biblioteca.",
      );
    },
  });

  const mutacionActualizar = useMutation({
    mutationFn: (idRiesgoTipo: number) =>
      actualizarItemBiblioteca(idRiesgoTipo, {
        familia: formFamilia.trim(),
        descripcion: formDescripcion.trim(),
        tipo: formTipo.trim() || null,
        activo: formActivo,
      }),
    onSuccess: (actualizado) => {
      setModalEditor(null);
      setErrorForm(null);
      setErrorAccion(null);
      setMensajeAccion(`Riesgo de biblioteca ${actualizado.codigo} actualizado correctamente.`);
      invalidarBiblioteca();
    },
    onError: (err) => {
      setErrorForm(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido actualizar el riesgo de la biblioteca.",
      );
    },
  });

  const mutacionEliminar = useMutation({
    mutationFn: (item: BibliotecaItem) => eliminarItemBiblioteca(item.idRiesgoTipo),
    onSuccess: (res) => {
      setItemPendienteEliminar(null);
      setErrorAccion(null);
      if (usoConsultado?.idRiesgoTipo === res.idRiesgoTipo) setUsoConsultado(null);
      setMensajeAccion(`Riesgo de biblioteca ${res.codigo} eliminado correctamente.`);
      invalidarBiblioteca();
    },
    onError: (err) => {
      setItemPendienteEliminar(null);
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido eliminar el riesgo de la biblioteca.",
      );
    },
  });

  const aplicarFiltros = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    if (texto.trim()) next.set("q", texto.trim());
    if (familia) next.set("familia", familia);
    if (!soloActivos) next.set("soloActivos", "false");
    setParams(next);
  };

  const cambiarSoloActivos = (marcado: boolean) => {
    setSoloActivos(marcado);
    const next = new URLSearchParams(params);
    if (marcado) next.delete("soloActivos");
    else next.set("soloActivos", "false");
    setParams(next);
  };

  const limpiar = () => {
    setTexto("");
    setFamilia("");
    setSoloActivos(true);
    setParams({});
  };

  const abrirCrear = () => {
    setErrorForm(null);
    setErrorAccion(null);
    setMensajeAccion(null);
    setItemPendienteEliminar(null);
    setFormFamilia(familia || "");
    setFormTipo("");
    setFormDescripcion("");
    setFormActivo("Sí");
    setModalEditor({ modo: "crear" });
  };

  const abrirEditar = (item: BibliotecaItem) => {
    setErrorForm(null);
    setErrorAccion(null);
    setMensajeAccion(null);
    setItemPendienteEliminar(null);
    setFormFamilia(item.familia ?? "");
    setFormTipo(item.tipo ?? "");
    setFormDescripcion(item.descripcion);
    setFormActivo(item.activo ? "Sí" : "No");
    setModalEditor({ modo: "editar", item });
  };

  const consultarUso = async (item: BibliotecaItem, abrirBorrado = false) => {
    setErrorAccion(null);
    setCargandoUsoId(item.idRiesgoTipo);
    try {
      const uso = await fetchUsoBiblioteca(item.idRiesgoTipo);
      setUsosConocidos((prev) => ({ ...prev, [item.idRiesgoTipo]: uso }));
      setUsoConsultado(uso);
      if (abrirBorrado) {
        setItemPendienteEliminar(item);
      }
    } catch (err) {
      setErrorAccion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido consultar el uso del riesgo de biblioteca.",
      );
    } finally {
      setCargandoUsoId(null);
    }
  };

  const enviarFormulario = (e: FormEvent) => {
    e.preventDefault();
    if (!formFamilia.trim()) {
      setErrorForm("La familia es obligatoria.");
      return;
    }
    if (!formDescripcion.trim()) {
      setErrorForm("La descripción es obligatoria.");
      return;
    }
    setErrorForm(null);
    if (modalEditor?.modo === "editar") {
      mutacionActualizar.mutate(modalEditor.item.idRiesgoTipo);
    } else {
      mutacionCrear.mutate();
    }
  };

  const estadoError = error instanceof ErrorApi ? error.estado : undefined;
  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se ha podido cargar la biblioteca de riesgos.";

  const usoPendienteEliminar = itemPendienteEliminar
    ? usosConocidos[itemPendienteEliminar.idRiesgoTipo]
    : undefined;
  const bloqueoEliminar = Boolean(
    itemPendienteEliminar &&
      (esCodigoReservado(itemPendienteEliminar.codigo) ||
        (usoPendienteEliminar && usoPendienteEliminar.usadoEnRiesgos > 0)),
  );

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <h1>Biblioteca de riesgos</h1>
          <p className="sub">
            Catálogo maestro de riesgos de referencia para Calidad y Administración.
          </p>
        </div>
        <div className="page-actions">
          {puedeEditar && (
            <button type="button" className="btn pri" onClick={abrirCrear}>
              Nuevo riesgo tipo
            </button>
          )}
        </div>
      </header>

      {mensajeAccion && (
        <p className="note ok" role="status">
          {mensajeAccion}
        </p>
      )}

      {errorAccion && (
        <p className="note red" role="alert">
          <b>{errorAccion}</b>
        </p>
      )}

      {usoConsultado && (
        <section className="uso-panel" aria-label={`Uso de ${usoConsultado.codigo}`}>
          <div className="plan-head">
            <div>
              <h3>
                Uso del riesgo {usoConsultado.codigo}{" "}
                <span className="gr-badge info">
                  {usoConsultado.usadoEnRiesgos}{" "}
                  {usoConsultado.usadoEnRiesgos === 1 ? "riesgo" : "riesgos"}
                </span>
              </h3>
              {usoConsultado.esReservadoRetipificacion && (
                <p className="sub">
                  Código reservado para riesgos pendientes de retipificación por Calidad; no se
                  puede editar ni eliminar.
                </p>
              )}
            </div>
            <button type="button" className="btn" onClick={() => setUsoConsultado(null)}>
              Cerrar aviso de uso
            </button>
          </div>
          {usoConsultado.usadoEnRiesgos === 0 ? (
            <p className="sub">
              Este riesgo tipo no está referenciado en ningún proyecto actualmente.
            </p>
          ) : (
            <ul className="uso-lista">
              {usoConsultado.proyectos.map((p) => (
                <li key={p.idProyecto}>
                  <strong>{p.proyecto}</strong> — {p.nombreProyecto} ({p.riesgos}{" "}
                  {p.riesgos === 1 ? "riesgo" : "riesgos"})
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {itemPendienteEliminar && (
        <div
          className="confirm-box"
          role="alertdialog"
          aria-label="Confirmar eliminación de riesgo de biblioteca"
        >
          {bloqueoEliminar ? (
            <p>
              <b>No se puede eliminar {itemPendienteEliminar.codigo}.</b>{" "}
              {esCodigoReservado(itemPendienteEliminar.codigo)
                ? "El código R-PR-30 está reservado para retipificación."
                : `Está referenciado en ${usoPendienteEliminar?.usadoEnRiesgos ?? 0} riesgos de proyectos.`}
            </p>
          ) : (
            <p>
              <b>
                ¿Desea eliminar el riesgo de biblioteca {itemPendienteEliminar.codigo} («
                {itemPendienteEliminar.descripcion}»)?
              </b>{" "}
              Esta acción no se puede deshacer.
            </p>
          )}
          <div className="form-actions">
            {!bloqueoEliminar && (
              <button
                type="button"
                className="btn dng"
                disabled={mutacionEliminar.isPending}
                onClick={() => mutacionEliminar.mutate(itemPendienteEliminar)}
              >
                {mutacionEliminar.isPending ? "Eliminando…" : "Confirmar eliminación"}
              </button>
            )}
            <button type="button" className="btn" onClick={() => setItemPendienteEliminar(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {modalEditor && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-bib-titulo"
        >
          <form className="modal-panel" onSubmit={enviarFormulario} noValidate>
            <header className="modal-head">
              <div>
                <h2 id="modal-bib-titulo">
                  {modalEditor.modo === "crear"
                    ? "Nuevo riesgo tipo en biblioteca"
                    : `Editar riesgo tipo ${modalEditor.item.codigo}`}
                </h2>
                <p className="sub">
                  {modalEditor.modo === "crear"
                    ? "El código se asignará automáticamente con el formato R-PR-NN."
                    : "Actualice la familia, descripción o estado de vigencia."}
                </p>
              </div>
              <button
                type="button"
                className="btn"
                disabled={mutacionCrear.isPending || mutacionActualizar.isPending}
                onClick={() => setModalEditor(null)}
              >
                Cerrar
              </button>
            </header>

            {errorForm && (
              <p className="note red" role="alert">
                <b>{errorForm}</b>
              </p>
            )}

            <div className="form-grid two">
              <div className="campo">
                <label htmlFor="bib-form-familia">Familia *</label>
                <input
                  id="bib-form-familia"
                  type="text"
                  required
                  list="bib-familias-lista"
                  value={formFamilia}
                  onChange={(e) => setFormFamilia(e.target.value)}
                  placeholder="Ej.: Suministro, Alcance, Verificación…"
                />
                <datalist id="bib-familias-lista">
                  {(data?.familias ?? []).map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </div>

              <div className="campo">
                <label htmlFor="bib-form-activo">Estado *</label>
                <select
                  id="bib-form-activo"
                  value={formActivo}
                  onChange={(e) => setFormActivo(e.target.value as BibliotecaActivo)}
                >
                  <option value="Sí">Activo (Sí)</option>
                  <option value="No">Inactivo (No)</option>
                </select>
              </div>

              <div className="campo full">
                <label htmlFor="bib-form-tipo">Tipo (opcional)</label>
                <input
                  id="bib-form-tipo"
                  type="text"
                  value={formTipo}
                  onChange={(e) => setFormTipo(e.target.value)}
                  placeholder="Ej.: Técnico, Planificación, Calidad…"
                />
              </div>

              <div className="campo full">
                <label htmlFor="bib-form-descripcion">Descripción *</label>
                <textarea
                  id="bib-form-descripcion"
                  required
                  rows={3}
                  value={formDescripcion}
                  onChange={(e) => setFormDescripcion(e.target.value)}
                  placeholder="Redacte la descripción única del riesgo tipo…"
                />
              </div>
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="btn pri"
                disabled={mutacionCrear.isPending || mutacionActualizar.isPending}
              >
                {mutacionCrear.isPending || mutacionActualizar.isPending
                  ? "Guardando…"
                  : modalEditor.modo === "crear"
                    ? "Guardar riesgo tipo"
                    : "Guardar cambios"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={mutacionCrear.isPending || mutacionActualizar.isPending}
                onClick={() => setModalEditor(null)}
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      <form className="filtros-bar" onSubmit={aplicarFiltros} aria-label="Filtrar biblioteca">
        <div className="campo grow">
          <label htmlFor="bib-q">Buscar</label>
          <input
            id="bib-q"
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Código, tipo, familia o descripción…"
          />
        </div>
        <div className="campo">
          <label htmlFor="bib-familia">Familia</label>
          <select id="bib-familia" value={familia} onChange={(e) => setFamilia(e.target.value)}>
            <option value="">Todas las familias</option>
            {(data?.familias ?? []).map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <label className="check-inline">
          <input
            type="checkbox"
            checked={soloActivos}
            onChange={(e) => cambiarSoloActivos(e.target.checked)}
          />
          <span>Solo activos</span>
        </label>
        <div className="filtros-botones">
          <button type="submit" className="btn pri">
            Buscar
          </button>
          {(qInicial || familiaInicial || !soloActivosInicial) && (
            <button type="button" className="btn" onClick={limpiar}>
              Limpiar
            </button>
          )}
        </div>
      </form>

      {isLoading ? (
        <p role="status">Cargando biblioteca de riesgos…</p>
      ) : error ? (
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensajeError}</b>{" "}
          {estadoError !== 403 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data || data.elementos.length === 0 ? (
        <div className="empty-box" role="status">
          <p>
            <b>No se han encontrado riesgos en la biblioteca con los filtros indicados.</b>
          </p>
          <p className="sub">
            Pruebe a ampliar la búsqueda, cambiar la familia o desmarcar «Solo activos».
          </p>
        </div>
      ) : (
        <section className="tabla-bloque" aria-label="Catálogo de la biblioteca de riesgos">
          <p className="sub" role="status">
            {data.total === 1
              ? "1 riesgo de biblioteca encontrado."
              : `${data.total} riesgos de biblioteca encontrados.`}
          </p>
          <div className="tabla-wrap">
            <table className="tabla-datos">
              <thead>
                <tr>
                  <th scope="col">Código</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Familia</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Alta / Modificación</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {data.elementos.map((item) => {
                  const reservado = esCodigoReservado(item.codigo);
                  const usoItem = usosConocidos[item.idRiesgoTipo];
                  const usado = usoItem != null && usoItem.usadoEnRiesgos > 0;
                  const borrarDeshabilitado = !puedeEditar || reservado || usado;
                  const motivoBorrar = !puedeEditar
                    ? "En modo «Ver como» no se puede eliminar."
                    : reservado
                      ? "El código reservado R-PR-30 no se puede eliminar."
                      : usado
                        ? `En uso en ${usoItem.usadoEnRiesgos} riesgos; no se puede eliminar.`
                        : undefined;
                  const motivoEditar = !puedeEditar
                    ? "En modo «Ver como» no se puede editar."
                    : reservado
                      ? "El código reservado R-PR-30 no se puede modificar."
                      : undefined;

                  return (
                    <tr key={item.idRiesgoTipo}>
                      <td>
                        <strong>{item.codigo}</strong>
                        {reservado && <span className="gr-badge warn tarea-cod">Reservado</span>}
                      </td>
                      <td>{item.tipo ?? "—"}</td>
                      <td>{item.familia ?? "—"}</td>
                      <td>{item.descripcion || "—"}</td>
                      <td>
                        <span className={`gr-badge ${item.activo ? "ok" : "neu"}`}>
                          {item.activo ? "Activo" : "Inactivo"}
                        </span>
                      </td>
                      <td>
                        <span>{item.fechaAlta ?? "—"}</span>
                        {item.fechaModificacion && (
                          <span className="tabla-sub">Mod.: {item.fechaModificacion}</span>
                        )}
                        {item.usuario && <span className="tabla-sub">{item.usuario}</span>}
                      </td>
                      <td>
                        <div className="acciones-celda">
                          <button
                            type="button"
                            className="btn tarea-accion"
                            disabled={cargandoUsoId === item.idRiesgoTipo}
                            onClick={() => void consultarUso(item, false)}
                          >
                            {cargandoUsoId === item.idRiesgoTipo
                              ? "Consultando…"
                              : usoItem
                                ? `Uso (${usoItem.usadoEnRiesgos})`
                                : "Ver uso"}
                          </button>
                          <button
                            type="button"
                            className="btn tarea-accion"
                            disabled={!puedeEditar || reservado}
                            title={motivoEditar}
                            onClick={() => abrirEditar(item)}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="btn dng-outline tarea-accion"
                            disabled={borrarDeshabilitado}
                            title={motivoBorrar}
                            onClick={() => void consultarUso(item, true)}
                          >
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
