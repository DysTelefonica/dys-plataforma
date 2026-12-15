import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import type { Me } from "../shared/auth";
import { CLAVES_ENTIDAD, claveEntidadSchema, NOMBRE_ENTIDAD } from "../shared/entidades";
import { esTramitador } from "../shared/perfil";
import { fetchEntidad } from "./api";
import { Icon } from "./Icon";
import { SinAcceso } from "./SinAcceso";

const n = (x: number) => x.toLocaleString("es-ES");
const texto = (valor: string | null | undefined) =>
  valor ? <span title={valor}>{valor}</span> : <span className="nul">—</span>;

/**
 * Gestor de entidades (legacy `Form0BDGestorEntidades`): los catálogos a la izquierda y la lista
 * del elegido a la derecha, con el filtro del legacy (contiene, con Intro o «Buscar»). Solo lectura
 * y, como en el legacy (`EsAdministrador`), solo para quien tiene el permiso de tramitador.
 */
export function Entidades({ me }: { me: Me }) {
  const { clave: claveUrl } = useParams();
  const [params, setParams] = useSearchParams();
  const clave = claveEntidadSchema.safeParse(claveUrl);
  const q = params.get("q")?.trim() || undefined;
  const tramitador = esTramitador(me.perfil);

  const [busqueda, setBusqueda] = useState(q ?? "");
  useEffect(() => setBusqueda(q ?? ""), [q]);

  const lista = useQuery({
    queryKey: ["entidades", me.usuario.id, claveUrl, q],
    queryFn: () => fetchEntidad(clave.data ?? "comerciales", q),
    enabled: tramitador && clave.success,
    placeholderData: keepPreviousData,
  });

  if (!tramitador) return <SinAcceso titulo="Solo para personas tramitadoras" />;
  if (!claveUrl) return <Navigate to={`/entidades/${CLAVES_ENTIDAD[0]}`} replace />;

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    const valor = busqueda.trim();
    setParams(valor ? { q: valor } : {});
  };
  const limpiar = () => {
    setBusqueda("");
    setParams({});
  };

  const datos = lista.data?.clave === clave.data ? lista.data : undefined;
  const empresas = clave.data === "empresas";
  const racs = clave.data === "racs";

  return (
    <div className="bq">
      <nav className="card en-cat" aria-label="Catálogos">
        <p className="eyebrow">Entidades</p>
        <ul className="en-lista">
          {CLAVES_ENTIDAD.map((c) => (
            <li key={c}>
              <Link
                className="sl"
                to={`/entidades/${c}`}
                aria-current={c === clave.data ? "page" : undefined}
              >
                {NOMBRE_ENTIDAD[c]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="bq-res">
        {!clave.success ? (
          <p className="degbox" role="alert">
            <Icon nombre="alert" />
            <span>Ese catálogo no existe. Elija uno de la lista.</span>
          </p>
        ) : (
          <>
            <div className="ph">
              <div>
                <h1>{NOMBRE_ENTIDAD[clave.data]}</h1>
                <p className="ph-sub" aria-live="polite">
                  {datos
                    ? `${n(datos.filas.length)} ${datos.filas.length === 1 ? "registro" : "registros"} · Solo lectura`
                    : lista.isError
                      ? ""
                      : "Cargando…"}
                </p>
              </div>
            </div>
            <search className="card qs">
              <form className="qsf" onSubmit={buscar}>
                <div className="f">
                  <label className="qs-l" htmlFor="en-q">
                    {empresas ? "Buscar por nombre o CIF" : "Buscar por nombre"}
                  </label>
                  <Icon nombre="search" />
                  <input
                    className="qs-i"
                    id="en-q"
                    type="search"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    autoComplete="off"
                    maxLength={200}
                  />
                </div>
                <button className="btn pri qs-b" type="submit">
                  Buscar
                </button>
                <button className="btn qs-b" type="button" onClick={limpiar} disabled={!q}>
                  Limpiar
                </button>
              </form>
            </search>
            {lista.isError && (
              <p className="degbox" role="alert">
                <Icon nombre="alert" />
                <span>No se ha podido cargar el catálogo.</span>
              </p>
            )}
            {datos && (
              <div className="card tblw">
                <table className="tbl">
                  <caption className="sr">{NOMBRE_ENTIDAD[clave.data]}</caption>
                  <thead>
                    <tr>
                      {empresas && <th scope="col">CIF</th>}
                      <th scope="col">{empresas ? "Nombre" : NOMBRE_ENTIDAD[clave.data]}</th>
                      {racs && <th scope="col">Correo</th>}
                      <th scope="col">Descripción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.filas.map((f) => (
                      <tr key={f.id}>
                        {empresas && (
                          <td className="num" data-l="CIF">
                            {texto(f.cif)}
                          </td>
                        )}
                        <th scope="row">{texto(f.nombre)}</th>
                        {racs && <td data-l="Correo">{texto(f.correo)}</td>}
                        <td data-l="Descripción">{texto(f.descripcion)}</td>
                      </tr>
                    ))}
                    {datos.filas.length === 0 && (
                      <tr>
                        <td colSpan={2 + Number(empresas) + Number(racs)}>
                          {q ? `Ningún registro contiene «${q}».` : "El catálogo está vacío."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
