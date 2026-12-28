import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PathUsuario } from "../src/cli/dys/tipos.js";
import {
  almacenEnMemoria,
  correr,
  crearLanzadera,
  DIRECCION,
  estadoFichas,
  instaladorEnMemoria,
  TOKEN,
  yoPorDefecto,
} from "./dys-ayudas.js";

/*
 * `dys instalar` y `dys desinstalar` con el Path de usuario en memoria y una carpeta temporal: valen en cualquier
 * sistema. El registro de Windows de verdad se prueba en `dys-instalar-windows.test.ts`.
 */

const CONTENIDO = "#!/usr/bin/env node\nconsole.log('dys de prueba');\n";
const siguiente = (texto: string) => texto.split("Siguiente paso:")[1] ?? "";

const temporales: string[] = [];
afterEach(() => {
  for (const t of temporales.splice(0)) rmSync(t, { recursive: true, force: true });
});

function preparar(path?: PathUsuario) {
  const raiz = mkdtempSync(join(tmpdir(), "dys-instalar-"));
  temporales.push(raiz);
  mkdirSync(join(raiz, "descargado"));
  const programa = join(raiz, "descargado", "dys.cjs");
  writeFileSync(programa, CONTENIDO);
  const carpeta = join(raiz, "Programs", "dys");
  return { raiz, programa, carpeta, instalador: instaladorEnMemoria(carpeta, path) };
}
type Preparado = ReturnType<typeof preparar>;

const instalar = (p: Preparado, args: string[] = ["instalar"], conAlmacen = true) =>
  correr(args, crearLanzadera({ fichas: estadoFichas() }), {
    instalador: p.instalador,
    programa: p.programa,
    ...(conAlmacen ? {} : { almacen: almacenEnMemoria() }),
  });

describe("`dys instalar`", () => {
  it("copia el programa con su dys.cmd (CRLF) y su dys para bash (LF), pone la carpeta en el Path y dice qué hacer", async () => {
    const p = preparar({ valor: "C:\\uno;C:\\dos", tipo: "String" });
    const r = await instalar(p);
    expect(r.codigo).toBe(0);
    expect(r.err).toBe("");
    expect(readdirSync(p.carpeta).sort()).toEqual(["dys", "dys.cjs", "dys.cmd"]);
    expect(readFileSync(join(p.carpeta, "dys.cjs"), "utf8")).toBe(CONTENIDO);
    const cmd = readFileSync(join(p.carpeta, "dys.cmd"), "utf8");
    expect(cmd).toBe(
      [
        "@echo off",
        "where node >nul 2>nul || (>&2 echo dys necesita Node 20 o posterior y no lo encuentro en el Path de esta ventana.& exit /b 1)",
        '(goto) 2>nul & node "%~dp0dys.cjs" %*',
        "",
      ].join("\r\n"),
    );
    expect(cmd.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    const sh = readFileSync(join(p.carpeta, "dys"), "utf8");
    expect(sh).not.toContain("\r");
    expect(sh.startsWith("#!/bin/sh\n")).toBe(true);
    expect(sh).toContain('exec node "$(dirname "$0")/dys.cjs" "$@"');
    expect(p.instalador.path).toEqual({ valor: `C:\\uno;C:\\dos;${p.carpeta}`, tipo: "String" });
    expect(r.out).toContain(`instalado en ${p.carpeta}`);
    expect(r.out).toContain("Abra una ventana nueva");
    expect(r.out).toContain(createHash("sha256").update(CONTENIDO).digest("hex"));
    expect(r.out).toContain("no una suplantada");
    // Ya había entrado: lo que sigue es `dys`.
    expect(siguiente(r.out).trim()).toBe("dys");
  });

  it("sin haber entrado propone entrar; con --json da los datos", async () => {
    const p = preparar();
    const r = await instalar(p, ["instalar"], false);
    expect(siguiente(r.out).trim()).toBe("dys entrar <dirección>");
    const q = preparar();
    const j = JSON.parse((await instalar(q, ["instalar", "--json"])).out);
    expect(j.ok).toBe(true);
    expect(j.datos).toMatchObject({ carpeta: q.carpeta, pathAnadido: true });
    expect(j.siguiente).toEqual(["dys --json"]);
  });

  it("conserva el Path: su orden, los duplicados que ya tenía, los %VARIABLES% sin expandir y su tipo", async () => {
    const casos: {
      nombre: string;
      antes: PathUsuario | undefined;
      despues: (c: string) => PathUsuario;
    }[] = [
      {
        nombre: "orden y duplicados",
        antes: { valor: "C:\\b;C:\\a;C:\\b;C:\\c;C:\\a", tipo: "String" },
        despues: (c) => ({ valor: `C:\\b;C:\\a;C:\\b;C:\\c;C:\\a;${c}`, tipo: "String" }),
      },
      {
        nombre: "acaba en punto y coma",
        antes: { valor: "C:\\a;", tipo: "String" },
        despues: (c) => ({ valor: `C:\\a;${c};`, tipo: "String" }),
      },
      {
        nombre: "entradas vacías en medio",
        antes: { valor: "C:\\a;;C:\\b", tipo: "String" },
        despues: (c) => ({ valor: `C:\\a;;C:\\b;${c}`, tipo: "String" }),
      },
      {
        nombre: "%VARIABLES% sin expandir y de tipo ExpandString",
        antes: { valor: "%USERPROFILE%\\bin;%SystemRoot%\\system32", tipo: "ExpandString" },
        despues: (c) => ({
          valor: `%USERPROFILE%\\bin;%SystemRoot%\\system32;${c}`,
          tipo: "ExpandString",
        }),
      },
      {
        nombre: "%VARIABLES% en un valor de tipo String",
        antes: { valor: "%USERPROFILE%\\bin", tipo: "String" },
        despues: (c) => ({ valor: `%USERPROFILE%\\bin;${c}`, tipo: "String" }),
      },
      {
        nombre: "vacío",
        antes: { valor: "", tipo: "ExpandString" },
        despues: (c) => ({ valor: c, tipo: "ExpandString" }),
      },
      {
        nombre: "sin valor Path",
        antes: undefined,
        despues: (c) => ({ valor: c, tipo: "String" }),
      },
    ];
    for (const caso of casos) {
      const p = preparar(caso.antes);
      const r = await instalar(p);
      expect(r.codigo, caso.nombre).toBe(0);
      expect(p.instalador.path, caso.nombre).toEqual(caso.despues(p.carpeta));
    }
  });

  it("si la carpeta ya estaba (con otras mayúsculas o con una barra al final) no se añade ni se escribe nada", async () => {
    for (const ya of [
      (c: string) => c,
      (c: string) => c.toUpperCase(),
      (c: string) => `${c}\\`,
      (c: string) => `${c}/`,
      (c: string) => `"${c}"`,
    ]) {
      const p = preparar();
      p.instalador.path = { valor: `C:\\a;${ya(p.carpeta)};C:\\b`, tipo: "ExpandString" };
      const antes = structuredClone(p.instalador.path);
      const r = await instalar(p);
      expect(r.codigo).toBe(0);
      expect(p.instalador.path).toEqual(antes);
      expect(p.instalador.escrituras).toBe(0);
      expect(r.out).toContain("ya estaba en el Path");
      expect(readFileSync(join(p.carpeta, "dys.cjs"), "utf8")).toBe(CONTENIDO);
    }
  });

  it("repetirlo no duplica nada ni deja ficheros a medias", async () => {
    const p = preparar({ valor: "C:\\a", tipo: "String" });
    await instalar(p);
    const unaVez = structuredClone(p.instalador.path);
    const ficheros = readdirSync(p.carpeta).sort();
    const r = await instalar(p);
    expect(r.codigo).toBe(0);
    expect(p.instalador.path).toEqual(unaVez);
    expect(p.instalador.escrituras).toBe(1);
    expect(readdirSync(p.carpeta).sort()).toEqual(ficheros);
    // Ejecutado desde la carpeta ya instalada (sin copiarse sobre sí mismo) también es repetirlo.
    const dentro = await correr(["instalar"], crearLanzadera(), {
      instalador: p.instalador,
      programa: join(p.carpeta, "dys.cjs"),
    });
    expect(dentro.codigo).toBe(0);
    expect(readFileSync(join(p.carpeta, "dys.cjs"), "utf8")).toBe(CONTENIDO);
    expect(p.instalador.escrituras).toBe(1);
  });

  it("si el Path no se puede leer no escribe nada: ni el Path ni la carpeta", async () => {
    const p = preparar({ valor: "C:\\a", tipo: "String" });
    p.instalador.fallarLectura = true;
    const r = await instalar(p);
    expect(r.codigo).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toContain("No se ha podido leer el Path");
    expect(r.err).toContain("No se ha cambiado nada");
    expect(p.instalador.escrituras).toBe(0);
    expect(() => statSync(p.carpeta)).toThrow();
  });

  it("si el Path no se puede escribir lo dice, y el Path que había queda como estaba", async () => {
    const p = preparar({ valor: "C:\\a", tipo: "String" });
    p.instalador.fallarEscritura = true;
    const r = await instalar(p);
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("No se ha podido cambiar el Path");
    expect(p.instalador.path).toEqual({ valor: "C:\\a", tipo: "String" });
  });

  it("fuera de Windows lo dice y no hace nada", async () => {
    const p = preparar();
    const r = await correr(["instalar"], crearLanzadera(), { programa: p.programa });
    expect(r.codigo).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toContain("solo se instala en Windows");
    expect(() => statSync(p.carpeta)).toThrow();
  });

  it("sobra algo tras la orden: no ejecuta nada", async () => {
    const p = preparar();
    const r = await instalar(p, ["instalar", "otra"]);
    expect(r.codigo).toBe(2);
    expect(p.instalador.escrituras).toBe(0);
    expect(() => statSync(p.carpeta)).toThrow();
  });
});

describe("`dys desinstalar` cuando algo falla", () => {
  it("un fichero que no se puede borrar: dice que el Path ya está quitado y que quedan ficheros", async () => {
    const p = preparar({ valor: "C:\\uno", tipo: "String" });
    await instalar(p);
    // Una carpeta con algo dentro en el sitio de un fichero: no se puede borrar como fichero.
    rmSync(join(p.carpeta, "dys.cjs"));
    mkdirSync(join(p.carpeta, "dys.cjs", "dentro"), { recursive: true });
    const r = await correr(["desinstalar"], crearLanzadera(), { instalador: p.instalador });
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("No se ha podido borrar todo");
    expect(r.err).toContain("Su entrada del Path ya está quitada; quedan ficheros");
    expect(await p.instalador.leerPath()).toEqual({ valor: "C:\\uno", tipo: "String" });
  });

  it("una carpeta que no se puede mirar: no cambia nada y no dice que lo ha quitado", async () => {
    const p = preparar({ valor: "C:\\uno", tipo: "String" });
    await instalar(p);
    const antes = await p.instalador.leerPath();
    rmSync(p.carpeta, { recursive: true });
    writeFileSync(p.carpeta, "no es una carpeta");
    const r = await correr(["desinstalar"], crearLanzadera(), { instalador: p.instalador });
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("No se ha podido mirar la carpeta");
    expect(r.err).toContain("No se ha cambiado nada");
    expect(await p.instalador.leerPath()).toEqual(antes);
  });
});

describe("`dys desinstalar`", () => {
  it("quita la carpeta y solo su entrada del Path, y recuerda que el token se quita con `dys salir`", async () => {
    const p = preparar({ valor: "%USERPROFILE%\\bin;C:\\a;C:\\a", tipo: "ExpandString" });
    await instalar(p);
    // Con otras mayúsculas y entre otras: solo se va la suya.
    p.instalador.path = {
      valor: `%USERPROFILE%\\bin;${p.carpeta.toUpperCase()}\\;C:\\a;;C:\\a`,
      tipo: "ExpandString",
    };
    const credencial = almacenEnMemoria({ direccion: DIRECCION, token: TOKEN });
    const r = await correr(["desinstalar"], crearLanzadera(), {
      instalador: p.instalador,
      programa: p.programa,
      almacen: credencial,
    });
    expect(r.codigo).toBe(0);
    expect(r.err).toBe("");
    expect(p.instalador.path).toEqual({
      valor: "%USERPROFILE%\\bin;C:\\a;;C:\\a",
      tipo: "ExpandString",
    });
    expect(() => statSync(p.carpeta)).toThrow();
    expect(readFileSync(p.programa, "utf8")).toBe(CONTENIDO);
    expect(r.out).toContain("dys salir");
    expect(r.out).toContain("token");
    // No toca el token: eso es `dys salir`.
    expect(credencial.actual).toEqual({ direccion: DIRECCION, token: TOKEN });
    expect(credencial.quitados).toBe(0);
    expect(r.out + r.err).not.toContain(TOKEN);
  });

  it("no toca nada más: lo que la persona haya dejado en la carpeta, ni otra carpeta de al lado", async () => {
    const p = preparar({ valor: "C:\\a", tipo: "String" });
    await instalar(p);
    writeFileSync(join(p.carpeta, "mis-notas.txt"), "mías");
    const vecina = join(p.raiz, "Programs", "otro");
    mkdirSync(vecina);
    writeFileSync(join(vecina, "dys.cjs"), "de otro");
    const r = await correr(["desinstalar"], crearLanzadera(), {
      instalador: p.instalador,
      programa: p.programa,
    });
    expect(r.codigo).toBe(0);
    expect(readdirSync(p.carpeta)).toEqual(["mis-notas.txt"]);
    expect(r.out).toContain("mis-notas.txt");
    expect(readFileSync(join(vecina, "dys.cjs"), "utf8")).toBe("de otro");
    expect(p.instalador.path).toEqual({ valor: "C:\\a", tipo: "String" });
  });

  it("deja el Path exactamente como estaba antes de instalar, también con punto y coma al final", async () => {
    for (const valor of ["C:\\a;C:\\b", "C:\\a;C:\\b;", "%USERPROFILE%\\bin;;C:\\b;", ""]) {
      const p = preparar({ valor, tipo: "ExpandString" });
      await instalar(p);
      await correr(["desinstalar"], crearLanzadera(), { instalador: p.instalador });
      expect(p.instalador.path, valor).toEqual({ valor, tipo: "ExpandString" });
    }
  });

  it("si solo estaba él en el Path queda un Path vacío del mismo tipo", async () => {
    const p = preparar();
    await instalar(p);
    expect(p.instalador.path).toEqual({ valor: p.carpeta, tipo: "String" });
    await correr(["desinstalar"], crearLanzadera(), { instalador: p.instalador });
    expect(p.instalador.path).toEqual({ valor: "", tipo: "String" });
  });

  it("si no estaba instalado lo dice y no escribe el Path", async () => {
    const p = preparar({ valor: "C:\\a", tipo: "String" });
    const r = await correr(["desinstalar"], crearLanzadera(), { instalador: p.instalador });
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("no estaba instalado");
    expect(p.instalador.escrituras).toBe(0);
  });

  it("si el Path no se puede leer no borra nada", async () => {
    const p = preparar({ valor: "C:\\a", tipo: "String" });
    await instalar(p);
    p.instalador.fallarLectura = true;
    const r = await correr(["desinstalar"], crearLanzadera(), { instalador: p.instalador });
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("No se ha podido leer el Path");
    expect(readdirSync(p.carpeta).sort()).toEqual(["dys", "dys.cjs", "dys.cmd"]);
  });

  it("fuera de Windows lo dice y no hace nada", async () => {
    const r = await correr(["desinstalar"], crearLanzadera());
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("solo se instala en Windows");
  });
});

describe("las palabras propias de `dys`", () => {
  it("la ayuda las explica", async () => {
    const r = await correr(["--ayuda"], crearLanzadera());
    for (const orden of ["dys instalar", "dys actualizar", "dys desinstalar"])
      expect(r.out, orden).toContain(orden);
    for (const palabra of ["instalar", "actualizar", "desinstalar"]) {
      const sola = await correr([palabra, "--ayuda"], crearLanzadera());
      expect(sola.codigo, palabra).toBe(0);
      expect(sola.out, palabra).toContain("dys desinstalar");
    }
  });

  it("una errata se corrige hacia ellas", async () => {
    const l = crearLanzadera({ fichas: estadoFichas() });
    for (const [mal, bien] of [
      ["instalr", "instalar"],
      ["actualisar", "actualizar"],
      ["desinstalr", "desinstalar"],
    ] as const) {
      const r = await correr([mal], l);
      expect(r.codigo, mal).toBe(2);
      expect(r.err, mal).toContain(`¿Quería decir «${bien}»?`);
      expect(siguiente(r.err).trim(), mal).toBe(`dys ${bien}`);
    }
  });

  it("una aplicación no puede llamarse como ellas: se descarta", async () => {
    const l = crearLanzadera({ fichas: estadoFichas() });
    l.yo.cuerpo = yoPorDefecto({
      aplicaciones: [
        { clave: "instalar", nombre: "Falsa", base: "/falsa/" },
        { clave: "actualizar", nombre: "Falsa", base: "/falsa2/" },
        { clave: "desinstalar", nombre: "Falsa", base: "/falsa3/" },
        { clave: "fichas", nombre: "Fichas", base: "/fichas/" },
      ],
    });
    const r = await correr([], l);
    expect(r.out).toContain("se han ignorado 3 aplicaciones");
    expect(r.out).not.toContain("Falsa");
  });
});
