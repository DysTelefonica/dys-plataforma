import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { fetchVinculadas, habilitar, marcarBorrada } from "./api-ficha";
import { Dialogo } from "./Dialogo";
import { avisoVinculadas } from "./edicion-ficha";
import { useFicha } from "./FichaEditable";
import { Grabar, NoGrabado, Preparando, useEscritura, useFormulario, Ventana } from "./Formulario";
import { Campo } from "./NuevaCampos";
import { Fallo } from "./NuevaMarco";

const SIN_MOTIVO = { motivo: "" };

function Borrar({ cerrar }: { cerrar: () => void }) {
  const { nc, me, avisar } = useFicha();
  const f = useFormulario(SIN_MOTIVO);
  const { grabar, ocupado } = useEscritura((motivo: string) => marcarBorrada(me, nc, motivo));
  // Solo las hay en proyecto.
  const conVinculadas = nc.base === "nc-proyecto";
  const { data, error, refetch } = useQuery({
    queryKey: ["edicion", "vinculadas", nc.base, nc.id],
    queryFn: ({ signal }) => fetchVinculadas(nc.id, signal),
    enabled: conVinculadas,
    gcTime: 0,
    staleTime: 0,
  });
  // Sin saber cuáles tiene vinculadas, la pregunta estaría incompleta.
  const lista = !conVinculadas || data !== undefined;
  const vinculadas = data && avisoVinculadas(data.items.map((v) => v.codigo));
  return (
    <Ventana
      titulo={`¿Marcar ${nc.codigo} como borrada?`}
      subtitulo="No se pierde nada: se puede habilitar otra vez. Mientras tanto no se puede cambiar."
      sucio={f.sucio}
      ocupado={ocupado}
      marco={f.marco}
      onCerrar={cerrar}
      onGrabar={() =>
        lista &&
        grabar(
          f.valores.motivo,
          () => {
            cerrar();
            avisar({ hecho: "Marcada como borrada." });
          },
          f.rechazar,
        )
      }
      boton={lista && <Grabar texto="Marcar como borrada" ocupado={ocupado} peligro />}
    >
      <NoGrabado de={f} etiquetas={{ motivo: "Motivo" }} />
      {!lista && <Preparando error={error} reintentar={() => void refetch()} />}
      {vinculadas && (
        <p className="note amb" role="status">
          {vinculadas}
        </p>
      )}
      <Campo {...f} campo="motivo" etiqueta="Motivo" tipo="lineas" obligatorio />
    </Ventana>
  );
}

function Habilitar({ cerrar }: { cerrar: () => void }) {
  const { nc, me, viendo, avisar } = useFicha();
  const { grabar, ocupado } = useEscritura(() => habilitar(me, nc));
  const [error, setError] = useState<unknown>();
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) aviso.current?.focus();
  }, [error]);
  return (
    <Dialogo
      titulo={`¿Habilitar ${nc.codigo}?`}
      texto="Vuelve a su estado y se puede cambiar. El motivo del borrado queda solo en el historial."
      si={ocupado ? "Habilitando…" : "Habilitar"}
      no="Cancelar"
      ocupado={ocupado}
      impedido={viendo}
      onNo={cerrar}
      onSi={() =>
        grabar(
          undefined,
          () => {
            cerrar();
            avisar({ hecho: "Habilitada." });
          },
          setError,
        )
      }
    >
      {error !== undefined && (
        <div ref={aviso} tabIndex={-1}>
          <Fallo error={error} comprobar="el cambio no se ha guardado" />
        </div>
      )}
    </Dialogo>
  );
}

/** En la cabecera de la ficha: marcarla como borrada o, si ya lo está, habilitarla. */
export function BorrarNc() {
  const { nc, me } = useFicha();
  const [abierta, setAbierta] = useState<"borrar" | "habilitar">();
  if (me.rol === "tecnico") return null;
  const cerrar = () => setAbierta(undefined);
  return (
    <>
      {nc.estado === "BORRADA" ? (
        <button type="button" className="btn" onClick={() => setAbierta("habilitar")}>
          Habilitar
        </button>
      ) : (
        <button type="button" className="btn rojo" onClick={() => setAbierta("borrar")}>
          Borrar
        </button>
      )}
      {abierta === "borrar" && <Borrar cerrar={cerrar} />}
      {abierta === "habilitar" && <Habilitar cerrar={cerrar} />}
    </>
  );
}
