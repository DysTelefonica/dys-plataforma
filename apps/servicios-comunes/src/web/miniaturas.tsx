import { useEffect, useState } from "react";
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
              onClick={() => setAmpliado(i)}
            >
              <img src={urlPantallazo(tareaId, p.id)} alt="" loading="lazy" />
            </button>
            <span className="cap">
              Pantallazo {i + 1} · {formatearTamano(p.bytes)}
            </span>
          </li>
        ))}
      </ul>
      {ampliado !== null && (
        <Ampliar
          tareaId={tareaId}
          lista={lista}
          grupo={grupo}
          inicial={ampliado}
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
  inicial,
  onCerrar,
}: {
  tareaId: number;
  lista: readonly Pantallazo[];
  grupo: string;
  inicial: number;
  onCerrar: () => void;
}) {
  const [i, setI] = useState(inicial);
  const n = lista.length;
  const p = lista[i];
  const siguiente = () => setI((i + 1) % n);
  const anterior = () => setI((i + n - 1) % n);
  // Las flechas pasan de uno a otro mientras el diálogo está abierto.
  useEffect(() => {
    const alTeclear = (ev: KeyboardEvent) => {
      if (ev.code === "ArrowRight") setI((x) => (x + 1) % n);
      if (ev.code === "ArrowLeft") setI((x) => (x + n - 1) % n);
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [n]);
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
            <button type="button" className="btn" disabled={n < 2} onClick={anterior}>
              ← Anterior
            </button>
            <button type="button" className="btn" disabled={n < 2} onClick={siguiente}>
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
