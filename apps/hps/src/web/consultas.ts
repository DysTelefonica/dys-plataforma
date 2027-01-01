/** Rail presets; ids must match the server presets (`src/server/consultas.ts`). */
export type PresetId =
  | "grado"
  | "caducidades"
  | "persona"
  | "expediente"
  | "empresa"
  | "cursos"
  | "observaciones"
  | "global"
  | "indicadores"
  | "estado";

export type PresetDef = {
  id: PresetId;
  numero: number;
  etiqueta: string;
  descripcion: string;
  /** Whether the rail form has parameters to fill before running. */
  conFormulario: boolean;
};

export const PRESETS_WEB: readonly PresetDef[] = [
  {
    id: "grado",
    numero: 1,
    etiqueta: "Por grado y ámbito",
    descripcion: "Habilitaciones por grado Nacional, OTAN, UE y ESA sobre cada población.",
    conFormulario: true,
  },
  {
    id: "caducidades",
    numero: 2,
    etiqueta: "Caducidades próximas",
    descripcion: "Habilitaciones a punto de caducar, o las ya caducadas.",
    conFormulario: true,
  },
  {
    id: "persona",
    numero: 3,
    etiqueta: "Por nombre y DNI",
    descripcion: "Busque personas por nombre, apellidos o DNI en todas las poblaciones.",
    conFormulario: true,
  },
  {
    id: "expediente",
    numero: 4,
    etiqueta: "Por expediente",
    descripcion: "Personal asignado a un expediente y su cabecera.",
    conFormulario: true,
  },
  {
    id: "empresa",
    numero: 5,
    etiqueta: "Por empresa / contratista",
    descripcion: "Personal y subcontratas de una empresa del catálogo de suministradores.",
    conFormulario: true,
  },
  {
    id: "cursos",
    numero: 6,
    etiqueta: "Cursos de seguridad",
    descripcion: "Estado del curso de seguridad: vigente, caducado o pendiente.",
    conFormulario: true,
  },
  {
    id: "observaciones",
    numero: 7,
    etiqueta: "Por observaciones",
    descripcion: "Observaciones por texto, con la persona a la que pertenecen.",
    conFormulario: true,
  },
  {
    id: "global",
    numero: 8,
    etiqueta: "Búsqueda global",
    descripcion: "Búsqueda por palabra clave en personas y expedientes.",
    conFormulario: true,
  },
  {
    id: "indicadores",
    numero: 9,
    etiqueta: "Indicadores agregados",
    descripcion: "Recuentos agregados de personal, habilitaciones y expedientes.",
    conFormulario: false,
  },
  {
    id: "estado",
    numero: 10,
    etiqueta: "Personal activo por estado",
    descripcion: "Personal activo con el estado de cada HPS, combinable con los demás filtros.",
    conFormulario: true,
  },
];

/** State filter options; the server accepts them in any case (`src/server/personal.ts`). */
export const ESTADOS_HPS = [
  "Activo",
  "A punto de Caducar",
  "Caducada",
  "Baja",
  "Solicitada",
  "Irregular",
  "Sin Orden de Renovación",
  "No Posee",
  "Pendiente de Renovación",
] as const;

/** Specialities suggested by the state query, which also accepts any other text. */
export const ESPECIALIDADES = ["CRIPTO", "SIGINT", "BOHEMIA", "ATOMAL"] as const;

/** Certified degree values per `tipohps` (`hpst_legacy.tbhpsgrado`). */
export const GRADOS_POR_TIPO = {
  nacional: { etiqueta: "Grado Nacional", valores: ["Secreto", "Reservado", "Confidencial"] },
  otan: { etiqueta: "Grado OTAN", valores: ["Secreto", "Confidencial"] },
  ue: { etiqueta: "Grado UE", valores: ["Reservado", "Confidencial"] },
  esa: { etiqueta: "Grado ESA", valores: ["Confidencial"] },
} as const;

export const POBLACIONES_WEB = [
  { id: "activo", etiqueta: "Personal activo" },
  { id: "historico", etiqueta: "Histórico" },
  { id: "sica", etiqueta: "Personal SICA" },
  { id: "subcontratas", etiqueta: "Subcontratas" },
] as const;
