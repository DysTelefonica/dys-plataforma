import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { PropuestaCorreo } from "../shared/correos";
import { enviarCorreo, fetchPropuesta } from "./api-correos";
import { useFicha } from "./FichaEditable";
import { Grabar, NoGrabado, Preparando, useEscritura, useFormulario, Ventana } from "./Formulario";
import { Campo } from "./NuevaCampos";

const ETIQUETAS = { para: "Para", copia: "Con copia", asunto: "Asunto" };
const SEPARADAS = "Si son varias direcciones, sepárelas con punto y coma.";

function Escribir({
  propuesta: { aviso, ...propuesta },
  cerrar,
}: {
  propuesta: PropuestaCorreo;
  cerrar: () => void;
}) {
  const { nc, me, avisar } = useFicha();
  const f = useFormulario(propuesta);
  /** El mismo al repetirlo, si no llega la respuesta: así no se envía dos veces. */
  const [intento] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const { grabar, ocupado } = useEscritura((v: typeof propuesta) =>
    enviarCorreo(me, nc, { ...v, intento }),
  );
  return (
    <Ventana
      titulo="Enviar por correo"
      subtitulo={nc.codigo}
      sucio={f.sucio}
      ocupado={ocupado}
      marco={f.marco}
      onCerrar={cerrar}
      onGrabar={() =>
        grabar(
          f.valores,
          () => {
            cerrar();
            // El del Access (Form_FormCorreo.cls:93).
            avisar({ hecho: "Correo ordenado para su envío." });
          },
          f.rechazar,
        )
      }
      boton={<Grabar texto="Enviar correo" ocupado={ocupado} enCurso="Enviando…" />}
    >
      <NoGrabado de={f} etiquetas={ETIQUETAS} />
      {aviso && (
        <p className="note red">
          <b>{aviso}</b>
        </p>
      )}
      <Campo {...f} campo="para" etiqueta={ETIQUETAS.para} ayuda={SEPARADAS} />
      <Campo {...f} campo="copia" etiqueta={ETIQUETAS.copia} />
      <Campo {...f} campo="asunto" etiqueta={ETIQUETAS.asunto} obligatorio />
      <p className="sub">
        El mensaje lleva los datos de la no conformidad, sus acciones y sus tareas.
      </p>
    </Ventana>
  );
}

function Abrir({ cerrar }: { cerrar: () => void }) {
  const { nc } = useFicha();
  const { data, error, refetch } = useQuery({
    queryKey: ["edicion", "correo", nc.base, nc.id],
    queryFn: ({ signal }) => fetchPropuesta(nc, signal),
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return data ? (
    <Escribir propuesta={data} cerrar={cerrar} />
  ) : (
    <Ventana titulo="Enviar por correo" subtitulo={nc.codigo} onCerrar={cerrar}>
      <Preparando error={error} reintentar={() => void refetch()} />
    </Ventana>
  );
}

/** El botón «Enviar por correo» de una ficha, con su ventana. */
export function EnviarCorreo() {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <button type="button" className="btn" onClick={() => setAbierta(true)}>
        Enviar por correo
      </button>
      {abierta && <Abrir cerrar={() => setAbierta(false)} />}
    </>
  );
}
