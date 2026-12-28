import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { APLICACIONES, aprobar, resumen } from "../aprobar-pruebas.mjs";

const [A, B, C] = ["a", "b", "c"].map((x) => x.repeat(40));
const huella = (commit) => `sha256:${commit.slice(0, 7)}`;
const MIGRACION = "apps/lanzadera/src/server/migrations/0009_nueva.ts";
const fallo = (status, stderr = "") => Object.assign(new Error("falla"), { status, stderr });

/** Un registro y una historia de main (A, después B) de mentira. `C` está publicado, pero no es de main. */
function mundo({ pruebas = null, migraciones = [], commitDeLaImagen, alCrear = (h) => h, red = true, imagen = "lanzadera-web" } = {}) {
  const estado = { pruebas, creadas: 0 };
  const publicadas = Object.fromEntries([A, B, C].map((c) => [`sha-${c.slice(0, 7)}`, c]));
  const ejecutar = (programa, args) => {
    if (programa === "git") {
      if (args[0] === "diff") {
        assert.deepEqual(args.slice(4), ["--", "apps/lanzadera/src/server/migrations"]);
        return migraciones.join("\n");
      }
      const [antes, despues] = args.slice(2);
      if (antes === C) throw fallo(128, "fatal: Not a valid commit name");
      if (antes === B && despues === A) throw fallo(1);
      return "";
    }
    if (!red) throw fallo(1, "ERROR: failed to do request: dial tcp: timeout");
    if (args[2] === "create") {
      estado.creadas += 1;
      assert.equal(args[4], `ghcr.io/dystelefonica/${imagen}:pruebas`);
      const pedida = args[5].split("@")[1];
      estado.pruebas = [A, B, C].find((c) => huella(c) === alCrear(pedida));
      return "";
    }
    const etiqueta = args[3].split(":")[1];
    const commit = etiqueta === "pruebas" ? estado.pruebas : publicadas[etiqueta];
    if (!commit) throw fallo(1, `ERROR: ${args[3]}: not found\n`);
    if (args[5].includes(".Manifest")) return JSON.stringify({ digest: huella(commit) });
    return JSON.stringify({ config: { Env: ["PORT=8000", `APP_COMMIT=${commitDeLaImagen ?? commit}`] } });
  };
  return { estado, ejecutar };
}
const version = (commit) => `sha-${commit.slice(0, 7)}`;

test("aprueba una versión publicada de main y dice qué había y qué migraciones lleva", () => {
  const { estado, ejecutar } = mundo({ pruebas: A, migraciones: [MIGRACION] });
  const r = aprobar("lanzadera", version(B), ejecutar);
  assert.equal(estado.pruebas, B);
  const texto = resumen(r);
  for (const dato of [A, B, huella(A), huella(B), MIGRACION, "restaurar la copia"]) assert.ok(texto.includes(dato), dato);
});

test("la primera vez no hay etiqueta anterior", () => {
  const { estado, ejecutar } = mundo();
  assert.match(resumen(aprobar("lanzadera", version(A), ejecutar)), /Primera aprobación/);
  assert.equal(estado.pruebas, A);
});

test("aprueba la puerta, que no guarda datos", () => {
  const { estado, ejecutar } = mundo({ pruebas: A, imagen: "plataforma-puerta" });
  assert.match(resumen(aprobar("puerta", version(B), ejecutar)), /no hay migraciones/);
  assert.equal(estado.pruebas, B);
});

test("toda aplicación con migraciones tiene su carpeta en la lista", () => {
  const raiz = new URL("../../", import.meta.url);
  for (const aplicacion of readdirSync(new URL("apps/", raiz))) {
    const carpeta = `apps/${aplicacion}/src/server/migrations`;
    if (!existsSync(new URL(carpeta, raiz))) continue;
    // Sin ella, la aprobación diría que no hay migraciones y dejaría volver atrás. Vale toda la carpeta o, si existe,
    // solo `web/`: la réplica no corre en las máquinas.
    const validas = [carpeta, `${carpeta}/web`].filter((c) => existsSync(new URL(c, raiz)));
    assert.ok(validas.includes(APLICACIONES[aplicacion]?.migraciones), aplicacion);
  }
});

test("el flujo ofrece las mismas aplicaciones que conoce el guion", () => {
  const flujo = readFileSync(new URL("../../.github/workflows/aprobar-pruebas.yml", import.meta.url), "utf8");
  assert.deepEqual(flujo.match(/options: \[(.*)\]/)[1].split(", "), Object.keys(APLICACIONES));
});

test("si ya es la aprobada, no toca nada", () => {
  const { estado, ejecutar } = mundo({ pruebas: B });
  assert.match(resumen(aprobar("lanzadera", version(B), ejecutar)), /ya era la aprobada/);
  assert.equal(estado.creadas, 0);
});

test("vuelve atrás si no hay migraciones de por medio, y se niega si las hay", () => {
  const sin = mundo({ pruebas: B });
  assert.match(resumen(aprobar("lanzadera", version(A), sin.ejecutar)), /Sin migraciones/);
  assert.equal(sin.estado.pruebas, A);

  const con = mundo({ pruebas: B, migraciones: [MIGRACION] });
  assert.throws(() => aprobar("lanzadera", version(A), con.ejecutar), /restaurar la copia/);
  assert.equal(con.estado.creadas, 0);
});

for (const [caso, opciones, args, mensaje] of [
  ["una versión sin publicar", {}, ["lanzadera", "sha-1234567"], /no está publicada/],
  ["un commit que no es de main", {}, ["lanzadera", version(C)], /no es de un commit de main/],
  ["una imagen que dice ser de otro commit", { commitDeLaImagen: A }, ["lanzadera", version(B)], /no dice que salga/],
  ["una etiqueta que no es sha-", {}, ["lanzadera", "main"], /siete caracteres/],
  ["una aplicación desconocida", {}, ["constructor", version(A)], /Aplicación desconocida/],
  ["un registro que no contesta", { red: false }, ["lanzadera", version(A)], /falla/],
]) {
  test(`se niega con ${caso}, sin mover la etiqueta`, () => {
    const { estado, ejecutar } = mundo({ pruebas: A, ...opciones });
    assert.throws(() => aprobar(...args, ejecutar), mensaje);
    assert.deepEqual(estado, { pruebas: A, creadas: 0 });
  });
}

test("si la etiqueta no queda donde se pidió, falla", () => {
  const { ejecutar } = mundo({ pruebas: A, alCrear: () => huella(C) });
  assert.throws(() => aprobar("lanzadera", version(B), ejecutar), /no ha quedado/);
});

test("se niega si la imagen aprobada no dice un commit entero, sin pasárselo a git ni mover la etiqueta", () => {
  for (const malo of [undefined, "", "--output=x", "abc1234", `${A} `]) {
    const { estado, ejecutar } = mundo({ pruebas: A });
    const vistos = [];
    const conMalo = (programa, args) => {
      if (programa === "git") vistos.push(...args);
      if (args[3]?.endsWith(":pruebas") && args[5]?.includes(".Image")) {
        return JSON.stringify({ config: { Env: malo === undefined ? [] : [`APP_COMMIT=${malo}`] } });
      }
      return ejecutar(programa, args);
    };
    assert.throws(() => aprobar("lanzadera", version(B), conMalo), /no dice de qué commit sale/);
    assert.ok(!vistos.includes(malo) && !vistos.includes("diff"));
    assert.deepEqual(estado, { pruebas: A, creadas: 0 });
  }
});
