import { TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";

const TRAZOS_SEGURIDAD = {
  download: "M12 3v12 M7 10l5 5 5-5 M5 19h14",
  filter: "M4 5h16l-6 7v6l-4 2v-8z",
  link: "M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2 M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2",
  paperclip:
    "M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5",
} as const;

const TRAZOS = { ...TRAZOS_COMUNES, ...TRAZOS_SEGURIDAD };

export type NombreIcono = keyof typeof TRAZOS;

export function Icon({ nombre, tam }: { nombre: NombreIcono; tam?: "sm" | "lg" }) {
  return <Trazo d={TRAZOS[nombre]} tam={tam} />;
}
