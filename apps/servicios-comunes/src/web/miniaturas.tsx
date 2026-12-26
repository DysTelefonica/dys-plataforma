import { useEffect, useRef, useState } from "react";
import { type DetalleTarea, estaRetirado, type Pantallazo } from "../shared/tablero";
import { enfocar } from "./accion";
import { urlPantallazo } from "./cliente";
import { useContexto } from "./contexto";
import { Dialogo } from "./dialogo";
import { DialogoRetirarPantallazo } from "./dialogos-panel";
import { formatearTamano, pieRetirado, vecino } from "./pantallazos";
import { puedeRetirarPantallazo } from "./permisos";

type Props = {
  tarea: DetalleTarea;
  lista: readonly Pantallazo[];
  /** «propuesta» o «ronda 2»: para el nombre accesible y el título al ampliar. */
  grupo: string;
  vacio: string;
};

/**
 * Miniaturas de los pantallazos de un grupo; cada una se amplía (Anterior/Siguiente, flechas, Esc). Uno retirado
 * conserva su sitio y su número, pero no tiene imagen ni se amplía.
 */
export function Miniaturas({ tarea, lista, grupo, vacio }: Props) {
  // El id, no la posición: si la lista cambia mientras está ampliado, sigue siendo el mismo pantallazo.
  const [ampliado, setAmpliado] = useState<number | null>(null);
  // Al retirar el que está ampliado desaparece el botón que lo abrió: el foco va a lo que queda en su sitio.
  const recienRetirado = lista.find((p) => p.id === ampliado && estaRetirado(p))?.id;
  useEffect(() => {
    if (recienRetirado === undefined) return;
    enfocar(`retirado-${recienRetirado}`);
    setAmpliado(null);
  }, [recienRetirado]);
  if (lista.length === 0) return <p className="sub">{vacio}</p>;
  return (
    <>
      <ul className="thumbs" aria-label={`Pantallazos de la ${grupo}`}>
        {lista.map((p, i) => (
          <li key={p.id}>
            {p.retiradoEn !== null ? (
              <>
                <span id={`retirado-${p.id}`} tabIndex={-1} className="th box ret">
                  Pantallazo retirado
                </span>
                <span className="cap">{pieRetirado(i + 1, p.retiradoEn)}</span>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="th"
                  aria-label={`Ampliar el pantallazo ${i + 1} de ${lista.length} (${grupo})`}
                  onClick={() => setAmpliado(p.id)}
                >
                  <img src={urlPantallazo(tarea.id, p.id)} alt="" loading="lazy" />
                </button>
                <span className="cap">
                  Pantallazo {i + 1} · {formatearTamano(p.bytes)}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      {ampliado !== null && lista.some((p) => p.id === ampliado && !estaRetirado(p)) && (
        <Ampliar
          tarea={tarea}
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
  tarea,
  lista,
  grupo,
  id,
  alCambiar,
  onCerrar,
}: {
  tarea: DetalleTarea;
  lista: readonly Pantallazo[];
  grupo: string;
  id: number;
  alCambiar: (id: number) => void;
  onCerrar: () => void;
}) {
  const { caps } = useContexto();
  const [retirando, setRetirando] = useState(false);
  // Los números son los de la lista, retirados incluidos.
  const n = lista.length;
  const i = lista.findIndex((x) => x.id === id);
  const p = lista[i];
  const otros = vecino(lista, id, 1) !== null;
  const mover = (paso: 1 | -1) => {
    // Mientras se escribe el motivo, las flechas son del campo de texto.
    if (retirando) return;
    const destino = vecino(lista, id, paso);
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
    <>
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
              src={urlPantallazo(tarea.id, p.id)}
              alt={`Pantallazo ampliado ${i + 1} de ${n} (${grupo})`}
            />
          </div>
          <div className="acts" style={{ justifyContent: "space-between" }}>
            <span style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn" disabled={!otros} onClick={() => mover(-1)}>
                ← Anterior
              </button>
              <button type="button" className="btn" disabled={!otros} onClick={() => mover(1)}>
                Siguiente →
              </button>
            </span>
            <span style={{ display: "flex", gap: 8 }}>
              {puedeRetirarPantallazo(caps, tarea) && (
                <button type="button" className="btn dng" onClick={() => setRetirando(true)}>
                  Retirar pantallazo…
                </button>
              )}
              <button type="button" className="btn pri" onClick={onCerrar}>
                Cerrar
              </button>
            </span>
          </div>
        </div>
      </Dialogo>
      {retirando && (
        <DialogoRetirarPantallazo
          tarea={tarea}
          pantallazo={p}
          numero={i + 1}
          grupo={grupo}
          onCerrar={() => setRetirando(false)}
        />
      )}
    </>
  );
}
