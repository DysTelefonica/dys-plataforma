import { type Kysely, sql } from "kysely";

/**
 * Réplica de las ocho tablas de otras aplicaciones que guardan el id (o el código) de un expediente, para que
 * la eliminación de un expediente de la web pueda comprobar «en uso» en TODAS las aplicaciones vivas
 * (odd/tasks/eliminar-dependencias.md S2-S4, L1 y L2; EXP-130):
 *
 *   agedys_legacy.tbexpedientesanualidades, tbexpedientescodigocompras, tbfacturascliente,
 *   tbgtvcontratosexpedientes y tbproyectos; gestion_riesgos_legacy.tbproyectos;
 *   hpst_legacy.tbusuariosentidades; noconformidades_legacy.tbnoconformidades.
 *
 * (las otras tablas que mira la comprobación —hpst_legacy.tbusuarios, tbusuarioshistoricos y tbusuariossubcontratas,
 * solicitudes_hps_legacy.tbsolicitudes— ya las replica 0015 y las de E2E, 0007).
 *
 * Fuente: DDL literal de SANEAMIENTO (pg_dump -s del ensayo, 2026-12-21, sin datos; L2), copiado tal cual salvo los
 * SET iniciales de pg_dump y las líneas de comentario (Name/Type/Owner). Ninguna de las ocho tiene claves ajenas
 * (ni hacia `tbexpedientes` ni hacia otras tablas), así que la base NO impide borrar un expediente en uso: la
 * comprobación de la web (`src/server/dependencias-externas/real.ts`) es la única defensa. Se conservan columnas,
 * tipos, claves primarias, índices e identidades. Los esquemas se crean si faltan (`hpst_legacy` y
 * `gestion_riesgos_legacy` los crea ya 0015).
 *
 * Solo construye bases desechables: forma parte de la cadena de la réplica, que `comprobarBaseDesechable`
 * (migrator.ts) se niega a ejecutar sobre una base con la marca `expedientes.base_comun`. La web no ejecuta
 * DDL sobre `*_legacy` en el PostgreSQL común: allí estas tablas son de sus aplicaciones y el rol de la web
 * solo necesita SELECT (scripts/cert/grants-web.sql).
 */
const ESQUEMAS = [
  "agedys_legacy",
  "gestion_riesgos_legacy",
  "hpst_legacy",
  "noconformidades_legacy",
];
/** Los esquemas que crea esta migración y que 0015 no crea: son los únicos que `down` retira. */
const ESQUEMAS_PROPIOS = ["agedys_legacy", "noconformidades_legacy"];
const TABLAS = [
  "agedys_legacy.tbexpedientesanualidades",
  "agedys_legacy.tbexpedientescodigocompras",
  "agedys_legacy.tbfacturascliente",
  "agedys_legacy.tbgtvcontratosexpedientes",
  "agedys_legacy.tbproyectos",
  "gestion_riesgos_legacy.tbproyectos",
  "hpst_legacy.tbusuariosentidades",
  "noconformidades_legacy.tbnoconformidades",
];

const DDL = [
  `CREATE TABLE agedys_legacy.tbexpedientesanualidades (
    idanualidad integer NOT NULL,
    idexpediente integer,
    "año" smallint,
    biiva double precision,
    biipsi double precision,
    biigic double precision,
    biexenta double precision,
    iva double precision,
    ipsi double precision,
    igic double precision,
    periodofacturacion character varying(255)
)`,
  `CREATE TABLE agedys_legacy.tbexpedientescodigocompras (
    id integer DEFAULT 0 NOT NULL,
    idexpediente integer,
    codcompras character varying(255)
)`,
  `CREATE TABLE agedys_legacy.tbfacturascliente (
    nfactura character varying(50) NOT NULL,
    codexp character varying(50),
    fechaemision timestamp(0) without time zone,
    baseimponible double precision DEFAULT 0,
    baseexenta double precision DEFAULT 0,
    tipoimpositivo double precision DEFAULT 0,
    tipofactura character varying(50),
    observaciones text,
    idexpediente integer DEFAULT 0,
    urlfactura character varying(255),
    grabador character varying(255),
    fechagrabacion timestamp(0) without time zone
)`,
  `CREATE TABLE agedys_legacy.tbgtvcontratosexpedientes (
    id integer NOT NULL,
    idgtvcontrato integer,
    idexpediente integer
)`,
  `CREATE TABLE agedys_legacy.tbproyectos (
    id_proyectos integer NOT NULL,
    codproyectos character varying(50) NOT NULL,
    nacreedorsap integer,
    email character varying(255),
    codarticulo character varying(50),
    descripcion character varying(255),
    expediente character varying(50),
    peticionario character varying(50),
    peticionarioreal character varying(50),
    fechapeticion timestamp(0) without time zone,
    ofertarecibidafecha timestamp(0) without time zone,
    fecharecepcioneconomica timestamp(0) without time zone,
    observacioneseconomicas text,
    observacionescalidad character varying(255),
    codofertasuministrador character varying(50),
    criteriocompras character varying(255),
    importesiniva double precision DEFAULT 0,
    observaciones text,
    fregistro timestamp(0) without time zone,
    eliminado smallint DEFAULT 0 NOT NULL,
    feliminado timestamp(0) without time zone,
    finicionecesidad timestamp(0) without time zone,
    ffinnecesidad timestamp(0) without time zone,
    codcontratogtv character varying(255),
    posicioncontratogtv integer DEFAULT 0,
    tipopedido character varying(50),
    idexpediente integer DEFAULT 0,
    ristraresponsablesexptemp character varying(255),
    fechafinagendatecnica timestamp(0) without time zone,
    estadocorto character varying(255),
    estadolargo character varying(255),
    fechapreparadoparavisadooferta timestamp(0) without time zone,
    fechavisadooferta timestamp(0) without time zone,
    fecharechazooferta timestamp(0) without time zone,
    eliminadoobservaciones text,
    CONSTRAINT tbproyectos_eliminado_ck CHECK ((eliminado = ANY (ARRAY[0, '-1'::integer])))
)`,
  `CREATE TABLE gestion_riesgos_legacy.tbproyectos (
    idproyecto integer NOT NULL,
    idexpediente integer DEFAULT 0,
    proyecto character varying(255),
    juridica character varying(255),
    nombreproyecto character varying(255),
    cliente character varying(255),
    fechaprevistacierre timestamp(0) without time zone,
    fechacierre timestamp(0) without time zone,
    fecharegistroinicial timestamp(0) without time zone,
    elaborado character varying(255),
    revisado character varying(255),
    aprobado character varying(255),
    codigodocumento character varying(255),
    parainformeavisos character varying(2),
    fechafirmacontrato character varying(255),
    riesgosdelaoferta character varying(2),
    riesgosdelsubcontratista character varying(2),
    nombreusuariocalidad character varying(255),
    enute character varying(2),
    fechamaxproximapublicacion timestamp(0) without time zone,
    requiereriesgodebiblioteca character varying(2),
    correorac character varying(255),
    ordinal integer DEFAULT 0,
    cadenanombreautorizados text,
    nombreparanodo character varying(255)
)`,
  `ALTER TABLE gestion_riesgos_legacy.tbproyectos ALTER COLUMN idproyecto ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME gestion_riesgos_legacy.tbproyectos_idproyecto_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
)`,
  `CREATE TABLE hpst_legacy.tbusuariosentidades (
    id integer NOT NULL,
    dni character varying(255),
    nombre character varying(255),
    apellido_1 character varying(255),
    apellido_2 character varying(255),
    telefono character varying(255),
    empresausuario character varying(255),
    empresatramitadora character varying(255),
    cadenacontratistas character varying(255),
    correo_e character varying(255),
    f_nacimiento timestamp(0) without time zone,
    lugarnacimiento character varying(255),
    motivo_hps character varying(255),
    idexpediente integer,
    codexp character varying(255),
    f_curso timestamp(0) without time zone,
    cursoenvigor character varying(2),
    f_baja timestamp(0) without time zone,
    favisoconcesion timestamp(0) without time zone,
    requierecomunicacionconcesion character varying(2),
    fechahpsconcesionminima timestamp(0) without time zone,
    curso_realizado character varying(2),
    requiere_curso character varying(2),
    fechaprimeraconvocatoria timestamp(0) without time zone,
    fechasegundaconvocatoria timestamp(0) without time zone,
    fechacorreonocurso timestamp(0) without time zone,
    requiere_primeraconvocatoriacurso character varying(2),
    requiere_segundaconvocatoriacurso character varying(2),
    requiere_correojefeseguridadcurso character varying(2),
    observaciones text,
    hps_nac_sin_datos character varying(2),
    hps_nac_f_concesion timestamp(0) without time zone,
    hps_nac_f_caducidad timestamp(0) without time zone,
    hps_nac_grado character varying(255),
    hps_nac_f_solicitud timestamp(0) without time zone,
    hps_nac_especialidad character varying(255),
    hps_nac_renovacion character varying(2),
    hps_nac_f_baja timestamp(0) without time zone,
    hps_nac_activo character varying(2),
    hps_nac_apuntodecaducar character varying(2),
    hps_nac_baja character varying(2),
    hps_nac_caducado character varying(2),
    hps_nac_pendienterenovacion character varying(2),
    hps_nac_solicitado character varying(2),
    hps_nac_estado character varying(255),
    hps_nac_irregular character varying(2),
    hps_nac_motivo_irregular character varying(255),
    hps_nac_meses_para_renovar character varying(255),
    hps_otan_sin_datos character varying(2),
    hps_otan_f_concesion timestamp(0) without time zone,
    hps_otan_f_caducidad timestamp(0) without time zone,
    hps_otan_grado character varying(255),
    hps_otan_f_solicitud timestamp(0) without time zone,
    hps_otan_especialidad character varying(255),
    hps_otan_renovacion character varying(2),
    hps_otan_f_baja timestamp(0) without time zone,
    hps_otan_activo character varying(2),
    hps_otan_apuntodecaducar character varying(2),
    hps_otan_baja character varying(2),
    hps_otan_caducado character varying(2),
    hps_otan_pendienterenovacion character varying(2),
    hps_otan_solicitado character varying(2),
    hps_otan_estado character varying(255),
    hps_otan_motivo_irregular character varying(255),
    hps_otan_irregular character varying(2),
    hps_otan_meses_para_renovar character varying(255),
    hps_esa_sin_datos character varying(2),
    hps_esa_f_concesion timestamp(0) without time zone,
    hps_esa_f_caducidad timestamp(0) without time zone,
    hps_esa_grado character varying(255),
    hps_esa_f_solicitud timestamp(0) without time zone,
    hps_esa_especialidad character varying(255),
    hps_esa_renovacion character varying(2),
    hps_esa_f_baja timestamp(0) without time zone,
    hps_esa_activo character varying(2),
    hps_esa_apuntodecaducar character varying(2),
    hps_esa_baja character varying(2),
    hps_esa_caducado character varying(2),
    hps_esa_pendienterenovacion character varying(2),
    hps_esa_solicitado character varying(2),
    hps_esa_estado character varying(255),
    hps_esa_irregular character varying(2),
    hps_esa_motivo_irregular character varying(255),
    hps_esa_meses_para_renovar character varying(255),
    hps_ue_sin_datos character varying(2),
    hps_ue_f_concesion timestamp(0) without time zone,
    hps_ue_f_caducidad timestamp(0) without time zone,
    hps_ue_grado character varying(255),
    hps_ue_f_solicitud timestamp(0) without time zone,
    hps_ue_especialidad character varying(255),
    hps_ue_renovacion character varying(2),
    hps_ue_f_baja timestamp(0) without time zone,
    hps_ue_activo character varying(2),
    hps_ue_apuntodecaducar character varying(2),
    hps_ue_baja character varying(2),
    hps_ue_caducado character varying(2),
    hps_ue_pendienterenovacion character varying(2),
    hps_ue_solicitado character varying(2),
    hps_ue_estado character varying(255),
    hps_ue_irregular character varying(2),
    hps_ue_motivo_irregular character varying(255),
    hps_ue_meses_para_renovar character varying(255)
)`,
  `CREATE TABLE noconformidades_legacy.tbnoconformidades (
    idnoconformidad integer NOT NULL,
    juridica character varying(255),
    codigonoconformidad character varying(255) NOT NULL,
    esnoconformidad smallint DEFAULT '-1'::integer NOT NULL,
    expediente character varying(255) NOT NULL,
    proyecto character varying(255),
    vehiculo character varying(255),
    descripcion text,
    causa text,
    entidadresponsable character varying(50),
    responsabletelefonica character varying(50),
    fechaapertura timestamp(0) without time zone,
    fechacierre timestamp(0) without time zone,
    fprevcierre timestamp(0) without time zone,
    tipo character varying(255),
    notas text,
    borrado smallint DEFAULT 0 NOT NULL,
    requiereacr smallint DEFAULT 0 NOT NULL,
    acr text,
    motivoborrado text,
    requierecontroleficacia character varying(255),
    controleficacia text,
    fechacontroleficacia timestamp(0) without time zone,
    fechaprevistacontroleficacia timestamp(0) without time zone,
    resultadocontroleficacia text,
    conformecontroleficacia character varying(2),
    responsablecalidad character varying(255),
    idexpediente integer,
    codexp character varying(255),
    nemotecnico character varying(255),
    juridicaexp character varying(255),
    responsablecalidadexp character varying(255),
    causayanalisraiz text,
    tipologia character varying(255),
    idproyecto integer DEFAULT 0,
    codigoriesgo character varying(255),
    detectadopor character varying(255),
    responsableejecucion character varying(255),
    estado character varying(255),
    idtipo integer,
    cerrada character varying(2),
    idncasociada integer,
    codigonoconformidadasociada character varying(255),
    codconcesionasociada character varying(255),
    motivonorequierecontroleficacia text,
    CONSTRAINT tbnoconformidades_borrado_ck CHECK ((borrado = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbnoconformidades_esnoconformidad_ck CHECK ((esnoconformidad = ANY (ARRAY[0, '-1'::integer]))),
    CONSTRAINT tbnoconformidades_requiereacr_ck CHECK ((requiereacr = ANY (ARRAY[0, '-1'::integer])))
)`,
  `ALTER TABLE ONLY agedys_legacy.tbexpedientesanualidades
    ADD CONSTRAINT tbexpedientesanualidades_primarykey PRIMARY KEY (idanualidad)`,
  `ALTER TABLE ONLY agedys_legacy.tbexpedientescodigocompras
    ADD CONSTRAINT tbexpedientescodigocompras_primarykey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY agedys_legacy.tbfacturascliente
    ADD CONSTRAINT tbfacturascliente_primarykey PRIMARY KEY (nfactura)`,
  `ALTER TABLE ONLY agedys_legacy.tbgtvcontratosexpedientes
    ADD CONSTRAINT tbgtvcontratosexpedientes_primarykey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY agedys_legacy.tbproyectos
    ADD CONSTRAINT tbproyectos_primarykey PRIMARY KEY (id_proyectos)`,
  `ALTER TABLE ONLY gestion_riesgos_legacy.tbproyectos
    ADD CONSTRAINT tbproyectos_primarykey PRIMARY KEY (idproyecto)`,
  `ALTER TABLE ONLY hpst_legacy.tbusuariosentidades
    ADD CONSTRAINT tbusuariosentidades_primarykey PRIMARY KEY (id)`,
  `ALTER TABLE ONLY noconformidades_legacy.tbnoconformidades
    ADD CONSTRAINT tbnoconformidades_primarykey PRIMARY KEY (idnoconformidad)`,
  `CREATE INDEX tbexpedientesanualidades_idanualidadprorroga ON agedys_legacy.tbexpedientesanualidades USING btree (idanualidad)`,
  `CREATE INDEX tbexpedientesanualidades_idprorroga ON agedys_legacy.tbexpedientesanualidades USING btree (idexpediente)`,
  `CREATE UNIQUE INDEX tbexpedientesanualidades_secundario ON agedys_legacy.tbexpedientesanualidades USING btree (idexpediente, "año")`,
  `CREATE INDEX tbexpedientescodigocompras_id ON agedys_legacy.tbexpedientescodigocompras USING btree (id)`,
  `CREATE INDEX tbexpedientescodigocompras_idexpediente ON agedys_legacy.tbexpedientescodigocompras USING btree (idexpediente)`,
  `CREATE INDEX tbexpedientescodigocompras_sec ON agedys_legacy.tbexpedientescodigocompras USING btree (idexpediente, codcompras)`,
  `CREATE INDEX tbfacturascliente_idexpediente ON agedys_legacy.tbfacturascliente USING btree (idexpediente)`,
  `CREATE UNIQUE INDEX tbfacturascliente_nfactura ON agedys_legacy.tbfacturascliente USING btree (nfactura)`,
  `CREATE UNIQUE INDEX tbfacturascliente_nfactura_ci ON agedys_legacy.tbfacturascliente USING btree (lower((nfactura)::text))`,
  `CREATE INDEX tbgtvcontratosexpedientes_id ON agedys_legacy.tbgtvcontratosexpedientes USING btree (id)`,
  `CREATE INDEX tbgtvcontratosexpedientes_idexpediente ON agedys_legacy.tbgtvcontratosexpedientes USING btree (idexpediente)`,
  `CREATE INDEX tbgtvcontratosexpedientes_idgtvcontrato ON agedys_legacy.tbgtvcontratosexpedientes USING btree (idgtvcontrato)`,
  `CREATE UNIQUE INDEX tbgtvcontratosexpedientes_sec ON agedys_legacy.tbgtvcontratosexpedientes USING btree (idgtvcontrato, idexpediente)`,
  `CREATE UNIQUE INDEX tbproyectos_codproyectos ON agedys_legacy.tbproyectos USING btree (codproyectos)`,
  `CREATE UNIQUE INDEX tbproyectos_codproyectos_ci ON agedys_legacy.tbproyectos USING btree (lower((codproyectos)::text))`,
  `CREATE INDEX tbproyectos_idexpediente ON agedys_legacy.tbproyectos USING btree (idexpediente)`,
  `CREATE INDEX tbproyectos_iddocumento ON gestion_riesgos_legacy.tbproyectos USING btree (idproyecto)`,
  `CREATE INDEX tbproyectos_idexpediente ON gestion_riesgos_legacy.tbproyectos USING btree (idexpediente)`,
  `CREATE UNIQUE INDEX tbusuariosentidades_dni ON hpst_legacy.tbusuariosentidades USING btree (dni)`,
  `CREATE UNIQUE INDEX tbusuariosentidades_dni_ci ON hpst_legacy.tbusuariosentidades USING btree (lower((dni)::text))`,
  `CREATE UNIQUE INDEX tbusuariosentidades_id ON hpst_legacy.tbusuariosentidades USING btree (id)`,
  `CREATE INDEX tbusuariosentidades_idexpediente ON hpst_legacy.tbusuariosentidades USING btree (idexpediente)`,
  `CREATE UNIQUE INDEX tbnoconformidades_codigonoconformidad ON noconformidades_legacy.tbnoconformidades USING btree (codigonoconformidad)`,
  `CREATE UNIQUE INDEX tbnoconformidades_codigonoconformidad_ci ON noconformidades_legacy.tbnoconformidades USING btree (lower((codigonoconformidad)::text))`,
  `CREATE INDEX tbnoconformidades_idexpediente ON noconformidades_legacy.tbnoconformidades USING btree (idexpediente)`,
  `CREATE INDEX tbnoconformidades_idncasociada ON noconformidades_legacy.tbnoconformidades USING btree (idncasociada)`,
  `CREATE INDEX tbnoconformidades_idnoconformidad ON noconformidades_legacy.tbnoconformidades USING btree (idnoconformidad)`,
  `CREATE INDEX tbnoconformidades_idproyecto ON noconformidades_legacy.tbnoconformidades USING btree (idproyecto)`,
  `CREATE INDEX tbnoconformidades_idtipo ON noconformidades_legacy.tbnoconformidades USING btree (idtipo)`,
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const esquema of ESQUEMAS) {
    await sql.raw(`CREATE SCHEMA IF NOT EXISTS ${esquema}`).execute(db);
  }
  for (const sentencia of DDL) {
    await sql.raw(sentencia).execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Como en 0002, 0007 y 0015: solo para desarrollo y tests; en el PostgreSQL común estas tablas son de otras aplicaciones.
  if (process.env.NODE_ENV !== "test" && process.env.ALLOW_LEGACY_DOWN !== "1") {
    throw new Error(
      "Rollback de las tablas de otras aplicaciones rechazado: solo en tests o con ALLOW_LEGACY_DOWN=1.",
    );
  }
  for (const tabla of TABLAS) {
    await sql.raw(`DROP TABLE IF EXISTS ${tabla}`).execute(db);
  }
  // Solo los esquemas que crea esta migración (los de 0015 los retira 0015). Sin CASCADE: si el esquema tiene
  // algo más, no se toca y la bajada falla.
  for (const esquema of ESQUEMAS_PROPIOS) {
    await sql.raw(`DROP SCHEMA IF EXISTS ${esquema}`).execute(db);
  }
}
