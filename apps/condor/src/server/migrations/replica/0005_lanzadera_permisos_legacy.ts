import { type Kysely, sql } from "kysely";

/*
 * Literal replica of `lanzadera_legacy.tbusuariosaplicacionespermisos` for DISPOSABLE databases (tests and rehearsal): `migrator.ts` refuses to run it on the shared PostgreSQL.
 * Copied verbatim from the certified DDL `ddl-a2w_condor-20261230.sql` (SHA-256 b2e880ebce26dddede0d651c3d2279f81c3a9e536d41f1534105e8f4c8d076dc), without data.
 * Only its foreign key to `tbaplicaciones` is left out: nothing reads that table, so it is not replicated.
 */
const DDL = [
  "CREATE TABLE lanzadera_legacy.tbusuariosaplicacionespermisos (\n    correousuario character varying(255) NOT NULL,\n    idaplicacion integer NOT NULL,\n    esusuarioadministrador character varying(2),\n    esusuariocalidad character varying(2),\n    esusuarioeconomia character varying(2),\n    esusuariosecretaria character varying(2),\n    esusuariotecnico character varying(2),\n    esusuariosinacceso character varying(2),\n    esusuariocalidadavisos character varying(2)\n)",
  "ALTER TABLE ONLY lanzadera_legacy.tbusuariosaplicacionespermisos\n    ADD CONSTRAINT tbusuariosaplicacionespermisos_primarykey PRIMARY KEY (correousuario, idaplicacion)",
  "CREATE INDEX tbusuariosaplicacionespermisos_correousuario ON lanzadera_legacy.tbusuariosaplicacionespermisos USING btree (correousuario)",
  "CREATE INDEX tbusuariosaplicacionespermisos_idaplicacion ON lanzadera_legacy.tbusuariosaplicacionespermisos USING btree (idaplicacion)",
  'CREATE INDEX "tbusuariosaplicacionespermisos_{cc570485-919b-4483-817_53a21452" ON lanzadera_legacy.tbusuariosaplicacionespermisos USING btree (idaplicacion)',
  'CREATE INDEX "tbusuariosaplicacionespermisos_{d37b534e-7186-4341-95d_8e3c0544" ON lanzadera_legacy.tbusuariosaplicacionespermisos USING btree (correousuario)',
  'ALTER TABLE ONLY lanzadera_legacy.tbusuariosaplicacionespermisos\n    ADD CONSTRAINT "fk_{d37b534e-7186-4341-95de-c52bb833445f}" FOREIGN KEY (correousuario) REFERENCES lanzadera_legacy.tbusuariosaplicaciones(correousuario) ON UPDATE CASCADE ON DELETE CASCADE',
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const orden of DDL) await sql.raw(orden).execute(db);
}
