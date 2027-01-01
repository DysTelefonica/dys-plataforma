import { expect, it } from "vitest";
import { partesCompletas } from "../src/server/completitud.js";

/** Every text here is required. The stored rows have more fields, which do not count. */
const PC = {
  general: {
    refContratoInspeccionOficial: "C-1",
    referencia: "R-1",
    denominacionContrato: "Contrato",
    nombreDir: "Suministrador Prueba A",
    objetoContrato: "Objeto",
  },
  detalle: { descripcionMaterialAfectado: "Material", descripcionPropuestaCambio: "Cambio" },
  motivos: {
    incidenciaCoste: "Aumentará",
    incidenciaPlazo: "No Variará",
    impactoClasificacion: "MENOR",
    cambioAfectaAMaterial: "Material por entregar",
    motivoOtros: true,
    motivoOtrosDetalle: "Detalle",
  },
  aprobacion: { firmaOficinaTecnicaNombre: "Firma 1", firmaRepresentanteNombre: "Firma 2" },
  rac: { racCodigo: "RAC-1", racNombre: "Persona Prueba09" },
};
const CD_CA = {
  general: { numContrato: "C-1", refSuministrador: "R-1", suministradorNombreDir: "Prueba A" },
  detalle: { identificacionMaterial: "Material", causaNc: "Causa", descripcionImpactoNc: "Nada" },
  motivos: { impactoCoste: "DISMINUIRÁ", clasificacionNc: "MAYOR" },
  aprobacion: {
    firmaAprobacionRespIngenieriaNombre: "Firma 1",
    firmaAprobacionRespCalidadNombre: "Firma 2",
  },
  rac: PC.rac,
};
const GENERAL_SUB = {
  refSubsuministrador: "R-1",
  suministradorPrincipalNombreDir: "Suministrador Prueba A",
  subsuministradorNombreDir: "Subcontratista Prueba C",
};
const TIPOS = { PC, PC_SUB: PC, CD_CA, CD_CA_SUB: { ...CD_CA, general: GENERAL_SUB } };
type Tipo = keyof typeof TIPOS;
type Pestana = keyof typeof PC;
const PESTANAS = Object.keys(PC) as Pestana[];

const TODAS = { general: true, tecnica: true, aprobacion: true, rac: true };
const NINGUNA = { general: false, tecnica: false, aprobacion: false, rac: false };
const partes = (tipo: Tipo, pestana: Pestana, cambios: object, guardados = true) => {
  const datos = TIPOS[tipo];
  const cambiada = { ...datos[pestana], ...cambios };
  return partesCompletas({ ...datos, tipo, guardados, [pestana]: cambiada } as never);
};

it.each(Object.keys(TIPOS) as Tipo[])(
  "%s: cada parte exige sus campos, y sin fila guardada no hay ninguna completa",
  (tipo) => {
    expect(partes(tipo, "rac", {})).toEqual(TODAS);
    expect(partes(tipo, "rac", {}, false)).toEqual(NINGUNA);
    for (const pestana of PESTANAS) {
      const parte = pestana === "detalle" || pestana === "motivos" ? "tecnica" : pestana;
      for (const [campo, valor] of Object.entries(TIPOS[tipo][pestana])) {
        if (valor === true) continue;
        for (const vacio of [null, "", "   "])
          expect(partes(tipo, pestana, { [campo]: vacio }), campo).toEqual({
            ...TODAS,
            [parte]: false,
          });
      }
    }
  },
);

it("sin datos no hay ninguna completa, y un salto de línea cuenta como texto, igual que en el Access", () => {
  expect(partesCompletas()).toEqual(NINGUNA);
  expect(partes("PC", "rac", { racCodigo: "\r\n" }).rac).toBe(true);
});

const VARIACION = ["AUMENTARÁ", "disminuirá", " No Variará "];
it.each([
  ["PC", "incidenciaCoste", VARIACION],
  ["PC_SUB", "incidenciaPlazo", VARIACION],
  ["PC", "impactoClasificacion", ["Mayor", " menor "]],
  ["PC_SUB", "cambioAfectaAMaterial", ["Material ya entregado", " MATERIAL POR ENTREGAR"]],
  ["CD_CA", "impactoCoste", VARIACION],
  ["CD_CA_SUB", "clasificacionNc", ["mayor", " Menor "]],
] as const)("%s: %s solo vale con una opción del Access", (tipo, campo, validas) => {
  const vale = (valor: string) => partes(tipo, "motivos", { [campo]: valor }).tecnica;
  expect(validas.map(vale)).toEqual(validas.map(() => true));
  expect(["AUMENTARA", "Otro", `${validas[0]}\n`].map(vale)).toEqual([false, false, false]);
});

it.each(["PC", "PC_SUB"] as const)("%s: vale cualquier motivo, pero hace falta uno", (tipo) => {
  const con = (motivo: string) =>
    partes(tipo, "motivos", { motivoOtros: false, motivoOtrosDetalle: null, [motivo]: true })
      .tecnica;
  for (const motivo of [
    "motivoCorregirDeficiencias",
    "motivoMejorarCapacidad",
    "motivoAumentarNacionalizacion",
    "motivoMejorarSeguridad",
    "motivoMejorarFiabilidad",
    "motivoMejorarCosteEficacia",
  ])
    expect(con(motivo), motivo).toBe(true);
  expect(con("incidenciaSeguridad")).toBeFalsy();
});

it.each(["PC", "PC_SUB"] as const)("%s: «Otros» sin detalle no vale ni con otro motivo", (tipo) => {
  const cambios = { motivoCorregirDeficiencias: true, motivoOtrosDetalle: " " };
  expect(partes(tipo, "motivos", cambios).tecnica).toBe(false);
});
