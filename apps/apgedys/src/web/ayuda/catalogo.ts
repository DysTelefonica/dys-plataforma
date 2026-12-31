import type { ArticuloAyuda } from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolApgedys = Me["rol"];

export const FUENTE_RUTAS = {
  tipo: "react-router",
  archivo: "src/web/App.tsx",
  sinPermiso: [],
} as const;

export const ARTICULOS_APGEDYS: readonly ArticuloAyuda<RolApgedys>[] = [
  {
    id: "perfiles-y-acceso",
    titulo: "Perfiles y acceso en APGEDYS",
    resumen:
      "Qué perfiles acceden a la aplicación unificada: Administrador, Calidad, Economía, Secretaría y Técnico.",
    categoria: "explicacion",
    rutas: ["/"],
    palabrasClave: [
      "perfiles",
      "roles",
      "permisos",
      "administrador",
      "calidad",
      "economia",
      "secretaria",
      "tecnico",
      "lanzadera",
    ],
    contenido: [
      "El acceso a APGEDYS se gestiona exclusivamente desde la Lanzadera. Si su cuenta no dispone de permiso en esta aplicación, solicítelo a quien administra la Lanzadera.",
      "La aplicación reconoce cinco perfiles: «Administrador», «Calidad», «Economía», «Secretaría» y «Técnico». Todos consultan la aplicación unificada; las futuras operaciones de edición y visado quedarán acotadas a la capacidad de cada perfil.",
      "En esta primera fase, el acceso viendo o actuando como otra persona no está disponible: salga antes de ese modo en la Lanzadera para entrar en APGEDYS.",
    ],
    revisado: {
      "src/web/App.tsx": "091f43d19e67",
      "src/web/Inicio.tsx": "6c8f103dd143",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};
