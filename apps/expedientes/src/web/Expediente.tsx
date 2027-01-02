import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useRef } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import type { Me } from "../shared/auth";
import { esPestana, PESTANA_DEFECTO, PESTANAS, type Pestana } from "../shared/ficha";
import { ApiError, fetchFicha } from "./api";
import { estadoClase, estadoTexto, TIPO_TEXTO } from "./etiquetas";
import { FichaPestana } from "./FichaPestana";
import { rolDe } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";

/** La bandeja desde la que se llegó: su consulta (`?q=…`) viaja en el estado de la navegación. */
const bandejaDe = (state: unknown): string => {
  const valor = (state as { bandeja?: unknown } | null)?.bandeja;
  return typeof valor === "string" ? valor : "";
};

/** La búsqueda de la que se llegó (`?ambito=…`, posiblemente vacía), si se llegó de ella. */
const busquedaDe = (state: unknown): string | undefined => {
  const valor = (state as { busqueda?: unknown } | null)?.busqueda;
  return typeof valor === "string" ? valor : undefined;
};

/** La Búsqueda Simplificada de la que se llegó (`?estado=…`, posiblemente vacía), si se llegó de ella. */
const busquedaTecnicaDe = (state: unknown): string | undefined => {
  const valor = (state as { busquedaTecnica?: unknown } | null)?.busquedaTecnica;
  return typeof valor === "string" ? valor : undefined;
};

/** Posición a la que lleva cada tecla de navegación de las pestañas, o -1 si no es una de ellas. */
const destinoDe = (tecla: string, indice: number): number => {
  const n = PESTANAS.length;
  if (tecla === "ArrowRight") return (indice + 1) % n;
  if (tecla === "ArrowLeft") return (indice - 1 + n) % n;
  if (tecla === "Home") return 0;
  if (tecla === "End") return n - 1;
  return -1;
};

/** Ficha de un expediente: cabecera y pestañas de solo lectura; la pestaña vive en `?pestana=`. */
export function Expediente({ me }: { me: Me }) {
  const { id } = useParams();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const pedida = params.get("pestana");
  const activa: Pestana = esPestana(pedida) ? pedida : PESTANA_DEFECTO;
  const botones = useRef<Record<string, HTMLButtonElement | null>>({});

  const ficha = useQuery({
    queryKey: ["ficha", id],
    queryFn: () => fetchFicha(id ?? ""),
    retry: false,
  });

  const busqueda = busquedaDe(location.state);
  const busquedaTecnica = busquedaTecnicaDe(location.state);
  const volver =
    busquedaTecnica !== undefined ? (
      <Link className="btn" to={{ pathname: "/expedientes/tecnico", search: busquedaTecnica }}>
        Volver a la búsqueda simplificada
      </Link>
    ) : busqueda !== undefined ? (
      <Link className="btn" to={{ pathname: "/expedientes", search: busqueda }}>
        Volver a la búsqueda
      </Link>
    ) : (
      <Link className="btn" to={{ pathname: "/bandeja", search: bandejaDe(location.state) }}>
        Volver a la bandeja
      </Link>
    );

  const elegir = (pestana: Pestana) => {
    const siguiente = new URLSearchParams(params);
    if (pestana === PESTANA_DEFECTO) siguiente.delete("pestana");
    else siguiente.set("pestana", pestana);
    // Cambiar de pestaña no llena el historial y conserva la bandeja de origen.
    setParams(siguiente, { replace: true, state: location.state });
  };

  const teclado = (evento: KeyboardEvent, indice: number) => {
    const pestana = PESTANAS[destinoDe(evento.key, indice)];
    if (!pestana) return;
    evento.preventDefault();
    elegir(pestana.clave);
    botones.current[pestana.clave]?.focus();
  };

  if (ficha.isError) {
    const noExiste =
      ficha.error instanceof ApiError && (ficha.error.status === 404 || ficha.error.status === 400);
    return (
      <>
        <div className="ph">
          <h1>{noExiste ? "Expediente no encontrado" : "No se ha podido cargar el expediente"}</h1>
        </div>
        <p className="err" role="alert">
          {noExiste
            ? "No existe ningún expediente con ese identificador."
            : "Inténtelo de nuevo en unos instantes."}
        </p>
        <div className="fi-vuelta">{volver}</div>
      </>
    );
  }
  const datos = ficha.data;
  if (!datos) return <p className="cargando">Cargando…</p>;

  return (
    <>
      <header className="ph fi-cab">
        <div>
          <p className="eyebrow">Expediente</p>
          <h1 className="num">{datos.codigo}</h1>
          <p className="ph-sub fi-titulo">{datos.titulo}</p>
          <Pendientes etiqueta="Próximamente en la ficha" lugar="ficha" rol={rolDe(me)} />
        </div>
        <div className="fi-marcas">
          {datos.estado && (
            <span className={`badge b-${estadoClase(datos.estado)}`}>
              <span className="sr">Estado: </span>
              {estadoTexto(datos.estado)}
            </span>
          )}
          {datos.tipo && (
            <span className="badge b-gry">
              <span className="sr">Tipo: </span>
              {TIPO_TEXTO[datos.tipo]}
            </span>
          )}
          {volver}
        </div>
      </header>
      <section className="card fi">
        <div className="fi-tabs" role="tablist" aria-label="Datos del expediente">
          {PESTANAS.map((p, i) => (
            <button
              key={p.clave}
              ref={(el) => {
                botones.current[p.clave] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${p.clave}`}
              aria-selected={p.clave === activa}
              aria-controls={`panel-${p.clave}`}
              tabIndex={p.clave === activa ? 0 : -1}
              className="fi-tab"
              onClick={() => elegir(p.clave)}
              onKeyDown={(evento) => teclado(evento, i)}
            >
              {p.etiqueta}
            </button>
          ))}
        </div>
        <div
          className="fi-panel"
          role="tabpanel"
          id={`panel-${activa}`}
          aria-labelledby={`tab-${activa}`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: el panel debe poder recorrerse con el teclado
          tabIndex={0}
        >
          <FichaPestana ficha={datos} pestana={activa} rol={rolDe(me)} />
        </div>
      </section>
    </>
  );
}
