import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import type { ResumenAplicacion } from "../shared/aplicaciones";
import type { Me } from "../shared/auth";
import { ApiError, fetchAplicacion, fetchAplicaciones } from "./api";
import { anuncioDeAplicaciones, filtrarPorNombre } from "./buscar";
import { ListaDeDatos } from "./DatosFicha";
import { Dialogo } from "./Dialogo";
import { SIN_DATOS } from "./ficha";
import { filasDeAplicacion } from "./filas-aplicacion";
import { Icon } from "./Icon";
import { DialogoModificarAplicacion } from "./ModificarAplicacion";
import { SinAcceso } from "./SinAcceso";
import { DialogoUso } from "./UsoAplicacion";

const mensajeDe = (error: unknown, respaldo: string) =>
  error instanceof ApiError ? error.message : respaldo;

/** La ficha de una aplicación: lo que el legacy guarda de ella; se cambia en otro diálogo, con «Modificar». */
function DialogoAplicacion({
  aplicacion,
  onCerrar,
  onRenombrada,
}: {
  aplicacion: ResumenAplicacion;
  onCerrar: () => void;
  /** La aplicación se ha guardado con otro nombre. */
  onRenombrada: (nombre: string) => void;
}) {
  const ficha = useQuery({
    queryKey: ["aplicacion", aplicacion.id],
    queryFn: () => fetchAplicacion(aplicacion.id),
    gcTime: 0,
  });
  const [modificando, setModificando] = useState(false);
  const [guardada, setGuardada] = useState(false);
  return (
    <Dialogo
      icono="file"
      titulo={`Ficha de ${aplicacion.nombre}`}
      descripcion="Los datos se muestran bloqueados; para cambiarlos, pulse «Modificar»."
      onCerrar={onCerrar}
    >
      <div className="db">
        <p className="hint" role="status">
          {guardada ? "Datos guardados." : ""}
        </p>
        {ficha.isPending && <p className="hint">Cargando…</p>}
        {ficha.isError && (
          <p className="err" role="alert">
            {mensajeDe(ficha.error, "No se ha podido cargar la ficha.")}
          </p>
        )}
        {ficha.data && <ListaDeDatos filas={filasDeAplicacion(ficha.data)} />}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          Cerrar
        </button>
        {ficha.data && (
          <button className="btn pri" type="button" onClick={() => setModificando(true)}>
            Modificar
          </button>
        )}
      </div>
      {modificando && (
        <DialogoModificarAplicacion
          aplicacion={aplicacion}
          onCerrar={() => setModificando(false)}
          onGuardada={({ nombre }) => {
            setModificando(false);
            setGuardada(true);
            if (nombre && nombre !== aplicacion.nombre) onRenombrada(nombre);
          }}
        />
      )}
    </Dialogo>
  );
}

function ListaAplicaciones() {
  const aplicaciones = useQuery({ queryKey: ["aplicaciones"], queryFn: fetchAplicaciones });
  const idBusqueda = useId();
  const campoBusqueda = useRef<HTMLInputElement>(null);
  const [busqueda, setBusqueda] = useState("");
  const [abierta, setAbierta] = useState<ResumenAplicacion | null>(null);
  const [consultada, setConsultada] = useState<ResumenAplicacion | null>(null);
  const visibles = aplicaciones.data ? filtrarPorNombre(aplicaciones.data, busqueda) : [];
  // Con una búsqueda que deja una sola aplicación, esa queda elegida; no se abre sola.
  const unica = busqueda.trim() !== "" && visibles.length === 1 ? visibles[0] : undefined;
  const anuncio = anuncioDeAplicaciones(visibles.length, busqueda);

  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Administración · Fichas de aplicaciones</p>
          <h1>Fichas de aplicaciones</h1>
          <p>
            Estos datos los usa la versión de Access. Para modificar los de una aplicación, abra su
            ficha.
          </p>
        </div>
      </div>
      {aplicaciones.isPending && (
        <p className="hint" role="status">
          Cargando…
        </p>
      )}
      {aplicaciones.isError && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>
            {mensajeDe(aplicaciones.error, "No se ha podido cargar la lista de aplicaciones.")}
          </span>
        </p>
      )}
      {aplicaciones.data && (
        <section className="card panel" aria-label="Fichas de aplicaciones">
          <search className="busca">
            <label htmlFor={idBusqueda}>Buscar por nombre</label>
            <div className="busca-campo">
              <Icon nombre="search" tam="sm" />
              <input
                id={idBusqueda}
                ref={campoBusqueda}
                type="text"
                autoComplete="off"
                aria-describedby={`${idBusqueda}-resultados`}
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && unica) {
                    e.preventDefault();
                    setAbierta(unica);
                  }
                }}
              />
              {busqueda !== "" && (
                <button
                  className="iconbtn"
                  type="button"
                  onClick={() => {
                    setBusqueda("");
                    campoBusqueda.current?.focus();
                  }}
                >
                  <Icon nombre="x" />
                  <span className="sr">Borrar búsqueda</span>
                </button>
              )}
            </div>
            <p className="hint" role="status" id={`${idBusqueda}-resultados`}>
              {unica ? `${anuncio} Pulse Intro para abrir su ficha.` : anuncio}
            </p>
          </search>
          {aplicaciones.data.length === 0 && (
            <div className="empty">
              <b>No hay aplicaciones</b>
              Todavía no hay ninguna aplicación en el catálogo.
            </div>
          )}
          {visibles.length > 0 && (
            <div className="tblw">
              <table className="tbl aplicaciones">
                <caption className="sr">Aplicaciones del catálogo de la Lanzadera</caption>
                <thead>
                  <tr>
                    <th scope="col">Aplicación</th>
                    <th scope="col">Nombre corto</th>
                    <th scope="col">Título</th>
                    <th scope="col">
                      <span className="sr">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((a) => (
                    <tr
                      key={a.id}
                      className={a.id === unica?.id ? "sel" : undefined}
                      aria-current={a.id === unica?.id ? "true" : undefined}
                    >
                      <td data-l="Aplicación">
                        <b>{a.nombre}</b>
                      </td>
                      <td data-l="Nombre corto">{a.nombreCorto}</td>
                      <td data-l="Título">{a.titulo ?? SIN_DATOS}</td>
                      <td className="r" data-l="Acciones">
                        <div className="acciones">
                          <button className="btn" type="button" onClick={() => setAbierta(a)}>
                            <Icon nombre="file" />
                            Ficha<span className="sr"> de {a.nombre}</span>
                          </button>
                          <button className="btn" type="button" onClick={() => setConsultada(a)}>
                            <Icon nombre="users" />
                            Quién la usa<span className="sr"> ({a.nombre})</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {abierta && (
        <DialogoAplicacion
          aplicacion={abierta}
          onCerrar={() => setAbierta(null)}
          onRenombrada={(nombre) => setAbierta({ ...abierta, nombre })}
        />
      )}
      {consultada && <DialogoUso aplicacion={consultada} onCerrar={() => setConsultada(null)} />}
    </>
  );
}

export function Aplicaciones({ me }: { me: Me }) {
  return me.esAdmin ? <ListaAplicaciones /> : <SinAcceso />;
}
