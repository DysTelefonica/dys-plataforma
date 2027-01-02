import { type KeyboardEvent, useId, useState } from "react";
import type { DatosSolicitud, Pestana } from "../../shared/datos-solicitud";
import { Pendientes } from "../pendientes/Pendientes";
import { Campos } from "./campos";
import { camposCdca } from "./camposCdca";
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

/** `frmDatosPC`, `frmDatosPCSUB`, `frmDatosCDCA` and `frmDatosCDCASUB` at 26be0a2, read only. */
export function Datos({ datos }: { datos: DatosSolicitud }) {
  const [activa, setActiva] = useState(datos.pestanaInicial);
  const id = useId();
  const campos =
    datos.tipo === "PC" || datos.tipo === "PC_SUB" ? camposPc(datos) : camposCdca(datos);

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
      <Pendientes
        etiqueta="Acciones de este bloque"
        lugar="bloque"
        tipo={datos.tipo}
        pestana={activa}
      />
      <Pendientes etiqueta="Avance guiado" lugar="datos" tipo={datos.tipo} />
    </div>
  );
}
