import type { ColumnType, Generated } from "kysely";

/** timestamp(0) sin zona: se lee como Date y se escribe como Date o texto ISO. */
type Ts = ColumnType<Date, Date | string, Date | string>;
type Id = Generated<number>;

/** `IdTipo`: `Id` (identidad) o `number` (id que asigna quien da el alta, sin identidad). */
type Catalogo<Clave extends string, Nombre extends string, IdTipo = Id, NombreTipo = string> = {
  [K in Clave]: IdTipo;
} & { [K in Nombre]: NombreTipo } & { descripcion: string | null };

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
  /** Caché del enlace E2E (ExpedienteEntidadOperaciones.cls:130-141); la escribe el legacy. */
  enlazadoe2e: string | null;
  ordinale2e: string | null;
};

export type LegacyTables = {
  "expedientes_legacy.tbestados": Catalogo<"idestado", "estado", number>;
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
  "expedientes_legacy.tblugaresejecucion": Catalogo<
    "idlugarejecucion",
    "lugarejecucion",
    Id,
    string | null
  >;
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
  "expedientes_legacy.tbjuridicas": Catalogo<"idjuridica", "juridica", number> & {
    idsuministrador: number | null;
  };
  "expedientes_legacy.tbresponsablesporrol": {
    idresponsableporrol: number;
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
    idexpedientejuridica: ColumnType<number, number | undefined, number>;
    idexpediente: number | null;
    idjuridica: number | null;
    idsuministrador: number | null;
    contratistaprincipal: string | null;
    subcontratista: string | null;
  };
  "expedientes_legacy.tbexpedientescomerciales": {
    idcomercialexpediente: Id;
    idcomercial: number;
    idexpediente: number | null;
  };
  "expedientes_legacy.tbexpedientescpvs": {
    idcpvexpediente: Id;
    idcpv: number;
    idexpediente: number;
  };
  "expedientes_legacy.tbexpedienteslugaresejecucion": {
    idexpedientelugarejecucion: Id;
    idexpediente: number;
    idlugarejecucion: number;
  };
  "expedientes_legacy.tbexpedientespecal": {
    idpecalexpediente: Id;
    idexpediente: number;
    idpecal: number;
  };
  "expedientes_legacy.tbexpedientesracs": {
    idracexpediente: Id;
    idexpediente: number;
    idrac: number;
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

/**
 * Réplica de TbE2ECola, TbE2EEnlaces y TbUltimoCambio (migración 0007). Fuera de `LegacyTables`
 * a propósito: la semilla de desarrollo se deriva de ese tipo y estas tablas no se siembran; la web
 * aún no las lee. Se une a `Database` el día que haga falta.
 */
export type ReplicaLegacyTables = {
  "expedientes_legacy.tbe2ecola": {
    idcola: Id;
    idexpediente: number;
    ordinale2e: number;
    hashdetectado: string | null;
    fechadeteccion: Ts;
    tipoorigen: string;
    estado: string;
    fechaprocesado: Ts | null;
    idusuarioorigen: number | null;
    jsongenerado: string | null;
    errormessage: string | null;
    estadoimportacion: string;
    fechaverificacion: Ts | null;
    motivofallo: string | null;
  };
  "expedientes_legacy.tbe2eenlaces": {
    idenlace: Id;
    idexpediente: number;
    ordinale2e: number | null;
    fechaalta: Ts;
    fechabaja: Ts | null;
    idusuarioalta: number;
    idusuariobaja: number | null;
    motivobaja: string | null;
  };
  "expedientes_legacy.tbultimocambio": {
    id: Id;
    idexpediente: number;
    fechacambio: Ts | null;
    idusuariocambio: number | null;
  };
  /** Preferencia «Mostrar estado» por persona; sin valor por defecto en BD: el «Sí» lo pone el código. */
  "expedientes_legacy.tbconfmostrarestado": {
    id: Id;
    usuariored: string | null;
    mostrarestado: string | null;
  };
  "expedientes_legacy.tbexpedientesrespcalidad": {
    idexpedienterespcalidad: Id;
    idexpediente: number;
    idusuario: number;
    esprincipal: number;
  };
  "expedientes_legacy.tbexpedientesrespseguridad": {
    idexpedienterespseguridad: Id;
    idexpediente: number;
    idusuario: number;
    esprincipal: number;
  };
};
