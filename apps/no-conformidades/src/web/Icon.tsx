import { TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";

const TRAZOS = TRAZOS_COMUNES;

export type NombreIcono = keyof typeof TRAZOS;

export function Icon({ nombre, tam }: { nombre: NombreIcono; tam?: "sm" | "lg" }) {
  return <Trazo d={TRAZOS[nombre]} tam={tam} />;
}
