import type { ResumenTarea } from "../shared/tablero";
import { pantallazos } from "./columnas";
import { useContexto } from "./contexto";
import { fechaCorta } from "./fechas";
import { ListaPersonas } from "./lista-personas";

const Icono = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
    <rect
      x="3"
      y="4"
      width="18"
      height="14"
      rx="2"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    />
    <circle cx="9" cy="9.5" r="1.6" fill="currentColor" />
    <path d="M4 16l5-4 4 3 3-2 4 3" fill="none" stroke="currentColor" strokeWidth="2" />
  </svg>
);

type Props = {
  tarea: ResumenTarea;
  mostrarAplicacion: boolean;
  /** Por qué coincide con la búsqueda, si la búsqueda es por issue o PR. */
  motivoCoincidencia?: string;
  alAbrir: (id: number) => void;
};

export function Tarjeta({ tarea: t, mostrarAplicacion, motivoCoincidencia, alAbrir }: Props) {
  const { nombreApp } = useContexto();
  const sinPr = t.columna === "desarrollo" && t.ronda !== null && t.numPrs === 0;
  return (
    <li>
      <article className="kc" aria-labelledby={`c-${t.id}`}>
        <div className="top">
          <span className="code num">{t.codigo}</span>
          {t.numPantallazos > 0 && (
            <span className="sc num" role="img" aria-label={pantallazos(t.numPantallazos)}>
              <Icono />
              {t.numPantallazos}
            </span>
          )}
          <span className={`badge ${t.ronda ? "b-blu" : "b-gry"}`}>
            {t.ronda ? `Ronda ${t.ronda}` : "Sin ronda"}
          </span>
        </div>
        <h3 id={`c-${t.id}`}>
          <button type="button" data-tarea={t.id} onClick={() => alAbrir(t.id)}>
            {t.titulo}
          </button>
        </h3>
        {mostrarAplicacion && (
          <div>
            <span className="app">{nombreApp(t.aplicacion)}</span>
          </div>
        )}
        <ListaPersonas etiqueta="Solicita" nombres={t.solicitantes} vacio="Sin asignar" />
        <ListaPersonas etiqueta="Resuelve" nombres={t.resolutores} vacio="Sin asignar" />
        <p className="meta num">
          {t.fechaPrevista ? `Prevista: ${fechaCorta(t.fechaPrevista)}` : "Sin fecha prevista"}
        </p>
        {sinPr && (
          <p className="meta">
            <span className="sinpr">Sin PR</span>
          </p>
        )}
        {motivoCoincidencia && <p className="meta mt">Coincide: {motivoCoincidencia}</p>}
        {t.columna !== "aprobada" && t.ultimoMotivoRechazo && (
          <p className="rej" title={t.ultimoMotivoRechazo}>
            <b>Último rechazo:</b> {t.ultimoMotivoRechazo}
          </p>
        )}
      </article>
    </li>
  );
}
