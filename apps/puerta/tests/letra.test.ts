import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  type Falso,
  type Puerta,
  pedir,
  servidorFalso,
  valores,
} from "./ayudas.js";

/* La tipografía corporativa se sirve desde una carpeta que monta la instalación. Los ficheros de estas pruebas son
   bytes inventados: la tipografía de verdad tiene licencia y no entra en el repositorio. */

const R400 = "/-/letra/telefonica-sans-400.woff2";
const R500 = "/-/letra/telefonica-sans-500.woff2";
const FICHEROS = {
  "telefonica-sans-400.woff2": Buffer.concat([Buffer.from("wOF2"), randomBytes(3000)]),
  "telefonica-sans-500.woff2": Buffer.concat([Buffer.from("wOF2"), randomBytes(3500)]),
};
/** Lo que la persona o el navegador pueden mandar: nada de esto debe cambiar la respuesta. */
const SESION: [string, string][] = [
  ["Cookie", "lanzadera_sid=dentro"],
  ["x-lanzadera-pase", "a.b.c"],
  ["Authorization", "Bearer abc"],
];

let puerta: Puerta | undefined;
let lanzadera: Falso | undefined;
let comunes: Falso | undefined;
afterEach(async () => {
  puerta?.parar();
  await lanzadera?.cerrar();
  await comunes?.cerrar();
  puerta = lanzadera = comunes = undefined;
});

async function levantar(letra?: Record<string, Buffer | string>) {
  lanzadera = await servidorFalso((_req, res) => res.end("web de la Lanzadera"));
  comunes = await servidorFalso((_req, res) => res.end("aplicacion"));
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({ lanzadera: en(lanzadera), comunes: en(comunes), letra });
  return puerta;
}

const una = (r: { cabeceras: [string, string][] }, nombre: string) => valores(r, nombre);
const nadieMas = () => {
  expect(lanzadera?.recibidas).toEqual([]);
  expect(comunes?.recibidas).toEqual([]);
};
const registradas = (p: Puerta) =>
  p
    .registros()
    .split("\n")
    .filter((l) => l.startsWith("{"));

describe("con los dos ficheros", () => {
  it("se sirven con su tipo, su caché y sus bytes, sin sesión y sin preguntar a nadie", async () => {
    const p = await levantar(FICHEROS);
    for (const [ruta, nombre] of [
      [R400, "telefonica-sans-400.woff2"],
      [R500, "telefonica-sans-500.woff2"],
    ] as const) {
      const esperado = FICHEROS[nombre];
      for (const cabeceras of [[], SESION]) {
        const r = await fetch(`http://127.0.0.1:${p.puerto}${ruta}`, {
          headers: Object.fromEntries(cabeceras),
        });
        expect(r.status).toBe(200);
        expect(r.headers.get("content-type")).toBe("font/woff2");
        expect(r.headers.get("x-content-type-options")).toBe("nosniff");
        expect(r.headers.get("cache-control")).toBe("public, max-age=2592000");
        expect(r.headers.get("set-cookie")).toBeNull();
        expect(Buffer.from(await r.arrayBuffer()).equals(esperado)).toBe(true);
      }
    }
    nadieMas();
  });

  it("HEAD lleva las mismas cabeceras y ningún cuerpo", async () => {
    const p = await levantar(FICHEROS);
    const r = await pedir(p.puerto, "HEAD", R400);
    expect(r.estado).toBe(200);
    expect(una(r, "Content-Type")).toEqual(["font/woff2"]);
    expect(una(r, "Content-Length")).toEqual([
      String(FICHEROS["telefonica-sans-400.woff2"].length),
    ]);
    expect(una(r, "Cache-Control")).toEqual(["public, max-age=2592000"]);
    expect(una(r, "X-Content-Type-Options")).toEqual(["nosniff"]);
    expect(r.cuerpo).toBe("");
    nadieMas();
  });

  it("cualquier otro método es 405 con Allow, sin llegar a nadie", async () => {
    const p = await levantar(FICHEROS);
    for (const metodo of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      for (const ruta of [R400, R500]) {
        const r = await pedir(p.puerto, metodo, ruta, SESION);
        expect(r.estado, `${metodo} ${ruta}`).toBe(405);
        expect(una(r, "Allow")).toEqual(["GET, HEAD"]);
        expect(una(r, "Cache-Control").join()).not.toContain("public");
      }
    }
    nadieMas();
  });

  it("admite rangos y peticiones condicionales, como nginx", async () => {
    const p = await levantar(FICHEROS);
    const total = FICHEROS["telefonica-sans-400.woff2"].length;
    const rango = await pedir(p.puerto, "GET", R400, [["Range", "bytes=0-3"]]);
    expect(rango.estado).toBe(206);
    expect(una(rango, "Content-Range")).toEqual([`bytes 0-3/${total}`]);
    expect(rango.cuerpo).toBe("wOF2");
    expect(una(rango, "Content-Type")).toEqual(["font/woff2"]);

    const entera = await pedir(p.puerto, "GET", R400);
    const [etag] = una(entera, "ETag");
    const [fecha] = una(entera, "Last-Modified");
    expect(etag).toBeTruthy();
    expect((await pedir(p.puerto, "GET", R400, [["If-None-Match", etag ?? ""]])).estado).toBe(304);
    expect((await pedir(p.puerto, "GET", R400, [["If-Modified-Since", fecha ?? ""]])).estado).toBe(
      304,
    );
    nadieMas();
  });

  it("ninguna otra ruta ni nombre contesta con la tipografía", async () => {
    const p = await levantar({ ...FICHEROS, "otro.woff2": "otro", "secreto.txt": "secreto" });
    const casos: [string, number][] = [
      ["/-/letra", 404],
      ["/-/letra/", 404],
      ["/-/letra/otro.woff2", 404],
      ["/-/letra/secreto.txt", 404],
      ["/-/letra/telefonica-sans-600.woff2", 404],
      ["/-/letra/telefonica-sans-400.woff", 404],
      ["/-/letra/Telefonica-Sans-400.woff2", 404],
      ["/-/LETRA/telefonica-sans-400.woff2", 404],
      ["/-/letra/telefonica-sans-400.woff2/", 404],
      ["/-/letra/telefonica-sans-400.woff2/x", 404],
      ["/-/letra/telefonica-sans-400.woff2.", 404],
      // Codificados: nginx los descodificaría y los tomaría por el nombre exacto.
      ["/-/letra/%74elefonica-sans-400.woff2", 404],
      ["/-/letra/telefonica%2Dsans-400.woff2", 404],
      ["/-/%6Cetra/telefonica-sans-400.woff2", 404],
      // Ambiguos: 400 antes de llegar al fichero.
      ["/-/letra/../letra/telefonica-sans-400.woff2", 400],
      ["/-/letra/./telefonica-sans-400.woff2", 400],
      ["/-/letra/%2e%2e/letra/telefonica-sans-400.woff2", 400],
      ["/-/letra/..%2fletra/telefonica-sans-400.woff2", 400],
      ["/-/letra/%2E./telefonica-sans-400.woff2", 400],
      ["/-/letra/telefonica-sans-400.woff2%2f", 400],
      ["/-/letra//telefonica-sans-400.woff2", 400],
      ["//-/letra/telefonica-sans-400.woff2", 400],
      ["/-//letra/telefonica-sans-400.woff2", 400],
      ["/-/letra/telefonica-sans-400.woff2%5c", 400],
      ["/-/letra\\telefonica-sans-400.woff2", 400],
      ["/-/letra/telefonica-sans-400.woff2%00", 400],
    ];
    for (const [ruta, estado] of casos) {
      const r = await pedir(p.puerto, "GET", ruta, SESION);
      expect(r.estado, ruta).toBe(estado);
      expect(r.cuerpo, ruta).not.toContain("wOF2");
      expect(una(r, "Cache-Control").join(), ruta).not.toContain("public");
    }
    // Con una consulta es el mismo fichero: la ruta no cambia.
    expect((await pedir(p.puerto, "GET", `${R400}?v=1`)).estado).toBe(200);
  });
});

describe("sin la tipografía", () => {
  for (const [que, letra] of [
    ["sin carpeta", undefined],
    ["con la carpeta vacía", {}],
    [
      "con solo uno de los dos",
      { "telefonica-sans-500.woff2": FICHEROS["telefonica-sans-500.woff2"] },
    ],
  ] as const) {
    it(`${que}: 404 sin guardar en caché, el motivo en el registro y la puerta sigue igual`, async () => {
      const p = await levantar(letra);
      const faltan = letra && Object.keys(letra).length > 0 ? [R400] : [R400, R500];
      for (const ruta of faltan) {
        for (const metodo of ["GET", "HEAD"]) {
          const r = await pedir(p.puerto, metodo, ruta, SESION);
          expect(r.estado, `${metodo} ${ruta}`).toBe(404);
          expect(una(r, "Cache-Control")).toEqual(["no-store"]);
          expect(una(r, "Content-Type").join()).not.toContain("woff2");
        }
      }
      expect(
        registradas(p).some((l) => l.includes('"status":404,"reason":"letra_sin_instalar"')),
      ).toBe(true);
      // Ninguna línea de error de nginx por petición.
      expect(p.registros()).not.toMatch(/\[(error|crit|alert|emerg)\]|open\(\)/);
      nadieMas();
      // Lo demás funciona igual.
      expect((await pedir(p.puerto, "GET", "/")).cuerpo).toBe("web de la Lanzadera");
      expect((await pedir(p.puerto, "GET", "/-/salud")).estado).toBe(200);
      expect((await pedir(p.puerto, "GET", "/-/letra/otro.woff2")).estado).toBe(404);
    });
  }

  it("al arrancar, una línea dice si está instalada, y nunca impide arrancar", async () => {
    expect((await levantar()).registros()).toMatch(
      /puerta: tipografía Telefónica Sans no instalada/,
    );
    puerta?.parar();
    expect((await levantar({})).registros()).toMatch(
      /puerta: tipografía Telefónica Sans no instalada/,
    );
    puerta?.parar();
    const uno = { "telefonica-sans-400.woff2": FICHEROS["telefonica-sans-400.woff2"] };
    const medio = (await levantar(uno)).registros();
    expect(medio).toMatch(
      /puerta: tipografía Telefónica Sans no instalada \(falta telefonica-sans-500\.woff2\)/,
    );
    puerta?.parar();
    const completa = (await levantar(FICHEROS)).registros();
    expect(completa).toMatch(/puerta: tipografía Telefónica Sans instalada/);
    expect(completa).not.toMatch(/no instalada/);
  });
});

it("la imagen, sola, no lleva ninguna tipografía", () => {
  const r = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--entrypoint",
      "sh",
      inject("imagen"),
      "-c",
      "ls -A /etc/nginx/letra 2>&1; find / -xdev \\( -iname '*.woff*' -o -iname '*.ttf' -o -iname '*.otf' -o -iname '*telefonica*' \\) 2>/dev/null",
    ],
    { encoding: "utf8" },
  );
  expect(r.stdout.trim().split("\n").filter(Boolean)).toEqual([
    "ls: /etc/nginx/letra: No such file or directory",
  ]);
});
