/** Una aplicación del entorno, tal como la ve la interfaz: nunca lleva su dirección de healthz. */
export type AplicacionVisible = {
  clave: string;
  nombre: string;
  /** Repositorio (`propietario/repo`) de sus issues y PR: el que se usa si no se indica otro. */
  repositorio: string;
};

/** La persona que ha entrado, tal como la ve la interfaz. */
export type Me = {
  /** Identificador opaco de la persona (`sub` del pase); sirve como clave local sin guardar el nombre. */
  id: string;
  name: string;
  adminGeneral: boolean;
  permisosPorAplicacion: Record<string, Record<string, boolean>>;
  /** Las aplicaciones configuradas sobre las que la persona puede trabajar. */
  /** Si este entorno admite datos reales; si no, la pantalla avisa allí donde se suben pantallazos. */
  datosReales: boolean;
  aplicaciones: AplicacionVisible[];
  /** Solo si alguien está viendo o actuando como esta persona. */
  impersonation?: { actor: string; mode: "ver" | "actuar" };
};
