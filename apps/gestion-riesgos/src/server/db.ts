import type { StructuredLogger } from "@dys/registro";
import { type Generated, Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Tables queried or mutated by the server; external `*_legacy` schemas are strictly read-only. */
export type Database = {
  "gestionriesgos.auditoria": {
    momento: Date;
    actor_id: number;
    sujeto_id: number;
    modo: "ver" | "actuar";
    metodo: string;
    ruta: string;
    correlacion: string;
  };
  "lanzadera_legacy.tbusuariosaplicaciones": {
    id: number;
    nombre: string | null;
    correousuario: string;
    usuariored: string | null;
  };
  "lanzadera_legacy.tbusuariosaplicacionespermisos": {
    correousuario: string;
    idaplicacion: number;
    esusuarioadministrador: string | null;
    esusuariocalidad: string | null;
    esusuarioeconomia: string | null;
    esusuariosecretaria: string | null;
    esusuariotecnico: string | null;
    esusuariosinacceso: string | null;
    esusuariocalidadavisos: string | null;
  };
  "expedientes_legacy.tbexpedientes": {
    idexpediente: number;
    codexp: string | null;
    codexplargo: string | null;
    codproyecto: string | null;
    nemotecnico: string | null;
    titulo: string | null;
    codigoactividad: string | null;
    idorganocontratacion: number | null;
    fechainiciocontrato: Date | null;
    fechafincontrato: Date | null;
    fechafirmacontrato: Date | null;
    idresponsablecalidad: number | null;
    estado: string | null;
  };
  "expedientes_legacy.tbexpedientesjuridicas": {
    idexpedientejuridica: number;
    idexpediente: number | null;
    idjuridica: number | null;
    contratistaprincipal: string | null;
  };
  "expedientes_legacy.tbjuridicas": {
    idjuridica: number;
    juridica: string;
  };
  "expedientes_legacy.tbsuministradores": {
    idsuministrador: number;
    nombre: string | null;
    cif: string;
    consorciopropio: string | null;
  };
  "expedientes_legacy.tbexpedientessuministradores": {
    idexpedientesuministrador: number;
    idexpediente: number;
    idsuministrador: number;
    idpadre: number | null;
    descripcon: string | null;
    contratistaprincipal: string | null;
    subcontratista: string | null;
  };
  "expedientes_legacy.tbexpedientesresponsables": {
    idexpedienteresponsable: number;
    idexpediente: number;
    idusuario: number;
    correosiempre: string | null;
    esjefeproyecto: string | null;
    espreventa: string | null;
  };
  "gestion_riesgos_legacy.tbproyectos": {
    idproyecto: Generated<number>;
    idexpediente: number | null;
    proyecto: string | null;
    juridica: string | null;
    nombreproyecto: string | null;
    cliente: string | null;
    fechaprevistacierre: Date | null;
    fechacierre: Date | null;
    fecharegistroinicial: Date | null;
    elaborado: string | null;
    revisado: string | null;
    aprobado: string | null;
    codigodocumento: string | null;
    parainformeavisos: string | null;
    fechafirmacontrato: string | null;
    riesgosdelaoferta: string | null;
    riesgosdelsubcontratista: string | null;
    nombreusuariocalidad: string | null;
    enute: string | null;
    fechamaxproximapublicacion: Date | null;
    requiereriesgodebiblioteca: string | null;
    correorac: string | null;
    ordinal: number | null;
    cadenanombreautorizados: string | null;
    nombreparanodo: string | null;
  };
  "gestion_riesgos_legacy.tbproyectosediciones": {
    idedicion: Generated<number>;
    idproyecto: number;
    fechaedicion: Date | null;
    edicion: number;
    elaborado: string | null;
    revisado: string | null;
    aprobado: string | null;
    fechapublicacion: Date | null;
    entregadoaclienteorac: string | null;
    comentarios: string | null;
    permitidoimprimirexcel: string | null;
    iddocumentoagedo: number | null;
    nombrearchivoinforme: string | null;
    fechamaxproximapublicacion: Date | null;
    fechapreparadaparapublicar: Date | null;
    usuarioproponepublicar: string | null;
    propuestarechazadaporcalidadfecha: Date | null;
    propuestarechazadaporcalidadmotivo: string | null;
    usuariocalidadrechazapropuesta: string | null;
    notascalidadparapublicar: string | null;
    fechaultimocambio: Date | null;
    usuarioultimocambio: string | null;
    propuestaesultimaedicion: number;
  };
  "gestion_riesgos_legacy.tbexplicacioncarencias": {
    id: number;
    apartado: string | null;
    explicacion: string | null;
  };
  "gestion_riesgos_legacy.tbproyectosedicionessuministradores": {
    id: Generated<number>;
    idedicion: number | null;
    idsuministrador: number;
    idanexo: number | null;
  };
  "gestion_riesgos_legacy.tblogpublicaciones": {
    id: Generated<number>;
    idedicion: number | null;
    fechapreparadaparapublicar: Date | null;
    usuariofechapreparadaparapublicar: string | null;
    fechapreparadaparapublicarquitar: Date | null;
    usuariofechapreparadaparapublicarquitar: string | null;
    fechapublicacion: Date | null;
    usuariofechapublicacion: string | null;
    propuestarechazadaporcalidadfecha: Date | null;
    propuestarechazadaporcalidadmotivo: string | null;
    fecharegistro: Date | null;
  };
  "gestion_riesgos_legacy.tbproyectoedicionescorreorevision": {
    idenviocorreotecnico: Generated<number>;
    idedicion: number | null;
    fechacorreorevision: Date | null;
    usuariocalidad: string | null;
    idcorreo: number | null;
  };
  "gestion_riesgos_legacy.tbriesgos": {
    idriesgo: Generated<number>;
    idedicion: number;
    codigounico: string;
    codigoriesgo: string;
    fechadetectado: Date | null;
    detectadopor: string | null;
    entidaddetecta: string | null;
    plazo: string | null;
    calidad: string | null;
    coste: string | null;
    impactoglobal: string | null;
    vulnerabilidad: string | null;
    valoracion: string | null;
    mitigacion: string | null;
    contingencia: string | null;
    requiereplancontingencia: string | null;
    descripcion: string | null;
    causaraiz: string | null;
    estado: string | null;
    fechaestado: string | null;
    priorizacion: number | null;
    fechamaterializado: Date | null;
    fecharetirado: Date | null;
    fechacerrado: Date | null;
    fechamitigacionaceptar: Date | null;
    justificacionaceptacionriesgo: string | null;
    fechajustificacionaceptacionriesgo: Date | null;
    fechaaprobacionaceptacionporcalidad: Date | null;
    fecharechazoaceptacionporcalidad: Date | null;
    justificacionretiroriesgo: string | null;
    fechajustificacionretiroriesgo: Date | null;
    fechaaprobacionretiroporcalidad: Date | null;
    fecharechazoretiroporcalidad: Date | null;
    requiereriesgodebiblioteca: string | null;
    codriesgobiblioteca: string | null;
    riesgopendienteretipificacion: string | null;
    fechariesgopararetipificar: Date | null;
    fechariesgoretipificado: Date | null;
    diassinrespuestacalidadaceptacion: string | null;
    diassinrespuestacalidadretiro: string | null;
    diassinrespuestacalidadretipificacion: string | null;
    origen: string | null;
    hayerrorenriesgo: string | null;
    nombrenododesc: string | null;
    nombrenodoestado: string | null;
    nombreicono: string | null;
    coloricono: string | null;
    idriesgoprincipal: number | null;
  };
  "gestion_riesgos_legacy.tbconfiguracion": {
    parametro: string;
    valor: string | null;
    descripcion: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosaintegrar": {
    idriesgoext: Generated<number>;
    codriesgo: string | null;
    idriesgo: number | null;
    origen: string | null;
    idedicion: number | null;
    descripcion: string | null;
    causaraiz: string | null;
    fechadetectado: Date | null;
    fechaaltaregistro: Date | null;
    usuarioregistra: string | null;
    motivonointegrado: string | null;
    fechamotivo: Date | null;
    trasladar: string | null;
    suministrador: string | null;
    pedido: string | null;
    proveedorpedido: string | null;
    causariesgopedido: string | null;
    requiereriesgodebiblioteca: string | null;
    codriesgobiblioteca: string | null;
    riesgopendienteretipificacion: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplanmitigaciondetallereversa": {
    idaccionmitigacion: number;
    idedicion: number | null;
    fechainicio: Date | null;
    fechafinprevista: Date | null;
    fechafinreal: Date | null;
    estado: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplancontingenciadetallereversa": {
    idaccioncontingencia: number;
    idedicion: number | null;
    fechainicio: Date | null;
    fechafinprevista: Date | null;
    fechafinreal: Date | null;
    estado: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplanmitigacionppal": {
    idmitigacion: Generated<number>;
    idriesgo: number;
    codmitigacion: string | null;
    disparadordelplan: string | null;
    fechadeactivacion: Date | null;
    fechadesactivacion: Date | null;
    estado: string | null;
    nombreicono: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle": {
    idaccionmitigacion: Generated<number>;
    idmitigacion: number;
    codaccion: string | null;
    accion: string | null;
    responsableaccion: string | null;
    fechainicio: Date | null;
    fechafinprevista: Date | null;
    fechafinreal: Date | null;
    esultimaaccion: string | null;
    estado: string | null;
    nombreicono: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplancontingenciappal": {
    idcontingencia: Generated<number>;
    idriesgo: number;
    codcontingencia: string | null;
    disparadordelplan: string | null;
    fechadeactivacion: Date | null;
    fechadesactivacion: Date | null;
    estado: string | null;
    nombreicono: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplancontingenciadetalle": {
    idaccioncontingencia: Generated<number>;
    idcontingencia: number;
    codaccion: string | null;
    accion: string | null;
    responsableaccion: string | null;
    fechainicio: Date | null;
    fechafinprevista: Date | null;
    fechafinreal: Date | null;
    esultimaaccion: string | null;
    estado: string | null;
    nombreicono: string | null;
  };
  "gestion_riesgos_legacy.tbanexos": {
    idanexo: Generated<number>;
    idproyecto: number | null;
    idedicion: number | null;
    idriesgo: number | null;
    fechaanexo: Date | null;
    titulo: string | null;
    nombrearchivo: string | null;
    evidenciaute: string | null;
    evidenciasuministrador: string | null;
    idaccionmitigacion: number | null;
    idaccioncontingencia: number | null;
  };
  "gestion_riesgos_legacy.tbbibliotecariesgos": {
    idriesgotipo: Generated<number>;
    codigo: string | null;
    tipo: string | null;
    descripcion: string | null;
    usuario: string | null;
    fechaalta: Date | null;
    fechamodificacion: Date | null;
    familia: string | null;
    activo: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosmaterializaciones": {
    id: Generated<number>;
    idproyecto: number;
    codigoriesgo: string;
    fecha: Date | null;
    idedicion: number;
    esmaterializacion: string;
    idnc: number | null;
    paranc: string | null;
    fechadecison: Date | null;
    estado: string | null;
    idplancontingencia: number | null;
  };
  "gestion_riesgos_legacy.tbriesgosnc": {
    id: number;
    idriesgo: number | null;
    idnc: number | null;
    fecharegistro: Date | null;
    paranc: string | null;
    fechadecison: Date | null;
  };
  "gestion_riesgos_legacy.tbcambios": {
    idcambio: number;
    idproyecto: number;
    edicioninicial: number | null;
    edicionfinal: number;
    riesgo: string | null;
    nombrecampo: string | null;
    descripcion: string | null;
    fecharegistro: Date | null;
  };
  "gestion_riesgos_legacy.tbultimoproyecto": {
    idultimoproyecto: Generated<number>;
    idproyecto: number | null;
    usuario: string | null;
    fecha: Date | null;
  };
  "gestion_riesgos_legacy.tbriesgosvaloracion": {
    impacto: string | null;
    vulnerabilidad: string | null;
    valoracion: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosareasimpacto": {
    tipo: string;
    indice: string;
    descripcion: string | null;
    ordinal: number | null;
  };
  "gestion_riesgos_legacy.tbvaloresposiblesmitigacion": {
    valores: string;
    explicacion: string | null;
  };
  "noconformidades_legacy.tbnoconformidades": {
    idnoconformidad: number;
    codigonoconformidad: string;
    expediente: string;
    proyecto: string | null;
    descripcion: string | null;
    fechaapertura: Date | null;
    fechacierre: Date | null;
    borrado: number;
    idexpediente: number | null;
    idproyecto: number | null;
    codigoriesgo: string | null;
    estado: string | null;
    cerrada: string | null;
  };
};

/** Server code requests `Database`; migrations create tables and use `unknown`. */
export function createDb<T = unknown>(databaseUrl: string, logger: StructuredLogger): Kysely<T> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: server terminated connection on shutdown; not an application error.
    if ((err as { code?: string }).code === "57P01") return;
    logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: { type: "database", target: "postgresql", operation: "pool" },
    });
  });
  return new Kysely<T>({ dialect: new PostgresDialect({ pool }) });
}
