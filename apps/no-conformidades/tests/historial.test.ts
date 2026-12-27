import { expect, it } from "vitest";
import {
  type FilaAccion,
  type FilaNc,
  textoHistorialAccion,
  textoHistorialNc,
} from "../src/server/historial.js";

const NC: FilaNc = {
  idnoconformidad: 21,
  juridica: "Jurídica Prueba A",
  codigonoconformidad: "NC0021",
  esnoconformidad: -1,
  expediente: "EXP-PRUEBA-01",
  proyecto: null,
  vehiculo: "",
  descripcion: "Uno\r\nDos: a|b",
  causa: "Causa",
  causayanalisraiz: "Raíz",
  entidadresponsable: "Entidad",
  responsabletelefonica: "prueba01",
  fechaapertura: "2026-03-05",
  fechacierre: null,
  fprevcierre: "2026-12-31",
  notas: "Notas",
  borrado: 0,
  requiereacr: -1,
  acr: "Acr",
  motivoborrado: null,
  requierecontroleficacia: "Sí",
  controleficacia: "Control",
  fechacontroleficacia: "2027-01-02",
  fechaprevistacontroleficacia: "2027-01-01",
  resultadocontroleficacia: "Resultado",
  conformecontroleficacia: "No",
  responsablecalidad: "Persona Prueba03",
  idexpediente: 1,
  codexp: "EXP-1",
  nemotecnico: "PRUEBA UNO",
  juridicaexp: "Jurídica Prueba B",
  idtipo: 0,
  detectadopor: "RAC",
  estado: "REGISTRADA",
  cerrada: "Sí",
  idncasociada: 7,
  codigonoconformidadasociada: "NC0007",
  codconcesionasociada: "Concesión",
};

it("el alta lleva todos los campos, en su orden y con su nombre", () => {
  expect(textoHistorialNc(null, NC)).toBe(
    [
      "",
      "Alta de No Conformidad",
      "IDNoConformidad:21",
      "Juridica:Jurídica Prueba A",
      "CodigoNoConformidad:NC0021",
      "EsNoConformidad:Verdadero",
      "EXPEDIENTE:EXP-PRUEBA-01",
      "PROYECTO:NULL",
      "VEHICULO:NULL",
      "DESCRIPCION:Uno\r\nDos: a|b",
      "CAUSA:Causa",
      "CausaYAnalisRaiz:Raíz",
      "ENTIDADRESPONSABLE:Entidad",
      "RESPONSABLETELEFONICA:prueba01",
      "FECHAAPERTURA:05/03/2026",
      "FECHACIERRE:NULL",
      "FPREVCIERRE:31/12/2026",
      "NOTAS:Notas",
      "Borrado:Falso",
      "RequiereACR:Verdadero",
      "ACR:Acr",
      "MotivoBorrado:NULL",
      "RequiereControlEficacia:Sí",
      "ControlEficacia:Control",
      "FechaControlEficacia:02/01/2027",
      "FechaPrevistaControlEficacia:01/01/2027",
      "ResultadoControlEficacia:Resultado",
      "ConformeControlEficacia:No",
      "RESPONSABLECALIDAD:Persona Prueba03",
      "IDExpediente:1",
      "CodExp:EXP-1",
      "Nemotecnico:PRUEBA UNO",
      "JuridicaExp:Jurídica Prueba B",
      "IDTipo:0",
      "DetectadoPor:RAC",
      "ESTADO:REGISTRADA",
      "Cerrada:Sí",
      "IDNCAsociada:7",
      "CodigoNoConformidadAsociada:NC0007",
      "CodConcesionAsociada:Concesión",
    ].join("\r\n"),
  );
});

it("la edición lleva solo lo que cambia, con el valor de antes y el de después", () => {
  const despues = { ...NC, proyecto: "Nuevo", fechaapertura: "2026-04-06", borrado: -1, notas: "" };
  expect(textoHistorialNc(NC, despues)).toBe(
    [
      "",
      "Edición de No Conformidad",
      "PROYECTO_Inicial:NULL|PROYECTO_Final:Nuevo",
      "FECHAAPERTURA_Inicial:05/03/2026|FECHAAPERTURA_Final:06/04/2026",
      "NOTAS_Inicial:Notas|NOTAS_Final:NULL",
      "Borrado_Inicial:Falso|Borrado_Final:Verdadero",
    ].join("\r\n"),
  );
});

it("sin cambios, solo la cabecera; pasar de nulo a vacío no es un cambio", () => {
  expect(textoHistorialNc(NC, { ...NC, proyecto: "", vehiculo: null })).toBe(
    "\r\nEdición de No Conformidad",
  );
});

it("es una observación según la fila de después", () => {
  const observacion = { ...NC, esnoconformidad: 0 };
  expect(textoHistorialNc(null, observacion)).toMatch(/^\r\nAlta de Observación\r\n/);
  expect(textoHistorialNc(NC, observacion)).toBe(
    "\r\nEdición de Observación\r\nEsNoConformidad_Inicial:Verdadero|EsNoConformidad_Final:Falso",
  );
  expect(textoHistorialNc(observacion, NC)).toMatch(/^\r\nEdición de No Conformidad\r\n/);
});

const ACCION: FilaAccion = {
  idaccioncorrectiva: 31,
  idnoconformidad: 21,
  naccion: 2,
  accioncorrectiva: "Acción de prueba",
  fechaaccioncorrectiva: "05/03/2026 9:08:07",
  estado: "FINALIZADA",
  fechainicialminima: "2026-03-06",
  fechafinalultima: "2026-03-07",
  fechafinprevistaultima: "2026-03-08",
  notas: null,
  responsable: "prueba01",
};

it("el alta de una acción lleva sus once campos, en el orden del Access", () => {
  expect(textoHistorialAccion(null, ACCION)).toBe(
    [
      "",
      "Alta de Acción Correctiva",
      "IDAccionCorrectiva:31",
      "IDNoConformidad:21",
      "NAccion:2",
      "AccionCorrectiva:Acción de prueba",
      "FechaAccionCorrectiva:05/03/2026 9:08:07",
      "ESTADO:FINALIZADA",
      "FechaInicialMinima:06/03/2026",
      "FechaFinalUltima:07/03/2026",
      "FechaFinPrevistaUltima:08/03/2026",
      "Notas:NULL",
      "Responsable:prueba01",
    ].join("\r\n"),
  );
});

it("la edición de una acción lleva solo lo que cambia", () => {
  expect(textoHistorialAccion(ACCION, { ...ACCION, notas: "Nota", responsable: "" })).toBe(
    [
      "",
      "Edición de Acción Correctiva",
      "Notas_Inicial:NULL|Notas_Final:Nota",
      "Responsable_Inicial:prueba01|Responsable_Final:NULL",
    ].join("\r\n"),
  );
});
