import { type KeyboardEvent, useId, useState } from "react";
import type { DatosSolicitud, Pestana } from "../../shared/datos-solicitud";
import { Campos } from "./campos";
import { camposPc } from "./camposPc";
import { o } from "./formato";

/** Captions of the tabs, the same in the four forms (`frmDatosPC.form.txt:678` at 26be0a2). */
const PESTANAS: [clave: Pestana, nombre: string][] = [
  ["general", "General"],
  ["detalle", "Detalle y descripción"],
  ["motivos", "Motivos"],
  ["aprobacion", "Aprobación del suministrador"],
  ["rac", "RAC"],
  ["autoridad", "Autoridad competente"],
];

/** Where each key goes from a tab, as in the tabs of a desktop application. */
const DESTINOS: Record<string, (i: number) => number> = {
  ArrowRight: (i) => (i + 1) % PESTANAS.length,
  ArrowLeft: (i) => (i + PESTANAS.length - 1) % PESTANAS.length,
  Home: () => 0,
  End: () => PESTANAS.length - 1,
};

/** `frmDatosPC` and `frmDatosPCSUB` at 26be0a2, read only. Those of CD_CA and CD_CA_SUB are still missing. */
export function Datos({ datos }: { datos: DatosSolicitud }) {
  const [activa, setActiva] = useState(datos.pestanaInicial);
  const id = useId();

  if (datos.tipo !== "PC" && datos.tipo !== "PC_SUB") {
    return (
      <p className="sub">
        Los datos específicos de este tipo de solicitud todavía no están disponibles en esta
        aplicación.
      </p>
    );
  }
  const campos = camposPc(datos);

  const alPulsar = (e: KeyboardEvent, i: number) => {
    const destino = PESTANAS[DESTINOS[e.key]?.(i) ?? -1];
    if (!destino) return;
    e.preventDefault();
    setActiva(destino[0]);
    document.getElementById(`${id}-${destino[0]}`)?.focus();
  };

  return (
    <div className="sol-especificos">
      {datos.rechazoCalidad !== null && (
        <p className="note red sol-texto">
          <b>Rechazado por Calidad:</b> {o(datos.rechazoCalidad)}
        </p>
      )}
      {!datos.guardados && (
        <p className="note amb">
          <b>Todavía no hay datos guardados.</b> Los valores de «General» son una propuesta que
          calcula la aplicación. Las demás pestañas están vacías.
        </p>
      )}
      <div className="sol-pestanas" role="tablist" aria-label="Datos específicos">
        {PESTANAS.map(([clave, nombre], i) => (
          <button
            key={clave}
            type="button"
            role="tab"
            id={`${id}-${clave}`}
            aria-selected={clave === activa}
            aria-controls={clave === activa ? `${id}-panel` : undefined}
            tabIndex={clave === activa ? 0 : -1}
            onClick={() => setActiva(clave)}
            onKeyDown={(e) => alPulsar(e, i)}
          >
            {nombre}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${activa}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: nothing inside takes the focus.
        tabIndex={0}
      >
        <Campos campos={campos[activa]} />
      </div>
    </div>
  );
}
