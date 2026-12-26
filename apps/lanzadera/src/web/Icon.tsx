import { TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";

/** Los comunes a todas las aplicaciones y los propios de esta. */
const TRAZOS = {
  ...TRAZOS_COMUNES,
  condor: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 12l6-5 M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z",
  hps: "M4 5h16v6H4z M4 13h16v6H4z M8 8h.01 M8 16h.01",
  clip: "M9 4h6v3H9z M7 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-1 M9 12h6 M9 16h4",
  risk: "M12 3l10 18H2z M12 10v5 M12 18h.01",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 21V5 M9 8h6",
  grid: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z",
  refresh: "M20 11a8 8 0 0 0-14-4L4 9 M4 4v5h5 M4 13a8 8 0 0 0 14 4l2-2 M20 20v-5h-5",
  flag: "M5 21V4 M5 4h11l-2 4 2 4H5",
  users:
    "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M17 4.5a3.5 3.5 0 0 1 0 6.5 M21.5 20a6.5 6.5 0 0 0-4-6",
} as const;

export type NombreIcono = keyof typeof TRAZOS;

/** Icono de cada aplicación por su clave; las desconocidas usan la rejilla genérica. */
export function iconoDe(clave: string): NombreIcono {
  const porClave: Record<string, NombreIcono> = {
    expedientes: "file",
    hps: "hps",
    nc: "nc",
    "solicitudes-hps": "clip",
    condor: "condor",
    contratos: "clip",
    "agedys-eco": "layers",
    "agedys-tec": "layers",
    registros: "book",
    riesgos: "risk",
    seguridad: "shield",
    brass: "layers",
  };
  return porClave[clave] ?? "grid";
}

export function Icon({ nombre, tam }: { nombre: NombreIcono; tam?: "sm" | "lg" }) {
  return <Trazo d={TRAZOS[nombre]} tam={tam} />;
}
