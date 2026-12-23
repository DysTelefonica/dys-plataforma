import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table expedientes.suplantaciones drop constraint suplantaciones_finalizada_por_check`.execute(
    db,
  );
  await sql`alter table expedientes.suplantaciones add constraint suplantaciones_finalizada_por_check check (finalizada_por in ('actor', 'caducada', 'revocada'))`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table expedientes.suplantaciones drop constraint suplantaciones_finalizada_por_check`.execute(
    db,
  );
  // Las revocadas no caben en la restricción antigua: se reasignan a «actor» antes de reponerla.
  await sql`update expedientes.suplantaciones set finalizada_por = 'actor' where finalizada_por = 'revocada'`.execute(
    db,
  );
  await sql`alter table expedientes.suplantaciones add constraint suplantaciones_finalizada_por_check check (finalizada_por in ('actor', 'caducada'))`.execute(
    db,
  );
}
