/** Una aplicación del entorno, tal como la ve la interfaz: nunca lleva su dirección de healthz. */
export type AplicacionVisible = { clave: string; nombre: string };

/** La persona que ha entrado, tal como la ve la interfaz. */
export type Me = {
  name: string;
  adminGeneral: boolean;
  permisosPorAplicacion: Record<string, Record<string, boolean>>;
  /** Las aplicaciones configuradas sobre las que la persona puede trabajar. */
  aplicaciones: AplicacionVisible[];
  /** Solo si alguien está viendo o actuando como esta persona. */
  impersonation?: { actor: string; mode: "ver" | "actuar" };
};
