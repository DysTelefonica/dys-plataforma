import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { esIdTipoValido } from "../shared/tipos";
import { ErrorApi, fetchFichaRegistro } from "./api";
import { formatearFecha, JURIDICAS } from "./buscador/formato";
import { DatosFicha } from "./ficha/DatosFicha";
import { PanelContextoFicha } from "./ficha/PanelContextoFicha";

const ENTERO_POSITIVO = /^[1-9]\d*$/;

function mensajeError(error: unknown): string {
  if (error instanceof ErrorApi && error.texto) return error.texto;
  return "No se ha podido cargar la ficha del registro. Inténtelo de nuevo.";
}

/** Read-only typed record detail view for all 21 certified Seguridad types. */
export function PaginaFicha() {
  const { idTipo: idTipoParam, id: idParam } = useParams();

  const idTipoValido =
    idTipoParam !== undefined &&
    ENTERO_POSITIVO.test(idTipoParam) &&
    esIdTipoValido(Number(idTipoParam));
  const idValido =
    idParam !== undefined && ENTERO_POSITIVO.test(idParam) && Number(idParam) <= 2_147_483_647;

  const idTipo = idTipoValido ? Number(idTipoParam) : undefined;
  const id = idValido ? Number(idParam) : undefined;
  const parametrosValidos = idTipo !== undefined && id !== undefined;

  const fichaQuery = useQuery({
    queryKey: ["registro-ficha", idTipo, id],
    queryFn: ({ signal }) => fetchFichaRegistro(idTipo as number, id as number, signal),
    enabled: parametrosValidos,
  });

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

  if (fichaQuery.isPending) {
    return (
      <div className="ficha-pagina">
        <nav className="ficha-migas" aria-label="Ruta de navegación">
          <Link to="/buscador" className="ficha-miga-enlace">
            Buscador unificado
          </Link>
        </nav>
        <p className="intro" role="status">
          Cargando ficha del registro…
        </p>
      </div>
    );
  }

  if (fichaQuery.error) {
    return (
      <div className="ficha-pagina">
        <nav className="ficha-migas" aria-label="Ruta de navegación">
          <Link to="/buscador" className="ficha-miga-enlace">
            Buscador unificado
          </Link>
        </nav>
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

      <header className="ficha-cabecera">
        <div className="ficha-cabecera-top">
          <div className="ficha-insignias">
            <span className="insignia-tipo">
              {ficha.idTipo} · {ficha.tipoNombre}
            </span>
            <span className="pill-lectura">Vista en solo lectura</span>
          </div>
          <Link to="/buscador" className="btn btn-compacto">
            Volver al buscador
          </Link>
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
        <PanelContextoFicha ficha={ficha} />
        <DatosFicha ficha={ficha} />
      </div>
    </div>
  );
}
