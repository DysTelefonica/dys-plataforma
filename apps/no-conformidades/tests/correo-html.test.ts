import { describe, expect, it } from "vitest";
import {
  avisoPruebas,
  cuerpoAuditoria,
  cuerpoProyecto,
  enviador,
  pagina,
} from "../src/server/correo-html.js";
import { aQuien } from "../src/server/correos.js";
import { correoSchema } from "../src/shared/correos.js";
import type { FichaNcAuditoria } from "../src/shared/ficha-auditoria.js";
import type { FichaNc } from "../src/shared/ficha-proyecto.js";

/** Lo que se lee, sin las etiquetas. */
const leido = (html: string) =>
  html
    .replace(/<title>.*?<\/title>/, "")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replace(/\s+/g, " ")
    .trim();

const TAREA = {
  id: 1,
  numero: 1,
  texto: "Imprimir",
  responsable: "Persona Prueba01",
  inicio: "2026-02-03",
  finPrevisto: "2026-02-10",
  finReal: null,
  notas: "",
  cambios: 0,
  estado: "ACTIVA" as const,
  documentos: [],
};
const ACCION = { ...TAREA, texto: "Corregir", estado: "ACTIVA" as const, tareas: [TAREA] };
const COMUN = {
  porCompletar: [],
  acciones: [ACCION],
  eficacia: null,
  replanificaciones: [],
  notas: "",
  documentos: [],
  motivoBorrado: null,
};
const PROYECTO: FichaNc = {
  ...COMUN,
  id: 4,
  codigo: "NC0004",
  estado: "ENEJECUCION",
  original: null,
  general: {
    expediente: "PRUEBA UNO (EXP-PRUEBA-01)",
    juridica: "Jurídica Prueba A",
    descripcion: "Sin <b>etiqueta</b>\r\nsegunda línea",
    causa: "",
    tipo: "Etiquetado",
    entidadResponsable: "Telefónica",
    detectadoPor: "Cliente",
    responsableCalidad: "Persona Prueba03",
    jefeProyecto: "Persona Prueba01",
    vehiculo: "N/A",
    concesion: "",
    riesgos: [],
    apertura: "2026-02-01",
    cierrePrevisto: "2026-02-10",
    cierre: null,
    requiereControl: "Sí",
    motivoNoRequiere: "",
  },
};
const AUDITORIA: FichaNcAuditoria = {
  ...COMUN,
  id: 5,
  auditoria: "2026_Interna",
  numero: "3",
  estado: "ENEJECUCION",
  general: {
    tipo: "OB",
    puntoNorma: "5.3",
    responsable: "Persona Prueba03",
    descripcion: "Descripción",
    causa: "Causa",
    apertura: "2026-02-01",
    cierrePrevisto: null,
    cierre: null,
    requiereAccion: "Sí",
    motivoNoAccion: "",
    requiereControl: "No",
    motivoNoRequiere: "Motivo",
  },
};

describe("el cuerpo del correo", () => {
  it("de proyecto: los datos del Access, en su orden, y sus acciones con sus tareas", () => {
    expect(leido(cuerpoProyecto(PROYECTO))).toBe(
      [
        "NC0004 Etiquetado En ejecución",
        "F. apertura 01/02/2026 F. prev. cierre 10/02/2026 Técnico Persona Prueba01 Resp. Calidad Persona Prueba03",
        "Descripción Sin &lt;b&gt;etiqueta&lt;/b&gt; segunda línea",
        "Causa y análisis —",
        "Detalle Entidad resp. Telefónica Detectado por Cliente Expediente PRUEBA UNO (EXP-PRUEBA-01) Jurídica Jurídica Prueba A Requiere C.E. Sí F. cierre —",
        "Control de eficacia Pendiente: sin fecha prevista, control, fecha ni resultado.",
        "Acción 1: Corregir Nº Tarea F. inicio F. fin prev. F. fin real 1 Imprimir 03/02/2026 10/02/2026 —",
      ].join(" "),
    );
  });

  it("de proyecto: vinculada, vehículo y riesgos, solo si los tiene; y el control, con lo que haya", () => {
    const texto = leido(
      cuerpoProyecto({
        ...PROYECTO,
        original: { id: 1, codigo: "NC0001", estado: "ENEJECUCION" },
        general: {
          ...PROYECTO.general,
          vehiculo: "Camión",
          riesgos: [
            { codigo: "R1", descripcion: "" },
            { codigo: "R2", descripcion: "" },
          ],
        },
        eficacia: {
          prevista: "2099-06-01",
          control: "Revisar",
          fecha: null,
          resultado: "",
          conforme: "",
        },
        acciones: [{ ...ACCION, tareas: [] }],
      }),
    );
    expect(texto).toContain("Vinculada NC0001 Entidad resp.");
    expect(texto).toContain("Vehículo Camión Riesgos asociados R1|R2");
    expect(texto).toContain(
      "Control de eficacia F. prevista 01/06/2099 Control Revisar Fecha — Resultado —",
    );
    expect(texto).toContain("Acción 1: Corregir Sin tareas registradas");
  });

  it("de auditoría: los suyos; sin acciones si no las requiere, y entonces con el motivo", () => {
    expect(leido(cuerpoAuditoria(AUDITORIA))).toBe(
      [
        "NC Auditoría 03 2026_Interna En ejecución",
        "F. apertura 01/02/2026 F. prev. cierre — Responsable implant. Persona Prueba03 Tipo OB",
        "Descripción Descripción Causa y análisis Causa",
        "Detalle Número 3 Requiere AC Sí Punto norma 5.3 Requiere C.E. No F. cierre —",
        "Acción 1: Corregir Nº Tarea F. inicio F. fin prev. F. fin real 1 Imprimir 03/02/2026 10/02/2026 —",
      ].join(" "),
    );
    const general = { ...AUDITORIA.general, requiereAccion: "No", motivoNoAccion: "Ya resuelta" };
    const sin = leido(cuerpoAuditoria({ ...AUDITORIA, general }));
    expect(sin).toContain("Requiere AC No Motivo no AC Ya resuelta");
    expect(sin).not.toContain("Corregir");
  });

  it("lo que escribe una persona no puede cambiar el mensaje", () => {
    const malo = `"><script>alert('x')</script>`;
    const html = pagina(
      malo,
      enviador({ nombre: malo, correo: malo }) +
        avisoPruebas(malo, malo) +
        cuerpoProyecto({ ...PROYECTO, general: { ...PROYECTO.general, tipo: malo, causa: malo } }) +
        cuerpoAuditoria({ ...AUDITORIA, acciones: [{ ...ACCION, texto: malo }] }),
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain(malo);
    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
  });
});

it("en pruebas va solo a quien lo manda, y el aviso dice a quién habría ido", () => {
  const [para, copia, propio] = [
    "prueba01@ejemplo.invalid",
    "prueba02@ejemplo.invalid",
    "uat@ejemplo.invalid",
  ];
  expect(aQuien({ enPruebas: false }, para, copia, propio)).toEqual({ para, copia, aviso: "" });
  const redirigido = aQuien({ enPruebas: true }, para, copia, propio);
  expect(redirigido).toMatchObject({ para: propio, copia: "" });
  expect(leido(redirigido.aviso)).toBe(
    `AVISO DE PERIODO DE PRUEBAS: Este correo ha sido redirigido para pruebas. En producción, se habría enviado a: ${para} con copia a: ${copia}`,
  );
});

it("las direcciones: varias con punto y coma, y ninguna mal escrita", () => {
  const vale = (para: string) => correoSchema.safeParse({ para, copia: "", asunto: "x" }).success;
  expect(vale("prueba01@ejemplo.invalid; prueba02@ejemplo.invalid;")).toBe(true);
  expect(vale("")).toBe(true);
  for (const mala of [
    "prueba01",
    "prueba01@ejemplo.invalid, otra",
    "a@ejemplo.invalid\nBcc: b@ejemplo.invalid",
  ]) {
    expect(vale(mala), mala).toBe(false);
  }
});
