import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { type Location, useNavigate } from "react-router";
import type { CuerpoEscrituraRegistro } from "../../shared/escritura";
import type { FichaRegistro } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { crearRegistro } from "../api";
import { Icon } from "../Icon";
import { FormularioRegistro } from "./FormularioRegistro";

type Props = {
  abierto: boolean;
  modo: "crear" | "copiar";
  idTipoInicial?: number;
  fichaInicial?: FichaRegistro;
  me: Me;
  onCerrar: () => void;
};

/** Modal dialog for creating a new record or copying an existing record verbatim. */
export function ModalRegistro({ abierto, modo, idTipoInicial, fichaInicial, me, onCerrar }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  /** Closes, asking first if there is something to lose. */
  const salirRef = useRef<() => void>(null);

  const mutacion = useMutation({
    mutationFn: ({
      idTipo,
      cuerpo,
      confirmarActuar,
    }: {
      idTipo: number;
      cuerpo: CuerpoEscrituraRegistro;
      confirmarActuar: boolean;
      destino?: Location | undefined;
    }) => crearRegistro(idTipo, cuerpo, confirmarActuar),
    onSuccess: async (creada, { destino }) => {
      await queryClient.invalidateQueries({ queryKey: ["registros"] });
      // Read again the next time they are needed.
      await queryClient.invalidateQueries({ queryKey: ["tipos-opciones"], refetchType: "none" });
      // The form goes before the page changes: while it is there, it holds the navigation.
      flushSync(onCerrar);
      if (destino) return navigate(destino, { state: destino.state });
      navigate(`/registros/${creada.idTipo}/${creada.id}`, {
        state: {
          aviso:
            modo === "copiar"
              ? "Registro copiado correctamente."
              : "Registro creado correctamente.",
        },
      });
    },
  });

  const { reset } = mutacion;

  useEffect(() => {
    if (!abierto) {
      reset();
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
  }, [abierto, reset]);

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
            <p className="intro">{subtitulo}</p>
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
