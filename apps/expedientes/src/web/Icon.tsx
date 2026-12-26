import { TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";

/** Los comunes a todas las aplicaciones y los propios de esta. */
const TRAZOS = {
  ...TRAZOS_COMUNES,
  inbox: "M3 13l3-8h12l3 8v6H3z M3 13h5l1 3h6l1-3h5",
  flag: "M5 21V4 M5 4h12l-2 4 2 4H5",
  edit: "M4 20h4L19 9l-4-4L4 16z M14 6l4 4",
  truck:
    "M3 6h11v10H3z M14 10h4l3 3v3h-7 M7 19a1.5 1.5 0 1 0 0-3a1.5 1.5 0 1 0 0 3z M17 19a1.5 1.5 0 1 0 0-3a1.5 1.5 0 1 0 0 3z",
  org: "M3 21h18 M5 21V9l7-5 7 5v12 M9 21v-6h6v6",
  cal: "M5 5h14v15H5z M5 10h14 M9 3v4 M15 3v4",
  euro: "M17 6a7 7 0 1 0 0 12 M4 10h9 M4 14h9",
  download: "M12 4v11 M7 11l5 5 5-5 M5 20h14",
  print: "M7 9V4h10v5 M6 17H4v-7h16v7h-2 M7 14h10v6H7z",
  chev: "M9 6l6 6-6 6",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
  reset: "M4 12a8 8 0 1 0 3-6.2 M4 4v5h5",
  unlink:
    "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1 M4 4l16 16",
  send: "M4 12l16-8-6 16-3-7z",
  move: "M12 3v18 M3 12h18 M12 3l-3 3 M12 3l3 3 M12 21l-3-3 M12 21l3-3 M3 12l3-3 M3 12l3 3 M21 12l-3-3 M21 12l-3 3",
} as const;

export type NombreIcono = keyof typeof TRAZOS;

export function Icon({ nombre, tam }: { nombre: NombreIcono; tam?: "sm" | "lg" }) {
  return <Trazo d={TRAZOS[nombre]} tam={tam} />;
}
