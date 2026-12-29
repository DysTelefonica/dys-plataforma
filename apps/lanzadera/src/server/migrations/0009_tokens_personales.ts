import { type Kysely, sql } from "kysely";

/**
 * Tokens personales. Solo añade. La fila nunca se borra: retirar es rellenar `retirado_en`, y el nombre de un token
 * se lee de aquí aunque ya esté retirado.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .withSchema("lanzadera")
    .createTable("tokens_personales")
    .addColumn("id", "integer", (c) => c.primaryKey().generatedAlwaysAsIdentity())
    .addColumn("usuario_id", "integer", (c) => c.notNull().references("lanzadera.usuarios.id"))
    .addColumn("nombre", "text", (c) => c.notNull())
    // SHA-256 del valor entero, en hexadecimal: el valor no se guarda.
    .addColumn("huella", "text", (c) => c.notNull().unique())
    // Los 4 primeros caracteres tras `dys_`, para reconocerlo en la lista.
    .addColumn("principio", "text", (c) => c.notNull())
    // La lista exacta del día de su creación: un ámbito nuevo del catálogo no entra en los ya creados.
    .addColumn("ambitos", sql`text[]`, (c) => c.notNull())
    .addColumn("creado_en", "timestamptz", (c) => c.notNull())
    .addColumn("caduca_en", "timestamptz", (c) => c.notNull())
    .addColumn("retirado_en", "timestamptz")
    // `null` si se retira solo (al cambiar la contraseña con un enlace).
    .addColumn("retirado_por", "integer", (c) => c.references("lanzadera.usuarios.id"))
    .addColumn("ultimo_uso", "timestamptz")
    .addCheckConstraint("tokens_personales_ambitos", sql`cardinality(ambitos) > 0`)
    .addCheckConstraint("tokens_personales_huella", sql`huella ~ '^[0-9a-f]{64}$'`)
    .addCheckConstraint("tokens_personales_principio", sql`char_length(principio) = 4`)
    .execute();
  await db.schema
    .withSchema("lanzadera")
    .createIndex("tokens_personales_usuario")
    .on("tokens_personales")
    .column("usuario_id")
    .execute();

  await sql`CREATE FUNCTION lanzadera.tokens_personales_sin_borrar() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'tokens_personales no admite borrados';
    END $$`.execute(db);
  await sql`CREATE TRIGGER tokens_personales_sin_borrar
    BEFORE DELETE ON lanzadera.tokens_personales
    FOR EACH ROW EXECUTE FUNCTION lanzadera.tokens_personales_sin_borrar()`.execute(db);
  await sql`CREATE TRIGGER tokens_personales_sin_vaciar
    BEFORE TRUNCATE ON lanzadera.tokens_personales
    FOR EACH STATEMENT EXECUTE FUNCTION lanzadera.tokens_personales_sin_borrar()`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.withSchema("lanzadera").dropTable("tokens_personales").execute();
  await sql`DROP FUNCTION lanzadera.tokens_personales_sin_borrar()`.execute(db);
}
