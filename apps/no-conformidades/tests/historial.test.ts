import { expect, it } from "vitest";
import {
  type FilaAccion,
  type FilaNc,
  type FilaNcAuditoria,
  type FilaTarea,
  textoHistorialAccion,
  textoHistorialAccionAuditoria,
  textoHistorialNc,
  textoHistorialNcAuditoria,
  textoHistorialReplanificacion,
  textoHistorialTarea,
  textoHistorialTareaAuditoria,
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
  idaccioncorrectiva: 71,
  idnoconformidad: 7,
  naccion: 1,
  accioncorrectiva: "Acción",
  fechaaccioncorrectiva: "2026-03-05T09:08:07",
  estado: "ACTIVA",
  fechainicialminima: "2026-03-06T00:00:00",
  fechafinalultima: null,
  fechafinprevistaultima: "2026-04-01",
  notas: "",
  responsable: "prueba01",
};

it("una acción correctiva lleva los suyos, y una fecha con hora, la hora", () => {
  expect(textoHistorialAccion(null, ACCION)).toBe(
    [
      "",
      "Alta de Acción Correctiva",
      "IDAccionCorrectiva:71",
      "IDNoConformidad:7",
      "NAccion:1",
      "AccionCorrectiva:Acción",
      "FechaAccionCorrectiva:05/03/2026 9:08:07",
      "ESTADO:ACTIVA",
      "FechaInicialMinima:06/03/2026",
      "FechaFinalUltima:NULL",
      "FechaFinPrevistaUltima:01/04/2026",
      "Notas:NULL",
      "Responsable:prueba01",
    ].join("\r\n"),
  );
  expect(textoHistorialAccion(ACCION, { ...ACCION, notas: "Nota" })).toBe(
    "\r\nEdición de Acción Correctiva\r\nNotas_Inicial:NULL|Notas_Final:Nota",
  );
});

it("una tarea lleva los suyos", () => {
  const tarea: FilaTarea = {
    idaccionrealizada: 711,
    idaccioncorrectiva: 71,
    naccion: 2,
    accionrealizada: "Tarea",
    fechaaccionrealizada: "2026-03-05T19:08:07",
    fechainicio: "2026-03-06T00:00:00",
    fechafinprevista: "2026-04-01T00:00:00",
    fechafinreal: null,
    estado: "ACTIVA",
    notas: "Nota",
    responsable: null,
  };
  expect(textoHistorialTarea(null, tarea)).toBe(
    [
      "",
      "Alta de Acción Realizada",
      "IDAccionRealizada:711",
      "IDAccionCorrectiva:71",
      "NAccion:2",
      "AccionRealizada:Tarea",
      "FechaAccionRealizada:05/03/2026 19:08:07",
      "FechaInicio:06/03/2026",
      "FechaFinPrevista:01/04/2026",
      "FechaFinReal:NULL",
      "Estado:ACTIVA",
      "Notas:Nota",
      "Responsable:NULL",
    ].join("\r\n"),
  );
  expect(textoHistorialTarea(tarea, { ...tarea, fechafinreal: "2026-03-30" })).toBe(
    "\r\nEdición de Acción Realizada\r\nFechaFinReal_Inicial:NULL|FechaFinReal_Final:30/03/2026",
  );
});

it("una replanificación lleva la fecha de antes, la nueva y el motivo, con sus nombres del Access", () => {
  expect(
    textoHistorialReplanificacion({
      fechaprevistaalinicio: "2026-04-01",
      fechaprevistareplanificada: "2026-05-10",
      observaciones: "Motivo de prueba",
    }),
  ).toBe(
    [
      "",
      "Alta de Replanificación",
      "FechaPrevistaAlInicio:01/04/2026",
      "FechaPrevistaReplanificada:10/05/2026",
      "Observaciones:Motivo de prueba",
    ].join("\r\n"),
  );
});

it("la eliminación lleva todos los campos de lo borrado, como un alta", () => {
  const alta = textoHistorialAccion(null, ACCION);
  expect(textoHistorialAccion(null, ACCION, "Eliminación")).toBe(
    alta.replace("Alta de Acción Correctiva", "Eliminación de Acción Correctiva"),
  );
});

it("el de una NC de auditoría lleva sus campos, en su orden, y siempre dice «No Conformidad»", () => {
  const nc: FilaNcAuditoria = {
    id: 7,
    idauditoria: 2,
    fechaapertura: "2026-03-05",
    numero: "3",
    descripcion: "Descripción",
    causaraiz: "Causa",
    accioncorrectiva: null,
    correccion: null,
    fechacierre: null,
    fprevcierre: "2026-12-31",
    responsableimplantacion: "Persona Prueba03",
    requierecontroleficacia: "No",
    controleficacia: null,
    fechacontroleficacia: null,
    fechaprevistacontroleficacia: null,
    resultadocontroleficacia: null,
    conformecontroleficacia: null,
    requiereaccioncorrectiva: "Sí",
    motivonoaccioncorrectiva: null,
    tipo: "OB",
    puntonorma: "4.2",
    estado: "REGISTRADA",
    borrado: 0,
    motivoborrado: null,
    notas: null,
    cerrada: "Sí",
    motivonorequierecontroleficacia: "Motivo",
  };
  expect(textoHistorialNcAuditoria(null, nc)).toBe(
    [
      "",
      "Alta de No Conformidad",
      "ID:7",
      "IDAuditoria:2",
      "FechaApertura:05/03/2026",
      "Numero:3",
      "DESCRIPCION:Descripción",
      "CAUSARAIZ:Causa",
      "ACCIONCORRECTIVA:NULL",
      "CORRECCION:NULL",
      "FECHACIERRE:NULL",
      "FPREVCIERRE:31/12/2026",
      "RESPONSABLEIMPLANTACION:Persona Prueba03",
      "RequiereControlEficacia:No",
      "ControlEficacia:NULL",
      "FechaControlEficacia:NULL",
      "FechaPrevistaControlEficacia:NULL",
      "ResultadoControlEficacia:NULL",
      "ConformeControlEficacia:NULL",
      "RequiereAccionCorrectiva:Sí",
      "MotivoNoAccionCorrectiva:NULL",
      "Tipo:OB",
      "PuntoNorma:4.2",
      "ESTADO:REGISTRADA",
      "Borrado:Falso",
      "MotivoBorrado:NULL",
      "Notas:NULL",
      "Cerrada:Sí",
      "MotivoNoRequiereControlEficacia:Motivo",
    ].join("\r\n"),
  );
  expect(textoHistorialNcAuditoria(nc, { ...nc, tipo: "NC", numero: "1" })).toBe(
    "\r\nEdición de No Conformidad\r\nNumero_Inicial:3|Numero_Final:1\r\nTipo_Inicial:OB|Tipo_Final:NC",
  );
});

it("los de una acción y una tarea de auditoría llevan los suyos, con sus nombres y en su orden", () => {
  expect(textoHistorialAccionAuditoria(null, { ...ACCION, fechaaccioncorrectiva: null })).toBe(
    [
      "",
      "Alta de Acción Correctiva",
      "IDAccionCorrectiva:71",
      "ID:7",
      "NAccion:1",
      "AccionCorrectiva:Acción",
      "FechaAccionCorrectiva:NULL",
      "ESTADO:ACTIVA",
      "FechaInicialMinima:06/03/2026",
      "FechaFinalUltima:NULL",
      "Notas:NULL",
      "Responsable:prueba01",
      "FechaFinPrevistaUltima:01/04/2026",
    ].join("\r\n"),
  );
  const tarea: FilaTarea = {
    idaccionrealizada: 711,
    idaccioncorrectiva: 71,
    naccion: 2,
    accionrealizada: "Tarea",
    fechaaccionrealizada: null,
    fechainicio: null,
    fechafinprevista: null,
    fechafinreal: null,
    estado: "REGISTRADA",
    notas: null,
    responsable: null,
  };
  expect(textoHistorialTareaAuditoria(tarea, { ...tarea, notas: "Nota", estado: "ACTIVA" })).toBe(
    "\r\nEdición de Acción Realizada\r\nESTADO_Inicial:REGISTRADA|ESTADO_Final:ACTIVA\r\nNotas_Inicial:NULL|Notas_Final:Nota",
  );
  // Lo que se borra, como un alta.
  for (const [eliminada, alta] of [
    [
      textoHistorialAccionAuditoria(null, ACCION, "Eliminación"),
      textoHistorialAccionAuditoria(null, ACCION),
    ],
    [
      textoHistorialTareaAuditoria(null, tarea, "Eliminación"),
      textoHistorialTareaAuditoria(null, tarea),
    ],
  ]) {
    expect(eliminada).toBe(alta?.replace("Alta de", "Eliminación de"));
  }
});
