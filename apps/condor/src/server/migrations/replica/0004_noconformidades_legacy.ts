import { type Kysely, sql } from "kysely";

/*
 * Réplica literal de `noconformidades_legacy` para bases DESECHABLES (pruebas y ensayo): `migrator.ts` se niega a ejecutarla en el PostgreSQL común.
 * Copiado literalmente del DDL certificado `ddl-a2w_condor-20261230.sql` (SHA-256 b2e880ebce26dddede0d651c3d2279f81c3a9e536d41f1534105e8f4c8d076dc), sin datos.
 */
const DDL = [
  "CREATE SCHEMA IF NOT EXISTS noconformidades_legacy",
  "CREATE TABLE noconformidades_legacy.tbnoconformidades (\n    idnoconformidad integer NOT NULL,\n    juridica character varying(255),\n    codigonoconformidad character varying(255) NOT NULL,\n    esnoconformidad smallint DEFAULT '-1'::integer NOT NULL,\n    expediente character varying(255) NOT NULL,\n    proyecto character varying(255),\n    vehiculo character varying(255),\n    descripcion text,\n    causa text,\n    entidadresponsable character varying(50),\n    responsabletelefonica character varying(50),\n    fechaapertura timestamp(0) without time zone,\n    fechacierre timestamp(0) without time zone,\n    fprevcierre timestamp(0) without time zone,\n    tipo character varying(255),\n    notas text,\n    borrado smallint DEFAULT 0 NOT NULL,\n    requiereacr smallint DEFAULT 0 NOT NULL,\n    acr text,\n    motivoborrado text,\n    requierecontroleficacia character varying(255),\n    controleficacia text,\n    fechacontroleficacia timestamp(0) without time zone,\n    fechaprevistacontroleficacia timestamp(0) without time zone,\n    resultadocontroleficacia text,\n    conformecontroleficacia character varying(2),\n    responsablecalidad character varying(255),\n    idexpediente integer,\n    codexp character varying(255),\n    nemotecnico character varying(255),\n    juridicaexp character varying(255),\n    responsablecalidadexp character varying(255),\n    causayanalisraiz text,\n    tipologia character varying(255),\n    idproyecto integer DEFAULT 0,\n    codigoriesgo character varying(255),\n    detectadopor character varying(255),\n    responsableejecucion character varying(255),\n    estado character varying(255),\n    idtipo integer,\n    cerrada character varying(2),\n    idncasociada integer,\n    codigonoconformidadasociada character varying(255),\n    codconcesionasociada character varying(255),\n    motivonorequierecontroleficacia text,\n    CONSTRAINT tbnoconformidades_borrado_ck CHECK ((borrado = ANY (ARRAY[0, '-1'::integer]))),\n    CONSTRAINT tbnoconformidades_esnoconformidad_ck CHECK ((esnoconformidad = ANY (ARRAY[0, '-1'::integer]))),\n    CONSTRAINT tbnoconformidades_requiereacr_ck CHECK ((requiereacr = ANY (ARRAY[0, '-1'::integer])))\n)",
  "ALTER TABLE ONLY noconformidades_legacy.tbnoconformidades\n    ADD CONSTRAINT tbnoconformidades_primarykey PRIMARY KEY (idnoconformidad)",
  "CREATE UNIQUE INDEX tbnoconformidades_codigonoconformidad ON noconformidades_legacy.tbnoconformidades USING btree (codigonoconformidad)",
  "CREATE UNIQUE INDEX tbnoconformidades_codigonoconformidad_ci ON noconformidades_legacy.tbnoconformidades USING btree (lower((codigonoconformidad)::text))",
  "CREATE INDEX tbnoconformidades_idexpediente ON noconformidades_legacy.tbnoconformidades USING btree (idexpediente)",
  "CREATE INDEX tbnoconformidades_idncasociada ON noconformidades_legacy.tbnoconformidades USING btree (idncasociada)",
  "CREATE INDEX tbnoconformidades_idnoconformidad ON noconformidades_legacy.tbnoconformidades USING btree (idnoconformidad)",
  "CREATE INDEX tbnoconformidades_idproyecto ON noconformidades_legacy.tbnoconformidades USING btree (idproyecto)",
  "CREATE INDEX tbnoconformidades_idtipo ON noconformidades_legacy.tbnoconformidades USING btree (idtipo)",
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const orden of DDL) await sql.raw(orden).execute(db);
}
