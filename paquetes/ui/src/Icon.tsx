/** Los dibujos que usa más de una aplicación. Cada una los junta con los suyos en su `Icon.tsx`. */
export const TRAZOS_COMUNES = {
  alert: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v6 M12 16h.01",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  batch: "M4 6h16 M4 12h16 M4 18h10 M18 16l2 2 3-4",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 21h4",
  book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 21V5 M9 8h6",
  bulb: "M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
  catalog: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M16.5 13v7 M13 16.5h7",
  check: "M5 12l5 5 9-10",
  clip: "M9 4h6v3H9z M7 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-1 M9 12h6 M9 16h4",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2",
  condor: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 12l6-5 M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z",
  down: "M6 9l6 6 6-6",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M9 13h6 M9 17h6",
  grid: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z",
  help: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7 M12 17h.01",
  home: "M3 11l9-8 9 8 M5 10v10h14V10 M10 20v-6h4v6",
  hps: "M4 5h16v6H4z M4 13h16v6H4z M8 8h.01 M8 16h.01",
  info: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 11v6 M12 7.5h.01",
  layers: "M12 3l9 5-9 5-9-5z M3 13l9 5 9-5",
  lock: "M5 11h14v10H5z M8 11V8a4 4 0 0 1 8 0v3 M12 15v2",
  logout: "M10 4H5v16h5 M16 8l4 4-4 4 M20 12H9",
  nc: "M8 3h8l5 5v8l-5 5H8l-5-5V8z M9 9l6 6 M15 9l-6 6",
  plus: "M12 5v14 M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z M20 20l-4-4",
  risk: "M12 3l10 18H2z M12 10v5 M12 18h.01",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4",
  x: "M6 6l12 12 M18 6L6 18",
} as const;

/** Un icono de línea. Es decorativo: el nombre lo pone el texto de al lado. */
export function Trazo({ d, tam }: { d: string; tam?: "sm" | "lg" }) {
  return (
    <svg
      className={tam ? `ic ${tam}` : "ic"}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
}

/** Icono de cada aplicación por su clave; las desconocidas usan la rejilla genérica. */
export function iconoDe(clave: string): keyof typeof TRAZOS_COMUNES {
  const porClave: Record<string, keyof typeof TRAZOS_COMUNES> = {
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
