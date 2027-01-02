import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  type DatosSolicitud,
  datosSolicitudSchema,
  type Pestana,
} from "../../shared/datos-solicitud";
import { Datos } from "./Datos";

type Tipo = DatosSolicitud["tipo"];
const PESTANAS = ["general", "detalle", "motivos", "aprobacion", "rac", "autoridad"] as const;
const TIPOS = ["PC", "PC_SUB", "CD_CA", "CD_CA_SUB"] as const;

/** Every field that the server sends, by tab. */
const camposDe = (tipo: Tipo, pestana: Pestana): string[] => {
  const esquema = datosSolicitudSchema.options.find((o) => o.shape.tipo.value === tipo);
  return Object.keys(esquema?.shape[pestana].shape ?? {});
};
const esCasilla = (campo: string) =>
  /^(afecta|aplica|requiere|esAutoridad|motivo(?!OtrosDetalle)|incidencia(?!Coste|Plazo))/.test(
    campo,
  );

/** Each text is the name of its field, and each box is unchecked. */
function datos(
  tipo: Tipo,
  pestana: Pestana,
  cambios: Record<string, unknown> = {},
  cabecera: Partial<DatosSolicitud> = {},
): DatosSolicitud {
  const de = (p: Pestana) =>
    Object.fromEntries(camposDe(tipo, p).map((campo) => [campo, esCasilla(campo) ? false : campo]));
  return datosSolicitudSchema.parse({
    tipo,
    pestanaInicial: pestana,
    guardados: true,
    rechazoCalidad: null,
    ...Object.fromEntries(PESTANAS.map((p) => [p, { ...de(p), ...(p === pestana && cambios) }])),
    ...cabecera,
  });
}
const pintar = (d: DatosSolicitud) => renderToStaticMarkup(createElement(Datos, { datos: d }));
const texto = (html: string) => html.replace(/<[^>]+>/g, "");
/** Label and value, in order. The label of a group has no value of its own. */
// What is pending is not part of the data.
const pares = (html: string) =>
  html
    .replace(/<div class="pendientes"[\s\S]*?<\/div>/g, "")
    .split("<dt>")
    .slice(1)
    .map((par) => par.split("</dt>").map(texto));
const valor = (d: DatosSolicitud, etiqueta: string) =>
  pares(pintar(d)).find(([nombre]) => nombre === etiqueta)?.[1];

const sinOpcion = (guardado: string) => `Ninguna opción marcada. Texto guardado: «${guardado}»`;
const no = (...etiquetas: string[]) => etiquetas.map((etiqueta) => [etiqueta, "No"]);

/** Labels of the forms of the Access, in their order. */
const pc = (de: string): Record<Exclude<Pestana, "rac">, string[][]> => ({
  general: [
    ["Referencia del Contrato/Inspección Oficial", "refContratoInspeccionOficial"],
    [`Referencia del ${de}`, "referencia"],
    ["Denominación del Contrato", "denominacionContrato"],
    [`${de} (Nombre y Dirección)`, "nombreDir"],
    ["Objeto del Contrato", "objetoContrato"],
  ],
  detalle: [
    ["Descripción del Material, Elemento o Componente afectado", "descripcionMaterialAfectado"],
    ["Nº de la especificación, del Plano, etc.", "numPlanoEspecificacion"],
    ["Descripción de la Propuesta de Cambio", "descripcionPropuestaCambio"],
  ],
  motivos: [
    ["6. Motivo de la Propuesta de Cambio", ""],
    ...no(
      "Corregir deficiencias del proyecto",
      "Mejorar la capacidad operativa del Sistema",
      "Aumentar el grado de nacionalización",
      "Mejorar la seguridad del personal",
      "Mejorar la fiabilidad del Sistema",
      "Mejorar el índice coste/eficacia",
      "Otros",
    ),
    ["Detalle de «Otros»", "motivoOtrosDetalle"],
    ["7. Incidencias", ""],
    ["(a) Coste", sinOpcion("incidenciaCoste")],
    ["(b) Plazo", sinOpcion("incidenciaPlazo")],
    ["(c) Si el Cambio es autorizado", ""],
    ...no(
      "Seguridad",
      "Fiabilidad",
      "Mantenibilidad",
      "Intercambiabilidad",
      "Vida Útil/Almacén",
      "Funcionamiento/Función",
    ),
    ["8. Clasificación", sinOpcion("impactoClasificacion")],
    ["9. El cambio afecta a", sinOpcion("cambioAfectaAMaterial")],
  ],
  aprobacion: [
    [`10. Estudiado y aprobado (Oficina Técnica del ${de})`, ""],
    ["Nombre", "firmaOficinaTecnicaNombre"],
    [`11. Remitido en representación del ${de}`, ""],
    ["Nombre", "firmaRepresentanteNombre"],
  ],
  autoridad: [
    ["Aprobación de la autoridad responsable del diseño (si procede)", ""],
    ["Observaciones", "obsAprobacionAutoridadDiseno"],
    ["Nombre", "nombreAutoridadDiseno"],
    ["Decisión (Órgano de Contratación)", ""],
    ["Decisión", sinOpcion("decisionFinal")],
    ["Observaciones", "obsDecisionFinal"],
    ["Nombre", "nombreFirmanteFinal"],
  ],
});
const RAC = [
  ["Parte 2 - A cumplimentar por el RAC delegador", ""],
  ["Código", "racCodigo"],
  ["Observaciones", "observacionesRac"],
  ["Nombre", "racNombre"],
];
/** What both types of concession or deviation have; `de` answers whether it is the design authority. */
const cdca = (de: string): Record<"detalle" | "motivos" | "aprobacion", string[][]> => ({
  detalle: [
    [
      "Identificación del material o componente (incluido el nº de pieza)",
      "identificacionMaterial",
    ],
    ["Especificación / Plano Nº", "numPlanoEspecificacion"],
    ["Cantidad / Periodo", "cantidadPeriodo"],
    ["Nº de serie / lote", "numSerieLote"],
    ["Causa de la No conformidad", "causaNc"],
    ["Descripción y efecto de la No conformidad (acciones correctivas)", "descripcionImpactoNc"],
  ],
  motivos: [
    ["Características afectadas", ""],
    ...no(
      "Prestaciones",
      "Seguridad",
      "Fiabilidad",
      "Vida Útil",
      "Medio Ambiente",
      "Intercambiabilidad",
      "Mantenibilidad",
      "Apariencia",
      "Otros",
    ),
    ["Coste", sinOpcion("impactoCoste")],
    ["NC Considerada", sinOpcion("clasificacionNc")],
    [`El ${de} es la Autoridad de Diseño`, "No"],
    ["Identificar a la Autoridad de Diseño", "identificacionAutoridadDiseno"],
    ["Efecto en la fecha de entrega contractual", "efectoFechaEntrega"],
  ],
  aprobacion: [
    ["Aprobación del responsable de ingeniería", ""],
    ["Nombre", "firmaAprobacionRespIngenieriaNombre"],
    ["Aprobación del responsable de producción", ""],
    ["Aplica", "No"],
    ["Nombre", "firmaAprobacionRespProduccionNombre"],
    ["Aprobación del responsable de calidad", ""],
    ["Nombre", "firmaAprobacionRespCalidadNombre"],
    ["Aprobación del responsable del diseño", ""],
    ["Aplica", "No"],
    ["Nombre", "firmaAprobacionRespDisenioNombre"],
    ["Aprobación del representante del suministrador", ""],
    ["Aplica", "No"],
    ["Nombre", "firmaAprobacionRepresentanteSumNombre"],
  ],
});
const disposicion = (parte: string, decide: string) => [
  [parte, ""],
  [`Decisión (${decide})`, sinOpcion("decisionFinal")],
  ["Observaciones", "observacionesFinales"],
  ["Nombre", "nombreFirmanteFinal"],
];
const ESPERADOS: Record<Tipo, Record<Pestana, string[][]>> = {
  PC: { ...pc("Suministrador"), rac: RAC },
  PC_SUB: {
    ...pc("Sub-Suministrador"),
    rac: [
      ["Parte 2 - A cumplimentar por el RAC delegador", ""],
      ["Código", "racCodigo"],
      ["Observaciones del RAC delegador", "observacionesRacDelegador"],
      ["Observaciones importadas de Word", "observacionesRac"],
      ["Nombre Delegador", "racNombreDelegador"],
      ["Nombre", "racNombre"],
    ],
  },
  CD_CA: {
    ...cdca("suministrador"),
    general: [
      ["Nº del contrato", "numContrato"],
      ["Referencia del Suministrador", "refSuministrador"],
      ["Suministrador (Nombre y Dirección)", "suministradorNombreDir"],
      ["Referencia de desviaciones o concesiones previas", "refDesviacionesPrevias"],
      ["Requiere Modificación del contrato", "No"],
    ],
    rac: RAC,
    autoridad: disposicion(
      "Parte 3 - Disposición a cumplimentar por el órgano de contratación",
      "Órgano de Contratación",
    ),
  },
  CD_CA_SUB: {
    ...cdca("sub-suministrador"),
    general: [
      ["Referencia del Suministrador", "refSuministrador"],
      ["Referencia del Sub-Suministrador", "refSubsuministrador"],
      ["Suministrador (Nombre y Dirección)", "suministradorPrincipalNombreDir"],
      ["Sub-Suministrador (Nombre y Dirección)", "subsuministradorNombreDir"],
      ["Referencia de desviaciones o concesiones previas", "refDesviacionesPrevias"],
      ["Requiere Modificación del contrato", "No"],
    ],
    rac: [
      ["Parte 2 - A cumplimentar por el RAC delegado", ""],
      ["Código", "racCodigo"],
      ["Observaciones", "observacionesRac"],
      ["Nombre", "racNombre"],
      ["Parte 4 - A cumplimentar por el RAC delegador", ""],
      ["Observaciones", "observacionesRacDelegador"],
      ["Nombre", "racNombreDelegador"],
    ],
    autoridad: disposicion(
      "Parte 3 - Disposición del suministrador principal",
      "Suministrador Principal",
    ),
  },
};

describe.each(TIPOS)("%s", (tipo) => {
  it.each(PESTANAS)("en la pestaña %s salen sus campos, con sus nombres y en su orden", (p) => {
    expect(pares(pintar(datos(tipo, p)))).toEqual(ESPERADOS[tipo][p]);
  });

  it("no falta ninguno de los campos que da el servidor, ni una casilla marcada", () => {
    for (const p of PESTANAS) {
      const campos = camposDe(tipo, p);
      expect(campos).not.toEqual([]);
      const antes = pintar(datos(tipo, p));
      for (const campo of campos) {
        const cambiado = esCasilla(campo) ? true : "Otro valor";
        expect(pintar(datos(tipo, p, { [campo]: cambiado })), `${p}.${campo}`).not.toBe(antes);
      }
    }
  });

  it("lo nulo y lo vacío salen como «N/A», y el esquema lo admite", () => {
    for (const p of PESTANAS) {
      const textos = camposDe(tipo, p).filter((campo) => !esCasilla(campo));
      for (const vacio of [null, "", " \r\n"]) {
        const html = pintar(
          datos(tipo, p, Object.fromEntries(textos.map((campo) => [campo, vacio]))),
        );
        expect(pares(html).filter(([, v]) => v === "N/A")).toHaveLength(textos.length);
      }
    }
  });
});

it("cada casilla marcada dice «Sí», y las demás, «No»", () => {
  const html = pintar(datos("PC", "motivos", { incidenciaFiabilidad: true }));
  expect(pares(html).filter(([, v]) => v === "Sí")).toEqual([["Fiabilidad", "Sí"]]);
  const firmas = pares(pintar(datos("CD_CA_SUB", "aprobacion", { aplicaRespDisenio: true })));
  expect(firmas.filter(([nombre]) => nombre === "Aplica").map(([, v]) => v)).toEqual([
    "No",
    "Sí",
    "No",
  ]);
});

it.each([
  ["PC", "motivos", "incidenciaCoste", "(a) Coste", ["Aumentará", "Disminuirá", "No Variará"]],
  ["PC_SUB", "motivos", "incidenciaPlazo", "(b) Plazo", ["Aumentará", "Disminuirá", "No Variará"]],
  ["PC", "motivos", "impactoClasificacion", "8. Clasificación", ["Mayor", "Menor"]],
  [
    "PC",
    "motivos",
    "cambioAfectaAMaterial",
    "9. El cambio afecta a",
    ["Material ya entregado", "Material por entregar"],
  ],
  ["PC", "autoridad", "decisionFinal", "Decisión", ["Aprobado", "No aprobado"]],
  ["CD_CA", "motivos", "impactoCoste", "Coste", ["Aumentará", "Disminuirá", "No Variará"]],
  ["CD_CA_SUB", "motivos", "clasificacionNc", "NC Considerada", ["Mayor", "Menor"]],
  [
    "CD_CA_SUB",
    "autoridad",
    "decisionFinal",
    "Decisión (Suministrador Principal)",
    ["Aprobado", "No aprobado"],
  ],
] as const)(
  "%s, %s.%s: reconoce sus opciones en mayúsculas y minúsculas, y ninguna otra",
  (tipo, pestana, campo, etiqueta, opciones) => {
    for (const opcion of opciones) {
      for (const guardado of [opcion, opcion.toUpperCase(), opcion.toLowerCase()]) {
        expect(valor(datos(tipo, pestana, { [campo]: guardado }), etiqueta)).toBe(opcion);
      }
      const casi = `${opcion} `;
      expect(valor(datos(tipo, pestana, { [campo]: casi }), etiqueta)).toBe(sinOpcion(casi));
    }
  },
);

it("abre la pestaña del estado, y solo esa está elegida", () => {
  const NOMBRES = [
    "General",
    "Detalle y descripción",
    "Motivos",
    "Aprobación del suministrador",
    "RAC",
    "Autoridad competente",
  ];
  for (const [i, p] of PESTANAS.entries()) {
    const botones = [...pintar(datos("PC", p)).matchAll(/<button[^>]*role="tab"[^>]*>[^<]*/g)];
    expect(botones.map(([boton]) => texto(boton))).toEqual(NOMBRES);
    const elegidas = botones.filter(([boton]) => boton.includes('aria-selected="true"'));
    expect(elegidas.map(([boton]) => texto(boton))).toEqual([NOMBRES[i]]);
    expect(elegidas[0]?.[0]).toContain('tabindex="0"');
  }
});

it("avisa de que no hay nada guardado y del rechazo de Calidad, solo cuando toca", () => {
  const SIN_GUARDAR = "Todavía no hay datos guardados.";
  const normal = texto(pintar(datos("PC", "general")));
  expect(normal).not.toContain(SIN_GUARDAR);
  expect(normal).not.toContain("Rechazado por Calidad");
  expect(texto(pintar(datos("PC", "general", {}, { guardados: false })))).toContain(
    `${SIN_GUARDAR} Los valores de «General» son una propuesta que calcula la aplicación.`,
  );
  for (const [rechazoCalidad, sale] of [
    ["<b>Falta</b>\nel plano", "&lt;b&gt;Falta&lt;/b&gt;\nel plano"],
    ["", "N/A"],
  ] as const) {
    expect(texto(pintar(datos("PC", "rac", {}, { rechazoCalidad })))).toContain(
      `Rechazado por Calidad: ${sale}`,
    );
  }
});

it("mientras falta el coste, los motivos de una concesión o desviación están sin contestar", () => {
  for (const [tipo, de] of [
    ["CD_CA", "suministrador"],
    ["CD_CA_SUB", "sub-suministrador"],
  ] as const) {
    for (const impactoCoste of [null, ""]) {
      const d = datos(tipo, "motivos", {
        impactoCoste,
        clasificacionNc: "MAYOR",
        esAutoridadDiseno: null,
      });
      expect(valor(d, "Coste")).toBe("N/A");
      expect(valor(d, "NC Considerada")).toBe(sinOpcion("MAYOR"));
      expect(valor(d, `El ${de} es la Autoridad de Diseño`)).toBe("Sin contestar");
    }
  }
});
