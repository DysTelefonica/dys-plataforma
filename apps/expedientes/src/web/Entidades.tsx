import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import type { Me } from "../shared/auth";
import {
  CLAVES_ENTIDAD,
  type ClaveEditable,
  type ClaveEscribible,
  claveEntidadSchema,
  esEditable,
  esEscribible,
  type FilaEntidad,
  NOMBRE_ENTIDAD,
} from "../shared/entidades";
import { esTramitador } from "../shared/perfil";
import {
  crearEmpresa,
  crearEntidad,
  editarEmpresa,
  editarEntidad,
  eliminarEntidad,
  fetchEntidad,
} from "./api";
import { ConfirmarBajaEntidad, FormularioEmpresa, FormularioEntidad } from "./EntidadesEdicion";
import { Icon } from "./Icon";
import { rolDe } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";
import { SinAcceso } from "./SinAcceso";

const n = (x: number) => x.toLocaleString("es-ES");
const texto = (valor: string | null | undefined) =>
  valor ? <span title={valor}>{valor}</span> : <span className="nul">—</span>;

/**
 * Gestor de entidades (legacy `Form0BDGestorEntidades`): los catálogos a la izquierda y la lista
 * del elegido a la derecha, con el filtro del legacy (contiene, con Intro o «Buscar»). Solo para quien
 * tiene el permiso de tramitador (`EsAdministrador`). Los catálogos editables (`esEscribible`: los nueve simples y
 * Empresas, cada uno con su formulario) permiten además alta, edición y baja, salvo en «Ver como», que es de solo lectura; el resto son de solo lectura.
 */
export function Entidades({ me }: { me: Me }) {
  const { clave: claveUrl } = useParams();
  const [params, setParams] = useSearchParams();
  const clave = claveEntidadSchema.safeParse(claveUrl);
  const q = params.get("q")?.trim() || undefined;
  const tramitador = esTramitador(me.perfil);
  const modo = me.suplantacion?.modo;
  const actuando = modo === "actuar";
  const cliente = useQueryClient();
  const [formulario, setFormulario] = useState<{ fila: FilaEntidad | null } | null>(null);
  const [quitando, setQuitando] = useState<FilaEntidad | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [busqueda, setBusqueda] = useState(q ?? "");
  useEffect(() => setBusqueda(q ?? ""), [q]);
  // Otro catálogo: lo abierto y el aviso del anterior no se arrastran.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo importa el cambio de catálogo
  useEffect(() => {
    setFormulario(null);
    setQuitando(null);
    setAviso(null);
  }, [claveUrl]);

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
  const escribible: ClaveEscribible | null =
    clave.success && esEscribible(clave.data) ? clave.data : null;
  const editable: ClaveEditable | null =
    clave.success && esEditable(clave.data) ? clave.data : null;
  const puedeEscribir = escribible !== null && modo !== "ver";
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
        <Pendientes etiqueta="Próximamente en Entidades" lugar="entidades" rol={rolDe(me)} />
      </nav>
      <div className="bq-res en-res">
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
                    ? `${n(datos.filas.length)} ${datos.filas.length === 1 ? "registro" : "registros"}${puedeEscribir ? "" : " · Solo lectura"}`
                    : lista.isError
                      ? ""
                      : "Cargando…"}
                </p>
              </div>
              {escribible && puedeEscribir && (
                <button
                  type="button"
                  className="btn pri"
                  onClick={() => {
                    setAviso(null);
                    setFormulario({ fila: null });
                  }}
                >
                  <Icon nombre="plus" tam="sm" /> Nuevo
                </button>
              )}
            </div>
            {aviso && (
              <p className="hint" role="status">
                {aviso}
              </p>
            )}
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
                      {puedeEscribir && (
                        <th scope="col">
                          <span className="sr">Acciones</span>
                        </th>
                      )}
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
                        {escribible && puedeEscribir && (
                          <td className="en-acc">
                            <button
                              type="button"
                              className="btn mini"
                              aria-label={`Editar ${f.nombre ?? ""}`}
                              onClick={() => {
                                setAviso(null);
                                setFormulario({ fila: f });
                              }}
                            >
                              <Icon nombre="edit" tam="sm" /> Editar
                            </button>
                            <button
                              type="button"
                              className="btn mini dng"
                              aria-label={`Eliminar ${f.nombre ?? ""}`}
                              onClick={() => {
                                setAviso(null);
                                setQuitando(f);
                              }}
                            >
                              <Icon nombre="trash" tam="sm" /> Eliminar
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                    {datos.filas.length === 0 && (
                      <tr>
                        <td colSpan={2 + Number(empresas) + Number(racs) + Number(puedeEscribir)}>
                          {q ? `Ningún registro contiene «${q}».` : "El catálogo está vacío."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            {editable && formulario && (
              <FormularioEntidad
                clave={editable}
                fila={formulario.fila}
                onCerrar={() => setFormulario(null)}
                onGuardar={async (cuerpo) => {
                  const { fila } = formulario;
                  const guardada = fila
                    ? await editarEntidad(editable, fila.id, cuerpo, actuando)
                    : await crearEntidad(editable, cuerpo, actuando);
                  await cliente.invalidateQueries({ queryKey: ["entidades"] });
                  setFormulario(null);
                  setAviso(`Registro «${guardada.nombre}» ${fila ? "guardado" : "dado de alta"}.`);
                  return guardada;
                }}
              />
            )}
            {empresas && puedeEscribir && formulario && (
              <FormularioEmpresa
                fila={formulario.fila}
                onCerrar={() => setFormulario(null)}
                onGuardar={async (cuerpo) => {
                  const { fila } = formulario;
                  const guardada = fila
                    ? await editarEmpresa(fila.id, cuerpo, actuando)
                    : await crearEmpresa(cuerpo, actuando);
                  await cliente.invalidateQueries({ queryKey: ["entidades"] });
                  setFormulario(null);
                  setAviso(`Registro «${guardada.nombre}» ${fila ? "guardado" : "dado de alta"}.`);
                  return guardada;
                }}
              />
            )}
            {escribible && quitando && (
              <ConfirmarBajaEntidad
                clave={escribible}
                fila={quitando}
                onCerrar={() => setQuitando(null)}
                onConfirmar={async () => {
                  await eliminarEntidad(escribible, quitando.id, actuando);
                  await cliente.invalidateQueries({ queryKey: ["entidades"] });
                  setAviso(`Registro «${quitando.nombre ?? ""}» eliminado.`);
                  setQuitando(null);
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
