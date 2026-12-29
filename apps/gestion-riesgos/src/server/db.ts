import type { StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Tables queried by the server; legacy tables are strictly read-only in Phase 1. */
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
  };
  "expedientes_legacy.tbexpedientes": {
    idexpediente: number;
    codexp: string | null;
    titulo: string | null;
    fechainiciocontrato: Date | null;
    fechafincontrato: Date | null;
    idresponsablecalidad: number | null;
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
    idproyecto: number;
    idexpediente: number | null;
    proyecto: string | null;
    juridica: string | null;
    nombreproyecto: string | null;
    cliente: string | null;
    fechaprevistacierre: Date | null;
    fechacierre: Date | null;
    elaborado: string | null;
    revisado: string | null;
    aprobado: string | null;
    codigodocumento: string | null;
    parainformeavisos: string | null;
    fechafirmacontrato: string | null;
    nombreusuariocalidad: string | null;
    enute: string | null;
    fechamaxproximapublicacion: Date | null;
    correorac: string | null;
    cadenanombreautorizados: string | null;
    nombreparanodo: string | null;
  };
  "gestion_riesgos_legacy.tbproyectosediciones": {
    idedicion: number;
    idproyecto: number;
    fechaedicion: Date | null;
    edicion: number;
    elaborado: string | null;
    revisado: string | null;
    aprobado: string | null;
    fechapublicacion: Date | null;
    entregadoaclienteorac: string | null;
    comentarios: string | null;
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
  };
  "gestion_riesgos_legacy.tbexplicacioncarencias": {
    id: number;
    apartado: string | null;
    explicacion: string | null;
  };
  "gestion_riesgos_legacy.tbproyectosedicionessuministradores": {
    id: number;
    idedicion: number | null;
    idsuministrador: number;
    idanexo: number | null;
  };
  "gestion_riesgos_legacy.tbriesgos": {
    idriesgo: number;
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
    origen: string | null;
    hayerrorenriesgo: string | null;
    idriesgoprincipal: number | null;
  };
  "gestion_riesgos_legacy.tbriesgosaintegrar": {
    idriesgoext: number;
    codriesgo: string | null;
    idriesgo: number | null;
    origen: string | null;
    idedicion: number | null;
    descripcion: string | null;
    causaraiz: string | null;
    fechadetectado: Date | null;
    motivonointegrado: string | null;
    trasladar: string | null;
    codriesgobiblioteca: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplanmitigacionppal": {
    idmitigacion: number;
    idriesgo: number;
    codmitigacion: string | null;
    disparadordelplan: string | null;
    fechadeactivacion: Date | null;
    fechadesactivacion: Date | null;
    estado: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle": {
    idaccionmitigacion: number;
    idmitigacion: number;
    codaccion: string | null;
    accion: string | null;
    responsableaccion: string | null;
    fechainicio: Date | null;
    fechafinprevista: Date | null;
    fechafinreal: Date | null;
    esultimaaccion: string | null;
    estado: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplancontingenciappal": {
    idcontingencia: number;
    idriesgo: number;
    codcontingencia: string | null;
    disparadordelplan: string | null;
    fechadeactivacion: Date | null;
    fechadesactivacion: Date | null;
    estado: string | null;
  };
  "gestion_riesgos_legacy.tbriesgosplancontingenciadetalle": {
    idaccioncontingencia: number;
    idcontingencia: number;
    codaccion: string | null;
    accion: string | null;
    responsableaccion: string | null;
    fechainicio: Date | null;
    fechafinprevista: Date | null;
    fechafinreal: Date | null;
    esultimaaccion: string | null;
    estado: string | null;
  };
  "gestion_riesgos_legacy.tbanexos": {
    idanexo: number;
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
    idriesgotipo: number;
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
    id: number;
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
    idultimoproyecto: number;
    idproyecto: number | null;
    usuario: string | null;
    fecha: Date | null;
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
