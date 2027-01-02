import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { HistorialSolicitud } from "../../shared/historial";
import type { Me } from "../../shared/me";
import type { Requisito } from "../../shared/requisitos";
import type { ResumenSolicitud } from "../../shared/solicitud";
import { FaseActual, puedeAvanzar, versionBorrador } from "./FaseActual";

/**
 * What the embedded page of the Access says inside the current phase, one case for each phase and variant
 * (`GenerarHTML_VisualizadorDeEstado`, `WorkflowServicio.cls:150-390` at 26be0a2). The type of the solicitud only
 * changes which data says whether a requirement is met, so every case runs with the four.
 */
const TIPOS = ["PC", "PC_SUB", "CD_CA", "CD_CA_SUB"];
const GESTION: Me["rol"][] = ["administrador", "calidad"];
const TODOS: Me["rol"][] = [...GESTION, "tecnico"];

const RESUMEN: ResumenSolicitud = {
  id: 1,
  codigo: "PRUEBA-1",
  tipo: "PC",
  tipoNombre: "Propuesta de Cambio",
  estado: "X",
  descripcionEstado: "Frase.",
  avisoEstado: null,
  fechaCreacion: "2026-11-20T09:05:00",
  creadaPor: "Persona Prueba02",
  decisionCalidad: null,
  motivoRechazo: null,
  verCambiosRechazo: false,
  ncAsociada: null,
  codigoExpediente: null,
  nemotecnico: null,
  contratistas: [],
  subsuministradores: [],
  responsableTecnico: null,
  responsableCalidad: null,
  rechazada: false,
  rechazo: null,
  idPeticion: null,
};

const req = (clave: string, texto: string, estado: Requisito["estado"]): Requisito => ({
  clave,
  texto,
  estado,
});
const datosGenerales = (estado: Requisito["estado"]) =>
  req("datos-generales", "Completar pestaña 'Datos Generales'", estado);
const parteTecnica = (estado: Requisito["estado"]) =>
  req("parte-tecnica", "Completar pestañas 'Detalle y Descripción' y 'Motivos'", estado);
const modificacion = req(
  "informacion-jp",
  "Validar la información indicada por el JP; completar los apartados Aprobación Suministrador y RAC.",
  "pendiente",
);
const CAMBIOS = {
  modificadoPor: "Persona Prueba03",
  fecha: "2026-12-07T18:41:00",
  bloques: [
    { nombre: "DETALLE Y DESCRIPCIÓN", campos: [] },
    {
      nombre: "MOTIVOS",
      campos: [{ campo: "Campo", antes: "a", despues: "b", modificadoPor: null, fecha: null }],
    },
  ],
  ilegible: false,
};
const historial = (
  cambios: typeof CAMBIOS | null,
  envios: HistorialSolicitud["enviosRac"] = [],
): HistorialSolicitud => ({
  tiempoCiclo: { minutos: 0, enCurso: true },
  estados: [],
  rechazos: [{ fecha: null, autor: null, motivo: null, comentarios: null, cambios }],
  enviosRac: envios,
});
const envio = (
  vuelta: number,
  recepcion: string | null,
): HistorialSolicitud["enviosRac"][number] => ({
  vuelta,
  envio: null,
  recepcion,
  usuario: null,
  resultado: "PENDIENTE",
  observaciones: null,
  idAdjunto: null,
});

const SUBSANACION = {
  titulo: "Revisión de Subsanación:",
  texto: "Esta solicitud ha sido corregida tras un rechazo.",
};
const ESPERANDO = { titulo: "Estado:", texto: "Esperando cambios del técnico" };
const CON_CAMBIOS = {
  titulo: "Cambios detectados:",
  texto: "El Técnico ha realizado cambios pero aún no ha promocionado el estado a Modificación.",
};

type Caso = {
  nombre: string;
  estado: number;
  roles: Me["rol"][];
  requisitos?: Requisito[];
  resumen?: Partial<ResumenSolicitud>;
  historial?: HistorialSolicitud;
  siguiente?: string;
  /** What the page says, from top to bottom: sentences, marks of the checklist and buttons. */
  dice: string[];
};

const CASOS: Caso[] = [
  {
    nombre: "Preregistro sin datos generales: no ofrece avanzar",
    estado: 1,
    roles: GESTION,
    requisitos: [datosGenerales("pendiente")],
    siguiente: "REGISTRO",
    dice: ["Frase.", "✗ Completar pestaña 'Datos Generales'"],
  },
  {
    nombre: "Preregistro completo",
    estado: 1,
    roles: GESTION,
    requisitos: [datosGenerales("cumplido")],
    siguiente: "REGISTRO",
    dice: ["Frase.", "✓ Completar pestaña 'Datos Generales'", "[Avanzar a 'REGISTRO']"],
  },
  {
    nombre: "Registro: la revisión manual sale hecha",
    estado: 2,
    roles: GESTION,
    requisitos: [req("revision-alcance", "Revisión del alcance (Manual)", "cumplido")],
    siguiente: "DESARROLLO TÉCNICO",
    dice: ["Frase.", "✓ Revisión del alcance (Manual)", "[Avanzar a 'DESARROLLO TÉCNICO']"],
  },
  {
    nombre: "Desarrollo técnico incompleto",
    estado: 3,
    roles: GESTION,
    requisitos: [parteTecnica("pendiente")],
    siguiente: "MODIFICACIÓN",
    dice: ["Frase.", `✗ ${parteTecnica("pendiente").texto}`, "[RESET FASE]"],
  },
  {
    nombre: "Desarrollo técnico completo, Calidad y Administrador",
    estado: 3,
    roles: GESTION,
    requisitos: [parteTecnica("cumplido")],
    siguiente: "MODIFICACIÓN",
    dice: [
      "Frase.",
      `✓ ${parteTecnica("cumplido").texto}`,
      "[Avanzar a 'MODIFICACIÓN']",
      "[RESET FASE]",
    ],
  },
  {
    nombre: "Desarrollo técnico completo, Técnico",
    estado: 3,
    roles: ["tecnico"],
    requisitos: [parteTecnica("cumplido")],
    siguiente: "MODIFICACIÓN",
    dice: ["Frase.", `✓ ${parteTecnica("cumplido").texto}`, "[Avanzar a 'MODIFICACIÓN']"],
  },
  {
    nombre: "Devuelta por Calidad y sin cambios, Calidad y Administrador",
    estado: 3,
    roles: GESTION,
    requisitos: [],
    resumen: { avisoEstado: ESPERANDO, motivoRechazo: "Falta el plano." },
    historial: historial(null),
    siguiente: "MODIFICACIÓN",
    dice: [
      "Frase.",
      "Estado: Esperando cambios del técnico",
      "[Ver Motivos Rechazo]",
      "Actualizar motivo de rechazo",
      "Comentarios",
      "Falta el plano.",
      "[Actualizar]",
      "[Cancelar]",
      "[RESET FASE]",
    ],
  },
  {
    nombre: "Devuelta por Calidad y sin cambios, Técnico",
    estado: 3,
    roles: ["tecnico"],
    requisitos: [],
    resumen: {
      avisoEstado: {
        titulo: "Esperando correcciones:",
        texto: "Debe realizar cambios en las pestañas técnicas antes de poder avanzar.",
      },
      motivoRechazo: "Falta el plano.",
    },
    historial: historial(null),
    siguiente: "MODIFICACIÓN",
    dice: [
      "Frase.",
      "Esperando correcciones: Debe realizar cambios en las pestañas técnicas antes de poder avanzar.",
      "[Ver Motivos Rechazo]",
      "Motivo de rechazo",
      "Comentarios",
      "Falta el plano.",
      "[Cerrar]",
    ],
  },
  {
    nombre: "Devuelta por Calidad y con cambios, Calidad y Administrador",
    estado: 3,
    roles: GESTION,
    requisitos: [{ ...parteTecnica("cumplido"), oculto: true }],
    resumen: { avisoEstado: CON_CAMBIOS, motivoRechazo: "M.", verCambiosRechazo: true },
    historial: historial(CAMBIOS),
    siguiente: "MODIFICACIÓN",
    dice: [
      "Frase.",
      `Cambios detectados: ${CON_CAMBIOS.texto}`,
      "[Ver Motivos Rechazo (Solo Lectura)]",
      "Motivo de rechazo",
      "Comentarios",
      "M.",
      "[Cerrar]",
      "[Ver cambios]",
      "Cambios detectados (Subsanación)",
      "Modificado por: Persona Prueba03 el 07/12/2026 18:41",
      "[Salir]",
      "[Avanzar a 'MODIFICACIÓN']",
      "[RESET FASE]",
    ],
  },
  {
    nombre: "Devuelta por Calidad y con cambios, Técnico",
    estado: 3,
    roles: ["tecnico"],
    requisitos: [{ ...parteTecnica("cumplido"), oculto: true }],
    resumen: { motivoRechazo: "M.", verCambiosRechazo: true },
    historial: historial(CAMBIOS),
    siguiente: "MODIFICACIÓN",
    dice: [
      "Frase.",
      "[Ver Motivos Rechazo]",
      "Motivo de rechazo",
      "Comentarios",
      "M.",
      "[Cerrar]",
      "[Ver cambios]",
      "Cambios detectados (Subsanación)",
      "Modificado por: Persona Prueba03 el 07/12/2026 18:41",
      "[Salir]",
      "[Avanzar a 'MODIFICACIÓN']",
    ],
  },
  {
    nombre: "Devuelta, con cambios y la parte técnica sin completar: no ofrece avanzar",
    estado: 3,
    roles: ["tecnico"],
    requisitos: [{ ...parteTecnica("pendiente"), oculto: true }],
    resumen: { motivoRechazo: "M.", verCambiosRechazo: true },
    historial: historial(CAMBIOS),
    siguiente: "MODIFICACIÓN",
    dice: [
      "Frase.",
      "[Ver Motivos Rechazo]",
      "Motivo de rechazo",
      "Comentarios",
      "M.",
      "[Cerrar]",
      "[Ver cambios]",
      "Cambios detectados (Subsanación)",
      "Modificado por: Persona Prueba03 el 07/12/2026 18:41",
      "[Salir]",
    ],
  },
  {
    nombre: "Modificación, Calidad y Administrador",
    estado: 4,
    roles: GESTION,
    requisitos: [modificacion],
    dice: [
      "Frase.",
      `✗ ${modificacion.texto}`,
      "[Aceptar y Avanzar]",
      "[Rechazar (Devolver a Técnico)]",
      "[RESET FASE]",
    ],
  },
  {
    nombre: "Modificación, Técnico: sin botones",
    estado: 4,
    roles: ["tecnico"],
    requisitos: [modificacion],
    dice: ["Frase.", `✗ ${modificacion.texto}`],
  },
  {
    nombre: "Subsanación de un rechazo, con cambios",
    estado: 4,
    roles: GESTION,
    requisitos: [modificacion],
    resumen: {
      descripcionEstado: "El técnico ha hecho cambios a la espera de decisión de calidad",
      avisoEstado: SUBSANACION,
      verCambiosRechazo: true,
    },
    historial: historial(CAMBIOS),
    dice: [
      "El técnico ha hecho cambios a la espera de decisión de calidad",
      "Revisión de Subsanación: Esta solicitud ha sido corregida tras un rechazo.",
      "[Ver Cambios (Delta)]",
      "Cambios detectados (Subsanación)",
      "Modificado por: Persona Prueba03 el 07/12/2026 18:41",
      "[Salir]",
      `✗ ${modificacion.texto}`,
      "[Aceptar y Avanzar]",
      "[Rechazar (Devolver a Técnico)]",
      "[RESET FASE]",
    ],
  },
  {
    nombre: "Subsanación sin cambios guardados: sin «Ver Cambios (Delta)»",
    estado: 4,
    roles: ["tecnico"],
    requisitos: [],
    resumen: { descripcionEstado: null, avisoEstado: SUBSANACION, verCambiosRechazo: true },
    historial: historial(null),
    dice: ["Revisión de Subsanación: Esta solicitud ha sido corregida tras un rechazo."],
  },
  {
    nombre: "Validación, Calidad y Administrador, con la versión del borrador",
    estado: 5,
    roles: GESTION,
    requisitos: [
      req("exportar-borrador", "Exportar borrador", "pendiente"),
      req("fecha-envio-rac", "Registrar Fecha Envio RAC", "pendiente"),
    ],
    historial: historial(null, [envio(1, "2026-11-20T09:00:00")]),
    dice: [
      "Frase.",
      "✗ Exportar borrador",
      "✗ Registrar Fecha Envio RAC",
      "[Exportar borrador (v2)]",
      "[Enviado a RAC]",
      "[RESET FASE]",
    ],
  },
  {
    nombre: "Validación, Técnico: sin botones",
    estado: 5,
    roles: ["tecnico"],
    requisitos: [req("exportar-borrador", "Exportar borrador", "cumplido")],
    dice: ["Frase.", "✓ Exportar borrador"],
  },
  {
    nombre: "Revisión: los botones van antes de la lista",
    estado: 6,
    roles: TODOS,
    requisitos: [req("validacion-tecnica", "Validación de Datos Técnicos", "cumplido")],
    dice: [
      "Frase.",
      "[Aprobado sin comentarios]",
      "[Revisado con comentarios]",
      "[Importar Word con comentarios RAC]",
      "✓ Validación de Datos Técnicos",
      "[RESET FASE]",
    ],
  },
  {
    nombre: "Formalización, Calidad y Administrador",
    estado: 7,
    roles: GESTION,
    requisitos: [req("documento-cierre", "Adjuntar documento de Cierre firmado", "pendiente")],
    siguiente: "APROBADA",
    dice: [
      "Frase.",
      "✗ Adjuntar documento de Cierre firmado",
      "[Generar PDF firma]",
      "[Adjuntar PDF firmado (Aprobar)]",
      "[RESET FASE]",
    ],
  },
  {
    nombre: "Formalización, Técnico",
    estado: 7,
    roles: ["tecnico"],
    requisitos: [req("documento-cierre", "Adjuntar documento de Cierre firmado", "cumplido")],
    dice: [
      "Frase.",
      "✓ Adjuntar documento de Cierre firmado",
      "[Generar PDF firma]",
      "[Adjuntar PDF firmado (Aprobar)]",
    ],
  },
  {
    nombre: "Aprobada, Calidad y Administrador",
    estado: 8,
    roles: GESTION,
    requisitos: [],
    resumen: { avisoEstado: { titulo: null, texto: "Solicitud cerrada." } },
    historial: historial(null, [{ ...envio(1, "2026-11-20T09:00:00"), resultado: "APROBADO" }]),
    dice: ["Frase.", "Solicitud cerrada.", "[RESET FASE]"],
  },
  {
    nombre: "Aprobada sin la última vuelta del RAC aprobada: sin «RESET FASE»",
    estado: 8,
    roles: GESTION,
    requisitos: [],
    resumen: { avisoEstado: { titulo: null, texto: "Solicitud cerrada." } },
    historial: historial(null, [envio(1, null)]),
    dice: ["Frase.", "Solicitud cerrada."],
  },
  {
    nombre: "Aprobada, Técnico",
    estado: 8,
    roles: ["tecnico"],
    requisitos: [],
    resumen: { avisoEstado: { titulo: null, texto: "Solicitud cerrada." } },
    dice: ["Frase.", "Solicitud cerrada."],
  },
  {
    nombre: "Rechazada",
    estado: 9,
    roles: TODOS,
    requisitos: [],
    resumen: { avisoEstado: { titulo: null, texto: "CONDOR RECHAZADO." } },
    dice: ["Frase.", "CONDOR RECHAZADO."],
  },
];

const MARCAS: Record<string, string> = { cumplido: "✓", pendiente: "✗" };
const limpio = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replaceAll("&#x27;", "'")
    .trim();
/** Sentences, requirements and buttons, in the order of the page. Pending buttons, and links to their screen, also say «Próximamente». */
function leer(html: string): string[] {
  const bloques = html.matchAll(
    /<li class="(\w+)">(.*?)<\/li>|<(a|button|summary)(?: [^>]*)?>(.*?)<\/\3>|<p[^>]*>(.*?)<\/p>/gs,
  );
  return [...bloques].map(([, marca, requisito, control, boton = "", frase]) => {
    if (marca !== undefined) {
      const [, texto = ""] = /<span>(.*?)<\/span>/s.exec(requisito ?? "") ?? [];
      return `${MARCAS[marca]} ${limpio(texto)}`;
    }
    if (control) return `[${limpio(boton.split("<small")[0] ?? "")}]`;
    return limpio(frase ?? "");
  });
}

const pintar = (caso: Caso, rol: Me["rol"], tipo: string) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(
        MemoryRouter,
        null,
        createElement(FaseActual, {
          base: "f",
          rol,
          resumen: { ...RESUMEN, tipo, ...caso.resumen },
          estado: caso.estado,
          faseConocida: true,
          requisitos: caso.requisitos,
          historial: caso.historial,
          siguiente: caso.siguiente,
        }),
      ),
    ),
  );

describe.each(TIPOS)("lo que dice la fase actual en una solicitud %s", (tipo) => {
  it.each(CASOS)("$nombre", (caso) => {
    for (const rol of caso.roles) {
      expect(leer(pintar(caso, rol, tipo)), rol).toEqual(caso.dice);
    }
  });
});

it("lo que aún no está construido sale con «Próximamente», desactivado o con el enlace a su pantalla", () => {
  for (const caso of CASOS) {
    const html = pintar(caso, caso.roles[0] ?? "calidad", "PC");
    const pendientes = [...html.matchAll(/<button[^>]*data-pendiente[^>]*>.*?<\/button>/gs)];
    const enlaces = [...html.matchAll(/<span data-pendiente[^>]*>.*?<\/a><\/span>/gs)];
    for (const [boton] of pendientes) expect(boton).toContain('aria-disabled="true"');
    for (const [enlace] of enlaces) expect(enlace).toMatch(/ href="\/pantallas\/[^"]+\?ver=/);
    for (const [accion] of [...pendientes, ...enlaces]) expect(accion).toContain("Próximamente");
    expect(pendientes.length + enlaces.length).toBe(html.split("data-pendiente=").length - 1);
  }
});

it("la versión del borrador es la de la vuelta abierta o la siguiente a la última", () => {
  expect(versionBorrador([])).toBe("v1");
  expect(versionBorrador([envio(2, null), envio(1, "2026-11-20T09:00:00")])).toBe("v2");
  expect(versionBorrador([envio(2, "2026-12-01T09:00:00")])).toBe("v3");
});

it("sin los requisitos, no esconde el botón de avanzar", () => {
  expect(puedeAvanzar(1, undefined, RESUMEN)).toBe(true);
  expect(puedeAvanzar(3, undefined, { ...RESUMEN, motivoRechazo: "M." })).toBe(false);
});
