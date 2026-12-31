import type { ConsultaRegistros, Juridicas, TipoCatalogo } from "../../shared/buscador";
import type { RelacionFicha } from "../../shared/ficha";

export const JURIDICAS = [
  { clave: "tde", etiqueta: "TdE", descripcion: "Telefónica de España" },
  { clave: "tme", etiqueta: "TME", descripcion: "Telefónica Móviles España" },
  { clave: "tsol", etiqueta: "TSOL", descripcion: "Telefónica Soluciones" },
  { clave: "tis", etiqueta: "TIS", descripcion: "Telefónica Ingeniería de Seguridad" },
] as const;

export type ClaveJuridica = (typeof JURIDICAS)[number]["clave"];

/** Formats a YYYY-MM-DD date string to DD/MM/YYYY for Spanish UI display. */
export function formatearFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function etiquetasJuridicas(j: Juridicas): string[] {
  const activas: string[] = [];
  if (j.tde) activas.push("TdE");
  if (j.tme) activas.push("TME");
  if (j.tsol) activas.push("TSOL");
  if (j.tis) activas.push("TIS");
  return activas;
}

/** Tells which of the two related records is the origin, as seen from the record that lists the relation. */
export function textoOrigen(
  rel: Pick<RelacionFicha, "direccion" | "tipoAlias" | "idRegistro">,
): string {
  return rel.direccion === "origen"
    ? "Vinculado desde este registro, que es el origen"
    : `Vinculado hacia este registro. El origen es ${rel.tipoAlias} #${rel.idRegistro}`;
}

export type ChipFiltro = {
  id: string;
  etiqueta: string;
  valor: string;
  alQuitar: () => void;
};

/** Builds removable summary chips for every currently applied filter. */
export function construirChipsFiltros(
  filtros: Partial<ConsultaRegistros>,
  tipoActual: TipoCatalogo | undefined,
  actualizar: (cambios: Partial<ConsultaRegistros>) => void,
): ChipFiltro[] {
  const chips: ChipFiltro[] = [];

  if (filtros.tipo !== undefined) {
    chips.push({
      id: "tipo",
      etiqueta: "Tipo",
      valor: tipoActual ? `${tipoActual.id} · ${tipoActual.alias}` : `#${filtros.tipo}`,
      alQuitar: () => actualizar({ tipo: undefined, campos: {}, pagina: 1 }),
    });
  }
  if (filtros.q) {
    chips.push({
      id: "q",
      etiqueta: "Texto",
      valor: filtros.q,
      alQuitar: () => actualizar({ q: undefined, pagina: 1 }),
    });
  }
  if (filtros.asunto) {
    chips.push({
      id: "asunto",
      etiqueta: "Asunto",
      valor: filtros.asunto,
      alQuitar: () => actualizar({ asunto: undefined, pagina: 1 }),
    });
  }
  if (filtros.notas) {
    chips.push({
      id: "notas",
      etiqueta: "Notas",
      valor: filtros.notas,
      alQuitar: () => actualizar({ notas: undefined, pagina: 1 }),
    });
  }
  if (filtros.desde) {
    chips.push({
      id: "desde",
      etiqueta: "Desde",
      valor: formatearFecha(filtros.desde),
      alQuitar: () => actualizar({ desde: undefined, pagina: 1 }),
    });
  }
  if (filtros.hasta) {
    chips.push({
      id: "hasta",
      etiqueta: "Hasta",
      valor: formatearFecha(filtros.hasta),
      alQuitar: () => actualizar({ hasta: undefined, pagina: 1 }),
    });
  }
  for (const j of JURIDICAS) {
    if (filtros[j.clave]) {
      chips.push({
        id: j.clave,
        etiqueta: "Jurídica",
        valor: j.etiqueta,
        alQuitar: () => actualizar({ [j.clave]: false, pagina: 1 }),
      });
    }
  }

  if (filtros.campos) {
    for (const [clave, valor] of Object.entries(filtros.campos)) {
      const esDesde = clave.endsWith("__desde");
      const esHasta = clave.endsWith("__hasta");
      const columna = esDesde || esHasta ? clave.slice(0, -7) : clave;
      const def = tipoActual?.campos.find((c) => c.columna === columna);
      const base = def?.etiqueta ?? columna;
      const etiqueta = esDesde ? `${base} (desde)` : esHasta ? `${base} (hasta)` : base;
      const valorMostrado = def?.tipo === "fecha" ? formatearFecha(valor) : valor;

      chips.push({
        id: `campo:${clave}`,
        etiqueta,
        valor: valorMostrado,
        alQuitar: () => {
          const siguientes = { ...filtros.campos };
          delete siguientes[clave];
          actualizar({ campos: siguientes, pagina: 1 });
        },
      });
    }
  }

  return chips;
}
