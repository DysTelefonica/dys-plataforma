import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Me } from "../shared/me";
import type { TipoNc } from "../shared/tipos-proyecto";
import { ErrorApi } from "./api";
import { cambiarTipo, crearTipo, eliminarTipo, fetchTipos } from "./api-tipos";
import { Carga } from "./Carga";
import { Dialogo } from "./Dialogo";
import { conflictoDe } from "./edicion-ficha";
import { PantallaEditable, usePantalla } from "./FichaEditable";
import { Grabar, useEscritura, useFormulario, Ventana } from "./Formulario";
import { Hecho, type LoHecho } from "./Hecho";
import { Campo } from "./NuevaCampos";
import { Fallo } from "./NuevaMarco";
import {
  efectoDelCambio,
  enCuantas,
  leerNombre,
  llamado,
  noEliminado,
  yaNoEsta,
} from "./reglas-tipos";

type DeVentana = {
  me: Me;
  cerrar: () => void;
  avisar: (aviso: LoHecho) => void;
  /** Se haya grabado o no, lo que hay en la lista puede ser otro. */
  alResponder: () => void;
};

/** Añadir un tipo o, con `tipo`, cambiarle el nombre. */
export function NombreTipo({
  me,
  tipo,
  cerrar,
  avisar,
  alResponder,
}: DeVentana & { tipo?: TipoNc | undefined }) {
  const f = useFormulario({ nombre: tipo?.nombre ?? "" });
  /** El que se sabe que tiene: si otra persona lo ha cambiado, el suyo. */
  const [base, setBase] = useState(tipo?.nombre ?? "");
  const { grabar, ocupado } = useEscritura((nombre: string) =>
    tipo ? cambiarTipo(me, tipo.id, { base, nombre }) : crearTipo(me, nombre),
  );
  const efecto = tipo && efectoDelCambio(tipo.usos);
  const enviar = () => {
    const { nombre, error } = leerNombre(f.valores.nombre, tipo && base);
    if (error !== undefined) {
      f.rechazarCampos({ nombre: error });
      return;
    }
    grabar(
      nombre,
      (grabado) => {
        alResponder();
        cerrar();
        avisar({ hecho: `${tipo ? "Nombre cambiado" : "Tipo añadido"}: «${grabado.nombre}».` });
      },
      (fallo) => {
        alResponder();
        if (tipo && fallo instanceof ErrorApi && fallo.estado === 404) {
          cerrar();
          avisar(yaNoEsta(nombre));
          return;
        }
        setBase(conflictoDe(fallo)?.ahora.nombre ?? base);
        f.rechazar(fallo);
      },
    );
  };
  return (
    <Ventana
      titulo={tipo ? `Cambiar el nombre de «${llamado(base)}»` : "Añadir tipo"}
      sucio={f.sucio}
      ocupado={ocupado}
      marco={f.marco}
      onCerrar={cerrar}
      onGrabar={enviar}
      boton={<Grabar ocupado={ocupado} />}
    >
      {f.conflicto && (
        <div ref={f.aviso} tabIndex={-1} role="alert" className="note amb">
          <b>{f.conflicto.frase}</b>
          <p>
            Ahora se llama «{base}». Lo que ha escrito sigue aquí: si vuelve a grabar, quedará el
            nombre que ha puesto usted.
          </p>
        </div>
      )}
      {f.fallo !== undefined && (
        <div ref={f.aviso} tabIndex={-1}>
          <Fallo error={f.fallo} sinRespuesta="Vuelva a intentarlo." />
        </div>
      )}
      <Campo {...f} campo="nombre" etiqueta="Nombre" obligatorio />
      {efecto && <p className="sub">{efecto}</p>}
    </Ventana>
  );
}

export function EliminarTipo({
  me,
  tipo,
  cerrar,
  avisar,
  alResponder,
}: DeVentana & { tipo: TipoNc }) {
  const { viendo } = usePantalla();
  const { grabar, ocupado } = useEscritura(() => eliminarTipo(me, tipo));
  if (tipo.usos > 0) {
    return (
      <Dialogo
        titulo={`No se puede eliminar «${llamado(tipo.nombre)}»`}
        texto={`${tipo.usos === 1 ? "Lo usa" : "Lo usan"} ${enCuantas(tipo.usos)}, contando también las borradas.`}
        no="Cerrar"
        onNo={cerrar}
      />
    );
  }
  const terminar = (aviso: LoHecho) => {
    alResponder();
    cerrar();
    avisar(aviso);
  };
  return (
    <Dialogo
      titulo={`¿Eliminar «${llamado(tipo.nombre)}»?`}
      texto="No lo usa ninguna no conformidad. Dejará de salir al elegir la tipología. No se puede deshacer."
      si={ocupado ? "Eliminando…" : "Eliminar"}
      no="Cancelar"
      peligro
      ocupado={ocupado}
      impedido={viendo}
      onNo={cerrar}
      onSi={() =>
        grabar(
          undefined,
          () => terminar({ hecho: `Tipo eliminado: «${llamado(tipo.nombre)}».` }),
          (fallo) => terminar(noEliminado(fallo)),
        )
      }
    />
  );
}

/** «Tipos»: los de las no conformidades de proyecto. */
export function Tipos({ me, caducada }: { me: Me; caducada: boolean }) {
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: ["tipos"],
    queryFn: ({ signal }) => fetchTipos(signal),
  });
  const [abierta, setAbierta] = useState<{ que: "nombre" | "eliminar"; tipo?: TipoNc }>();
  const [aviso, setAviso] = useState<LoHecho & { vez: number }>();
  const { vez, ...hecho } = aviso ?? { vez: 0, hecho: "" };
  const tipos = consulta.data;
  const deVentana: DeVentana = {
    me,
    cerrar: () => setAbierta(undefined),
    avisar: (nuevo) => setAviso((antes) => ({ ...nuevo, vez: (antes?.vez ?? 0) + 1 })),
    alResponder: () => {
      for (const clave of ["tipos", "opciones-alta"]) {
        void cliente.invalidateQueries({ queryKey: [clave] });
      }
    },
  };
  return (
    <PantallaEditable me={me}>
      <div className="alta">
        <div className="ph">
          <div>
            <h1>Tipos de no conformidad</h1>
            <p className="sub">
              Son los que se eligen en «Tipología» en las no conformidades de proyecto.
            </p>
          </div>
          {tipos && (
            <button type="button" className="btn pri" onClick={() => setAbierta({ que: "nombre" })}>
              Añadir tipo
            </button>
          )}
        </div>
        {aviso && <Hecho key={vez} {...hecho} />}
        <Carga consulta={consulta} caducada={caducada} fallo="No se han podido cargar los tipos." />
        {tipos && (
          <section className="card panel" aria-labelledby="cuantos-tipos">
            <h2 id="cuantos-tipos">
              {tipos.length === 0
                ? "Todavía no hay ningún tipo"
                : `${tipos.length} ${tipos.length === 1 ? "tipo" : "tipos"}`}
            </h2>
            <p className="sub">
              {tipos.length === 0
                ? "Añada el primero para poder elegirlo en las no conformidades."
                : "En cuántas no conformidades se usa cada uno, contando también las borradas. Uno que se usa no se puede eliminar."}
            </p>
            {tipos.length > 0 && (
              <div className="accion">
                <table className="tabla tipos">
                  <thead>
                    <tr>
                      <th scope="col">Tipo</th>
                      <th scope="col">Se usa en</th>
                      <th scope="col">
                        <span className="sr">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {tipos.map((tipo) => (
                      <tr key={tipo.id}>
                        <td>
                          <b>{llamado(tipo.nombre)}</b>
                        </td>
                        <td data-l="Se usa en">{enCuantas(tipo.usos)}</td>
                        <td>
                          <div className="acciones">
                            <button
                              type="button"
                              className="btn mini"
                              aria-label={`Cambiar nombre de ${llamado(tipo.nombre)}`}
                              onClick={() => setAbierta({ que: "nombre", tipo })}
                            >
                              Cambiar nombre
                            </button>
                            <button
                              type="button"
                              className="btn mini rojo"
                              aria-label={`Eliminar ${llamado(tipo.nombre)}`}
                              onClick={() => setAbierta({ que: "eliminar", tipo })}
                            >
                              Eliminar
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
      </div>
      {abierta?.que === "nombre" && <NombreTipo {...deVentana} tipo={abierta.tipo} />}
      {abierta?.que === "eliminar" && abierta.tipo && (
        <EliminarTipo {...deVentana} tipo={abierta.tipo} />
      )}
    </PantallaEditable>
  );
}
