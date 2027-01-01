import { useState } from "react";
import { conservarPrevision, SIN_RESULTADO, type ValoresControl } from "../shared/control-eficacia";
import type { FichaNc } from "../shared/ficha-proyecto";
import { grabarControl } from "./api-ficha";
import { Dialogo } from "./Dialogo";
import { fecha } from "./definir-busqueda";
import {
  conResultado,
  fraseEstado,
  impedimento,
  recienNoConforme,
  valoresControl,
} from "./edicion-ficha";
import { useFicha } from "./FichaEditable";
import { Eficacia } from "./FichaPartes";
import { Grabar, NoGrabado, useEscritura, useFormulario } from "./Formulario";
import { Campo, Resumen, SiNo } from "./NuevaCampos";
import { SinGrabar, useSinGrabar } from "./SinGrabar";

const ETIQUETAS: Record<keyof ValoresControl, string> = {
  fechaPrevista: "Fecha prevista",
  control: "En qué consiste",
  fecha: "Fecha del control",
  conforme: "¿Conforme?",
  resultado: "Resultado",
};
const CAMPOS = Object.keys(ETIQUETAS);

/** «Control de eficacia»: su previsión y su resultado. */
export function EdicionEficacia({ eficacia }: { eficacia: NonNullable<FichaNc["eficacia"]> }) {
  const { nc, me, viendo, avisar, planificar } = useFicha();
  const f = useFormulario(valoresControl(eficacia));
  const { grabar, ocupado } = useEscritura((v: { base: ValoresControl; valores: ValoresControl }) =>
    grabarControl(me, nc, v),
  );
  const [pregunta, setPregunta] = useState<"quitar" | "noConforme" | "cancelar">();
  useSinGrabar(f.sucio);
  const motivo = impedimento(nc, me.rol, "eficacia");
  // Si deja de poder cambiarse mientras se escribe, lo escrito sigue a la vista.
  if (motivo && !f.sucio) {
    return (
      <>
        <p className="note">{motivo}</p>
        <Eficacia eficacia={eficacia} />
      </>
    );
  }

  const enviar = () => {
    const { base, valores } = f;
    const vaciada = conservarPrevision(base, valores) !== valores;
    if (vaciada && conResultado(base)) {
      setPregunta("quitar");
      return;
    }
    grabar(
      { base, valores },
      (guardada) => {
        f.grabado(valores);
        avisar({ hecho: "Control de eficacia grabado.", ademas: fraseEstado(guardada, nc.base) });
        if (recienNoConforme(base, valores)) setPregunta("noConforme");
      },
      (error) => {
        // No hay nada que grabar: vuelve la que se conserva.
        if (vaciada) f.descartar();
        f.rechazar(error);
      },
    );
  };
  const quitar = () => {
    const { base, valores } = f;
    const sinResultado = { ...base, ...SIN_RESULTADO };
    setPregunta(undefined);
    grabar(
      { base, valores: sinResultado },
      (guardada) => {
        // Lo que se haya escrito en la previsión sigue ahí, sin grabar; si se ha vaciado, vuelve la que se conserva.
        f.grabado(sinResultado, { ...conservarPrevision(base, valores), ...SIN_RESULTADO });
        avisar({ hecho: "Resultado quitado.", ademas: fraseEstado(guardada, nc.base) });
      },
      f.rechazar,
    );
  };

  return (
    <form
      className="alta"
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
      <NoGrabado
        de={f}
        etiquetas={ETIQUETAS}
        mostrar={(campo, valor) => (campo.startsWith("fecha") ? fecha(valor) : valor)}
      />
      {Object.values(f.errores).some(Boolean) && (
        <div ref={f.aviso} tabIndex={-1}>
          <Resumen valores={f.valores} errores={f.errores} de={CAMPOS} />
        </div>
      )}
      <section className="bloque" aria-labelledby="control-prevision">
        <h2 id="control-prevision">Previsión</h2>
        {(f.base.fechaPrevista || f.base.control) && (
          <p className="sub">
            Si vacía los dos datos y graba, la previsión se conserva y solo se quita el resultado.
          </p>
        )}
        <div className="columnas">
          <Campo {...f} campo="fechaPrevista" etiqueta={ETIQUETAS.fechaPrevista} tipo="date" />
          <Campo {...f} campo="control" etiqueta={ETIQUETAS.control} tipo="lineas" />
        </div>
      </section>
      <section className="bloque" aria-labelledby="control-resultado">
        <div className="ph">
          <h2 id="control-resultado">Resultado</h2>
          {conResultado(f.base) && (
            <button
              type="button"
              className="btn mini rojo"
              disabled={ocupado}
              onClick={() => setPregunta("quitar")}
            >
              Quitar el resultado
            </button>
          )}
        </div>
        <p className="sub">
          Se rellena al hacer el control. Si pone un dato, hacen falta los tres.
        </p>
        <div className="columnas">
          <Campo {...f} campo="fecha" etiqueta={ETIQUETAS.fecha} tipo="date" />
          <SiNo
            {...f}
            campo="conforme"
            pregunta={ETIQUETAS.conforme}
            elegir={(conforme) => f.poner({ conforme })}
          />
        </div>
        <Campo {...f} campo="resultado" etiqueta={ETIQUETAS.resultado} tipo="lineas" />
      </section>
      <div className="card barra">
        <p className="sub">Con un control conforme, la no conformidad queda cerrada.</p>
        <button
          type="button"
          className="btn"
          disabled={ocupado}
          onClick={() => f.sucio && setPregunta("cancelar")}
        >
          Cancelar
        </button>
        <Grabar ocupado={ocupado} />
      </div>
      {pregunta === "cancelar" && (
        <SinGrabar
          onSi={() => {
            f.descartar();
            setPregunta(undefined);
          }}
          onNo={() => setPregunta(undefined)}
        />
      )}
      {pregunta === "quitar" && (
        <Dialogo
          titulo="¿Quitar el resultado?"
          texto="Se borran la fecha, el resultado y si fue conforme. La previsión se conserva."
          si="Quitar el resultado"
          no="Cancelar"
          peligro
          impedido={viendo}
          onSi={quitar}
          onNo={() => setPregunta(undefined)}
        />
      )}
      {pregunta === "noConforme" && (
        <Dialogo
          titulo="No ha sido conforme"
          texto="Al indicar que no es conforme se han de planificar nuevas acciones. ¿Desea planificar una nueva acción?"
          si="Planificar una acción"
          no="Ahora no"
          onSi={planificar}
          onNo={() => setPregunta(undefined)}
        />
      )}
    </form>
  );
}
