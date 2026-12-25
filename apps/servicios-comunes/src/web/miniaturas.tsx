import { useEffect, useRef, useState } from "react";
import type { Pantallazo } from "../shared/tablero";
import { urlPantallazo } from "./cliente";
import { Dialogo } from "./dialogo";
import { formatearTamano } from "./pantallazos";

type Props = {
  tareaId: number;
  lista: readonly Pantallazo[];
  /** «propuesta» o «ronda 2»: para el nombre accesible y el título al ampliar. */
  grupo: string;
  vacio: string;
};

/** Miniaturas de los pantallazos de un grupo; cada una se amplía (Anterior/Siguiente, flechas, Esc). */
export function Miniaturas({ tareaId, lista, grupo, vacio }: Props) {
  // El id, no la posición: si la lista cambia mientras está ampliado, sigue siendo el mismo pantallazo.
  const [ampliado, setAmpliado] = useState<number | null>(null);
  if (lista.length === 0) return <p className="sub">{vacio}</p>;
  return (
    <>
      <ul className="thumbs" aria-label={`Pantallazos de la ${grupo}`}>
        {lista.map((p, i) => (
          <li key={p.id}>
            <button
              type="button"
              className="th"
              aria-label={`Ampliar el pantallazo ${i + 1} de ${lista.length} (${grupo})`}
              onClick={() => setAmpliado(p.id)}
            >
              <img src={urlPantallazo(tareaId, p.id)} alt="" loading="lazy" />
            </button>
            <span className="cap">
              Pantallazo {i + 1} · {formatearTamano(p.bytes)}
            </span>
          </li>
        ))}
      </ul>
      {lista.some((p) => p.id === ampliado) && ampliado !== null && (
        <Ampliar
          tareaId={tareaId}
          lista={lista}
          grupo={grupo}
          id={ampliado}
          alCambiar={setAmpliado}
          onCerrar={() => setAmpliado(null)}
        />
      )}
    </>
  );
}

function Ampliar({
  tareaId,
  lista,
  grupo,
  id,
  alCambiar,
  onCerrar,
}: {
  tareaId: number;
  lista: readonly Pantallazo[];
  grupo: string;
  id: number;
  alCambiar: (id: number) => void;
  onCerrar: () => void;
}) {
  const n = lista.length;
  const i = lista.findIndex((x) => x.id === id);
  const p = lista[i];
  const mover = (paso: 1 | -1) => {
    const destino = lista[(i + paso + n) % n];
    if (destino) alCambiar(destino.id);
  };
  // Las flechas pasan de uno a otro mientras el diálogo está abierto.
  const ultimo = useRef(mover);
  ultimo.current = mover;
  useEffect(() => {
    const alTeclear = (ev: KeyboardEvent) => {
      if (ev.code === "ArrowRight") ultimo.current(1);
      if (ev.code === "ArrowLeft") ultimo.current(-1);
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, []);
  if (!p) return null;
  return (
    <Dialogo idTitulo="lb-t" clase="lb" onCerrar={onCerrar}>
      <div>
        <h2 id="lb-t" tabIndex={-1} style={{ fontSize: 16 }}>
          Pantallazo {i + 1} de {n} · {grupo}
        </h2>
        <p className="sub">
          {formatearTamano(p.bytes)} · subido por {p.autor}
        </p>
        <div className="stage">
          <img
            src={urlPantallazo(tareaId, p.id)}
            alt={`Pantallazo ampliado ${i + 1} de ${n} (${grupo})`}
          />
        </div>
        <div className="acts" style={{ justifyContent: "space-between" }}>
          <span style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn" disabled={n < 2} onClick={() => mover(-1)}>
              ← Anterior
            </button>
            <button type="button" className="btn" disabled={n < 2} onClick={() => mover(1)}>
              Siguiente →
            </button>
          </span>
          <button type="button" className="btn pri" onClick={onCerrar}>
            Cerrar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
