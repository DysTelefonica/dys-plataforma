import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { TIPOS_AUDITORIA } from "../shared/auditorias";
import type { ValoresAuditoria } from "../shared/edicion-auditoria";
import { ErrorApi } from "./api";
import { borrarAuditoria, crearAuditoria, editarAuditoria } from "./api-auditorias";
import { Dialogo } from "./Dialogo";
import { fecha, iguales } from "./definir-busqueda";
import { conflictoDe } from "./edicion-ficha";
import { usePantalla } from "./FichaEditable";
import {
  CambiadoAlEliminar,
  Grabar,
  NoGrabado,
  useEscritura,
  useFormulario,
  Ventana,
} from "./Formulario";
import type { LoHecho } from "./Hecho";
import { Campo } from "./NuevaCampos";
import { Fallo } from "./NuevaMarco";
import { Pendientes } from "./pendientes/Pendientes";
import {
  type Auditoria,
  avisoDocumentos,
  comprobarAuditoria,
  loHecho,
  NUEVA_AUDITORIA,
  preguntaAuditoria,
  valoresAuditoria,
} from "./reglas-auditorias";

/* Las ventanas de la lista de auditorías: crear, cambiar y eliminar una. */

const ETIQUETAS: Record<keyof ValoresAuditoria, string> = {
  tipo: "Tipo",
  fechaInicio: "Fecha de inicio",
  fechaFin: "Fecha final",
};
const leer = (campo: string, valor: string) => (campo.startsWith("fecha") ? fecha(valor) : valor);

type Props = { cerrar: () => void; alTerminar: (hecho: LoHecho) => void };

/** Sin `auditoria`, es nueva. */
export function EditarAuditoria({
  auditoria,
  cerrar,
  alTerminar,
}: Props & { auditoria?: Auditoria | undefined }) {
  const { me } = usePantalla();
  const f = useFormulario(auditoria ? valoresAuditoria(auditoria) : NUEVA_AUDITORIA);
  const { grabar, ocupado } = useEscritura(
    (v: { base: ValoresAuditoria; valores: ValoresAuditoria }) =>
      auditoria ? editarAuditoria(me, auditoria.id, v) : crearAuditoria(me, v.valores),
  );
  const conDocumentos = avisoDocumentos(auditoria);
  const tipos: string[] = [...TIPOS_AUDITORIA];
  if (f.base.tipo && !tipos.includes(f.base.tipo)) tipos.unshift(f.base.tipo);
  return (
    <Ventana
      titulo={auditoria ? `Editar ${auditoria.nombre}` : "Nueva auditoría"}
      subtitulo={
        auditoria
          ? undefined
          : "Los tres datos son obligatorios. Después se añaden sus documentos y sus no conformidades."
      }
      sucio={f.sucio}
      ocupado={ocupado}
      marco={f.marco}
      onCerrar={cerrar}
      onGrabar={() => {
        const campos = comprobarAuditoria(f.valores);
        if (Object.keys(campos).length > 0) {
          f.rechazarCampos(campos);
          return;
        }
        grabar(
          { base: f.base, valores: f.valores },
          ({ nombre }) => {
            cerrar();
            alTerminar(loHecho(nombre, auditoria?.nombre));
          },
          f.rechazar,
        );
      }}
      boton={<Grabar ocupado={ocupado} />}
    >
      <NoGrabado de={f} etiquetas={ETIQUETAS} mostrar={leer} />
      {conDocumentos && f.fallo === undefined && <p className="note blu">{conDocumentos}</p>}
      <Campo
        {...f}
        campo="tipo"
        etiqueta={ETIQUETAS.tipo}
        opciones={iguales(tipos)}
        ayuda="Con el tipo y el año de inicio se forma su nombre, como «2026_Interna»."
        fijo={conDocumentos !== undefined}
        obligatorio
      />
      <div className="fechas">
        {(["fechaInicio", "fechaFin"] as const).map((c) => (
          <Campo {...f} key={c} campo={c} etiqueta={ETIQUETAS[c]} tipo="date" obligatorio />
        ))}
      </div>
      {!auditoria && <Pendientes etiqueta="Documentos de la auditoría" lugar="nueva-auditoria" />}
    </Ventana>
  );
}

/** Los que dice el servidor que tiene ahora, si la ha rechazado porque ha cambiado. */
function documentosAhora(error: unknown): number[] | undefined {
  const cuerpo = error instanceof ErrorApi ? error.cuerpo : undefined;
  return z.object({ documentos: z.array(z.number()) }).safeParse(cuerpo).data?.documentos;
}

export function EliminarAuditoria({
  auditoria: a,
  cerrar,
  alTerminar,
}: Props & { auditoria: Auditoria }) {
  const { me, viendo } = usePantalla();
  const cliente = useQueryClient();
  /** Lo que se está viendo, que es lo que se va. */
  const [visto, setVisto] = useState(() => ({
    base: valoresAuditoria(a),
    documentos: a.documentos.map((d) => d.id),
  }));
  const [rechazo, setRechazo] = useState<{ error: unknown; antes: typeof visto }>();
  const { grabar, ocupado } = useEscritura((v: typeof visto) => borrarAuditoria(me, a.id, v));
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rechazo) aviso.current?.focus();
  }, [rechazo]);
  if (a.noConformidades > 0) {
    return (
      <Dialogo
        titulo={`No se puede eliminar ${a.nombre}`}
        texto="Tiene al menos una no conformidad asociada. También cuentan las que están borradas."
        no="Entendido"
        onNo={cerrar}
      />
    );
  }
  const conflicto = conflictoDe(rechazo?.error);
  return (
    <Dialogo
      titulo={`¿Eliminar la auditoría ${a.nombre}?`}
      texto={preguntaAuditoria(visto.documentos.length)}
      si={ocupado ? "Eliminando…" : "Eliminar"}
      no="Cancelar"
      peligro
      ocupado={ocupado}
      impedido={viendo}
      onNo={cerrar}
      onSi={() =>
        grabar(
          visto,
          ({ aviso: atencion }) => {
            cerrar();
            alTerminar({ hecho: `Auditoría ${a.nombre} eliminada.`, atencion });
          },
          (error) => {
            setRechazo({ error, antes: visto });
            // Lo que se pregunta pasa a ser lo que hay ahora, y la lista de detrás también.
            setVisto({
              base: { ...visto.base, ...conflictoDe(error)?.ahora },
              documentos: documentosAhora(error) ?? visto.documentos,
            });
            void cliente.invalidateQueries({ queryKey: ["auditorias"] });
          },
        )
      }
    >
      {rechazo && (
        <div ref={aviso} tabIndex={-1}>
          {conflicto ? (
            <CambiadoAlEliminar
              conflicto={conflicto}
              antes={rechazo.antes.base}
              etiquetas={ETIQUETAS}
              mostrar={leer}
              ademas={
                visto.documentos.some((d) => !rechazo.antes.documentos.includes(d))
                  ? `Le han añadido documentos: ahora tiene ${visto.documentos.length}.`
                  : undefined
              }
            />
          ) : (
            <Fallo error={rechazo.error} comprobar="no se ha eliminado" />
          )}
        </div>
      )}
    </Dialogo>
  );
}
