import { type Kysely, sql } from "kysely";
import { exigirReplica } from "./migrator.js";

/**
 * Synthetic seed for disposable databases created with `db:migrate:replica`.
 * Every name, code and comment is invented; no real person, supplier or expediente appears.
 *
 * Catalogs without identity (`tbestados`, `tbtransiciones`) carry ONLY provisional placeholder
 * rows for disposable tests/UAT (numbering 1..9 from `modEnumeradores.bas` at certified commit
 * 26be0a2 and the documented 1..8 <-> 9 rejection transitions from
 * `deploy/2026-007/a2w_condor-rechazo-unico.sql`). They are not a copy of the certified
 * production catalog and must be replaced once SANEAMENTO provides the certified rows;
 * `descripcion` is intentionally left null.
 */

type Fila = Record<string, string | number | null>;

const ESTADOS: readonly Fila[] = [
  {
    idestado: 1,
    nombreestado: "PRE-REGISTRO",
    descripcion: null,
    esestadoinicial: -1,
    esestadofinal: 0,
    orden: 10,
  },
  {
    idestado: 2,
    nombreestado: "REGISTRO",
    descripcion: null,
    esestadoinicial: 0,
    esestadofinal: 0,
    orden: 20,
  },
  {
    idestado: 3,
    nombreestado: "DESARROLLO TÉCNICO",
    descripcion: null,
    esestadoinicial: 0,
    esestadofinal: 0,
    orden: 30,
  },
  {
    idestado: 4,
    nombreestado: "MODIFICACIÓN",
    descripcion: null,
    esestadoinicial: 0,
    esestadofinal: 0,
    orden: 40,
  },
  {
    idestado: 5,
    nombreestado: "VALIDACIÓN",
    descripcion: null,
    esestadoinicial: 0,
    esestadofinal: 0,
    orden: 50,
  },
  {
    idestado: 6,
    nombreestado: "REVISIÓN",
    descripcion: null,
    esestadoinicial: 0,
    esestadofinal: 0,
    orden: 60,
  },
  {
    idestado: 7,
    nombreestado: "FORMALIZACIÓN",
    descripcion: null,
    esestadoinicial: 0,
    esestadofinal: 0,
    orden: 70,
  },
  {
    idestado: 8,
    nombreestado: "APROBADA",
    descripcion: null,
    esestadoinicial: 0,
    esestadofinal: -1,
    orden: 80,
  },
  {
    idestado: 9,
    nombreestado: "Rechazado",
    descripcion: null,
    esestadoinicial: 0,
    esestadofinal: 0,
    orden: 90,
  },
];

/** Only the documented 1..8 <-> 9 rejection transitions (rol Calidad; a2w_condor-rechazo-unico.sql). */
const TRANSICIONES: readonly Fila[] = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((origen): Fila[] => [
  {
    idtransicion: 1100 + origen,
    idestadoorigen: origen,
    idestadodestino: 9,
    rolrequerido: "Calidad",
  },
  {
    idtransicion: 1200 + origen,
    idestadoorigen: 9,
    idestadodestino: origen,
    rolrequerido: "Calidad",
  },
]);

const APLICACIONES: readonly Fila[] = [
  { idaplicacion: 23, nombreaplicacion: "Condor", nombrecorto: "condor" },
];

const USUARIOS: readonly Fila[] = [
  {
    id: 900001,
    correousuario: "prueba01@example.invalid",
    nombre: "Persona Prueba01",
    usuariored: "PRUEBA01",
  },
  {
    id: 900002,
    correousuario: "prueba02@example.invalid",
    nombre: "Persona Prueba02",
    usuariored: "PRUEBA02",
  },
  {
    id: 900003,
    correousuario: "prueba03@example.invalid",
    nombre: "Persona Prueba03",
    usuariored: "PRUEBA03",
  },
  {
    id: 900004,
    correousuario: "prueba04@example.invalid",
    nombre: "Persona Prueba04",
    usuariored: "PRUEBA04",
  },
];

const PERMISOS: readonly Fila[] = [
  {
    correousuario: "prueba01@example.invalid",
    idaplicacion: 23,
    esusuarioadministrador: "Sí",
    esusuariocalidad: "No",
    esusuarioeconomia: "No",
    esusuariosecretaria: "No",
    esusuariotecnico: "No",
    esusuariosinacceso: "No",
    esusuariocalidadavisos: "No",
  },
  {
    correousuario: "prueba02@example.invalid",
    idaplicacion: 23,
    esusuarioadministrador: "No",
    esusuariocalidad: "Sí",
    esusuarioeconomia: "No",
    esusuariosecretaria: "No",
    esusuariotecnico: "No",
    esusuariosinacceso: "No",
    esusuariocalidadavisos: "No",
  },
  {
    correousuario: "prueba03@example.invalid",
    idaplicacion: 23,
    esusuarioadministrador: "No",
    esusuariocalidad: "No",
    esusuarioeconomia: "No",
    esusuariosecretaria: "No",
    esusuariotecnico: "Sí",
    esusuariosinacceso: "No",
    esusuariocalidadavisos: "No",
  },
  {
    correousuario: "prueba04@example.invalid",
    idaplicacion: 23,
    esusuarioadministrador: "No",
    esusuariocalidad: "No",
    esusuarioeconomia: "No",
    esusuariosecretaria: "No",
    esusuariotecnico: "Sí",
    esusuariosinacceso: "No",
    esusuariocalidadavisos: "No",
  },
];

const EXPEDIENTES: readonly Fila[] = [
  {
    idexpediente: 412,
    codexp: "EXP-2026-0412",
    nemotecnico: "NEMO-PRUEBA-412",
    titulo: "Suministro de conectores de alimentación (datos inventados)",
    pecal: "Sí",
    idresponsablecalidad: 900002,
    estado: "En curso",
  },
  {
    idexpediente: 398,
    codexp: "EXP-2026-0398",
    nemotecnico: "NEMO-PRUEBA-398",
    titulo: "Unidades de telecontrol (datos inventados)",
    pecal: "Sí",
    idresponsablecalidad: 900002,
    estado: "En curso",
  },
  {
    idexpediente: 210,
    codexp: "EXP-2026-0210",
    nemotecnico: "NEMO-PRUEBA-210",
    titulo: "Placas de control (datos inventados)",
    pecal: "No",
    idresponsablecalidad: 900004,
    estado: "En curso",
  },
  {
    idexpediente: 305,
    codexp: "EXP-2026-0305",
    nemotecnico: "NEMO-PRUEBA-305",
    titulo: "Cableado auxiliar (datos inventados)",
    pecal: "Sí",
    idresponsablecalidad: 900002,
    estado: "Cerrado",
  },
];

const SUMINISTRADORES: readonly Fila[] = [
  { idsuministrador: 1, nombre: "Suministrador Prueba A", cif: "A00000001", nemotecnico: "SUM-A" },
  { idsuministrador: 2, nombre: "Suministrador Prueba B", cif: "B00000002", nemotecnico: "SUM-B" },
  { idsuministrador: 3, nombre: "Subcontratista Prueba C", cif: "C00000003", nemotecnico: "SUB-C" },
  { idsuministrador: 4, nombre: "Subcontratista Prueba D", cif: "D00000004", nemotecnico: "SUB-D" },
];

const EXPEDIENTES_SUMINISTRADORES: readonly Fila[] = [
  {
    idexpedientesuministrador: 1,
    idexpediente: 412,
    idsuministrador: 1,
    contratistaprincipal: "Sí",
    subcontratista: "No",
  },
  {
    idexpedientesuministrador: 2,
    idexpediente: 412,
    idsuministrador: 3,
    contratistaprincipal: "No",
    subcontratista: "Sí",
  },
  {
    idexpedientesuministrador: 3,
    idexpediente: 398,
    idsuministrador: 2,
    contratistaprincipal: "Sí",
    subcontratista: "No",
  },
  {
    idexpedientesuministrador: 4,
    idexpediente: 210,
    idsuministrador: 4,
    contratistaprincipal: "No",
    subcontratista: "Sí",
  },
  {
    idexpedientesuministrador: 5,
    idexpediente: 305,
    idsuministrador: 1,
    contratistaprincipal: "Sí",
    subcontratista: "No",
  },
];

const EXPEDIENTES_RESPONSABLES: readonly Fila[] = [
  {
    idexpedienteresponsable: 1,
    idexpediente: 412,
    idusuario: 900003,
    esjefeproyecto: "Sí",
    correosiempre: "No",
    espreventa: "No",
  },
  {
    idexpedienteresponsable: 2,
    idexpediente: 398,
    idusuario: 900003,
    esjefeproyecto: "Sí",
    correosiempre: "No",
    espreventa: "No",
  },
  {
    idexpedienteresponsable: 3,
    idexpediente: 210,
    idusuario: 900001,
    esjefeproyecto: "Sí",
    correosiempre: "No",
    espreventa: "No",
  },
  {
    idexpedienteresponsable: 4,
    idexpediente: 305,
    idusuario: 900004,
    esjefeproyecto: "Sí",
    correosiempre: "No",
    espreventa: "No",
  },
];

const NO_CONFORMIDADES: readonly Fila[] = [
  {
    idnoconformidad: 41,
    codigonoconformidad: "NC-2026-0041",
    expediente: "EXP-2026-0412",
    esnoconformidad: -1,
    borrado: 0,
    requiereacr: 0,
    descripcion: "No conformidad de prueba asociada a una solicitud (datos inventados).",
  },
];

const SOLICITUDES: readonly Fila[] = [
  {
    idsolicitud: 1001,
    idexpediente: 412,
    tiposolicitud: "PC",
    codigosolicitud: "PC-2026-0142",
    idncasociada: 41,
    idestadointerno: 2,
    fechacreacion: "2026-11-20 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: "2026-12-21 10:00:00",
    usuariomodificacion: "Persona Prueba02",
    revisioncalidadestado: "PENDIENTE",
    revisioncalidadcomentarios: null,
  },
  {
    idsolicitud: 1002,
    idexpediente: 398,
    tiposolicitud: "CD_CA",
    codigosolicitud: "CDCA-2026-0089",
    idncasociada: null,
    idestadointerno: 5,
    fechacreacion: "2026-11-10 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: "2026-12-16 12:00:00",
    usuariomodificacion: "Persona Prueba03",
    revisioncalidadestado: "APROBADO",
    revisioncalidadcomentarios: "Revisión de calidad conforme (datos inventados).",
  },
  {
    idsolicitud: 1003,
    idexpediente: 412,
    tiposolicitud: "PC_SUB",
    codigosolicitud: "PCSUB-2026-0031",
    idncasociada: null,
    idestadointerno: 3,
    fechacreacion: "2026-12-20 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: "2026-12-27 09:00:00",
    usuariomodificacion: "Persona Prueba03",
    revisioncalidadestado: "PENDIENTE",
    revisioncalidadcomentarios: null,
  },
  {
    idsolicitud: 1004,
    idexpediente: 210,
    tiposolicitud: "CD_CA_SUB",
    codigosolicitud: "CDCASUB-2026-0019",
    idncasociada: null,
    idestadointerno: 4,
    fechacreacion: "2026-12-01 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: "2026-12-24 09:00:00",
    usuariomodificacion: "Persona Prueba01",
    revisioncalidadestado: "RECHAZADO",
    revisioncalidadcomentarios: "Se devuelve a subsanación técnica (datos inventados).",
  },
  {
    idsolicitud: 1005,
    idexpediente: 305,
    tiposolicitud: "PC",
    codigosolicitud: "PC-2026-0118",
    idncasociada: null,
    idestadointerno: 8,
    fechacreacion: "2026-10-05 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: "2026-12-30 09:00:00",
    usuariomodificacion: "Persona Prueba02",
    revisioncalidadestado: "APROBADO",
    revisioncalidadcomentarios: "Cerrada con documento firmado (datos inventados).",
  },
  {
    idsolicitud: 1006,
    idexpediente: 398,
    tiposolicitud: "CD_CA",
    codigosolicitud: "CDCA-2026-0074",
    idncasociada: null,
    idestadointerno: 9,
    fechacreacion: "2026-10-20 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: "2026-12-28 09:00:00",
    usuariomodificacion: "Persona Prueba02",
    revisioncalidadestado: "PENDIENTE",
    revisioncalidadcomentarios: null,
  },
];

const DATOS_PC: readonly Fila[] = [
  {
    iddatospc: 1,
    idsolicitud: 1001,
    refcontratoinspeccionoficial: "CIO-PRUEBA-1",
    refsuministrador: "SUM-A",
    denominacioncontrato: "Suministro de conectores (datos inventados)",
    objetocontrato: "Conector de alimentación serie B",
    descripcionmaterialafectado: "Conector de alimentación serie B",
    descripcionpropuestacambio: "Modificación del conector de alimentación serie B",
    decisionfinal: null,
  },
  {
    iddatospc: 2,
    idsolicitud: 1005,
    refcontratoinspeccionoficial: "CIO-PRUEBA-5",
    refsuministrador: "SUM-A",
    denominacioncontrato: "Cableado auxiliar (datos inventados)",
    objetocontrato: "Lote de cableado auxiliar",
    descripcionmaterialafectado: "Cableado auxiliar",
    descripcionpropuestacambio: "Lote de cableado auxiliar",
    decisionfinal: "APROBADO",
  },
];

const DATOS_PC_SUB: readonly Fila[] = [
  {
    iddatospcsub: 1,
    idsolicitud: 1003,
    refcontratoinspeccionoficial: "CIO-PRUEBA-3",
    refsubsuministrador: "SUB-C",
    denominacioncontrato: "Carcasa exterior (datos inventados)",
    objetocontrato: "Tolerancia mecánica de la carcasa",
    descripcionmaterialafectado: "Carcasa exterior",
    descripcionpropuestacambio: "Tolerancia mecánica de la carcasa exterior",
    decisionfinal: null,
  },
];

const DATOS_CDCA: readonly Fila[] = [
  {
    iddatoscdca: 1,
    idsolicitud: 1002,
    numcontrato: "CTO-PRUEBA-2",
    refsuministrador: "SUM-B",
    identificacionmaterial: "Unidad de telecontrol",
    causanc: "Cambio de versión de firmware",
    descripcionimpactonc: "Actualización de firmware de la unidad de telecontrol",
    decisionfinal: null,
  },
  {
    iddatoscdca: 2,
    idsolicitud: 1006,
    numcontrato: "CTO-PRUEBA-6",
    refsuministrador: "SUM-B",
    identificacionmaterial: "Embalaje de transporte",
    causanc: "Cambio de embalaje de transporte",
    descripcionimpactonc: "Sustitución del embalaje de transporte",
    decisionfinal: "NO APROBADO",
  },
];

const DATOS_CDCA_SUB: readonly Fila[] = [
  {
    iddatoscdcasub: 1,
    idsolicitud: 1004,
    refsuministrador: "SUM-B",
    refsubsuministrador: "SUB-D",
    identificacionmaterial: "Placa de control",
    causanc: "Sustitución del proveedor de la placa de control",
    descripcionimpactonc: "Cambio de proveedor de la placa de control",
    decisionfinal: null,
  },
];

const ADJUNTOS: readonly Fila[] = [
  {
    idadjunto: 1,
    idsolicitud: 1001,
    etapawf: "REGISTRO",
    nombrearchivo: "pc-0142-propuesta.pdf",
    fechasubida: "2026-11-21 10:00:00",
    usuariosubida: "Persona Prueba02",
    descripcion: "Propuesta inicial (documento inventado)",
    tipoaccion: "ALTA",
  },
  {
    idadjunto: 2,
    idsolicitud: 1001,
    etapawf: "REGISTRO",
    nombrearchivo: "pc-0142-plano.pdf",
    fechasubida: "2026-11-21 10:05:00",
    usuariosubida: "Persona Prueba02",
    descripcion: "Plano de referencia (documento inventado)",
    tipoaccion: "ALTA",
  },
  {
    idadjunto: 3,
    idsolicitud: 1002,
    etapawf: "VALIDACIÓN",
    nombrearchivo: "cdca-0089-informe.pdf",
    fechasubida: "2026-12-16 12:00:00",
    usuariosubida: "Persona Prueba03",
    descripcion: "Informe de impacto (documento inventado)",
    tipoaccion: "ALTA",
  },
  {
    idadjunto: 4,
    idsolicitud: 1004,
    etapawf: "MODIFICACIÓN",
    nombrearchivo: "cdcasub-0019-plano.pdf",
    fechasubida: "2026-12-24 09:00:00",
    usuariosubida: "Persona Prueba01",
    descripcion: "Plano actualizado (documento inventado)",
    tipoaccion: "SUBSANACIÓN",
  },
  {
    idadjunto: 5,
    idsolicitud: 1005,
    etapawf: "FORMALIZACIÓN",
    nombrearchivo: "pc-0118-cierre-firmado.pdf",
    fechasubida: "2026-12-30 09:00:00",
    usuariosubida: "Persona Prueba02",
    descripcion: "Documento de cierre firmado (documento inventado)",
    tipoaccion: "CIERRE",
  },
];

const LOG_ESTADOS: readonly Fila[] = [
  {
    idlogestado: 1,
    idsolicitud: 1001,
    idestadoanterior: 1,
    idestadonuevo: 2,
    fechatransicion: "2026-12-21 10:00:00",
    usuariotransicion: "Persona Prueba02",
  },
  {
    idlogestado: 2,
    idsolicitud: 1002,
    idestadoanterior: 1,
    idestadonuevo: 2,
    fechatransicion: "2026-11-12 09:00:00",
    usuariotransicion: "Persona Prueba02",
  },
  {
    idlogestado: 3,
    idsolicitud: 1002,
    idestadoanterior: 2,
    idestadonuevo: 3,
    fechatransicion: "2026-11-14 09:00:00",
    usuariotransicion: "Persona Prueba02",
  },
  {
    idlogestado: 4,
    idsolicitud: 1002,
    idestadoanterior: 3,
    idestadonuevo: 5,
    fechatransicion: "2026-12-16 12:00:00",
    usuariotransicion: "Persona Prueba03",
  },
  {
    idlogestado: 5,
    idsolicitud: 1003,
    idestadoanterior: 2,
    idestadonuevo: 3,
    fechatransicion: "2026-12-27 09:00:00",
    usuariotransicion: "Persona Prueba02",
  },
  {
    idlogestado: 6,
    idsolicitud: 1004,
    idestadoanterior: 3,
    idestadonuevo: 4,
    fechatransicion: "2026-12-24 09:00:00",
    usuariotransicion: "Persona Prueba01",
  },
  {
    idlogestado: 7,
    idsolicitud: 1005,
    idestadoanterior: 7,
    idestadonuevo: 8,
    fechatransicion: "2026-12-30 09:00:00",
    usuariotransicion: "Persona Prueba02",
  },
  {
    idlogestado: 8,
    idsolicitud: 1006,
    idestadoanterior: 6,
    idestadonuevo: 9,
    fechatransicion: "2026-12-28 09:00:00",
    usuariotransicion: "Persona Prueba02",
  },
];

const RECHAZOS: readonly Fila[] = [
  {
    idrechazo: 1,
    idsolicitud: 1004,
    fecharechazo: "2026-12-24 09:00:00",
    motivoprincipal: "Falta actualizar el plano de la placa",
    areaafectada: "Diseño",
    comentarios: "Se solicita adjuntar el plano actualizado (datos inventados).",
    usuariorechazo: "Persona Prueba01",
    esactivo: -1,
    notassubsanacion: null,
    cambiostecnico: null,
  },
];

const CANCELACIONES: readonly Fila[] = [
  {
    idcancelacion: 1,
    idsolicitud: 1006,
    idestadoanterior: 6,
    motivo: "Rechazado por Calidad en la revisión (datos inventados).",
    fechacancelacion: "2026-12-28 09:00:00",
    usuariocancelacion: "Persona Prueba02",
    fecharehabilitacion: null,
    usuariorehabilitacion: null,
  },
];

const PETICIONES_SUB: readonly Fila[] = [
  {
    idpeticionsub: 1,
    idexpediente: 412,
    idsuministrador: 3,
    tipopeticion: "EVALUACIÓN",
    resultadoevaluacion: "PENDIENTE",
    idsolicitud: 1003,
    fechacreacion: "2026-12-20 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: null,
    usuariomodificacion: null,
  },
  {
    idpeticionsub: 2,
    idexpediente: 210,
    idsuministrador: 4,
    tipopeticion: "EVALUACIÓN",
    resultadoevaluacion: "PENDIENTE",
    idsolicitud: null,
    fechacreacion: "2026-12-22 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: null,
    usuariomodificacion: null,
  },
  {
    idpeticionsub: 3,
    idexpediente: 398,
    idsuministrador: 2,
    tipopeticion: "HOMOLOGACIÓN",
    resultadoevaluacion: "ACEPTADA",
    idsolicitud: null,
    fechacreacion: "2026-12-26 09:00:00",
    usuariocreacion: "Persona Prueba02",
    fechamodificacion: null,
    usuariomodificacion: null,
  },
];

const TABLAS: readonly {
  esquema: string;
  tabla: string;
  filas: readonly Fila[];
  identidad?: string;
}[] = [
  { esquema: "condor_legacy", tabla: "tbestados", filas: ESTADOS },
  { esquema: "condor_legacy", tabla: "tbtransiciones", filas: TRANSICIONES },
  { esquema: "lanzadera_legacy", tabla: "tbaplicaciones", filas: APLICACIONES },
  {
    esquema: "lanzadera_legacy",
    tabla: "tbusuariosaplicaciones",
    filas: USUARIOS,
    identidad: "id",
  },
  { esquema: "lanzadera_legacy", tabla: "tbusuariosaplicacionespermisos", filas: PERMISOS },
  {
    esquema: "expedientes_legacy",
    tabla: "tbexpedientes",
    filas: EXPEDIENTES,
    identidad: "idexpediente",
  },
  { esquema: "expedientes_legacy", tabla: "tbsuministradores", filas: SUMINISTRADORES },
  {
    esquema: "expedientes_legacy",
    tabla: "tbexpedientessuministradores",
    filas: EXPEDIENTES_SUMINISTRADORES,
    identidad: "idexpedientesuministrador",
  },
  {
    esquema: "expedientes_legacy",
    tabla: "tbexpedientesresponsables",
    filas: EXPEDIENTES_RESPONSABLES,
    identidad: "idexpedienteresponsable",
  },
  { esquema: "noconformidades_legacy", tabla: "tbnoconformidades", filas: NO_CONFORMIDADES },
  {
    esquema: "condor_legacy",
    tabla: "tbsolicitudes",
    filas: SOLICITUDES,
    identidad: "idsolicitud",
  },
  { esquema: "condor_legacy", tabla: "tbdatospc", filas: DATOS_PC, identidad: "iddatospc" },
  {
    esquema: "condor_legacy",
    tabla: "tbdatospcsub",
    filas: DATOS_PC_SUB,
    identidad: "iddatospcsub",
  },
  { esquema: "condor_legacy", tabla: "tbdatoscdca", filas: DATOS_CDCA, identidad: "iddatoscdca" },
  {
    esquema: "condor_legacy",
    tabla: "tbdatoscdcasub",
    filas: DATOS_CDCA_SUB,
    identidad: "iddatoscdcasub",
  },
  { esquema: "condor_legacy", tabla: "tbadjuntos", filas: ADJUNTOS, identidad: "idadjunto" },
  { esquema: "condor_legacy", tabla: "tblogestados", filas: LOG_ESTADOS, identidad: "idlogestado" },
  { esquema: "condor_legacy", tabla: "tbrechazos", filas: RECHAZOS, identidad: "idrechazo" },
  {
    esquema: "condor_legacy",
    tabla: "tbcancelaciones",
    filas: CANCELACIONES,
    identidad: "idcancelacion",
  },
  {
    esquema: "condor_legacy",
    tabla: "tbpeticionessub",
    filas: PETICIONES_SUB,
    identidad: "idpeticionsub",
  },
];

async function insertar(
  trx: Kysely<unknown>,
  esquema: string,
  tabla: string,
  filas: readonly Fila[],
): Promise<void> {
  for (const fila of filas) {
    const columnas = Object.keys(fila);
    const valores = columnas.map((columna) => fila[columna] ?? null);
    await sql`
      INSERT INTO ${sql.table(`${esquema}.${tabla}`)} (${sql.join(
        columnas.map((c) => sql.ref(c)),
        sql`, `,
      )})
      VALUES (${sql.join(
        valores.map((v) => sql`${v}`),
        sql`, `,
      )})
      ON CONFLICT DO NOTHING`.execute(trx);
  }
}

/** Aligns identity sequences with seeded rows so later inserts never collide. */
async function adelantarContadores(
  trx: Kysely<unknown>,
  esquema: string,
  tabla: string,
  columna: string,
): Promise<void> {
  const { rows } = await sql<{ secuencia: string | null; maximo: number }>`
    SELECT pg_get_serial_sequence(${`${esquema}.${tabla}`}, ${columna}) AS secuencia,
           coalesce((SELECT max(${sql.ref(columna)})::int FROM ${sql.table(`${esquema}.${tabla}`)}), 0) AS maximo
  `.execute(trx);
  const secuencia = rows[0]?.secuencia;
  const maximo = Number(rows[0]?.maximo ?? 0);
  if (!secuencia || maximo <= 0) return;
  await sql`SELECT setval(${secuencia}::regclass, ${maximo}, true)`.execute(trx);
}

/** Seeds the disposable replica with invented data; refuses on shared or non-replica databases. */
export async function sembrar(db: Kysely<unknown>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await exigirReplica(trx);
    for (const { esquema, tabla, filas, identidad } of TABLAS) {
      await insertar(trx, esquema, tabla, filas);
      if (identidad) await adelantarContadores(trx, esquema, tabla, identidad);
    }
  });
}

export const ESTADOS_SEMILLA = ESTADOS;
export const SOLICITUDES_SEMILLA = SOLICITUDES;
