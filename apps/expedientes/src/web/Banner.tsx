import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NavLink } from "react-router";
import type { ResumenSalida, SuplantacionActiva } from "../shared/suplantacion";
import { ApiError, actuarComo, salirSuplantacion } from "./api";
import { Dialogo } from "./Dialogo";
import { FormularioMotivo } from "./FormularioMotivo";
import { Icon } from "./Icon";

export const mmss = (segundos: number) => {
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

const primerNombre = (nombre: string) => nombre.split(" ")[0] ?? nombre;

const mensajeError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido completar la acción. Inténtalo de nuevo.";

/** Mientras llega a cero y el servidor siga con la sesión viva, se vuelve a preguntar como mucho cada 5 s. */
const REINTENTO_MS = 5000;

/**
 * Segundos que faltan para `finPrevisto`, contados con la hora del servidor (`ahoraServidor`, de /api/me)
 * y no con el reloj del navegador; al llegar a cero pide al servidor que confirme la caducidad. `null` si no
 * hay fin previsto (el pase de la Lanzadera no lo trae).
 */
function useCuentaAtras(finPrevisto: string | undefined, ahoraServidor: string): number | null {
  const queryClient = useQueryClient();
  const fin = finPrevisto === undefined ? null : Date.parse(finPrevisto);
  // Diferencia entre el reloj del servidor y el local en el momento de recibir /api/me.
  const desfase = useMemo(() => Date.parse(ahoraServidor) - Date.now(), [ahoraServidor]);
  const restante = useCallback(
    () => (fin === null ? null : Math.max(0, Math.ceil((fin - (Date.now() + desfase)) / 1000))),
    [fin, desfase],
  );
  const [segundos, setSegundos] = useState(restante);
  const ultimaConsulta = useRef(0);

  useEffect(() => {
    if (fin === null) return;
    const tic = setInterval(() => {
      const r = restante();
      setSegundos(r);
      // El servidor es quien caduca la sesión: mientras siga viva, se vuelve a preguntar.
      if (r === 0 && Date.now() - ultimaConsulta.current >= REINTENTO_MS) {
        ultimaConsulta.current = Date.now();
        void queryClient.invalidateQueries({ queryKey: ["me"] });
      }
    }, 1000);
    return () => clearInterval(tic);
  }, [fin, restante, queryClient]);
  return segundos;
}

type Props = {
  suplantacion: SuplantacionActiva;
  /** Hora del servidor al responder /api/me. */
  ahora: string;
  /** La suplantación la termina o la cambia la Lanzadera: aquí solo se enlaza. */
  porLanzadera: boolean;
  onSalida: (resumen: ResumenSalida) => void;
  onCaducada: (suplantacion: SuplantacionActiva) => void;
};

function DialogoActuar({
  suplantacion,
  onCerrar,
}: {
  suplantacion: SuplantacionActiva;
  onCerrar: () => void;
}) {
  const queryClient = useQueryClient();
  const nombre = primerNombre(suplantacion.sujeto.nombre);
  const actuar = useMutation({
    mutationFn: actuarComo,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      onCerrar();
    },
  });
  return (
    <Dialogo
      icono="alert"
      titulo={`Actuar como ${suplantacion.sujeto.nombre}`}
      descripcion="Podrás hacer cambios en su nombre. Necesitamos un segundo motivo."
      onCerrar={onCerrar}
    >
      <FormularioMotivo
        etiqueta="Motivo para actuar"
        ayuda="Se guarda en el registro junto al motivo de la sesión."
        etiquetaEnviar={`Empezar a actuar como ${nombre}`}
        enviando={actuar.isPending}
        error={actuar.isError ? mensajeError(actuar.error) : undefined}
        onEnviar={(motivo) => actuar.mutate(motivo)}
        onCancelar={onCerrar}
        peligro
      >
        <div className="note red" style={{ marginTop: 14 }}>
          <Icon nombre="alert" />
          <div>
            <b>Cada acción queda firmada con tu usuario</b>
            <br />
            Cada cambio se registra como «hecho por {suplantacion.actor.nombre} actuando como{" "}
            {suplantacion.sujeto.nombre}» y {nombre} recibe un aviso. Cada acción te pedirá
            confirmación.
          </div>
        </div>
      </FormularioMotivo>
    </Dialogo>
  );
}

/** Aviso permanente (no se puede cerrar) mientras una persona administradora ve o actúa como otra. */
export function Banner({ suplantacion, ahora, porLanzadera, onSalida, onCaducada }: Props) {
  const queryClient = useQueryClient();
  const [actuando, setActuando] = useState(false);
  const segundos = useCuentaAtras(suplantacion.finPrevisto, ahora);
  const contenedor = useRef<HTMLDivElement>(null);
  const modoActuar = suplantacion.modo === "actuar";

  const salir = useMutation({
    mutationFn: salirSuplantacion,
    onSuccess: async (resumen) => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      onSalida(resumen);
    },
  });

  // La sesión caducó en el servidor: /api/me ya no trae suplantación y este componente se desmonta.
  const avisada = useRef(false);
  useEffect(() => {
    if (segundos === 0 && !avisada.current) {
      avisada.current = true;
      onCaducada(suplantacion);
    }
  }, [segundos, suplantacion, onCaducada]);

  // Altura del bloque fijo, para que el lateral y el contenido la descuenten.
  useLayoutEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    const medir = () => document.documentElement.style.setProperty("--bh", `${el.offsetHeight}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => {
      observador.disconnect();
      document.documentElement.style.removeProperty("--bh");
    };
  }, []);

  const [aviso, setAviso] = useState("");
  useEffect(() => {
    if (segundos === 300 || segundos === 60) {
      setAviso(`Quedan ${segundos / 60} minutos de la sesión.`.replace("1 minutos", "1 minuto"));
    }
  }, [segundos]);

  const sujeto = suplantacion.sujeto.nombre;
  const cuenta = segundos !== null && (
    <time role="timer" aria-live="off" dateTime={`PT${segundos}S`}>
      {mmss(segundos)}
    </time>
  );

  return (
    <div className="vtop" ref={contenedor}>
      <section
        className={modoActuar ? "vbar actuar" : "vbar"}
        aria-label={
          modoActuar
            ? "Suplantación activa: actuando como otra persona"
            : "Suplantación activa: solo lectura"
        }
      >
        <span className="vic">
          <Icon nombre={modoActuar ? "alert" : "eye"} tam="lg" />
        </span>
        <p className="vtx" id="vtx">
          {modoActuar ? (
            <>
              Actuando como <b>{sujeto}</b> · cada acción queda firmada con tu usuario
            </>
          ) : (
            <>
              Estás viendo como <b>{sujeto}</b>
            </>
          )}{" "}
          {suplantacion.motivo !== undefined && (
            <>
              · Motivo: <b>{suplantacion.motivo}</b>
            </>
          )}
          {!modoActuar && (
            <>
              {" "}
              · <b>Solo lectura</b>
            </>
          )}{" "}
          {cuenta && <>· quedan {cuenta}</>}
        </p>
        {porLanzadera ? (
          <a className="vexit" href="/">
            {modoActuar ? "Salir desde la Lanzadera" : "Salir o actuar desde la Lanzadera"}
          </a>
        ) : (
          <>
            {!modoActuar && (
              <button className="vexit actuar-btn" type="button" onClick={() => setActuando(true)}>
                Actuar como {primerNombre(sujeto)}
              </button>
            )}
            <button
              className="vexit"
              type="button"
              onClick={() => salir.mutate()}
              disabled={salir.isPending}
              aria-busy={salir.isPending}
            >
              Salir
            </button>
          </>
        )}
        {salir.isError && (
          <span className="vtx" role="alert">
            {mensajeError(salir.error)}
          </span>
        )}
      </section>
      <p className="sr" role="status" aria-live="polite">
        {aviso}
      </p>
      {!porLanzadera && (
        <nav className="vtabs" aria-label="Administración">
          <span className="vlab">Administración</span>
          <NavLink to="/" end>
            Vista de {primerNombre(sujeto)}
          </NavLink>
          <NavLink to="/admin/personas">Personas</NavLink>
        </nav>
      )}
      {actuando && (
        <DialogoActuar suplantacion={suplantacion} onCerrar={() => setActuando(false)} />
      )}
    </div>
  );
}
