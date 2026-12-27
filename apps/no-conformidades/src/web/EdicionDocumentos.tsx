import { useEffect, useRef, useState } from "react";
import type { FichaNc } from "../shared/ficha-proyecto";
import { borrarDocumento, cambiarTitulo, crearDocumento } from "./api-ficha";
import { CampoFichero } from "./CampoFichero";
import { Descargar } from "./Detalle";
import { Dialogo } from "./Dialogo";
import {
  comprobarDocumento,
  comprobarFichero,
  conflictoDe,
  deQuien,
  impedimento,
  tituloDe,
} from "./edicion-ficha";
import { useFicha } from "./FichaEditable";
import { Grabar, NoGrabado, useEscritura, useFormulario, Ventana } from "./Formulario";
import { Campo } from "./NuevaCampos";
import { Fallo } from "./NuevaMarco";

type Documento = FichaNc["documentos"][number];

function Anadir({ cerrar }: { cerrar: () => void }) {
  const { nc, me, avisar } = useFicha();
  const f = useFormulario({ titulo: "", tarea: "" });
  const [fichero, setFichero] = useState<File>();
  const { grabar, ocupado } = useEscritura((v: { titulo: string; tarea: string; fichero: File }) =>
    crearDocumento(me, nc.id, v),
  );
  const tareas = nc.acciones.flatMap((a) =>
    a.tareas.map((t) => ({ valor: t.id, texto: `Tarea ${a.numero}.${t.numero}. ${t.texto}` })),
  );
  return (
    <Ventana
      titulo="Añadir documento"
      subtitulo={nc.codigo}
      sucio={f.sucio || fichero !== undefined}
      ocupado={ocupado}
      marco={f.marco}
      onCerrar={cerrar}
      onGrabar={() => {
        const campos = comprobarDocumento(f.valores.titulo, fichero);
        if (!fichero || Object.keys(campos).length > 0) {
          f.rechazarCampos(campos);
          return;
        }
        grabar(
          { ...f.valores, fichero },
          () => {
            cerrar();
            avisar({ hecho: "Documento añadido." });
          },
          f.rechazar,
        );
      }}
      boton={<Grabar ocupado={ocupado} enCurso="Subiendo el fichero…" />}
    >
      <NoGrabado de={f} etiquetas={{ titulo: "Título" }} />
      <CampoFichero
        campo="fichero"
        etiqueta="Fichero"
        error={f.errores.fichero}
        elegir={(elegido) => {
          const propuesto = fichero ? tituloDe(fichero.name) : "";
          setFichero(elegido);
          if (elegido && f.valores.titulo === propuesto) {
            f.poner({ titulo: tituloDe(elegido.name) });
          }
          // Se dice al elegirlo, sin esperar a grabar.
          f.marcar("fichero", elegido && comprobarFichero(elegido));
        }}
      />
      <Campo {...f} campo="titulo" etiqueta="Título" obligatorio />
      {tareas.length > 0 && (
        <Campo
          {...f}
          campo="tarea"
          etiqueta="De"
          vacio="No conformidad"
          opciones={tareas}
          ayuda="Puede ser de la no conformidad o de una de sus tareas."
        />
      )}
    </Ventana>
  );
}

function CambiarTitulo({ documento, cerrar }: { documento: Documento; cerrar: () => void }) {
  const { nc, me, avisar } = useFicha();
  const [inicial] = useState({ titulo: documento.titulo });
  const f = useFormulario(inicial);
  const { grabar, ocupado } = useEscritura((v: { base: string; titulo: string }) =>
    cambiarTitulo(me, nc.id, documento.id, v),
  );
  return (
    <Ventana
      titulo="Cambiar el título"
      subtitulo={documento.archivo}
      sucio={f.sucio}
      ocupado={ocupado}
      marco={f.marco}
      onCerrar={cerrar}
      onGrabar={() =>
        grabar(
          { base: f.base.titulo, titulo: f.valores.titulo },
          () => {
            cerrar();
            avisar({ hecho: "Título cambiado." });
          },
          f.rechazar,
        )
      }
      boton={<Grabar ocupado={ocupado} />}
    >
      <NoGrabado de={f} etiquetas={{ titulo: "Título" }} />
      <Campo {...f} campo="titulo" etiqueta="Título" obligatorio />
    </Ventana>
  );
}

function Eliminar({ documento, cerrar }: { documento: Documento; cerrar: () => void }) {
  const { nc, me, viendo, avisar } = useFicha();
  const [titulo, setTitulo] = useState(documento.titulo);
  const [error, setError] = useState<unknown>();
  const { grabar, ocupado } = useEscritura((base: string) =>
    borrarDocumento(me, nc.id, documento.id, base),
  );
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) aviso.current?.focus();
  }, [error]);
  const conflicto = conflictoDe(error);
  return (
    <Dialogo
      titulo={`¿Eliminar «${titulo}»?`}
      texto="Se elimina también el fichero y no se puede recuperar."
      si={ocupado ? "Eliminando…" : "Eliminar"}
      no="Cancelar"
      peligro
      ocupado={ocupado}
      impedido={viendo}
      onNo={cerrar}
      onSi={() =>
        grabar(
          titulo,
          ({ aviso: atencion }) => {
            cerrar();
            avisar({ hecho: "Documento eliminado.", atencion });
          },
          (fallo) => {
            setError(fallo);
            // Lo que se pregunta pasa a ser lo que hay ahora.
            setTitulo(conflictoDe(fallo)?.ahora.titulo ?? titulo);
          },
        )
      }
    >
      {error !== undefined && (
        <div ref={aviso} tabIndex={-1}>
          {conflicto ? (
            <div className="note amb" role="alert">
              <b>{conflicto.frase}</b>
              <p>
                No se ha eliminado nada. Antes se titulaba «{documento.titulo}» y ahora, «
                {conflicto.ahora.titulo}».
              </p>
            </div>
          ) : (
            <Fallo error={error} comprobar="no se ha eliminado" />
          )}
        </div>
      )}
    </Dialogo>
  );
}

/** «Documentos»: los de la no conformidad y los de sus tareas. */
export function EdicionDocumentos() {
  const { nc, me } = useFicha();
  const [abierta, setAbierta] = useState<"nuevo" | { que: "titulo" | "borrar"; d: Documento }>();
  const cerrar = () => setAbierta(undefined);
  const motivo = impedimento(nc, me.rol, "documentos");
  const mandos = (d: Documento) => (
    <div className="acciones">
      <button
        type="button"
        className="btn mini"
        aria-label={`Cambiar el título de ${d.titulo}`}
        onClick={() => setAbierta({ que: "titulo", d })}
      >
        Cambiar título
      </button>
      <button
        type="button"
        className="btn mini rojo"
        aria-label={`Eliminar ${d.titulo}`}
        onClick={() => setAbierta({ que: "borrar", d })}
      >
        Eliminar
      </button>
    </div>
  );
  return (
    <>
      {motivo ? (
        <p className="note">{motivo}</p>
      ) : (
        <div className="ph">
          <h2>Documentos</h2>
          <button type="button" className="btn pri" onClick={() => setAbierta("nuevo")}>
            Añadir documento
          </button>
        </div>
      )}
      <p className="sub">Los de la no conformidad y los de sus tareas.</p>
      {nc.documentos.length === 0 ? (
        <p className="sub">No tiene documentos.</p>
      ) : (
        <div className="accion">
          <table className="tabla">
            <thead>
              <tr>
                {["Título", "De", "Fichero"].map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
                {!motivo && (
                  <th scope="col">
                    <span className="sr">Cambiar</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {nc.documentos.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Descargar base="nc-proyecto" documento={d} soloTitulo />
                  </td>
                  <td data-l="De">{deQuien(nc, d)}</td>
                  <td data-l="Fichero">{d.archivo}</td>
                  {!motivo && <td>{mandos(d)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {abierta === "nuevo" && <Anadir cerrar={cerrar} />}
      {typeof abierta === "object" &&
        (abierta.que === "titulo" ? (
          <CambiarTitulo documento={abierta.d} cerrar={cerrar} />
        ) : (
          <Eliminar documento={abierta.d} cerrar={cerrar} />
        ))}
    </>
  );
}
