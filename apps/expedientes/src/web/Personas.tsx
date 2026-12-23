import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { Me } from "../shared/auth";
import { MINUTOS_PERMITIDOS, type Persona } from "../shared/suplantacion";
import { ApiError, fetchPersonas, iniciarSuplantacion } from "./api";
import { Dialogo } from "./Dialogo";
import { FormularioMotivo } from "./FormularioMotivo";
import { Icon } from "./Icon";
import { SinAcceso } from "./SinAcceso";

const SUGERENCIAS = [
  "Incidencia: no ve un expediente de su responsable",
  "Comprobar permisos tras un cambio de perfil",
];

const iniciales = (nombre: string) =>
  nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

const primerNombre = (nombre: string) => nombre.split(" ")[0] ?? nombre;

function DialogoVerComo({ persona, onCerrar }: { persona: Persona; onCerrar: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [minutos, setMinutos] = useState<(typeof MINUTOS_PERMITIDOS)[number]>(30);
  const nombre = primerNombre(persona.nombre);
  const iniciar = useMutation({
    mutationFn: (motivo: string) => iniciarSuplantacion({ sujetoId: persona.id, motivo, minutos }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      onCerrar();
      navigate("/");
    },
  });

  return (
    <Dialogo
      icono="eye"
      titulo={`Ver como ${persona.nombre}`}
      descripcion="Verás Expedientes exactamente como la ve esa persona, para reproducir lo que te cuenta."
      onCerrar={onCerrar}
    >
      <FormularioMotivo
        ayuda="Se guarda en el registro y lo ven los demás administradores."
        sugerencias={SUGERENCIAS}
        etiquetaEnviar={
          <>
            <Icon nombre="eye" tam="sm" />
            Empezar a ver como {nombre}
          </>
        }
        enviando={iniciar.isPending}
        error={
          iniciar.isError
            ? iniciar.error instanceof ApiError
              ? iniciar.error.message
              : "No se ha podido empezar la sesión. Inténtalo de nuevo."
            : undefined
        }
        onEnviar={(motivo) => iniciar.mutate(motivo)}
        onCancelar={onCerrar}
      >
        <fieldset className="dur">
          <legend>Duración máxima</legend>
          <div className="seg dur">
            {MINUTOS_PERMITIDOS.map((m) => (
              <label key={m}>
                <input
                  type="radio"
                  name="duracion"
                  value={m}
                  checked={minutos === m}
                  onChange={() => setMinutos(m)}
                />
                {m} min
              </label>
            ))}
          </div>
          <p className="hint">La sesión termina sola al agotarse el tiempo. Puedes salir antes.</p>
        </fieldset>
        <div className="note" style={{ marginTop: 14 }}>
          <Icon nombre="lock" />
          <div>
            <b>Solo lectura · quedará registrado con tu usuario</b>
            <br />
            No podrás modificar nada ni aprobar solicitudes. Un aviso fijo te recordará en todo
            momento que estás en esta vista.
          </div>
        </div>
      </FormularioMotivo>
    </Dialogo>
  );
}

// En producción «Ver como» se inicia solo desde la Lanzadera; esta página existe mientras no esté integrada.
function ListaPersonas() {
  const personas = useQuery({ queryKey: ["personas"], queryFn: fetchPersonas });
  const [elegida, setElegida] = useState<Persona | null>(null);

  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Administración · Personas</p>
          <h1>Personas</h1>
          <p>
            Empieza una sesión de «Ver como» para ver Expedientes exactamente como lo ve otra
            persona. Queda registrada con tu usuario.
          </p>
        </div>
      </div>
      {personas.isError && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>No se ha podido cargar la lista de personas.</span>
        </p>
      )}
      {personas.data && (
        <section className="card panel" aria-label="Personas">
          <div className="tblw">
            <table className="tbl">
              <caption className="sr">Personas con acceso a Expedientes</caption>
              <thead>
                <tr>
                  <th scope="col">Persona</th>
                  <th scope="col">Cargo</th>
                  <th scope="col">Perfil</th>
                  <th scope="col">Rol</th>
                  <th scope="col">
                    <span className="sr">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {personas.data.map((p) => (
                  <tr key={p.id}>
                    <td data-l="Persona">
                      <div className="nm2">
                        <span className={p.esAdmin ? "pav adm" : "pav"} aria-hidden="true">
                          {iniciales(p.nombre)}
                        </span>
                        <span>
                          <b>{p.nombre}</b>
                          <small>{p.email}</small>
                        </span>
                      </div>
                    </td>
                    <td data-l="Cargo">{p.cargo}</td>
                    <td data-l="Perfil">{p.perfil}</td>
                    <td data-l="Rol">
                      {p.esAdmin ? (
                        <span className="badge b-vio">Administrador</span>
                      ) : (
                        <span className="badge b-gry">Persona usuaria</span>
                      )}
                    </td>
                    <td className="r" data-l="Acciones">
                      {p.esAdmin ? (
                        <div className="vwrap">
                          <button
                            className="btn ver"
                            type="button"
                            aria-disabled="true"
                            aria-describedby={`no-${p.id}`}
                          >
                            <Icon nombre="lock" />
                            Ver como {primerNombre(p.nombre)}
                          </button>
                          <p className="nobar" id={`no-${p.id}`}>
                            <Icon nombre="info" tam="sm" />
                            <span>
                              No disponible: las personas administradoras no se pueden suplantar.
                            </span>
                          </p>
                        </div>
                      ) : (
                        <div className="vwrap">
                          <button className="btn ver" type="button" onClick={() => setElegida(p)}>
                            <Icon nombre="eye" />
                            Ver como {primerNombre(p.nombre)}
                          </button>
                          <p className="hint">Solo lectura · quedará registrado con tu usuario</p>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {elegida && <DialogoVerComo persona={elegida} onCerrar={() => setElegida(null)} />}
    </>
  );
}

export function Personas({ me }: { me: Me }) {
  return me.esAdmin ? <ListaPersonas /> : <SinAcceso />;
}
