import { TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";

/** Los comunes a todas las aplicaciones y los propios de esta. */
const TRAZOS = {
  ...TRAZOS_COMUNES,
  refresh: "M20 11a8 8 0 0 0-14-4L4 9 M4 4v5h5 M4 13a8 8 0 0 0 14 4l2-2 M20 20v-5h-5",
  flag: "M5 21V4 M5 4h11l-2 4 2 4H5",
  users:
    "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M17 4.5a3.5 3.5 0 0 1 0 6.5 M21.5 20a6.5 6.5 0 0 0-4-6",
} as const;

export type NombreIcono = keyof typeof TRAZOS;

export { iconoDe } from "@dys/ui/Icon";

export function Icon({ nombre, tam }: { nombre: NombreIcono; tam?: "sm" | "lg" }) {
  return <Trazo d={TRAZOS[nombre]} tam={tam} />;
}
