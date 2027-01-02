import { type ReactNode, useState } from "react";
import type { Campo, Ficha, Pestana } from "../shared/ficha";
import { AltaRapida } from "./AltaRapida";
import { euros } from "./etiquetas";
import { Anexos } from "./FichaAnexos";
import { EdicionFechas, EdicionGeneral } from "./FichaEdicion";
import { FichaEntidades } from "./FichaEntidades";
import { Hitos } from "./FichaHitos";
import { Modificados } from "./FichaModificados";
import { BarraRegistrar, type Registrar, useRegistrar } from "./FichaRegistrar";
import { Suministradores } from "./FichaSuministradores";
import { fechaNumericaLarga } from "./fechas";
import { type ClaveAltaGeneral, camposGeneralVista } from "./ficha-edicion";
import type { Rol } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";

const Vacio = () => <span className="nul">—</span>;

function valorDe(campo: Campo): ReactNode {
  const { valor } = campo;
  if (valor === null || valor === "") return <Vacio />;
  if (campo.tipo === "euros") return euros(Number(valor));
  if (campo.tipo === "fecha") return fechaNumericaLarga(String(valor));
  if (campo.clave === "accesosharepoint" && /^https?:\/\//i.test(String(valor))) {
    return (
      <a className="code" href={String(valor)} target="_blank" rel="noopener noreferrer">
        {valor}
      </a>
    );
  }
  return valor;
}

/** Campos de solo lectura en rejilla densa: etiqueta pequeña sobre el valor. */
function Campos({ campos }: { campos: Campo[] }) {
  return (
    <dl className="fi-campos">
      {campos.map((c) => (
        <div key={c.clave} className={`fi-campo${c.tipo === "largo" ? " ancho" : ""}`}>
          <dt>{c.etiqueta}</dt>
          <dd className={c.tipo === "euros" ? "num" : undefined}>{valorDe(c)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** General y Fechas en edición: los controles del formulario; sin datos de edición aún, un aviso de carga. */
function Edicion({ reg, pestana }: { reg: Registrar; pestana: "general" | "fechas" }) {
  const { sesion, datos } = reg;
  const [alta, setAlta] = useState<ClaveAltaGeneral | null>(null);
  if (!sesion) return null;
  if (!datos.data) return datos.isError ? null : <p className="cargando">Cargando…</p>;
  const props = {
    form: sesion.form,
    inicial: sesion.inicial,
    finGuardado: sesion.finGuardado,
    datos: datos.data,
    cambiar: reg.cambiar,
    reemplazar: reg.reemplazar,
    ocupado: reg.ocupado,
  };
  if (pestana === "fechas") return <EdicionFechas {...props} />;
  return (
    <>
      <EdicionGeneral {...props} onAlta={reg.puedeEditar ? setAlta : undefined} />
      {alta && (
        <AltaRapida
          clave={alta}
          actuando={reg.actuando}
          onCerrar={() => setAlta(null)}
          onCreada={(fila) => reg.altaGeneral(alta, fila)}
        />
      )}
    </>
  );
}

type Props = { ficha: Ficha; pestana: Pestana; rol: Rol };

export function FichaPestana({ ficha, pestana, rol }: Props) {
  const reg = useRegistrar(ficha);
  const cabecera = pestana === "general" || pestana === "fechas";
  return (
    <>
      <BarraRegistrar reg={reg} cabecera={cabecera} />
      {reg.sesion && cabecera ? (
        <Edicion reg={reg} pestana={pestana} />
      ) : (
        <Contenido ficha={ficha} pestana={pestana} rol={rol} />
      )}
    </>
  );
}

function Contenido({ ficha, pestana, rol }: Props) {
  switch (pestana) {
    case "general":
      return (
        <>
          <Campos campos={camposGeneralVista(ficha.general)} />
          <Pendientes etiqueta="Próximamente en General" lugar="ficha-general" rol={rol} />
        </>
      );
    case "fechas":
      return <Campos campos={ficha.fechas} />;
    case "entidades":
      return <FichaEntidades ficha={ficha} />;
    case "suministradores":
      return <Suministradores ficha={ficha} rol={rol} />;
    case "anexos":
      return <Anexos ficha={ficha} />;
    case "hitos":
      return <Hitos ficha={ficha} />;
    case "modificados":
      return <Modificados ficha={ficha} />;
  }
}
