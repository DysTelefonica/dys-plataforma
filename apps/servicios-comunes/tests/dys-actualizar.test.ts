import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  almacenEnMemoria,
  correr,
  crearLanzadera,
  DIRECCION,
  instaladorEnMemoria,
  json,
  type Lanzadera,
  RUTA_DESCARGAS,
  TOKEN,
} from "./dys-ayudas.js";

/*
 * `dys actualizar`: pide `version.json` y el programa a la dirección en la que se entró, sin token y sin seguir
 * redirecciones, comprueba la huella y cambia el fichero de una vez. Pase lo que pase, queda la versión que había.
 */

const VIEJO = "versión vieja de dys";
const NUEVO = "#!/usr/bin/env node\n// versión nueva de dys\n";
const sha = (t: string | Uint8Array) => createHash("sha256").update(t).digest("hex");
const siguiente = (texto: string) => texto.split("Siguiente paso:")[1] ?? "";

const temporales: string[] = [];
afterEach(() => {
  for (const t of temporales.splice(0)) rmSync(t, { recursive: true, force: true });
});

function instalado() {
  const raiz = mkdtempSync(join(tmpdir(), "dys-actualizar-"));
  temporales.push(raiz);
  const carpeta = join(raiz, "dys");
  mkdirSync(carpeta);
  const programa = join(carpeta, "dys.cjs");
  writeFileSync(programa, VIEJO);
  return { raiz, carpeta, programa, instalador: instaladorEnMemoria(carpeta) };
}
type Instalado = ReturnType<typeof instalado>;

/** Publica una versión; `cambios` estropea lo que se quiera. */
function publicar(
  l: Lanzadera,
  version = "0.2.0",
  contenido = NUEVO,
  cambios: Record<string, unknown> = {},
) {
  l.descargas.set("version.json", () =>
    json(200, { version, fichero: "dys.cjs", sha256: sha(contenido), ...cambios }),
  );
  l.descargas.set("dys.cjs", () => new Response(contenido, { status: 200 }));
}

const actualizar = (i: Instalado, l: Lanzadera, args: string[] = ["actualizar"]) =>
  correr(args, l, { instalador: i.instalador, programa: i.programa });

/** Lo que había sigue ahí, entero, y no queda ningún fichero a medias. */
function intacto(i: Instalado) {
  expect(readFileSync(i.programa, "utf8")).toBe(VIEJO);
  expect(readdirSync(i.carpeta)).toEqual(["dys.cjs"]);
}

describe("`dys actualizar` con una versión nueva", () => {
  it("cambia el fichero, lo cuenta y propone comprobar la versión", async () => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l);
    const r = await actualizar(i, l);
    expect(r.codigo).toBe(0);
    expect(r.err).toBe("");
    expect(readFileSync(i.programa, "utf8")).toBe(NUEVO);
    expect(readdirSync(i.carpeta)).toEqual(["dys.cjs"]);
    expect(r.out).toContain("de la 0.1.0 a la 0.2.0");
    expect(r.out).toContain("detecta una descarga dañada, no una suplantada");
    expect(siguiente(r.out).trim()).toBe("dys --version");
    const j = JSON.parse((await actualizar(instalado(), l, ["actualizar", "--json"])).out);
    expect(j).toMatchObject({ ok: true, datos: { actualizado: true, de: "0.1.0", a: "0.2.0" } });
  });

  it("pide las dos cosas bajo /desarrollo/descargas/dys/ de la dirección en la que se entró, sin token ni cookies ni seguir redirecciones", async () => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l);
    const r = await actualizar(i, l);
    expect(r.codigo).toBe(0);
    expect(l.peticiones.map((p) => p.url)).toEqual([
      `${DIRECCION}${RUTA_DESCARGAS}version.json`,
      `${DIRECCION}${RUTA_DESCARGAS}dys.cjs`,
    ]);
    for (const p of l.peticiones) {
      expect(p.metodo).toBe("GET");
      expect(Object.keys(p.cabeceras).filter((c) => /^(authorization|cookie)$/i.test(c))).toEqual(
        [],
      );
      expect(JSON.stringify(p)).not.toContain(TOKEN);
      expect(p.redirect).toBe("manual");
      expect(p.credentials).toBe("omit");
    }
    expect(r.out + r.err).not.toContain(TOKEN);
  });

  it("usa la dirección guardada, sea cual sea", async () => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l);
    const r = await correr(["actualizar"], l, {
      instalador: i.instalador,
      programa: i.programa,
      almacen: almacenEnMemoria({ direccion: "https://otra.example", token: TOKEN }),
    });
    // La Lanzadera de mentira solo conoce la suya: a la otra no llega nadie.
    expect(r.codigo).toBe(1);
    expect(l.peticiones.map((p) => new URL(p.url).origin)).toEqual(["https://otra.example"]);
    intacto(i);
  });
});

describe("`dys actualizar` sin nada que instalar", () => {
  it("con la misma versión dice que ya está al día y no baja el programa", async () => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l, "0.1.0", VIEJO);
    const r = await actualizar(i, l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("ya está al día (0.1.0)");
    expect(l.peticiones.map((p) => new URL(p.url).pathname)).toEqual([
      `${RUTA_DESCARGAS}version.json`,
    ]);
    intacto(i);
    expect(JSON.parse((await actualizar(i, l, ["actualizar", "--json"])).out).datos).toMatchObject({
      actualizado: false,
    });
  });

  it("con la misma versión y otro fichero no dice que está al día: lo cuenta y no cambia nada", async () => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l, "0.1.0", NUEVO);
    const r = await actualizar(i, l);
    expect(r.codigo).toBe(0);
    expect(r.out).not.toContain("al día");
    expect(r.out).toContain("no son el mismo fichero");
    expect(r.out).toContain("node dys.cjs instalar");
    expect(l.peticiones.map((p) => new URL(p.url).pathname)).toEqual([
      `${RUTA_DESCARGAS}version.json`,
    ]);
    intacto(i);
    expect(JSON.parse((await actualizar(i, l, ["actualizar", "--json"])).out).datos).toMatchObject({
      actualizado: false,
      mismoFichero: false,
    });
  });

  it("no instala una versión anterior", async () => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l, "0.0.9");
    const r = await actualizar(i, l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("anterior a la suya");
    expect(r.out).toContain("no se instala una versión anterior");
    expect(l.pedidasDeDescargas()).toHaveLength(1);
    intacto(i);
    // Comparar números, no textos: 0.10.0 es posterior a 0.9.0.
    publicar(l, "0.10.0");
    expect((await actualizar(i, l)).codigo).toBe(0);
    expect(readFileSync(i.programa, "utf8")).toBe(NUEVO);
  });
});

describe("`dys actualizar` cuando algo falla: queda la versión que había", () => {
  const fallo = async (preparar: (l: Lanzadera, i: Instalado) => void, clave: string) => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l);
    preparar(l, i);
    const r = await actualizar(i, l);
    expect(r.codigo, clave).toBe(1);
    expect(r.out, clave).toBe("");
    expect(r.err, clave).toContain("No se ha cambiado nada");
    expect(r.err, clave).not.toContain(TOKEN);
    const j = JSON.parse((await actualizar(i, l, ["actualizar", "--json"])).out);
    expect(j.ok, clave).toBe(false);
    expect(j.error.codigo, clave).toBe(clave);
    return { r, i, l };
  };

  it("huella que no coincide", async () => {
    const { r, i } = await fallo(
      (l) => publicar(l, "0.2.0", NUEVO, { sha256: sha("otra cosa") }),
      "huella_no_coincide",
    );
    expect(r.err).toContain("huella");
    intacto(i);
  });

  it("descarga cortada a mitad", async () => {
    const { i } = await fallo(
      (l) =>
        l.descargas.set(
          "dys.cjs",
          () =>
            new Response(
              new ReadableStream({
                start(c) {
                  c.enqueue(new TextEncoder().encode(NUEVO.slice(0, 10)));
                  c.error(new Error("cortada"));
                },
              }),
            ),
        ),
      "descarga_cortada",
    );
    intacto(i);
  });

  it("descarga más corta de lo que dice la huella", async () => {
    const { i } = await fallo(
      (l) => l.descargas.set("dys.cjs", () => new Response(NUEVO.slice(0, 10))),
      "huella_no_coincide",
    );
    intacto(i);
  });

  it("el servidor responde 500 al programa o a version.json", async () => {
    const a = await fallo(
      (l) => l.descargas.set("dys.cjs", () => json(500, { error: "SECRETO-INTERNO" })),
      "http_500",
    );
    intacto(a.i);
    expect(a.r.err).not.toContain("SECRETO-INTERNO");
    const b = await fallo((l) => l.descargas.set("version.json", () => json(500, {})), "http_500");
    intacto(b.i);
  });

  it("no hay versión publicada (404)", async () => {
    const { i } = await fallo((l) => l.descargas.clear(), "http_404");
    intacto(i);
  });

  it("una redirección no se sigue, ni en version.json ni en el programa", async () => {
    for (const nombre of ["version.json", "dys.cjs"]) {
      const { i, l } = await fallo(
        (l) =>
          l.descargas.set(
            nombre,
            () =>
              new Response(null, { status: 302, headers: { location: "https://otro.example/x" } }),
          ),
        "redireccion",
      );
      intacto(i);
      expect(
        l.peticiones.every((p) => new URL(p.url).origin === DIRECCION),
        nombre,
      ).toBe(true);
    }
  });

  it("sin conexión", async () => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l);
    const r = await correr(
      ["actualizar"],
      { ...l, fetch: async () => Promise.reject(new TypeError("fetch failed")) },
      {
        instalador: i.instalador,
        programa: i.programa,
      },
    );
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("No se ha podido conectar");
    intacto(i);
  });

  it("un programa mayor que el tope, declarado o no, no se lee entero", async () => {
    const MB = 1024 * 1024;
    const { i } = await fallo(
      (l) =>
        l.descargas.set(
          "dys.cjs",
          () => new Response("x", { headers: { "content-length": String(11 * MB) } }),
        ),
      "descarga_demasiado_grande",
    );
    intacto(i);
    let enviados = 0;
    const j = await fallo(
      (l) =>
        l.descargas.set(
          "dys.cjs",
          () =>
            new Response(
              new ReadableStream({
                pull(c) {
                  enviados += 1;
                  c.enqueue(new Uint8Array(MB));
                  if (enviados >= 100) c.close();
                },
              }),
            ),
        ),
      "descarga_demasiado_grande",
    );
    intacto(j.i);
    expect(enviados).toBeLessThan(50);
    // version.json tiene un tope mucho menor.
    const v = await fallo(
      (l) =>
        l.descargas.set(
          "version.json",
          () => new Response("{}", { headers: { "content-length": String(1024 * 1024) } }),
        ),
      "descarga_demasiado_grande",
    );
    intacto(v.i);
  });

  it("version.json que no es lo que se espera", async () => {
    const malos: [string, () => Response][] = [
      [
        "fichero de otro nombre",
        () => json(200, { version: "0.2.0", fichero: "desarrollo.cjs", sha256: sha(NUEVO) }),
      ],
      [
        "fichero con camino",
        () => json(200, { version: "0.2.0", fichero: "../dys.cjs", sha256: sha(NUEVO) }),
      ],
      ["sin fichero", () => json(200, { version: "0.2.0", sha256: sha(NUEVO) })],
      ["huella corta", () => json(200, { version: "0.2.0", fichero: "dys.cjs", sha256: "abc" })],
      [
        "huella en mayúsculas",
        () => json(200, { version: "0.2.0", fichero: "dys.cjs", sha256: sha(NUEVO).toUpperCase() }),
      ],
      [
        "versión rara",
        () => json(200, { version: "0.2.0-beta", fichero: "dys.cjs", sha256: sha(NUEVO) }),
      ],
      [
        "versión sin parche",
        () => json(200, { version: "0.2", fichero: "dys.cjs", sha256: sha(NUEVO) }),
      ],
      ["una lista", () => json(200, [])],
      [
        "no es JSON",
        () => new Response("<html>hola</html>", { headers: { "content-type": "text/html" } }),
      ],
    ];
    for (const [nombre, respuesta] of malos) {
      const { i, l } = await fallo(
        (l) => l.descargas.set("version.json", respuesta),
        "descarga_no_valida",
      ).catch((e) => {
        throw new Error(`${nombre}: ${(e as Error).message}`);
      });
      intacto(i);
      // Sin una versión que valga no se baja el programa.
      expect(l.pedidasDeDescargas().length, nombre).toBeLessThanOrEqual(2);
      expect(
        l.pedidasDeDescargas().some((p) => p.url.endsWith("dys.cjs")),
        nombre,
      ).toBe(false);
    }
  });

  it("no se puede escribir junto al programa", async () => {
    const { i } = await fallo(
      (_l, i) => mkdirSync(join(i.carpeta, "dys.cjs.nuevo")),
      "no_se_pudo_escribir",
    );
    expect(readFileSync(i.programa, "utf8")).toBe(VIEJO);
    expect(readdirSync(i.carpeta).sort()).toEqual(["dys.cjs", "dys.cjs.nuevo"]);
  });
});

describe("`dys actualizar` cuando no se puede o no toca", () => {
  it("un dys sin instalar (ejecutado desde otra carpeta) dice cómo instalarlo y no toca ese fichero", async () => {
    const i = instalado();
    const fuera = join(i.raiz, "descargado");
    mkdirSync(fuera);
    const programa = join(fuera, "dys.cjs");
    writeFileSync(programa, VIEJO);
    const l = crearLanzadera();
    publicar(l);
    const r = await correr(["actualizar"], l, { instalador: i.instalador, programa });
    expect(r.codigo).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toContain("no está instalado");
    expect(r.err).toContain("node dys.cjs instalar");
    expect(siguiente(r.err).trim()).toBe("node dys.cjs instalar");
    expect(readFileSync(programa, "utf8")).toBe(VIEJO);
    expect(readFileSync(i.programa, "utf8")).toBe(VIEJO);
    expect(l.peticiones).toEqual([]);
  });

  it("sin haber entrado lo dice y no pide nada", async () => {
    const i = instalado();
    const l = crearLanzadera();
    publicar(l);
    const r = await correr(["actualizar"], l, {
      instalador: i.instalador,
      programa: i.programa,
      almacen: almacenEnMemoria(),
    });
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("Todavía no ha entrado");
    expect(siguiente(r.err).trim()).toBe("dys entrar <dirección>");
    expect(l.peticiones).toEqual([]);
    intacto(i);
  });

  it("fuera de Windows lo dice y no pide nada", async () => {
    const i = instalado();
    const l = crearLanzadera();
    const r = await correr(["actualizar"], l, { programa: i.programa });
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("solo se instala en Windows");
    expect(l.peticiones).toEqual([]);
    intacto(i);
  });

  it("sobra algo tras la orden: no ejecuta nada", async () => {
    const i = instalado();
    const l = crearLanzadera();
    const r = await actualizar(i, l, ["actualizar", "ahora"]);
    expect(r.codigo).toBe(2);
    expect(l.peticiones).toEqual([]);
  });
});

describe("el aviso de una versión anterior a la mínima", () => {
  it("termina proponiendo `dys actualizar`", async () => {
    const l = crearLanzadera();
    l.yo.cuerpo = { ...(l.yo.cuerpo as object), versionMinima: "0.10.0" };
    const r = await correr([], l);
    expect(r.out).toContain("anterior a la mínima (0.10.0)");
    expect(r.out).toMatch(/dys no se actualiza solo: para actualizarlo ejecute `dys actualizar`\./);
  });
});
