import { useEffect, useRef, useState } from "react";
import type { FichaNc } from "../shared/ficha-proyecto";
import { borrarDocumento, cambiarTitulo, crearDocumento } from "./api-ficha";
import { CampoFichero } from "./CampoFichero";
import { type Base, Descargar } from "./Detalle";
import { Dialogo } from "./Dialogo";
import {
  comprobarDocumento,
  comprobarFichero,
  conflictoDe,
  deQuien,
  impedimento,
  preguntaDocumento,
  tituloDe,
} from "./edicion-ficha";
import { useFicha, usePantalla } from "./FichaEditable";
import { Grabar, NoGrabado, useEscritura, useFormulario, Ventana } from "./Formulario";
import { Campo } from "./NuevaCampos";
import { Fallo } from "./NuevaMarco";

type Documento = FichaNc["documentos"][number];

/** De quién son: una no conformidad, con sus tareas, o una auditoría, que no las tiene. */
type Dueno = {
  base: Base | "auditorias";
  id: number;
  codigo: string;
  tareas: { valor: number; texto: string }[];
};
type Props = { dueno: Dueno; cerrar: () => void };

/** Con `tarea`, solo a esa, que es de la original de la que se está viendo. */
export function AnadirDocumento({
  dueno,
  tarea,
  cerrar,
}: Props & { tarea?: { id: number; nombre: string } }) {
  const { me, avisar } = usePantalla();
  const f = useFormulario({ titulo: "", tarea: tarea ? String(tarea.id) : "" });
  const [fichero, setFichero] = useState<File>();
  const { grabar, ocupado } = useEscritura((v: { titulo: string; tarea: string; fichero: File }) =>
    crearDocumento(me, dueno, v),
  );
  return (
    <Ventana
      titulo="Añadir documento"
      subtitulo={dueno.codigo}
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
            avisar({ hecho: `Documento añadido${tarea ? ` a ${tarea.nombre}` : ""}.` });
          },
          f.rechazar,
        );
      }}
      boton={<Grabar ocupado={ocupado} enCurso="Subiendo el fichero…" />}
    >
      <NoGrabado de={f} etiquetas={{ titulo: "Título" }} />
      {tarea && (
        <p className="note">
          Se guarda en {tarea.nombre}, que es la original. Para cambiarlo o eliminarlo, hay que ir
          allí.
        </p>
      )}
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
      {dueno.tareas.length > 0 && (
        <Campo
          {...f}
          campo="tarea"
          etiqueta="De"
          vacio="No conformidad"
          opciones={dueno.tareas}
          ayuda="Puede ser de la no conformidad o de una de sus tareas."
        />
      )}
    </Ventana>
  );
}

function CambiarTitulo({ dueno, documento, cerrar }: Props & { documento: Documento }) {
  const { me, avisar } = usePantalla();
  const [inicial] = useState({ titulo: documento.titulo });
  const f = useFormulario(inicial);
  const { grabar, ocupado } = useEscritura((v: { base: string; titulo: string }) =>
    cambiarTitulo(me, dueno, documento.id, v),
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

function Eliminar({ dueno, documento, cerrar }: Props & { documento: Documento }) {
  const { me, viendo, avisar } = usePantalla();
  const [titulo, setTitulo] = useState(documento.titulo);
  const [error, setError] = useState<unknown>();
  const { grabar, ocupado } = useEscritura((base: string) =>
    borrarDocumento(me, dueno, documento.id, base),
  );
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) aviso.current?.focus();
  }, [error]);
  const conflicto = conflictoDe(error);
  return (
    <Dialogo
      titulo={`¿Eliminar «${titulo}»?`}
      texto={preguntaDocumento(dueno.base)}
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

/** Los documentos de alguien, con lo necesario para cambiarlos. */
export function Documentos({
  dueno,
  documentos,
  titulo,
  ayuda,
  vacio,
  motivo,
  de,
  fijo = () => false,
}: {
  dueno: Dueno;
  documentos: Documento[];
  titulo: string;
  ayuda: string;
  /** Lo que se dice si no tiene ninguno. */
  vacio: string;
  /** Por qué no se pueden cambiar. */
  motivo?: string | undefined;
  /** De quién es cada uno, si no son todos del mismo. */
  de?: (documento: Documento) => string;
  /** Los que no se cambian ni se eliminan. */
  fijo?: (documento: Documento) => boolean;
}) {
  const [abierta, setAbierta] = useState<"nuevo" | { que: "titulo" | "borrar"; d: Documento }>();
  const cerrar = () => setAbierta(undefined);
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
          <h2>{titulo}</h2>
          <button type="button" className="btn pri" onClick={() => setAbierta("nuevo")}>
            Añadir documento
          </button>
        </div>
      )}
      <p className="sub">{ayuda}</p>
      {documentos.length === 0 ? (
        <p className="sub">{vacio}</p>
      ) : (
        <div className="accion">
          <table className="tabla">
            <thead>
              <tr>
                {["Título", ...(de ? ["De"] : []), "Fichero"].map((c) => (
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
              {documentos.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Descargar
                      base={dueno.base === "auditorias" ? "nc-auditoria" : dueno.base}
                      documento={d}
                      soloTitulo
                    />
                  </td>
                  {de && <td data-l="De">{de(d)}</td>}
                  <td data-l="Fichero">{d.archivo}</td>
                  {!motivo && <td>{!fijo(d) && mandos(d)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {abierta === "nuevo" && <AnadirDocumento dueno={dueno} cerrar={cerrar} />}
      {typeof abierta === "object" &&
        (abierta.que === "titulo" ? (
          <CambiarTitulo dueno={dueno} documento={abierta.d} cerrar={cerrar} />
        ) : (
          <Eliminar dueno={dueno} documento={abierta.d} cerrar={cerrar} />
        ))}
    </>
  );
}

/** «Documentos»: los de la no conformidad y los de sus tareas. */
export function EdicionDocumentos() {
  const { nc, me } = useFicha();
  const borrada = nc.base === "nc-auditoria" && nc.estado === "BORRADA";
  /** Las tareas que se pueden cambiar. */
  const suyas = nc.sinAccion ? [] : nc.acciones;
  const deTareas = suyas.flatMap((a) => a.tareas.flatMap((t) => t.documentos.map((d) => d.id)));
  const tareas = suyas.flatMap((a) =>
    a.tareas.map((t) => ({ valor: t.id, texto: `Tarea ${a.numero}.${t.numero}. ${t.texto}` })),
  );
  return (
    <Documentos
      dueno={{ base: nc.base, id: nc.id, codigo: nc.codigo, tareas }}
      documentos={nc.documentos}
      titulo="Documentos"
      ayuda={`Los de la no conformidad y los de sus tareas.${nc.base === "nc-auditoria" ? " Los de la auditoría están en «Auditorías»." : ""}${borrada ? ` Está borrada: puede añadir documentos${nc.sinAccion ? "" : " y cambiar los de sus tareas"}, confirmándolo.` : ""}`}
      vacio="No tiene documentos."
      motivo={impedimento(nc, me.rol, "documentos")}
      de={(d) => deQuien(nc, d)}
      fijo={(d) => borrada && !deTareas.includes(d.id)}
    />
  );
}
