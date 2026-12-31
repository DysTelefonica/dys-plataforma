import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import type { Me } from "../shared/me";
import {
  type DatosExpediente,
  EXPEDIENTES_POR_PAGINA,
  type GestionMutadaResponse,
  type SiNo,
} from "../shared/proyectos-escritura";
import { buscarExpedientes, crearGestion, ErrorApi, fetchDatosExpediente } from "./api";

type FormularioNuevaGestion = {
  proyecto: string;
  nombreProyecto: string;
  juridica: string;
  cliente: string;
  codigoDocumento: string;
  nombreUsuarioCalidad: string;
  elaborado: string;
  revisado: string;
  aprobado: string;
  paraInformeAvisos: SiNo;
  enUte: SiNo;
  correoRac: string;
  fechaPrevistaCierre: string;
  fechaFirmaContrato: string;
};

const FORMULARIO_VACIO: FormularioNuevaGestion = {
  proyecto: "",
  nombreProyecto: "",
  juridica: "",
  cliente: "",
  codigoDocumento: "",
  nombreUsuarioCalidad: "",
  elaborado: "",
  revisado: "",
  aprobado: "",
  paraInformeAvisos: "Sí",
  enUte: "No",
  correoRac: "",
  fechaPrevistaCierre: "",
  fechaFirmaContrato: "",
};

const SIN_FILTROS = { q: "", idResponsableCalidad: "", pagina: 1 };

export function NuevaGestion({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const modoConsulta = me.suplantacion?.modo === "ver";

  const [busqueda, setBusqueda] = useState("");
  const [consulta, setConsulta] = useState(SIN_FILTROS);
  const [expediente, setExpediente] = useState<DatosExpediente | null>(null);
  const [form, setForm] = useState<FormularioNuevaGestion>(FORMULARIO_VACIO);
  const [errorValidacion, setErrorValidacion] = useState<string | null>(null);
  const [avisoRecarga, setAvisoRecarga] = useState<string | null>(null);
  const [creada, setCreada] = useState<GestionMutadaResponse | null>(null);
  const [recargandoExpediente, setRecargandoExpediente] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["expedientes-buscar", consulta],
    queryFn: ({ signal }) => buscarExpedientes(consulta, signal),
    placeholderData: keepPreviousData,
  });

  const mutacionCrear = useMutation({
    mutationFn: crearGestion,
    onSuccess: (respuesta) => {
      setCreada(respuesta);
      setErrorValidacion(null);
      void queryClient.invalidateQueries({ queryKey: ["gestiones"] });
      void queryClient.invalidateQueries({ queryKey: ["expedientes-buscar"] });
    },
    onError: (err) => {
      setErrorValidacion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido crear la gestión de riesgo.",
      );
    },
  });

  const opcionesFirmantes = Array.from(
    new Set(
      [
        ...(data?.tecnicos ?? []),
        ...(expediente?.responsablesAutorizados ?? []),
        me.nombre,
        form.elaborado,
        form.revisado,
        form.aprobado,
      ].filter((v) => v.trim().length > 0),
    ),
  ).sort((a, b) => a.localeCompare(b, "es"));

  const aplicarExpediente = (exp: DatosExpediente, conservarFirmas: boolean) => {
    setExpediente(exp);
    setCreada(null);
    setErrorValidacion(null);
    setForm((prev) => ({
      proyecto: exp.codExp,
      nombreProyecto: exp.nombreProyectoSugerido,
      juridica: exp.juridicas,
      cliente: conservarFirmas ? prev.cliente : "",
      codigoDocumento: exp.codigoDocumentoSugerido,
      nombreUsuarioCalidad: exp.responsableCalidad ?? "",
      elaborado: conservarFirmas ? prev.elaborado : (exp.responsablesAutorizados[0] ?? ""),
      revisado: conservarFirmas ? prev.revisado : (exp.responsableCalidad ?? me.nombre),
      aprobado: conservarFirmas ? prev.aprobado : (exp.responsableCalidad ?? me.nombre),
      paraInformeAvisos: exp.yaTieneGestion ? "No" : "Sí",
      enUte: exp.enUteSugerido ? "Sí" : "No",
      correoRac: conservarFirmas ? prev.correoRac : "",
      fechaPrevistaCierre: exp.fechaFinContrato ?? "",
      fechaFirmaContrato: exp.fechaFirmaContrato ?? "",
    }));
  };

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    setConsulta({ ...consulta, q: busqueda.trim(), pagina: 1 });
  };

  const actualizarDesdeExpediente = async () => {
    if (!expediente) return;
    setRecargandoExpediente(true);
    setAvisoRecarga(null);
    setErrorValidacion(null);
    try {
      const fresco = await fetchDatosExpediente(expediente.idExpediente);
      aplicarExpediente(fresco, true);
      setAvisoRecarga("Datos actualizados desde el expediente de origen.");
    } catch (err) {
      setErrorValidacion(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se han podido recargar los datos del expediente.",
      );
    } finally {
      setRecargandoExpediente(false);
    }
  };

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (modoConsulta || !expediente) return;

    const errores: string[] = [];
    if (!form.proyecto.trim()) errores.push("El código de expediente es obligatorio.");
    if (!form.nombreProyecto.trim()) errores.push("El nombre del proyecto es obligatorio.");
    if (!form.juridica.trim()) errores.push("La jurídica es obligatoria.");
    if (!form.codigoDocumento.trim()) errores.push("El código de documento es obligatorio.");
    if (!form.nombreUsuarioCalidad.trim()) {
      errores.push("El responsable de Calidad es obligatorio.");
    }
    if (!form.elaborado.trim()) errores.push("La persona que elabora es obligatoria.");
    if (!form.revisado.trim()) errores.push("La persona que revisa es obligatoria.");
    if (!form.aprobado.trim()) errores.push("La persona que aprueba es obligatoria.");
    if (
      form.elaborado.trim() &&
      form.revisado.trim() &&
      form.elaborado.trim().toLowerCase() === form.revisado.trim().toLowerCase()
    ) {
      errores.push("La persona que elabora no puede ser la misma que revisa.");
    }
    if (expediente.responsablesCount === 0) {
      errores.push("El expediente no tiene responsables autorizados registrados.");
    }
    if (expediente.yaTieneGestion && form.paraInformeAvisos === "Sí") {
      errores.push(
        "Ya existe una gestión de riesgo para este expediente. Para crear otra gestión adicional, marque «Para informes y avisos» como «No».",
      );
    }

    if (errores.length > 0) {
      setErrorValidacion(errores.join(" "));
      return;
    }

    setErrorValidacion(null);
    mutacionCrear.mutate({
      idExpediente: expediente.idExpediente,
      proyecto: form.proyecto.trim(),
      nombreProyecto: form.nombreProyecto.trim(),
      juridica: form.juridica.trim(),
      cliente: form.cliente.trim() || null,
      codigoDocumento: form.codigoDocumento.trim(),
      nombreUsuarioCalidad: form.nombreUsuarioCalidad.trim(),
      elaborado: form.elaborado.trim(),
      revisado: form.revisado.trim(),
      aprobado: form.aprobado.trim(),
      paraInformeAvisos: form.paraInformeAvisos,
      enUte: form.enUte,
      correoRac: form.correoRac.trim() || null,
      fechaPrevistaCierre: form.fechaPrevistaCierre.trim() || null,
      fechaFirmaContrato: form.fechaFirmaContrato.trim() || null,
    });
  };

  const paginas = Math.max(1, Math.ceil((data?.total ?? 0) / EXPEDIENTES_POR_PAGINA));

  const mensajeErrorLista =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se han podido consultar los expedientes disponibles.";

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Nueva gestión de riesgo</span>
          </nav>
          <h1>Nueva gestión de riesgo</h1>
          <p className="sub">
            Seleccione un expediente, revise los datos derivados y registre la nueva gestión con su
            primera edición.
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" to="/gestiones">
            Volver a Gestiones
          </Link>
        </div>
      </header>

      {modoConsulta && (
        <p className="note amb" role="alert">
          <b>En modo «Ver como» solo se permite consultar.</b> No puede dar de alta nuevas gestiones
          de riesgo mientras utiliza este modo.
        </p>
      )}

      {creada && (
        <section className="note ok" role="status" aria-label="Gestión creada">
          <p>
            <b>Gestión de riesgo creada correctamente:</b> {creada.nombreProyecto} (Edición 1
            generada).
          </p>
          <div className="form-actions" style={{ marginTop: 10 }}>
            <Link className="btn pri" to={`/gestiones/${creada.idProyecto}/arbol`}>
              Ir al árbol de riesgos
            </Link>
            <Link className="btn" to={`/gestiones/${creada.idProyecto}/proyecto`}>
              Ver datos del proyecto
            </Link>
          </div>
        </section>
      )}

      <section className="sec-box" aria-label="Selector de expediente">
        <div className="tarea-bloque-head">
          <div>
            <h2>1. Seleccionar expediente</h2>
            <p className="sub">
              Busque por identificador, código de expediente, nemotécnico o título del contrato.
            </p>
          </div>
        </div>

        <form className="filtros-bar" onSubmit={buscar} aria-label="Buscar expedientes">
          <div className="campo grow">
            <label htmlFor="buscar-expediente">Buscar expediente</label>
            <input
              id="buscar-expediente"
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Código de expediente, título o identificador…"
            />
          </div>
          <div className="campo">
            <label htmlFor="filtro-calidad">Filtrar por responsable de Calidad</label>
            <select
              id="filtro-calidad"
              value={consulta.idResponsableCalidad}
              onChange={(e) =>
                setConsulta({
                  q: busqueda.trim(),
                  idResponsableCalidad: e.target.value,
                  pagina: 1,
                })
              }
            >
              <option value="">Todos</option>
              {(data?.responsablesCalidad ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="filtros-botones">
            <button type="submit" className="btn pri">
              Buscar expedientes
            </button>
            {(consulta.q || consulta.idResponsableCalidad) && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setBusqueda("");
                  setConsulta(SIN_FILTROS);
                }}
              >
                Limpiar
              </button>
            )}
          </div>
        </form>

        {isLoading ? (
          <p role="status">Buscando expedientes…</p>
        ) : error ? (
          <div className="note red" role="alert">
            <b>{mensajeErrorLista}</b>{" "}
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          </div>
        ) : !data || data.expedientes.length === 0 ? (
          <div className="empty-box" role="status">
            <p>
              <b>No se han encontrado expedientes con el criterio indicado.</b>
            </p>
          </div>
        ) : (
          <div className="tabla-wrap">
            <table className="tabla-datos">
              <thead>
                <tr>
                  <th scope="col">Expediente</th>
                  <th scope="col">Título</th>
                  <th scope="col">Jurídica</th>
                  <th scope="col">Responsables</th>
                  <th scope="col">Situación</th>
                  <th scope="col">Selección</th>
                </tr>
              </thead>
              <tbody>
                {data.expedientes.map((exp) => {
                  const seleccionado = expediente?.idExpediente === exp.idExpediente;
                  return (
                    <tr
                      key={exp.idExpediente}
                      className={seleccionado ? "fila-seleccionada" : undefined}
                    >
                      <td>
                        <strong>{exp.codExp || `#${exp.idExpediente}`}</strong>
                        {exp.nemotecnico && <span className="tabla-sub">{exp.nemotecnico}</span>}
                      </td>
                      <td>{exp.titulo ?? "—"}</td>
                      <td>{exp.juridicas || "—"}</td>
                      <td>
                        <span className={`gr-badge ${exp.responsablesCount > 0 ? "ok" : "err"}`}>
                          {exp.responsablesCount}{" "}
                          {exp.responsablesCount === 1 ? "autorizado" : "autorizados"}
                        </span>
                      </td>
                      <td>
                        {exp.yaTieneGestion ? (
                          <span className="gr-badge warn">Ya tiene gestión</span>
                        ) : (
                          <span className="gr-badge info">Disponible</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`btn tarea-accion${seleccionado ? " pri" : ""}`}
                          aria-pressed={seleccionado}
                          onClick={() => aplicarExpediente(exp, false)}
                        >
                          {seleccionado ? "Seleccionado" : "Seleccionar"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && (
          <nav className="form-actions" aria-label="Páginas de expedientes">
            <button
              type="button"
              className="btn"
              disabled={consulta.pagina <= 1}
              onClick={() => setConsulta({ ...consulta, pagina: consulta.pagina - 1 })}
            >
              Anterior
            </button>
            <span role="status">
              Página {consulta.pagina} de {paginas} · {data.total}{" "}
              {data.total === 1 ? "expediente" : "expedientes"}
            </span>
            <button
              type="button"
              className="btn"
              disabled={consulta.pagina >= paginas}
              onClick={() => setConsulta({ ...consulta, pagina: consulta.pagina + 1 })}
            >
              Siguiente
            </button>
          </nav>
        )}
      </section>

      {expediente && (
        <section className="sec-box" aria-label="Datos de la nueva gestión de riesgo">
          <div className="tarea-bloque-head">
            <div>
              <h2>2. Datos de la gestión de riesgo</h2>
              <p className="sub">
                Expediente #{expediente.idExpediente} ({expediente.codExp || "sin código"}) ·{" "}
                {expediente.responsablesCount} responsables autorizados.
              </p>
            </div>
            <button
              type="button"
              className="btn"
              disabled={recargandoExpediente || modoConsulta}
              onClick={() => void actualizarDesdeExpediente()}
            >
              {recargandoExpediente ? "Actualizando…" : "Actualizar desde expediente"}
            </button>
          </div>

          {avisoRecarga && (
            <p className="note info" role="status">
              {avisoRecarga}
            </p>
          )}

          {expediente.responsablesCount === 0 && (
            <p className="note red" role="alert">
              <b>El expediente no tiene responsables autorizados registrados.</b> Debe añadir
              responsables en Expedientes antes de poder crear esta gestión.
            </p>
          )}

          {expediente.yaTieneGestion && (
            <p className="note amb" role="status">
              <b>Este expediente ya tiene una gestión de riesgo registrada</b>
              {expediente.idProyectoExistente != null ? (
                <>
                  {" "}
                  (
                  <Link to={`/gestiones/${expediente.idProyectoExistente}/arbol`}>
                    ver gestión existente
                  </Link>
                  ). Para crear una gestión adicional, mantenga «Para informes y avisos» en «No».
                </>
              ) : (
                ". Para crear una gestión adicional, mantenga «Para informes y avisos» en «No»."
              )}
            </p>
          )}

          {form.paraInformeAvisos === "No" && (
            <p className="note amb" role="status">
              Al indicar «No» en <b>Para informes y avisos</b>, esta gestión no se incluirá en los
              informes ni avisos periódicos de Calidad.
            </p>
          )}

          {errorValidacion && (
            <p className="note red" role="alert">
              <b>{errorValidacion}</b>
            </p>
          )}

          <form onSubmit={enviar} className="tareas-grupos" aria-label="Formulario nueva gestión">
            <div className="form-grid">
              <div className="campo">
                <label htmlFor="ng-proyecto">Código de expediente</label>
                <input
                  id="ng-proyecto"
                  type="text"
                  required
                  disabled={modoConsulta}
                  value={form.proyecto}
                  onChange={(e) => setForm({ ...form, proyecto: e.target.value })}
                />
              </div>

              <div className="campo span-2">
                <label htmlFor="ng-nombre">Nombre del proyecto</label>
                <input
                  id="ng-nombre"
                  type="text"
                  required
                  disabled={modoConsulta}
                  value={form.nombreProyecto}
                  onChange={(e) => setForm({ ...form, nombreProyecto: e.target.value })}
                />
              </div>

              <div className="campo">
                <label htmlFor="ng-juridica">Jurídica</label>
                <input
                  id="ng-juridica"
                  type="text"
                  required
                  disabled={modoConsulta}
                  value={form.juridica}
                  onChange={(e) => setForm({ ...form, juridica: e.target.value })}
                />
              </div>

              <div className="campo">
                <label htmlFor="ng-cliente">Cliente</label>
                <input
                  id="ng-cliente"
                  type="text"
                  disabled={modoConsulta}
                  value={form.cliente}
                  onChange={(e) => setForm({ ...form, cliente: e.target.value })}
                />
              </div>

              <div className="campo">
                <label htmlFor="ng-codigo-doc">Código documento</label>
                <input
                  id="ng-codigo-doc"
                  type="text"
                  required
                  disabled={modoConsulta}
                  value={form.codigoDocumento}
                  onChange={(e) => setForm({ ...form, codigoDocumento: e.target.value })}
                />
              </div>

              <div className="campo">
                <label htmlFor="ng-calidad">Responsable de Calidad</label>
                <input
                  id="ng-calidad"
                  type="text"
                  required
                  disabled={modoConsulta}
                  value={form.nombreUsuarioCalidad}
                  onChange={(e) => setForm({ ...form, nombreUsuarioCalidad: e.target.value })}
                />
              </div>

              <div className="campo">
                <label htmlFor="ng-correo-rac">Correo RAC</label>
                <input
                  id="ng-correo-rac"
                  type="email"
                  disabled={modoConsulta}
                  value={form.correoRac}
                  onChange={(e) => setForm({ ...form, correoRac: e.target.value })}
                  placeholder="prueba-rac@empresa.test"
                />
              </div>

              <div className="campo">
                <label htmlFor="ng-fecha-cierre">Fecha prevista de cierre</label>
                <input
                  id="ng-fecha-cierre"
                  type="date"
                  disabled={modoConsulta}
                  value={form.fechaPrevistaCierre}
                  onChange={(e) => setForm({ ...form, fechaPrevistaCierre: e.target.value })}
                />
              </div>

              <div className="campo">
                <label htmlFor="ng-informes">Para informes y avisos</label>
                <select
                  id="ng-informes"
                  disabled={modoConsulta}
                  value={form.paraInformeAvisos}
                  onChange={(e) => setForm({ ...form, paraInformeAvisos: e.target.value as SiNo })}
                >
                  <option value="Sí">Sí</option>
                  <option value="No">No</option>
                </select>
              </div>

              <div className="campo">
                <label htmlFor="ng-ute">En UTE</label>
                <select
                  id="ng-ute"
                  disabled={modoConsulta}
                  value={form.enUte}
                  onChange={(e) => setForm({ ...form, enUte: e.target.value as SiNo })}
                >
                  <option value="No">No</option>
                  <option value="Sí">Sí</option>
                </select>
              </div>
            </div>

            <div className="form-grid">
              <div className="campo">
                <label htmlFor="ng-elaborado">Elaborado</label>
                <select
                  id="ng-elaborado"
                  required
                  disabled={modoConsulta}
                  value={form.elaborado}
                  onChange={(e) => setForm({ ...form, elaborado: e.target.value })}
                >
                  <option value="">Seleccione una persona…</option>
                  {opcionesFirmantes.map((nombre) => (
                    <option key={nombre} value={nombre}>
                      {nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="campo">
                <label htmlFor="ng-revisado">Revisado</label>
                <select
                  id="ng-revisado"
                  required
                  disabled={modoConsulta}
                  value={form.revisado}
                  onChange={(e) => setForm({ ...form, revisado: e.target.value })}
                >
                  <option value="">Seleccione una persona…</option>
                  {opcionesFirmantes.map((nombre) => (
                    <option key={nombre} value={nombre}>
                      {nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="campo">
                <label htmlFor="ng-aprobado">Aprobado</label>
                <select
                  id="ng-aprobado"
                  required
                  disabled={modoConsulta}
                  value={form.aprobado}
                  onChange={(e) => setForm({ ...form, aprobado: e.target.value })}
                >
                  <option value="">Seleccione una persona…</option>
                  {opcionesFirmantes.map((nombre) => (
                    <option key={nombre} value={nombre}>
                      {nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-actions">
              <button
                type="submit"
                className="btn pri"
                disabled={modoConsulta || mutacionCrear.isPending}
              >
                {mutacionCrear.isPending ? "Guardando…" : "Guardar gestión de riesgo"}
              </button>
              <Link className="btn" to="/gestiones">
                Cancelar
              </Link>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
