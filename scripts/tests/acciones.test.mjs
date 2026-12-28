import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const CARPETA = new URL("../../.github/workflows/", import.meta.url);
const flujos = readdirSync(CARPETA)
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => [f, readFileSync(new URL(f, CARPETA), "utf8").split("\n")]);

test("toda acción va fijada por su commit entero, con la versión al lado", () => {
  const sueltas = flujos.flatMap(([f, lineas]) =>
    lineas.flatMap((l, i) =>
      /^\s*(?:- )?uses:/.test(l) && !/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l) ? [`${f}:${i + 1}`] : [],
    ),
  );
  assert.ok(flujos.length > 0);
  assert.deepEqual(sueltas, []);
});

test("ningún checkout deja la credencial guardada en la copia de trabajo", () => {
  const conCredencial = flujos.flatMap(([f, lineas]) =>
    lineas.flatMap((l, i) => {
      if (!l.includes("uses: actions/checkout@")) return [];
      // El paso acaba donde empieza el siguiente.
      const resto = lineas.slice(i + 1);
      const fin = resto.findIndex((x) => /^\s*- /.test(x));
      const paso = fin < 0 ? resto : resto.slice(0, fin);
      return paso.some((x) => /^\s+persist-credentials: false$/.test(x)) ? [] : [`${f}:${i + 1}`];
    }),
  );
  assert.deepEqual(conCredencial, []);
});
