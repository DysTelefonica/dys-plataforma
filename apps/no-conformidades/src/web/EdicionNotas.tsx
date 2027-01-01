import { useState } from "react";
import { borrarNota, grabarNota } from "./api-ficha";
import { Dialogo } from "./Dialogo";
import { impedimento } from "./edicion-ficha";
import { useFicha } from "./FichaEditable";
import { Grabar, NoGrabado, useEscritura, useFormulario } from "./Formulario";
import { Campo } from "./NuevaCampos";
import { useSinGrabar } from "./SinGrabar";

/** «Notas»: la nota de la no conformidad. */
export function EdicionNotas() {
  const { nc, me, viendo, avisar } = useFicha();
  const f = useFormulario({ nota: nc.notas });
  const grabacion = useEscritura((v: { base: string; nota: string }) => grabarNota(me, nc, v));
  const borrado = useEscritura((base: string) => borrarNota(me, nc, base));
  const [eliminando, setEliminando] = useState(false);
  useSinGrabar(f.sucio);
  const ocupado = grabacion.ocupado || borrado.ocupado;
  const motivo = impedimento(nc, me.rol, "notas");
  // Si deja de poder cambiarse mientras se escribe, lo escrito sigue a la vista.
  if (motivo && !f.sucio) {
    return (
      <>
        <p className="note">{motivo}</p>
        <p className="texto">{nc.notas || "No tiene notas."}</p>
      </>
    );
  }

  const enviar = () => {
    const { base, valores } = f;
    if (valores.nota.trim() === "") {
      const mensaje = base.nota ? "Para quitar la nota, use «Eliminar la nota»" : "Escriba la nota";
      f.rechazarCampos({ nota: mensaje });
      return;
    }
    grabacion.grabar(
      { base: base.nota, nota: valores.nota },
      () => {
        f.grabado(valores);
        avisar({ hecho: "Nota guardada." });
      },
      f.rechazar,
    );
  };
  const eliminar = () => {
    setEliminando(false);
    borrado.grabar(
      f.base.nota,
      () => {
        f.grabado({ nota: "" }, { nota: "" });
        avisar({ hecho: "Nota eliminada." });
      },
      f.rechazar,
    );
  };
  return (
    <form
      className="alta notas"
      noValidate
      ref={f.marco}
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
    >
      {nc.estado === "BORRADA" && (
        <p className="note">Está borrada. Al grabar se le pedirá que lo confirme.</p>
      )}
      <NoGrabado de={f} etiquetas={{ nota: "Nota" }} />
      <Campo {...f} campo="nota" etiqueta="Nota" tipo="lineas" />
      <div className="acciones final">
        {f.base.nota && (
          <button
            type="button"
            className="btn rojo"
            disabled={ocupado}
            onClick={() => setEliminando(true)}
          >
            Eliminar la nota
          </button>
        )}
        <Grabar ocupado={ocupado} />
      </div>
      {eliminando && (
        <Dialogo
          titulo="¿Eliminar la nota?"
          texto="El texto queda en el historial."
          si="Eliminar"
          no="Cancelar"
          peligro
          impedido={viendo}
          onSi={eliminar}
          onNo={() => setEliminando(false)}
        />
      )}
    </form>
  );
}
