import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import type { NodoBusqueda } from "../shared/busqueda";
import {
  ETIQUETA_CAMBIO,
  MENSAJES,
  type Padres,
  type ResultadoCambioTipo,
  type TipoCambio,
} from "../shared/cambiar-tipo";
import { ApiError, cambiarTipo, fetchPadres } from "./api";
import { etiquetaDe } from "./BusquedaSeleccion";
import {
  admitePadre,
  codigoPadre,
  fechasPadre,
  leerPadre,
  opcionesDe,
  padreElegible,
  padreObligatorio,
  textoTipoActual,
} from "./cambiar-tipo";
import { Dialogo } from "./Dialogo";

type Props = {
  nodo: NodoBusqueda;
  conocidos: ReadonlyMap<number, NodoBusqueda>;
  /** «Actuar como»: cada escritura lleva su confirmación. */
  actuando: boolean;
  onCerrar: () => void;
  onHecho: (resultado: ResultadoCambioTipo) => void;
};

const NOMBRE_TIPO = { AM: "AM", C: "Individual", L: "Lote", B: "Basado" } as const;

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido cambiar el tipo. Inténtelo de nuevo.";

/** Diálogo de Cambiar Tipo (legacy `FormExpedienteCambioTipo`): tipo actual, conversión, ID padre y su buscador. */
export function CambiarTipo({ nodo, conocidos, actuando, onCerrar, onHecho }: Props) {
  const id = useId();
  const [tipo, setTipo] = useState<TipoCambio | "">("");
  const [padre, setPadre] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [palabra, setPalabra] = useState("");
  const [candidatos, setCandidatos] = useState<Padres | null>(null);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);

  const registrar = useMutation({
    mutationFn: (cuerpo: { tipo: TipoCambio; idpadre: number | null }) =>
      cambiarTipo(nodo.id, cuerpo, actuando),
    onSuccess: onHecho,
    onError: (e) => setError(textoError(e)),
  });
  const buscar = useMutation({
    mutationFn: fetchPadres,
    onSuccess: (r) => {
      setCandidatos(r);
      setErrorBusqueda(null);
    },
    onError: (e) => setErrorBusqueda(textoError(e)),
  });

  const conPadre = admitePadre(tipo);

  const elegirTipo = (valor: string) => {
    const nuevo = (opcionesDe(nodo.tipo) as readonly string[]).includes(valor)
      ? (valor as TipoCambio)
      : "";
    setTipo(nuevo);
    setError(null);
    // Como el legacy, el campo se bloquea; aquí además se vacía para no arrastrar un padre que no vale.
    if (!admitePadre(nuevo)) {
      setPadre("");
      setBuscando(false);
    }
  };

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (registrar.isPending) return;
    if (tipo === "") return setError(MENSAJES.sinTipo);
    const leido = leerPadre(padre);
    if ("error" in leido) return setError(leido.error);
    setError(null);
    registrar.mutate({ tipo, idpadre: leido.id });
  };

  const buscarPadre = () => {
    const q = palabra.trim();
    if (q === "" || buscar.isPending) return;
    buscar.mutate(q);
  };

  return (
    <Dialogo
      titulo="Cambio de tipo"
      descripcion={`${etiquetaDe(nodo)}${nodo.titulo ? ` · ${nodo.titulo}` : ""}`}
      icono="edit"
      onCerrar={onCerrar}
    >
      <form onSubmit={enviar} noValidate>
        <div className="db ct-form">
          <div className="fld">
            <label htmlFor={`${id}-actual`}>Tipo actual</label>
            <input
              id={`${id}-actual`}
              value={textoTipoActual(nodo, conocidos)}
              readOnly
              aria-readonly="true"
            />
          </div>
          <div className="fld">
            <label htmlFor={`${id}-tipo`}>Tipo</label>
            <select
              id={`${id}-tipo`}
              value={tipo}
              onChange={(ev) => elegirTipo(ev.target.value)}
              // biome-ignore lint/a11y/noAutofocus: el diálogo se abre para elegir la conversión
              autoFocus
            >
              <option value="">Seleccione el cambio de tipo</option>
              {opcionesDe(nodo.tipo).map((t) => (
                <option key={t} value={t}>
                  {ETIQUETA_CAMBIO[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="fld">
            <label htmlFor={`${id}-padre`}>ID padre</label>
            <div className="ct-padre">
              <input
                id={`${id}-padre`}
                inputMode="numeric"
                value={padre}
                disabled={!conPadre}
                onChange={(ev) => setPadre(ev.target.value)}
                aria-describedby={`${id}-ayuda`}
              />
              <button
                type="button"
                className="btn"
                disabled={!conPadre}
                aria-expanded={buscando}
                onClick={() => setBuscando((b) => !b)}
              >
                Buscar padre
              </button>
            </div>
            <p className="hint" id={`${id}-ayuda`}>
              {conPadre
                ? !padreObligatorio(tipo)
                  ? "Opcional: el IDExpediente del Acuerdo Marco del lote, o búsquelo."
                  : "Indique el IDExpediente del Acuerdo Marco o del Lote, o búsquelo."
                : "Esta conversión no lleva padre."}
            </p>
          </div>
          {buscando && conPadre && (
            <section className="ct-busca" aria-label="Buscar el expediente padre">
              <div className="ct-padre">
                <input
                  aria-label="Palabra clave: Nº Exp., título o nemotécnico"
                  placeholder="Nº Exp., título o nemotécnico"
                  value={palabra}
                  onChange={(ev) => setPalabra(ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter") {
                      ev.preventDefault();
                      buscarPadre();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn"
                  disabled={palabra.trim() === "" || buscar.isPending}
                  onClick={buscarPadre}
                >
                  Buscar
                </button>
              </div>
              {errorBusqueda && (
                <p className="err" role="alert">
                  {errorBusqueda}
                </p>
              )}
              {candidatos &&
                (candidatos.padres.length === 0 ? (
                  <p className="hint">Ningún expediente contiene esa palabra clave.</p>
                ) : (
                  <ul className="ct-lista" aria-label="Expedientes encontrados">
                    {candidatos.padres.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="ct-fila"
                          onClick={() => {
                            if (!padreElegible(c)) return setError(MENSAJES.padreAMoLote);
                            setPadre(String(c.id));
                            setError(null);
                            setBuscando(false);
                          }}
                        >
                          <span className="num">{c.id}</span>
                          <span>{NOMBRE_TIPO[c.tipo]}</span>
                          <span className="num">{codigoPadre(c)}</span>
                          <span className="ct-titulo">{c.titulo}</span>
                          <span className="ct-fechas num">
                            {fechasPadre(c).map((f) => (
                              <span key={f}>{f}</span>
                            ))}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ))}
            </section>
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="dfoot">
          <button type="button" className="btn" onClick={onCerrar}>
            Salir
          </button>
          <button type="submit" className="btn pri" disabled={registrar.isPending}>
            Registrar
          </button>
        </div>
      </form>
    </Dialogo>
  );
}
