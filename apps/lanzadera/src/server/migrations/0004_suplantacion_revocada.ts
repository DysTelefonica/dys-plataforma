import { type Kysely, sql } from "kysely";

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table lanzadera.suplantaciones drop constraint suplantaciones_finalizada_por_check`.execute(
    db,
  );
  await sql`alter table lanzadera.suplantaciones add constraint suplantaciones_finalizada_por_check check (finalizada_por in ('actor', 'caducada', 'revocada'))`.execute(
    db,
  );
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table lanzadera.suplantaciones drop constraint suplantaciones_finalizada_por_check`.execute(
    db,
  );
  await sql`alter table lanzadera.suplantaciones add constraint suplantaciones_finalizada_por_check check (finalizada_por in ('actor', 'caducada'))`.execute(
    db,
  );
}
