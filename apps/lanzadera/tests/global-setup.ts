import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import { migrateToLatest } from "../src/server/migrator.js";

export default async function setup(): Promise<void> {
  const db = createDb(loadDatabaseUrl());
  const { error } = await migrateToLatest(db);
  await db.destroy();
  if (error) throw error;
}
