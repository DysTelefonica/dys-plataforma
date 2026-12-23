import type { Contadores, Destacado, ResumenApp } from "../shared/resumen.js";
import type { ProveedorResumen } from "./resumen.js";

const MIN = 60_000;

type Dato = {
  contadores: Contadores;
  destacados?: Destacado[];
  /** Minutos de antigüedad del dato; a partir de 5 se sirve como `cache`. */
  minutos: number;
};

const c = (pendientes: number, urgentes: number, etiqueta: string, detalle: string) => ({
  pendientes,
  urgentes,
  etiqueta,
  detalle,
});

const DATOS: Record<string, Dato | "caida"> = {
  expedientes: {
    minutos: 0,
    contadores: c(23, 9, "tareas", "6 listas de trabajo · 4 a punto de recepcionar"),
    destacados: [
      {
        titulo: "Hito «Entrega lote 1» de terminales cifrados",
        referencia: "EXP-2026-0388",
        plazo: "Hoy",
        urgencia: "alta",
        enlace: "/expedientes/expediente/EXP-2026-0388/hitos",
      },
      {
        titulo: "A punto de recepcionar: mantenimiento de comunicaciones tácticas",
        referencia: "EXP-2026-0412",
        plazo: "En 2 días",
        urgencia: "alta",
        enlace: "/expedientes/bandeja?tarea=2",
      },
    ],
  },
  hps: {
    minutos: 0,
    contadores: c(11, 3, "pendientes", "3 vencen esta semana"),
    destacados: [
      {
        titulo: "Autorización de acceso a instalación sin firmar",
        referencia: "HPS-2026-1187",
        plazo: "Vence hoy 14:00",
        urgencia: "alta",
        enlace: "/hps/solicitud/HPS-2026-1187",
      },
    ],
  },
  nc: {
    minutos: 1,
    contadores: c(6, 2, "abiertas", "1 con plazo vencido"),
    destacados: [
      {
        titulo: "Acción correctora fuera de plazo",
        referencia: "NC-2026-0093",
        plazo: "Vencida hace 1 día",
        urgencia: "alta",
        enlace: "/nc/NC-2026-0093",
      },
    ],
  },
  "solicitudes-hps": {
    minutos: 0,
    contadores: c(5, 0, "en curso", "Ninguna a la espera de firma"),
  },
  condor: {
    minutos: 31,
    contadores: c(4, 1, "avisos", "Certificado caduca el 18 dic"),
    destacados: [
      {
        titulo: "Certificado de empresa suministradora caduca",
        referencia: "CND-0731",
        plazo: "18 dic · 4 días",
        urgencia: "media",
        enlace: "/condor/aviso/CND-0731",
      },
    ],
  },
  "agedys-eco": { minutos: 2, contadores: c(3, 0, "tareas", "Próxima: 17 dic") },
  "agedys-tec": { minutos: 1, contadores: c(2, 0, "tareas", "Sin novedades") },
  contratos: { minutos: 0, contadores: c(2, 0, "contratos", "Sin novedades") },
  registros: { minutos: 0, contadores: c(0, 0, "pendientes", "Nada pendiente de registrar") },
  riesgos: "caida",
  seguridad: { minutos: 0, contadores: c(2, 0, "incidencias", "Sin novedades") },
  brass: { minutos: 0, contadores: c(1, 0, "consultas", "Sin novedades") },
};

/** Datos de demostración, los mismos para cualquier usuario; solo se filtran por sus aplicaciones. */
export const resumenSintetico: ProveedorResumen = {
  async obtener(clave: string, ahora: Date): Promise<ResumenApp> {
    const dato = DATOS[clave];
    if (dato === undefined) throw new Error(`Aplicación sin resumen: ${clave}`);
    if (dato === "caida") {
      return {
        clave,
        estado: "no_disponible",
        ultimaLectura: new Date(ahora.getTime() - 15 * 60 * MIN).toISOString(),
        destacados: [],
      };
    }
    return {
      clave,
      estado: dato.minutos >= 5 ? "cache" : "fresco",
      actualizadoEn: new Date(ahora.getTime() - dato.minutos * MIN).toISOString(),
      contadores: dato.contadores,
      destacados: dato.destacados ?? [],
    };
  },
};
