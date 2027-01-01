import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Location, useNavigate } from "react-router";
import type { CuerpoEscrituraRegistro } from "../../shared/escritura";
import type { AdjuntoFicha, FichaRegistro } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { crearRegistro } from "../api";
import { Icon } from "../Icon";
import { useAdjuntosElegidos } from "./AdjuntosElegidos";
import { FormularioRegistro } from "./FormularioRegistro";

type Props = {
  abierto: boolean;
  modo: "crear" | "copiar";
  idTipoInicial?: number;
  fichaInicial?: FichaRegistro;
  me: Me;
  onCerrar: () => void;
};

const SIN_ADJUNTOS: readonly AdjuntoFicha[] = [];

/** Modal dialog for creating a new record or copying an existing record verbatim. */
export function ModalRegistro({ abierto, modo, idTipoInicial, fichaInicial, me, onCerrar }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  /** Closes, asking first if there is something to lose. */
  const salirRef = useRef<() => void>(null);

  const adjuntos = useAdjuntosElegidos(SIN_ADJUNTOS);
  const { vaciar } = adjuntos;
  /** The record already created, while its files are uploaded. */
  const [idCreado, setIdCreado] = useState<number | null>(null);

  const mutacion = useMutation({
    mutationFn: async ({
      idTipo,
      cuerpo,
      confirmarActuar,
    }: {
      idTipo: number;
      cuerpo: CuerpoEscrituraRegistro;
      confirmarActuar: boolean;
      destino?: Location | undefined;
    }) => {
      const creada = await crearRegistro(idTipo, cuerpo, confirmarActuar);
      // From here on nothing fails: the record is already there, and trying again would create another one.
      if (adjuntos.pendientes.length > 0) setIdCreado(creada.id);
      // The page that says which files are missing, loaded while there is connection.
      await import("../PaginaFicha").catch(() => undefined);
      const resultado = await adjuntos.subir(creada.idTipo, creada.id, confirmarActuar);
      return { creada, ...resultado };
    },
    onSuccess: async ({ creada, subidos, fallidos }, { destino }) => {
      await queryClient.invalidateQueries({ queryKey: ["registros"] });
      // Read again the next time they are needed.
      await queryClient.invalidateQueries({ queryKey: ["tipos-opciones"], refetchType: "none" });
      // The form goes before the page changes: while it is there, it holds the navigation.
      flushSync(onCerrar);
      if (destino && fallidos.length === 0) return navigate(destino, { state: destino.state });
      let aviso =
        modo === "copiar" ? "Registro copiado correctamente." : "Registro creado correctamente.";
      if (subidos === 1) aviso += " Se ha adjuntado 1 documento.";
      else if (subidos > 1) aviso += ` Se han adjuntado ${subidos} documentos.`;
      navigate(`/registros/${creada.idTipo}/${creada.id}`, { state: { aviso, fallidos } });
    },
  });

  const { reset } = mutacion;

  useEffect(() => {
    if (!abierto) {
      reset();
      vaciar();
      setIdCreado(null);
      return;
    }
    const alTecla = (evento: KeyboardEvent) => {
      if (evento.defaultPrevented) return;
      if (evento.key !== "Escape") return;
      // Otherwise the same key press would also close the question it opens.
      evento.preventDefault();
      salirRef.current?.();
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [abierto, reset, vaciar]);

  if (!abierto) return null;

  const titulo =
    modo === "copiar" && fichaInicial
      ? `Copiar registro #${fichaInicial.id}`
      : "Nuevo registro de Seguridad";
  const subtitulo =
    modo === "copiar"
      ? "Revise o ajuste los datos antes de guardar la copia como un registro nuevo."
      : "Seleccione el tipo de registro y complete los campos obligatorios.";

  return (
    <div
      className="modal-fondo"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-modal-registro"
      onClick={(e) => {
        if (e.target === e.currentTarget) salirRef.current?.();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          salirRef.current?.();
        }
      }}
    >
      <div className="modal-caja modal-registro">
        <div className="modal-cabecera">
          <div>
            <h2 id="titulo-modal-registro">{titulo}</h2>
            <p className="intro" role="status">
              {idCreado === null
                ? subtitulo
                : `El registro #${idCreado} ya está creado. Se están subiendo sus documentos adjuntos: espere a que termine.`}
            </p>
          </div>
          <button
            type="button"
            className="btn-icono"
            onClick={() => salirRef.current?.()}
            disabled={mutacion.isPending}
            aria-label="Cerrar formulario de registro"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>

        <div className="modal-cuerpo">
          <FormularioRegistro
            modo={modo}
            idTipoInicial={idTipoInicial}
            fichaInicial={fichaInicial}
            me={me}
            adjuntos={adjuntos}
            guardando={mutacion.isPending}
            errorServidor={mutacion.error}
            onGuardar={(idTipo, cuerpo, confirmarActuar, destino) =>
              mutacion.mutate({ idTipo, cuerpo, confirmarActuar, destino })
            }
            onCancelar={onCerrar}
            salirRef={salirRef}
            variante="modal"
          />
        </div>
      </div>
    </div>
  );
}
