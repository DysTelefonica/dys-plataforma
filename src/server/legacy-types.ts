import type { ColumnType, Generated } from "kysely";

/** timestamp(0) sin zona: se lee como Date y se escribe como Date o texto ISO. */
type Ts = ColumnType<Date, Date | string, Date | string>;
type Id = Generated<number>;

type Catalogo<Clave extends string, Nombre extends string> = {
  [K in Clave]: Id;
} & { [K in Nombre]: string } & { descripcion: string | null };

export type TbExpedientes = {
  idexpediente: Id;
  idexpedientepadre: number | null;
  nemotecnico: string | null;
  titulo: string | null;
  importelicitacion: number | null;
  importecontratacion: number | null;
  codproyecto: string | null;
  codexp: string | null;
  codexplargo: string | null;
  cods4h: string | null;
  fechainiciocontrato: Ts | null;
  fechafincontrato: Ts | null;
  fechafingarantia: Ts | null;
  esam: string | null;
  eslote: string | null;
  esbasado: string | null;
  esexpediente: string | null;
  ordinal: string | null;
  idgradoclasificacion: number | null;
  idorganocontratacion: number | null;
  idoficinaprograma: number | null;
  idejercito: number | null;
  accesosharepoint: string | null;
  observaciones: string | null;
  fechacreacion: Ts | null;
  idusuariocreacion: string | null;
  fechaultimocambio: Ts | null;
  idusuarioultimocambio: string | null;
  idestado: number | null;
  ambito: string | null;
  npedido: string | null;
  idresponsablecalidad: number | null;
  adjudicado: string | null;
  enperiododeadjudicacion: string | null;
  tipo: string | null;
  tipoinforme: string | null;
  agedysaplica: string | null;
  agedysgenerico: string | null;
  hpsaplica: string | null;
  cadenapecal: string | null;
  pecal: string | null;
  postagedo: string | null;
  fechapreoferta: Ts | null;
  aplicaestado: string | null;
  fechainiciolicitacion: Ts | null;
  fechaoferta: Ts | null;
  fechaadjudicacion: Ts | null;
  fechafirmacontrato: Ts | null;
  garantiameses: string | null;
  fechacertificacion: Ts | null;
  fechaperdida: Ts | null;
  fechadesestimada: Ts | null;
  estado: string | null;
  codigoactividad: string | null;
  aplicatareas4h: string | null;
  contratistaprincipal: string | null;
  idresponsableseguridad: number | null;
  objetocontrato: string | null;
  ordinale2e: number | null;
  hashactual: string | null;
  hashultimaexportacion: string | null;
};

export type TbExpedientesConEntidades = {
  idexpediente: number;
  clasificacion: string | null;
  organocontratacion: string | null;
  oficinaprograma: string | null;
  ejercito: string | null;
  estado: string | null;
  responsablecalidad: string | null;
  responsableseguridad: string | null;
  cadenapecal: string | null;
  pecal: string | null;
  cadenacontratistas: string | null;
  cadenasubcontratistas: string | null;
  cadenasuministradores: string | null;
  cadenacomerciales: string | null;
  cadenajps: string | null;
  cadenaracs: string | null;
  cadenacorreoracs: string | null;
  cadenahitos: string | null;
  tipoparalista: string | null;
  cadenalugares: string | null;
  cadenajuridicas: string | null;
};

export type LegacyTables = {
  "expedientes_legacy.tbestados": Catalogo<"idestado", "estado">;
  "expedientes_legacy.tborganoscontratacion": Catalogo<
    "idorganocontratacion",
    "organocontratacion"
  >;
  "expedientes_legacy.tboficinasprograma": Catalogo<"idoficinaprograma", "oficinaprograma">;
  "expedientes_legacy.tbejercitos": Catalogo<"idejercito", "ejercito">;
  "expedientes_legacy.tbgradosclasificacion": Catalogo<
    "idgradoclasificacion",
    "gradoclasificacion"
  >;
  "expedientes_legacy.tbcomerciales": Catalogo<"idcomercial", "comercial">;
  "expedientes_legacy.tbcpv": Catalogo<"idcpv", "cpv">;
  "expedientes_legacy.tblugaresejecucion": Catalogo<"idlugarejecucion", "lugarejecucion">;
  "expedientes_legacy.tbpecal": Catalogo<"idpecal", "pecal">;
  "expedientes_legacy.tbracs": Catalogo<"idrac", "rac"> & { correo: string | null };
  "expedientes_legacy.tbsuministradores": {
    idsuministrador: Id;
    nombre: string | null;
    cif: string;
    descripcion: string | null;
    tramitadorahps: string | null;
    nemotecnico: string | null;
    direccion: string | null;
    cp: string | null;
    ciudad: string | null;
    consorciopropio: string | null;
  };
  "expedientes_legacy.tbjuridicas": Catalogo<"idjuridica", "juridica"> & {
    idsuministrador: number | null;
  };
  "expedientes_legacy.tbresponsablesporrol": {
    idresponsableporrol: Id;
    idusuario: number;
    rol: string;
  };
  "expedientes_legacy.tbexpedientes": TbExpedientes;
  "expedientes_legacy.tbexpedientesconentidades": TbExpedientesConEntidades;
  "expedientes_legacy.tbexpedientesanualidades": {
    idanualidad: Id;
    idexpediente: number | null;
    año: number | null;
    biiva: number | null;
    biipsi: number | null;
    biigic: number | null;
    biexenta: number | null;
    iva: number | null;
    ipsi: number | null;
    igic: number | null;
    periodofacturacion: string | null;
  };
  "expedientes_legacy.tbexpedienteshitos": {
    idhitoexpediente: Id;
    idexpediente: number;
    descripcion: string | null;
    fechahito: Ts | null;
    fechagarantiahito: Ts | null;
    importe: number | null;
  };
  "expedientes_legacy.tbexpedientesmodificados": {
    idexpedientemodificado: Id;
    idexpediente: number | null;
    nmodificado: string | null;
    fechafirmamodificado: Ts | null;
    fechafinmodificado: Ts | null;
    descripcion: string | null;
  };
  "expedientes_legacy.tbexpedientessuministradores": {
    idexpedientesuministrador: Id;
    idexpediente: number;
    idsuministrador: number;
    descripcon: string | null;
    contratistaprincipal: string | null;
    subcontratista: string | null;
    idpadre: number | null;
  };
  "expedientes_legacy.tbexpedientesjuridicas": {
    idexpedientejuridica: Id;
    idexpediente: number | null;
    idjuridica: number | null;
    idsuministrador: number | null;
    contratistaprincipal: string | null;
    subcontratista: string | null;
  };
  "expedientes_legacy.tbexpedientescomerciales": {
    idcomercialexpediente: Id;
    idcomercial: number | null;
    idexpediente: number | null;
  };
  "expedientes_legacy.tbexpedientescpvs": {
    idcpvexpediente: Id;
    idcpv: number | null;
    idexpediente: number | null;
  };
  "expedientes_legacy.tbexpedienteslugaresejecucion": {
    idexpedientelugarejecucion: Id;
    idexpediente: number | null;
    idlugarejecucion: number | null;
  };
  "expedientes_legacy.tbexpedientespecal": {
    idpecalexpediente: Id;
    idexpediente: number | null;
    idpecal: number | null;
  };
  "expedientes_legacy.tbexpedientesracs": {
    idracexpediente: Id;
    idexpediente: number | null;
    idrac: number | null;
  };
  "expedientes_legacy.tbexpedientesresponsables": {
    idexpedienteresponsable: Id;
    idexpediente: number;
    idusuario: number;
    correosiempre: string | null;
    esjefeproyecto: string | null;
    espreventa: string | null;
  };
};
