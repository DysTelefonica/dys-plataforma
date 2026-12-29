import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("el contexto de construcción omite los ficheros locales en todos los niveles", () => {
  const rules = readFileSync(new URL("../../.dockerignore", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim());
  const expected = ["**/.env", "**/.env.*", "**/*.pem", "**/*.key", "**/*.p12", "**/*.pfx"];
  assert.deepEqual(expected.filter((pattern) => !rules.includes(pattern)), []);
});
