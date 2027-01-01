import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { Link, type Location, useLocation, useNavigate, useParams } from "react-router";
import type { CuerpoEdicionRegistro } from "../shared/escritura";
import { sanearNombreLocalAdjunto } from "../shared/fase3";
import type { Me } from "../shared/me";
import { esIdTipoValido } from "../shared/tipos";
import { actualizarRegistro, ErrorApi, fetchFichaRegistro } from "./api";
import { formatearFecha, JURIDICAS } from "./buscador/formato";
import type { ArchivoFallido } from "./ficha/AdjuntosElegidos";
import { DatosFicha } from "./ficha/DatosFicha";
import { FormularioRegistro } from "./ficha/FormularioRegistro";
import { ModalEliminarRegistro } from "./ficha/ModalEliminarRegistro";
import { ModalRegistro } from "./ficha/ModalRegistro";
import { PanelContextoFicha } from "./ficha/PanelContextoFicha";
import { Icon } from "./Icon";

const ENTERO_POSITIVO = /^[1-9]\d*$/;

function mensajeError(error: unknown): string {
  if (error instanceof ErrorApi && error.texto) return error.texto;
  return "No se ha podido cargar la ficha del registro. Inténtelo de nuevo.";
}

/** Typed record detail view with Option A inline editing, verbatim copy, and safe delete. */
export function PaginaFicha({ me }: { me: Me }) {
  const { idTipo: idTipoParam, id: idParam } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const soloLectura = me.suplantacion?.modo === "ver";

  const idTipoValido =
    idTipoParam !== undefined &&
    ENTERO_POSITIVO.test(idTipoParam) &&
    esIdTipoValido(Number(idTipoParam));
  const idValido =
    idParam !== undefined && ENTERO_POSITIVO.test(idParam) && Number(idParam) <= 2_147_483_647;

  const idTipo = idTipoValido ? Number(idTipoParam) : undefined;
  const id = idValido ? Number(idParam) : undefined;
  const parametrosValidos = idTipo !== undefined && id !== undefined;

  const [editando, setEditando] = useState(false);
  const [copiarAbierto, setCopiarAbierto] = useState(false);
  const [eliminarAbierto, setEliminarAbierto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  /** Files chosen when creating the record that are not known to be attached. */
  const [fallidos, setFallidos] = useState<readonly ArchivoFallido[]>([]);

  const fichaQuery = useQuery({
    queryKey: ["registro-ficha", idTipo, id],
    queryFn: ({ signal }) => fetchFichaRegistro(idTipo as number, id as number, signal),
    enabled: parametrosValidos,
  });

  const mutacionEditar = useMutation({
    mutationFn: ({
      cuerpo,
      confirmarActuar,
    }: {
      cuerpo: CuerpoEdicionRegistro;
      confirmarActuar: boolean;
      destino?: Location | undefined;
    }) => actualizarRegistro(idTipo as number, id as number, cuerpo, confirmarActuar),
    onSuccess: async (actualizada, { destino }) => {
      queryClient.setQueryData(["registro-ficha", idTipo, id], actualizada);
      await queryClient.invalidateQueries({ queryKey: ["registros"] });
      // Read again the next time they are needed.
      await queryClient.invalidateQueries({ queryKey: ["tipos-opciones"], refetchType: "none" });
      // The form goes before the page changes: while it is there, it holds the navigation.
      flushSync(() => setEditando(false));
      if (destino) return navigate(destino, { state: destino.state });
      setAviso("Cambios guardados correctamente.");
    },
  });

  const { reset: reiniciarEdicion } = mutacionEditar;

  // Reset modal/edit state when navigating to a different record (e.g. via a related record link).
  // biome-ignore lint/correctness/useExhaustiveDependencies: idTipo and id intentionally trigger reset on record change.
  useEffect(() => {
    setEditando(false);
    setCopiarAbierto(false);
    setEliminarAbierto(false);
    setAviso(null);
    setFallidos([]);
    reiniciarEdicion();
  }, [idTipo, id, reiniciarEdicion]);

  useEffect(() => {
    const estado = location.state as { aviso?: string; fallidos?: ArchivoFallido[] } | null;
    if (estado?.aviso) {
      setAviso(estado.aviso);
      setFallidos(estado.fallidos ?? []);
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  // Those that were sent and are attached are not missing, whatever was known when sending them.
  const adjuntos = fichaQuery.data?.adjuntos;
  useEffect(() => {
    const nombres = new Set(adjuntos?.map((a) => a.nombreLocal));
    const falta = ({ nombre, rechazado }: ArchivoFallido) => {
      const saneado = sanearNombreLocalAdjunto(nombre);
      return rechazado || !saneado.ok || !nombres.has(saneado.nombre);
    };
    setFallidos((prev) => (prev.every(falta) ? prev : prev.filter(falta)));
  }, [adjuntos]);

  if (!parametrosValidos) {
    return (
      <div className="ficha-pagina">
        <nav className="ficha-migas" aria-label="Ruta de navegación">
          <Link to="/buscador" className="ficha-miga-enlace">
            Buscador unificado
          </Link>
        </nav>
        <p className="note red" role="alert">
          El identificador de tipo o de registro indicado en la dirección no es válido.
        </p>
        <div>
          <Link to="/buscador" className="btn btn-compacto">
            Volver al buscador
          </Link>
        </div>
      </div>
    );
  }

  // Also when the record cannot be read: otherwise, nobody would know that it has been created.
  const avisos = (
    <>
      {aviso && (
        <div className="note grn aviso-estado" role="status">
          <span>{aviso}</span>
          <button
            type="button"
            className="btn-icono-sutil"
            onClick={() => setAviso(null)}
            aria-label="Cerrar aviso"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>
      )}

      {fallidos.length > 0 && (
        <div className="note amb" role="alert">
          <p>
            Estos archivos no constan como adjuntados. Puede subir los que falten con «Subir
            adjunto», en «Documentos adjuntos».
          </p>
          <ul className="ficha-lista">
            {fallidos.map(({ nombre, motivo }, indice) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: names may be repeated and the rows have no state.
              <li key={indice}>
                <b>{nombre}</b>: {motivo}
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-compacto" onClick={() => setFallidos([])}>
            Cerrar
          </button>
        </div>
      )}
    </>
  );

  if (fichaQuery.isPending) {
    return (
      <div className="ficha-pagina">
        <nav className="ficha-migas" aria-label="Ruta de navegación">
          <Link to="/buscador" className="ficha-miga-enlace">
            Buscador unificado
          </Link>
        </nav>
        {avisos}
        <p className="intro" role="status">
          Cargando ficha del registro…
        </p>
      </div>
    );
  }

  if (!fichaQuery.data) {
    return (
      <div className="ficha-pagina">
        <nav className="ficha-migas" aria-label="Ruta de navegación">
          <Link to="/buscador" className="ficha-miga-enlace">
            Buscador unificado
          </Link>
        </nav>
        {avisos}
        <p className="note red" role="alert">
          {mensajeError(fichaQuery.error)}
        </p>
        <div className="barra-acciones">
          <Link to="/buscador" className="btn btn-compacto">
            Volver al buscador
          </Link>
          <button
            type="button"
            className="btn btn-compacto"
            onClick={() => void fichaQuery.refetch()}
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  const ficha = fichaQuery.data;

  return (
    <div className="ficha-pagina">
      <nav className="ficha-migas" aria-label="Ruta de navegación">
        <Link to="/buscador" className="ficha-miga-enlace">
          Buscador unificado
        </Link>
        <span aria-hidden="true">›</span>
        <Link to={`/buscador?tipo=${ficha.idTipo}`} className="ficha-miga-enlace">
          {ficha.tipoNombre}
        </Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">Registro #{ficha.id}</span>
      </nav>

      {/* It could not be read again: what is being done with it is not taken away. */}
      {fichaQuery.error && (
        <div className="note red" role="alert">
          <p>{mensajeError(fichaQuery.error)} Los datos que ve pueden no estar al día.</p>
          <button
            type="button"
            className="btn btn-compacto"
            onClick={() => void fichaQuery.refetch()}
          >
            Reintentar
          </button>
        </div>
      )}

      {avisos}

      <header className="ficha-cabecera">
        <div className="ficha-cabecera-top">
          <div className="ficha-insignias">
            <span className="insignia-tipo">
              {ficha.idTipo} · {ficha.tipoNombre}
            </span>
            {soloLectura && (
              <span className="pill-lectura">Solo lectura (viendo como otra persona)</span>
            )}
            {editando && !soloLectura && <span className="pill-edicion">Editando registro</span>}
          </div>
          <div className="ficha-acciones">
            {!soloLectura && (
              <>
                <button
                  type="button"
                  className="btn pri btn-compacto"
                  disabled={editando}
                  onClick={() => {
                    setAviso(null);
                    mutacionEditar.reset();
                    setEditando(true);
                  }}
                >
                  <Icon nombre="edit" tam="sm" />
                  <span>Editar</span>
                </button>
                <button
                  type="button"
                  className="btn btn-compacto"
                  disabled={editando}
                  onClick={() => setCopiarAbierto(true)}
                >
                  <Icon nombre="copy" tam="sm" />
                  <span>Copiar registro</span>
                </button>
                <button
                  type="button"
                  className="btn btn-compacto btn-peligro-contorno"
                  disabled={editando}
                  onClick={() => setEliminarAbierto(true)}
                >
                  <Icon nombre="trash" tam="sm" />
                  <span>Eliminar</span>
                </button>
              </>
            )}
            <Link to="/buscador" className="btn btn-compacto">
              Volver al buscador
            </Link>
          </div>
        </div>

        <h1>
          #{ficha.id} · {ficha.asunto || "(Sin asunto)"}
        </h1>

        <dl className="ficha-meta">
          <div>
            <dt>{ficha.etiquetaFecha}</dt>
            <dd>{formatearFecha(ficha.fecha)}</dd>
          </div>
          <div>
            <dt>Fecha de registro</dt>
            <dd>{formatearFecha(ficha.fechaRegistro)}</dd>
          </div>
          <div>
            <dt>Registrado por</dt>
            <dd>{ficha.usuarioRegistra ?? "—"}</dd>
          </div>
          <div className="ficha-meta-juridicas">
            <dt>Entidades jurídicas</dt>
            <dd>
              <span className="lista-juridicas">
                {JURIDICAS.map((j) => {
                  const activa = ficha.juridicas[j.clave];
                  return (
                    <span
                      key={j.clave}
                      className={activa ? "pill-juridica activa" : "pill-juridica inactiva"}
                      title={j.descripcion}
                    >
                      {j.etiqueta}: {activa ? "Sí" : "No"}
                    </span>
                  );
                })}
              </span>
            </dd>
          </div>
        </dl>
      </header>

      <div className="ficha-columnas">
        <PanelContextoFicha ficha={ficha} me={me} onAviso={setAviso} />
        {editando && !soloLectura ? (
          <div className="ficha-principal">
            <section className="ficha-bloque ficha-bloque-edicion" aria-label="Editar registro">
              <h2>Editar registro #{ficha.id}</h2>
              <FormularioRegistro
                modo="editar"
                fichaInicial={ficha}
                me={me}
                guardando={mutacionEditar.isPending}
                errorServidor={mutacionEditar.error}
                onEditar={(cuerpo, confirmarActuar, destino) =>
                  mutacionEditar.mutate({ cuerpo, confirmarActuar, destino })
                }
                onCancelar={() => {
                  mutacionEditar.reset();
                  setEditando(false);
                }}
                variante="en-sitio"
              />
            </section>
          </div>
        ) : (
          <DatosFicha ficha={ficha} />
        )}
      </div>

      {!soloLectura && (
        <>
          <ModalRegistro
            abierto={copiarAbierto}
            modo="copiar"
            fichaInicial={ficha}
            me={me}
            onCerrar={() => setCopiarAbierto(false)}
          />
          <ModalEliminarRegistro
            abierto={eliminarAbierto}
            ficha={ficha}
            me={me}
            onCerrar={() => setEliminarAbierto(false)}
          />
        </>
      )}
    </div>
  );
}
