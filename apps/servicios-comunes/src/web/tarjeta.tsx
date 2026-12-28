import { useEffect, useRef } from "react";
import type { Columna, ResumenTarea } from "../shared/tablero";
import { conectarArrastreTactil } from "./arrastre-tactil";
import { ETIQUETA_APROBADA_SIN_FICHA, pantallazos, ultimoRechazoVisible } from "./columnas";
import { useContexto } from "./contexto";
import { fechaCorta } from "./fechas";
import { ListaPersonas } from "./lista-personas";
import { puedeMover, puedeProbarTarea, quienPrueba } from "./permisos";
import { faltan } from "./subidas";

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
  alAbrir: (id: number, modo: "detalle" | "ficha") => void;
  alMover: (tarea: ResumenTarea) => void;
  /** Soltar con el dedo en una columna: lo mismo que soltar con el ratón. */
  alSoltar: (id: number, destino: Columna) => void;
};

export function Tarjeta({
  tarea: t,
  mostrarAplicacion,
  motivoCoincidencia,
  alAbrir,
  alMover,
  alSoltar,
}: Props) {
  const { caps, nombreApp, pendientes } = useContexto();
  const movible = puedeMover(caps, t);
  const probar = puedeProbarTarea(caps, t);
  const quien = quienPrueba(caps, t);
  const falta = faltan(pendientes[t.id] ?? []).length;
  const articulo = useRef<HTMLElement>(null);
  const soltar = useRef(alSoltar);
  soltar.current = alSoltar;
  useEffect(() => {
    const el = articulo.current;
    if (!movible || !el) return;
    return conectarArrastreTactil(el, (destino) => soltar.current(t.id, destino));
  }, [movible, t.id]);
  const sinPr = t.columna === "desarrollo" && t.ronda !== null && t.numPrs === 0;
  return (
    <li>
      <article
        ref={articulo}
        className="kc"
        draggable={movible}
        onDragStart={(ev) => {
          ev.dataTransfer.setData("text/plain", String(t.id));
          ev.dataTransfer.effectAllowed = "move";
        }}
        aria-labelledby={`c-${t.id}`}
      >
        <div className="kc-cab">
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
          <button type="button" data-tarea={t.id} onClick={() => alAbrir(t.id, "detalle")}>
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
        {falta > 0 && <p className="meta warn">Falta subir {pantallazos(falta)}</p>}
        {t.aprobadaSinFicha && (
          <p className="meta">
            <span className="badge b-amb sin-ficha">{ETIQUETA_APROBADA_SIN_FICHA}</span>
          </p>
        )}
        {ultimoRechazoVisible(t.columna) && t.ultimoMotivoRechazo && (
          <p className="rej" title={t.ultimoMotivoRechazo}>
            <b>Último rechazo:</b> {t.ultimoMotivoRechazo}
          </p>
        )}
        {quien && <p className="meta">{quien}</p>}
        {(probar || movible) && (
          <div className="ft">
            {probar && (
              <button type="button" className="btn pri mini" onClick={() => alAbrir(t.id, "ficha")}>
                Probar
              </button>
            )}
            {movible && (
              <button
                type="button"
                className="btn mini"
                aria-label={`Mover ${t.codigo} a otra columna`}
                onClick={() => alMover(t)}
              >
                Mover a…
              </button>
            )}
          </div>
        )}
      </article>
    </li>
  );
}
