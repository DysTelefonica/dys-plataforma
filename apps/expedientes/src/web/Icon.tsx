const TRAZOS = {
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M9 13h6 M9 17h6",
  alert: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v6 M12 16h.01",
  bulb: "M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 21h4",
  check: "M5 12l5 5 9-10",
  lock: "M5 11h14v10H5z M8 11V8a4 4 0 0 1 8 0v3 M12 15v2",
  logout: "M10 4H5v16h5 M16 8l4 4-4 4 M20 12H9",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z",
  x: "M6 6l12 12 M18 6L6 18",
  info: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 11v6 M12 7.5h.01",
  home: "M3 11l9-8 9 8 M5 10v10h14V10 M10 20v-6h4v6",
  inbox: "M3 13l3-8h12l3 8v6H3z M3 13h5l1 3h6l1-3h5",
  flag: "M5 21V4 M5 4h12l-2 4 2 4H5",
  edit: "M4 20h4L19 9l-4-4L4 16z M14 6l4 4",
  truck:
    "M3 6h11v10H3z M14 10h4l3 3v3h-7 M7 19a1.5 1.5 0 1 0 0-3a1.5 1.5 0 1 0 0 3z M17 19a1.5 1.5 0 1 0 0-3a1.5 1.5 0 1 0 0 3z",
  org: "M3 21h18 M5 21V9l7-5 7 5v12 M9 21v-6h6v6",
  cal: "M5 5h14v15H5z M5 10h14 M9 3v4 M15 3v4",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4",
  search: "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z M20 20l-4-4",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2",
  help: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7 M12 17h.01",
  euro: "M17 6a7 7 0 1 0 0 12 M4 10h9 M4 14h9",
  download: "M12 4v11 M7 11l5 5 5-5 M5 20h14",
  print: "M7 9V4h10v5 M6 17H4v-7h16v7h-2 M7 14h10v6H7z",
  batch: "M4 6h16 M4 12h16 M4 18h10 M18 16l2 2 3-4",
  chev: "M9 6l6 6-6 6",
  plus: "M12 5v14 M5 12h14",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
  reset: "M4 12a8 8 0 1 0 3-6.2 M4 4v5h5",
  unlink:
    "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1 M4 4l16 16",
  send: "M4 12l16-8-6 16-3-7z",
  move: "M12 3v18 M3 12h18 M12 3l-3 3 M12 3l3 3 M12 21l-3-3 M12 21l3-3 M3 12l3-3 M3 12l3 3 M21 12l-3-3 M21 12l-3 3",
} as const;

export type NombreIcono = keyof typeof TRAZOS;

export function Icon({ nombre, tam }: { nombre: NombreIcono; tam?: "sm" | "lg" }) {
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
      <path d={TRAZOS[nombre]} />
    </svg>
  );
}
