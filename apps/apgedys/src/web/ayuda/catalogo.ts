import { type ArticuloAyuda, coincideRutaAyuda } from "@dys/ui/ayuda";
import type { Me } from "../../shared/me";

export type RolApgedys = Me["rol"];

export const FUENTE_RUTAS = {
  tipo: "react-router",
  archivo: "src/web/App.tsx",
  sinPermiso: [],
} as const;

export const ARTICULOS_APGEDYS: readonly ArticuloAyuda<RolApgedys>[] = [
  {
    id: "primeros-pasos-inicio",
    titulo: "Primeros pasos en APGEDYS",
    resumen: "Cómo moverse por el menú lateral unificado, el inicio y la cabecera corporativa.",
    categoria: "primeros-pasos",
    rutas: ["/"],
    palabrasClave: [
      "inicio",
      "menu lateral",
      "ambito tecnico",
      "ambito economico",
      "lanzadera",
      "navegacion",
      "tema",
    ],
    pasos: [
      "Use el menú lateral para abrir «Inicio», consultar las áreas previstas en «Ámbito técnico» y «Ámbito económico» o acceder al bloque «Plataforma».",
      "Pulse la interrogación de la cabecera, o la tecla «?», para abrir la ayuda contextual de la pantalla actual.",
      "Use el selector de tema de la cabecera para cambiar entre modo claro, modo oscuro o el ajuste del equipo.",
      "Pulse el nombre de la aplicación, arriba a la izquierda, para cambiar a otra aplicación autorizada.",
    ],
    contenido: [
      "APGEDYS reúne en una única interfaz web las áreas de «Ámbito técnico» (DPDs, facturación y visado técnico, expedientes, ofertas, visado documental, consultas, informes y anexos técnicos) y de «Ámbito económico» (proyectos y pedidos, cestas, condicionamientos y adjudicación, facturación, pagos NoDYS, GTV, suministradores, provisiones y tareas).",
      "En esta fase inicial de solo lectura, las entradas marcadas como «Próximamente» muestran la estructura unificada y se activarán de forma progresiva.",
    ],
    revisado: {
      "src/web/Inicio.tsx": "de678efd5d34",
      "src/web/Menu.tsx": "ac91b61f95ac",
      "src/web/Cabecera.tsx": "0524b42575bf",
    },
  },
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
      "src/web/App.tsx": "b14f0fd12b0f",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = {};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = {
  "src/web/Icon.tsx": "Catálogo local de trazos SVG compartidos por la interfaz.",
  "src/web/SesionCaducada.tsx": "Aviso transversal de sesión caducada común a toda la aplicación.",
  "src/web/main.tsx": "Punto de entrada de React y montaje del cliente; sin interfaz propia.",
};

const ETIQUETAS_PANTALLA: readonly [string, string][] = [["/", "Inicio"]];

export function etiquetaPantallaApgedys(pathname: string): string {
  const encontrada = ETIQUETAS_PANTALLA.find(([patron]) => coincideRutaAyuda(patron, pathname));
  return encontrada?.[1] ?? "APGEDYS";
}
