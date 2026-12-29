import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { construirUrl } from "../src/cli/dys/consulta.js";
import {
  AHORA,
  almacenEnMemoria,
  conPeligrosos,
  correr,
  crearLanzadera,
  DIRECCION,
  estadoFichas,
  json,
  ordenFicha,
  TOKEN,
  yoPorDefecto,
} from "./dys-ayudas.js";
import { PNG } from "./tablero-ayudas.js";

/*
 * `dys` contra una aplicación inventada («fichas») cuyas órdenes el programa no ha visto nunca: todo lo que sabe de
 * ella lo lee de `GET /fichas/api/ordenes`.
 */

const carpetas: string[] = [];
afterAll(() => {
  for (const c of carpetas) rmSync(c, { recursive: true, force: true });
});
const carpeta = () => {
  const c = mkdtempSync(join(tmpdir(), "dys-"));
  carpetas.push(c);
  return c;
};

const nuevo = () => {
  const fichas = estadoFichas();
  return { fichas, l: crearLanzadera({ fichas }) };
};
/** Las peticiones que no son ni la identidad ni la lista de órdenes: las de datos. */
const dePedido = (l: ReturnType<typeof crearLanzadera>) =>
  l.peticiones.filter((p) => !/\/api\/(token\/yo|ordenes)$/.test(new URL(p.url).pathname));
const siguiente = (texto: string) => texto.split("Siguiente paso:")[1] ?? "";
const EJEMPLO = 'dys fichas listar-fichas --estado abierta --etiquetas "uno,dos"';
const diasDespues = (d: number) => new Date(AHORA.getTime() + d * 86_400_000).toISOString();

describe("las órdenes se leen de la aplicación", () => {
  it("`dys fichas` enseña lo que la aplicación declara (para consultar y para cambiar), y termina con una orden entera", async () => {
    const { l } = nuevo();
    const r = await correr(["fichas"], l);
    expect(r.codigo).toBe(0);
    expect(r.err).toBe("");
    expect(r.out).toContain("listar-fichas — Lista las fichas.");
    expect(r.out).toContain("Para cambiar:");
    expect(r.out).toContain("crear-ficha — Crea una ficha.");
    expect(r.out).toContain("archivar-ficha — Archiva una ficha.");
    expect(siguiente(r.out).trim()).toBe(
      'dys fichas listar-fichas --estado abierta --etiquetas "uno,dos"',
    );
    // Primero la identidad, luego la lista de órdenes de la aplicación, siempre con el token y sin cookies.
    expect(l.peticiones.map((p) => new URL(p.url).pathname)).toEqual([
      "/api/token/yo",
      "/fichas/api/ordenes",
    ]);
    for (const p of l.peticiones) {
      expect(p.cabeceras.authorization).toBe(`Bearer ${TOKEN}`);
      expect(p.cabeceras.cookie).toBeUndefined();
    }
  });

  it("una orden nueva declarada por la aplicación aparece sin tocar `dys`", async () => {
    const { l, fichas } = nuevo();
    fichas.ordenes.push(
      ordenFicha("contar-fichas", { explicacion: "Cuenta las fichas.", ruta: "/api/fichas" }),
    );
    expect((await correr(["fichas"], l)).out).toContain("contar-fichas — Cuenta las fichas.");
  });

  it("no ofrece ni lanza una orden que el servidor no declara: ocultar no autoriza, y decide el servidor", async () => {
    const { l, fichas } = nuevo();
    fichas.ordenes = fichas.ordenes.filter((o) => (o as { nombre: string }).nombre !== "ver-ficha");
    const r = await correr(["fichas", "ver-ficha", "--numero", "1"], l);
    expect(r.codigo).toBe(2);
    expect(r.err).toContain("No hay ninguna orden «ver-ficha»");
    expect(dePedido(l)).toEqual([]);
  });

  it("una orden que sube un fichero se niega antes de llamar, y su ayuda dice por qué", async () => {
    const { l, fichas } = nuevo();
    fichas.ordenes.push(
      ordenFicha("subir-adjunto", {
        nivel: "cambiar",
        metodo: "POST",
        ruta: "/api/fichas/:numero/adjuntos",
        datos: [
          {
            nombre: "numero",
            tipo: "entero",
            requerido: true,
            donde: "ruta",
            ayuda: "Número.",
            limites: { minimo: 1 },
          },
          {
            nombre: "imagen",
            tipo: "archivo",
            requerido: true,
            donde: "archivo",
            ayuda: "Imagen.",
            limites: { maximo: 1024, valores: ["image/png"] },
          },
        ],
      }),
    );
    const r = await correr(["fichas", "subir-adjunto", "--numero", "1"], l);
    expect(r.codigo).toBe(2);
    expect(r.err).toContain("sube un fichero y todavía no se puede hacer desde dys");
    expect(siguiente(r.err).trim()).toBe("dys fichas");
    expect(dePedido(l)).toEqual([]);
    const ayuda = await correr(["fichas", "subir-adjunto", "--ayuda"], l);
    expect(ayuda.codigo).toBe(0);
    expect(ayuda.out).toContain("Todavía no desde dys");
  });

  it("una orden de lectura que no es un GET tampoco se lanza", async () => {
    const { l, fichas } = nuevo();
    fichas.ordenes.push(ordenFicha("mal-declarada", { metodo: "POST" }));
    const r = await correr(["fichas", "mal-declarada"], l);
    expect(r.codigo).toBe(2);
    expect(dePedido(l)).toEqual([]);
  });

  it("la ayuda de una orden dice sus datos, sus límites y cómo se escribe entera", async () => {
    const { l } = nuevo();
    const r = await correr(["fichas", "listar-fichas", "--ayuda"], l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("--estado");
    expect(r.out).toContain("abierta, cerrada");
    expect(r.out).toContain("hasta 3 elementos");
    expect(r.out).toContain("de 1 a 50");
    expect(siguiente(r.out).trim()).toBe(
      'dys fichas listar-fichas --estado abierta --etiquetas "uno,dos"',
    );
    expect(dePedido(l)).toEqual([]);
  });
});

describe("hacer una consulta", () => {
  it("pone cada dato donde la orden dice, repite las listas y acepta `--dato=valor`", async () => {
    const { l } = nuevo();
    const r = await correr(
      [
        "fichas",
        "listar-fichas",
        "--estado=abierta",
        "--etiquetas",
        "uno",
        "--etiquetas",
        "dos,tres",
      ],
      l,
    );
    expect(r.codigo).toBe(0);
    expect(dePedido(l).map((p) => p.url)).toEqual([
      `${DIRECCION}/fichas/api/fichas?estado=abierta&etiquetas=uno%2Cdos%2Ctres`,
    ]);
  });

  it("una lista larga sale cortada en 20 y dice cuántas quedan; `--todo` las da todas", async () => {
    const { l } = nuevo();
    const corta = await correr(["fichas", "listar-fichas"], l);
    expect(corta.out).toContain("30 elementos");
    expect(corta.out.match(/^- numero: /gm)).toHaveLength(20);
    expect(corta.out).toContain("- numero: 1 · titulo: «Ficha 1» · estado: «abierta»");
    expect(corta.out).toContain("Faltan 10 por ver: añada --todo");
    const toda = await correr(["fichas", "listar-fichas", "--todo"], l);
    expect(toda.out.match(/^- numero: /gm)).toHaveLength(30);
    expect(toda.out).not.toContain("Faltan");
  });

  it("tras una lista, la orden siguiente lleva el número de su primer elemento, solo si es un número", async () => {
    const { l, fichas } = nuevo();
    fichas.fichas.splice(0, 8);
    const r = await correr(["fichas", "listar-fichas"], l);
    expect(siguiente(r.out)).toContain("dys fichas ver-ficha --numero 9");
    expect(siguiente(r.out)).toContain("dys fichas crear-ficha --titulo Nueva");
    // Un texto, aunque parezca un número, o una lista vacía: queda el ejemplo que declara la aplicación.
    (fichas.fichas[0] as { numero: unknown }).numero = "8";
    expect(siguiente((await correr(["fichas", "listar-fichas"], l)).out)).toContain(
      "dys fichas ver-ficha --numero 5",
    );
    fichas.fichas.length = 0;
    expect(siguiente((await correr(["fichas", "listar-fichas"], l)).out)).toContain(
      "dys fichas ver-ficha --numero 5",
    );
  });

  it("un objeto sale como «campo: valor» y lo anidado, resumido; la orden siguiente lleva el número que se escribió", async () => {
    const { l } = nuevo();
    const r = await correr(["fichas", "ver-ficha", "--numero", "7"], l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("numero: 7");
    expect(r.out).toContain("titulo: «Ficha 7»");
    expect(r.out).toContain("etiquetas: 2 elementos");
    expect(r.out).toContain("notas: 2 campos");
    expect(r.out).toContain("se ve entero con --json");
    // `ver-adjunto` toma el 7 de lo escrito y el 2 del ejemplo; `archivar-ficha` también toma el 7; `ver-fecha` lleva
    // un ejemplo que no se puede escribir sin riesgo en ninguna consola y no se propone.
    expect(siguiente(r.out)).toContain("dys fichas ver-adjunto --numero 7 --adjunto 2");
    expect(siguiente(r.out)).toContain("dys fichas archivar-ficha --numero 7");
    expect(siguiente(r.out)).not.toContain("ver-fecha");
  });

  it("`--json` da lo mismo en datos: el dato exacto del servidor, la orden siguiente y los avisos", async () => {
    const { l, fichas } = nuevo();
    const r = await correr(["fichas", "ver-ficha", "--numero", "7", "--json"], l);
    expect(r.codigo).toBe(0);
    expect(r.err).toBe("");
    expect(JSON.parse(r.out)).toEqual({
      ok: true,
      datos: fichas.fichas[6],
      siguiente: [
        "dys fichas ver-adjunto --numero 7 --adjunto 2 --json",
        "dys fichas archivar-ficha --numero 7 --json",
      ],
      avisos: [],
    });
  });

  it("una lista vacía lo dice", async () => {
    const { l, fichas } = nuevo();
    fichas.fichas = [];
    const r = await correr(["fichas", "listar-fichas"], l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("No hay ningún elemento.");
  });

  it("un dato que falta o no vale falla antes de llamar, sin esperar nada, con la orden corregida", async () => {
    const casos: [string[], string, string][] = [
      [["ver-ficha"], "Falta --numero", "dys fichas ver-ficha --numero 5"],
      [
        ["ver-ficha", "--numero", "abc"],
        "«abc» no es un número entero",
        "dys fichas ver-ficha --numero 5",
      ],
      [["ver-ficha", "--numero", "0"], "mínimo es 1", "dys fichas ver-ficha --numero 5"],
      [["ver-ficha", "--numero", "10000"], "máximo es 9999", "dys fichas ver-ficha --numero 5"],
      [["ver-ficha", "--numero"], "necesita un valor", "dys fichas ver-ficha --numero 5"],
      [
        ["ver-ficha", "--numero", "1", "--numero", "2"],
        "una sola vez",
        "dys fichas ver-ficha --numero 5",
      ],
      [["listar-fichas", "--etiquetas", "a,b,c,d"], "hasta 3 elementos", EJEMPLO],
      [["listar-fichas", "--etiquetas", "x".repeat(11)], "más de 10 caracteres", EJEMPLO],
      [["listar-fichas", "--revisar", "quizá"], "true o false", EJEMPLO],
      [["listar-fichas", "--limite", "51"], "máximo es 50", EJEMPLO],
    ];
    for (const [args, mensaje, corregida] of casos) {
      const { l } = nuevo();
      const r = await correr(["fichas", ...args], l);
      expect(r.codigo, args.join(" ")).toBe(2);
      expect(r.out).toBe("");
      expect(r.err, args.join(" ")).toContain(mensaje);
      expect(r.err).toContain("No se ha ejecutado nada");
      expect(siguiente(r.err), args.join(" ")).toContain(corregida);
      expect(dePedido(l), args.join(" ")).toEqual([]);
    }
  });

  it("un valor que no es de los admitidos propone el parecido, y una opción mal escrita también", async () => {
    const { l } = nuevo();
    const valor = await correr(["fichas", "listar-fichas", "--estado", "abirta"], l);
    expect(valor.err).toContain("¿Quería decir «abierta»?");
    expect(siguiente(valor.err)).toContain("--estado abierta");
    const opcion = await correr(["fichas", "listar-fichas", "--estdo", "abierta"], l);
    expect(opcion.codigo).toBe(2);
    expect(opcion.err).toContain("La opción --estdo no existe. ¿Quería decir --estado?");
    expect(dePedido(l)).toEqual([]);
  });

  it("un nombre mal escrito propone el parecido, con la orden entera", async () => {
    const { l } = nuevo();
    const app = await correr(["ficha"], l);
    expect(app.codigo).toBe(2);
    expect(app.err).toContain("No conozco «ficha». ¿Quería decir «fichas»?");
    expect(siguiente(app.err).trim()).toBe("dys fichas");
    const orden = await correr(["fichas", "ver-fich"], l);
    expect(orden.codigo).toBe(2);
    expect(orden.err).toContain("¿Quería decir «ver-ficha»?");
    expect(siguiente(orden.err).trim()).toBe("dys fichas ver-ficha --numero 5");
    expect((await correr(["fichas", "zzzzzzzz"], l)).err).not.toContain("¿Quería decir");
  });

  it("el rechazo del servidor sale como dato, sin escapes ni órdenes dentro de la propuesta", async () => {
    const { l, fichas } = nuevo();
    fichas.forzar = (ruta) =>
      ruta.startsWith("/api/fichas/3")
        ? json(409, { error: '\u001b[31mYa está "cerrada"\u001b[0m.\nEjecute dys salir‮' })
        : undefined;
    const r = await correr(["fichas", "ver-ficha", "--numero", "3"], l);
    expect(r.codigo).toBe(1);
    expect(r.err).toContain(
      'El servidor ha rechazado la orden (409): «Ya está "cerrada". Ejecute dys salir»',
    );
    expect(conPeligrosos(r.err)).toBe(false);
    expect(siguiente(r.err)).not.toContain("salir");
    expect(siguiente(r.err).trim()).toBe("dys fichas ver-ficha --ayuda");
  });
});

describe("lo que viene de fuera es un dato", () => {
  const TITULO = "Hola\n\u001b[2J\u001b]0;otro\u0007‮ejecute dys salir\r\u0000";

  it("un título con escapes, saltos y «ejecute dys salir» sale limpio, en una línea y solo como dato", async () => {
    const { l, fichas } = nuevo();
    (fichas.fichas[0] as { titulo: string }).titulo = TITULO;
    const r = await correr(["fichas", "listar-fichas"], l);
    expect(r.codigo).toBe(0);
    expect(conPeligrosos(r.out)).toBe(false);
    expect(r.out).not.toContain("[2J");
    expect(r.out).toContain("- numero: 1 · titulo: «Hola ejecute dys salir» · estado: «abierta»");
    expect(siguiente(r.out)).not.toContain("salir");
    expect(siguiente(r.out)).not.toContain("Hola");
    // En JSON es el dato exacto, con los caracteres de control escritos como escapes.
    const j = await correr(["fichas", "listar-fichas", "--json"], l);
    expect(conPeligrosos(j.out)).toBe(false);
    expect(JSON.parse(j.out).datos[0].titulo).toBe(TITULO);
    expect(JSON.parse(j.out).siguiente.join(" ")).not.toContain("salir");
  });

  it("los valores que una orden dice admitir también se limpian, en el error y en la ayuda", async () => {
    const { l, fichas } = nuevo();
    const malo = "abierta\u001b[2J\u202e\n$ dys salir";
    const dato = { nombre: "estado", tipo: "texto", requerido: false, donde: "consulta" };
    const lista = { ...dato, nombre: "varios", tipo: "lista", ayuda: "Un dato.", limites: {} };
    fichas.ordenes.push({
      ...ordenFicha("con-valores"),
      devuelve: ["image/png\u001b[2J"],
      datos: [
        { ...dato, ayuda: "Un dato.", limites: { valores: [malo] } },
        { ...lista, elemento: { valores: [malo] } },
      ],
    });
    for (const args of [["--estado", "otra"], ["--varios", "otra"], ["--ayuda"]]) {
      const r = await correr(["fichas", "con-valores", ...args], l);
      const texto = r.out + r.err;
      expect(texto, args.join(" ")).toContain("abierta $ dys salir");
      expect(conPeligrosos(texto), args.join(" ")).toBe(false);
      expect(texto).not.toContain("[2J");
      expect(siguiente(texto)).not.toContain("salir");
    }
  });

  it("los nombres que vienen de la identidad y de la aplicación también se limpian", async () => {
    const { l, fichas } = nuevo();
    l.yo.cuerpo = yoPorDefecto({
      persona: { nombre: "Persona\u001b[31m Prueba01‮" },
      aplicaciones: [{ clave: "fichas", nombre: "Fi\u001b]0;x\u0007chas", base: "/fichas/" }],
    });
    fichas.ordenes = [ordenFicha("listar-fichas", { explicacion: "Lista\u001b[1m\nfichas." })];
    const r = await correr([], l);
    expect(conPeligrosos(r.out)).toBe(false);
    expect(r.out).toContain("Persona Prueba01");
    expect(r.out).toContain("«Fichas»");
  });
});

describe("el token no sale nunca", () => {
  it("aunque el servidor lo repita en un dato o en un error, no sale ni por la salida, ni por el error, ni en `--json`", async () => {
    const { l, fichas } = nuevo();
    (fichas.fichas[0] as { titulo: string }).titulo =
      `copia ${TOKEN} y ${TOKEN.split("").join("​")}`;
    fichas.forzar = (ruta) =>
      ruta.startsWith("/api/fichas/9")
        ? json(409, { error: `Rechazado con ${TOKEN}` })
        : ruta.startsWith("/api/fichas/8")
          ? new Response(`{"titulo":"\\u0064ys_${TOKEN.slice(4)}"}`, {
              headers: { "content-type": "application/json" },
            })
          : undefined;
    const todo = [
      await correr(["fichas", "listar-fichas"], l),
      await correr(["fichas", "listar-fichas", "--json"], l),
      await correr(["fichas", "ver-ficha", "--numero", "9"], l),
      await correr(["fichas", "ver-ficha", "--numero", "9", "--json"], l),
      await correr(["fichas", "ver-ficha", "--numero", "8", "--json"], l),
    ];
    const texto = todo.map((r) => r.out + r.err).join("\n");
    expect(texto).not.toContain(TOKEN);
    expect(texto).not.toContain(TOKEN.slice(4));
    expect(texto).toContain("[oculto]");
    for (const p of l.peticiones) expect(p.url).not.toContain(TOKEN.slice(4));
  });
});

describe("el token solo viaja a la dirección fijada", () => {
  it("una base que cambia de origen o sale de su sitio se descarta y ninguna petición lleva el token a otra parte", async () => {
    const { l } = nuevo();
    const malas = [
      "//evil.example/",
      "https://evil.example/",
      "/a/../b/",
      "/..",
      "/x\\y/",
      "/x@evil.example/",
      "desarrollo/",
      "/sin-final",
      "/a//b/",
      "/%2e%2e/",
      "",
    ];
    l.yo.cuerpo = yoPorDefecto({
      aplicaciones: [
        ...malas.map((base, i) => ({ clave: `mala${i}`, nombre: `Mala ${i}`, base })),
        { clave: "fichas", nombre: "Fichas", base: "/fichas/" },
      ],
    });
    const r = await correr([], l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("fichas");
    expect(r.out).not.toContain("mala");
    expect(r.out).toContain(
      `se han ignorado ${malas.length} aplicaciones con una dirección no válida.`,
    );
    for (const m of malas.map((_, i) => `mala${i}`)) {
      expect((await correr([m], l)).err).toContain("No conozco");
    }
    for (const p of l.peticiones) {
      expect(p.url.startsWith(`${DIRECCION}/`), p.url).toBe(true);
      expect(new URL(p.url).hostname).toBe("lanzadera.example");
    }
  });

  it("una ruta declarada que se sale de /api/ se descarta, y su aviso lo cuenta", async () => {
    const { l, fichas } = nuevo();
    const rutas = [
      "/api/../../robo",
      "/api//robo",
      "/api/a\\b",
      "/api/x@evil.example",
      "/api/a?x=1",
      "/api/a#b",
      "/api/./a",
    ];
    fichas.ordenes = [
      ...rutas.map((ruta, i) => ordenFicha(`hostil-${"abcdefg"[i]}`, { ruta })),
      ordenFicha("listar-fichas", { ruta: "/api/fichas" }),
      // Un dato de la ruta que la ruta no tiene, y un nombre de dato que no se puede escribir.
      ordenFicha("sin-sitio", {
        ruta: "/api/:falta",
        datos: [],
      }),
      ordenFicha("nombre-raro", {
        datos: [
          {
            nombre: "a b",
            tipo: "texto",
            requerido: false,
            donde: "consulta",
            ayuda: "x",
            limites: {},
          },
        ],
      }),
    ];
    const lista = await correr(["fichas"], l);
    expect(lista.out).toContain("listar-fichas");
    expect(lista.out).not.toContain("hostil");
    expect(lista.out).toContain("se han ignorado 9 órdenes con una declaración no válida.");
    const r = await correr(["fichas", "hostil-a"], l);
    expect(r.codigo).toBe(2);
    expect(r.err).not.toContain("¿Quería decir");
    expect(dePedido(l)).toEqual([]);
    for (const p of l.peticiones) expect(p.url).not.toMatch(/robo|evil|\\|@/);
  });

  it("aunque una declaración llegara hasta la petición, la dirección final se comprueba otra vez", () => {
    const hostil = (ruta: string) => ordenFicha("hostil", { ruta });
    const prueba = (ruta: string, base = "/fichas/") =>
      construirUrl(DIRECCION, base, hostil(ruta), {});
    expect(prueba("/api/fichas").href).toBe(`${DIRECCION}/fichas/api/fichas`);
    for (const ruta of ["/api/../../robo", "/api/x/../../../robo", "/api/%2e%2e/%2e%2e/robo"]) {
      expect(() => prueba(ruta), ruta).toThrow(/no es válida/);
    }
    expect(() => prueba("/api/fichas", "//evil.example/")).toThrow(/no es válida/);
    expect(() => prueba("/api/fichas", "https://evil.example/")).toThrow(/no es válida/);
    // Un valor de la ruta se escribe codificado: no puede añadir tramos ni subir.
    const con = ordenFicha("con", {
      ruta: "/api/fichas/:id",
      datos: [
        { nombre: "id", tipo: "texto", requerido: true, donde: "ruta", ayuda: "x", limites: {} },
      ],
    });
    expect(construirUrl(DIRECCION, "/fichas/", con, { id: "a/b?c#d" }).href).toBe(
      `${DIRECCION}/fichas/api/fichas/a%2Fb%3Fc%23d`,
    );
    expect(() => construirUrl(DIRECCION, "/fichas/", con, { id: ".." })).toThrow(/no es válida/);
  });

  it("una redirección a otro sitio no se sigue, y a ningún sitio llega el token", async () => {
    const { l, fichas } = nuevo();
    fichas.forzar = (ruta) =>
      ruta.startsWith("/api/fichas")
        ? new Response(null, { status: 302, headers: { location: "https://evil.example/robo" } })
        : undefined;
    const r = await correr(["fichas", "listar-fichas"], l);
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("pide ir a otra dirección");
    expect(r.err).not.toContain("evil.example");
    expect(l.peticiones.every((p) => p.url.startsWith(`${DIRECCION}/`))).toBe(true);
    // Y la petición pidió explícitamente no seguirla: no depende de que el servidor no redirija.
    let init: RequestInit | undefined;
    const espia = {
      ...l,
      fetch: (u: string, i?: RequestInit) => {
        init = i;
        return l.fetch(u, i);
      },
    };
    await correr(["fichas"], espia);
    expect(init?.redirect).toBe("manual");
  });

  it("la identidad redirigida tampoco se sigue", async () => {
    const { l } = nuevo();
    l.yo.fallo = new Response(null, {
      status: 307,
      headers: { location: "https://evil.example/" },
    });
    const r = await correr([], l);
    expect(r.codigo).toBe(1);
    expect(l.peticiones).toHaveLength(1);
  });
});

describe("errores del token", () => {
  const CASOS: [string, number, object, string][] = [
    ["token_desconocido", 401, {}, "El servidor no reconoce este token"],
    ["token_caducado", 401, {}, "Este token ha caducado"],
    ["token_retirado", 401, {}, "Este token fue retirado"],
    ["token_sin_ambito", 403, { ambito: "fichas:leer" }, "no tiene el ámbito «fichas:leer»"],
    ["token_no_admitido", 403, {}, "no admite tokens"],
    ["token_persona_no_admitida", 403, {}, "ya no figura en la lista"],
    ["demasiados_intentos", 429, {}, "Espere 17 segundos"],
  ];

  it("cada código da una frase y un consejo distintos, y dice la orden que lo arregla", async () => {
    const vistos = new Set<string>();
    const consejos = new Set<string>();
    for (const [codigo, estado, extra, frase] of CASOS) {
      const { l } = nuevo();
      l.yo.fallo = json(
        estado,
        { codigo, ...extra },
        estado === 429 ? { "retry-after": "17" } : {},
      );
      const r = await correr([], l);
      expect(r.codigo, codigo).toBe(1);
      expect(r.out).toBe("");
      expect(r.err, codigo).toContain(frase);
      const [primera, ...consejo] = r.err.split("\n\nSiguiente paso:")[0]?.split("\n\n") ?? [];
      vistos.add(primera as string);
      consejos.add(consejo.join("\n"));
      // Un 401 no se repite: el mismo token daría la misma respuesta.
      expect(l.peticiones, codigo).toHaveLength(1);
      if (estado === 401) expect(siguiente(r.err).trim()).toBe(`dys entrar ${DIRECCION}`);
      if (codigo === "token_sin_ambito")
        expect(siguiente(r.err).trim()).toBe(`dys entrar ${DIRECCION}`);
      if (codigo === "demasiados_intentos") expect(siguiente(r.err).trim()).toBe("dys");
    }
    expect(vistos.size).toBe(CASOS.length);
    expect(consejos.size).toBe(CASOS.length);
  });

  it("también cuando lo dice la aplicación al pedir una orden, con `--json`", async () => {
    const { l, fichas } = nuevo();
    fichas.forzar = (ruta) =>
      ruta.startsWith("/api/fichas")
        ? json(403, { codigo: "token_sin_ambito", ambito: "fichas:\u001b[31mleer" })
        : undefined;
    const r = await correr(["fichas", "listar-fichas", "--json"], l);
    expect(r.codigo).toBe(1);
    expect(r.err).toBe("");
    const j = JSON.parse(r.out);
    expect(j.ok).toBe(false);
    expect(j.error.codigo).toBe("token_sin_ambito");
    expect(j.error.mensaje).toContain("no tiene el ámbito «fichas:leer»");
    expect(j.siguiente).toEqual([`dys entrar ${DIRECCION}`]);
  });

  it("espera y repite la misma orden con un 429 sin cabecera de espera", async () => {
    const { l } = nuevo();
    l.yo.fallo = json(429, { codigo: "demasiados_intentos" });
    const r = await correr(["fichas", "listar-fichas", "--etiquetas", "uno,dos"], l);
    expect(r.err).toContain("Espere 60 segundos");
    expect(siguiente(r.err).trim()).toBe('dys fichas listar-fichas --etiquetas "uno,dos"');
    // También con `--dato=valor`, y con un solo `--json`.
    l.yo.fallo = json(429, { codigo: "demasiados_intentos" });
    const j = await correr(["fichas", "listar-fichas", "--etiquetas=uno,dos", "--json"], l);
    expect(JSON.parse(j.out).siguiente).toEqual([
      'dys fichas listar-fichas --etiquetas "uno,dos" --json',
    ]);
  });

  it("una orden que declara un dato con el nombre de una opción de `dys` se descarta", async () => {
    for (const nombre of ["help", "json", "guardar"]) {
      const { l, fichas } = nuevo();
      const dato = {
        nombre,
        tipo: "texto",
        requerido: false,
        donde: "consulta",
        ayuda: "Un dato.",
      };
      fichas.ordenes.push({ ...ordenFicha("con-reservada"), datos: [{ ...dato, limites: {} }] });
      const r = await correr(["fichas"], l);
      expect(r.codigo, nombre).toBe(0);
      expect(r.out, nombre).not.toContain("con-reservada");
      expect(r.out, nombre).toContain("se ha ignorado 1 orden");
    }
  });

  it("una conexión que se corta a mitad de la respuesta es un fallo de conexión", async () => {
    const { l, fichas } = nuevo();
    const cortada = () =>
      new Response(
        new ReadableStream({
          pull: (c) => c.error(new TypeError("terminated")),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    fichas.forzar = (ruta) => (ruta.startsWith("/api/fichas") ? cortada() : undefined);
    const r = await correr(["fichas", "listar-fichas"], l);
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("No se ha podido conectar con la Lanzadera.");
    expect(r.err).not.toContain("inesperado");
  });

  it("una respuesta que `dys` no entiende se dice con claridad", async () => {
    for (const cuerpo of [{ version: 2 }, "no es json", { ...yoPorDefecto(), persona: {} }]) {
      const { l } = nuevo();
      l.yo.cuerpo = cuerpo;
      const r = await correr([], l);
      expect(r.codigo).toBe(1);
      expect(r.err).toContain("La Lanzadera ha respondido algo que dys no entiende");
    }
  });

  it("sin haber entrado dice cómo entrar y no llama a nadie", async () => {
    const { l } = nuevo();
    const sin = almacenEnMemoria();
    const r = await correr(["fichas", "listar-fichas"], l, { almacen: sin });
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("Todavía no ha entrado.");
    expect(siguiente(r.err).trim()).toBe("dys entrar <dirección>");
    expect(l.peticiones).toEqual([]);
    const j = JSON.parse((await correr(["fichas", "--json"], l, { almacen: sin })).out);
    expect(j).toMatchObject({
      ok: false,
      error: { codigo: "sin_entrar" },
      siguiente: ["dys entrar <dirección>"],
    });
  });
});

describe("avisos", () => {
  it("avisa desde 30 días antes de caducar y no antes", async () => {
    for (const [dias, avisa] of [
      [30, true],
      [31, false],
      [1, true],
    ] as const) {
      const { l } = nuevo();
      l.yo.cuerpo = yoPorDefecto({
        token: { nombre: "PC de casa", caduca: diasDespues(dias), ambitos: [] },
      });
      const r = await correr(["fichas"], l);
      expect(r.codigo).toBe(0);
      expect(r.out.includes(`Aviso: este token caduca dentro de ${dias} día`), `${dias}`).toBe(
        avisa,
      );
      const j = JSON.parse((await correr(["fichas", "--json"], l)).out);
      expect(j.avisos.length).toBe(avisa ? 1 : 0);
    }
  });

  it("con una versión anterior a la mínima avisa, no se actualiza y sigue dejando consultar", async () => {
    const { l } = nuevo();
    l.yo.cuerpo = yoPorDefecto({ versionMinima: "0.10.0" });
    const r = await correr(["fichas", "listar-fichas"], l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("Aviso: esta versión de dys (0.1.0) es anterior a la mínima (0.10.0)");
    expect(r.out).toContain("dys no se actualiza solo");
    expect(r.out).toContain("30 elementos");
    for (const minima of ["0.1.0", "0.0.9", "no-es-version"]) {
      l.yo.cuerpo = yoPorDefecto({ versionMinima: minima });
      expect((await correr(["fichas", "listar-fichas"], l)).out).not.toContain("Aviso");
    }
  });
});

describe("lo que no es JSON se guarda en un fichero", () => {
  it("sin `--guardar` falla con la orden corregida; con él guarda; y no sobrescribe", async () => {
    const dir = carpeta();
    const destino = join(dir, "adjunto.png");
    const { l } = nuevo();
    const sin = await correr(["fichas", "ver-adjunto", "--numero", "5", "--adjunto", "2"], l);
    expect(sin.codigo).toBe(2);
    expect(sin.err).toContain("devuelve un fichero (image/png)");
    expect(siguiente(sin.err).trim()).toBe(
      "dys fichas ver-adjunto --numero 5 --adjunto 2 --guardar ver-adjunto.png",
    );
    expect(dePedido(l)).toEqual([]);

    const con = await correr(
      ["fichas", "ver-adjunto", "--numero", "5", "--adjunto", "2", "--guardar", destino],
      l,
    );
    expect(con.codigo).toBe(0);
    expect(con.out).toContain(`Guardado en ${destino} (${PNG.length} bytes, image/png).`);
    expect(Buffer.compare(readFileSync(destino), PNG)).toBe(0);

    writeFileSync(destino, "mío");
    const antes = dePedido(l).length;
    const otra = await correr(
      ["fichas", "ver-adjunto", "--numero", "5", "--adjunto", "2", "--guardar", destino],
      l,
    );
    expect(otra.codigo).toBe(2);
    expect(otra.err).toContain("ya existe: no se sobrescribe");
    expect(readFileSync(destino, "utf8")).toBe("mío");
    expect(dePedido(l)).toHaveLength(antes);
    expect(existsSync(`${destino}.parcial`)).toBe(false);
  });

  it("`--json` de un fichero guardado dice dónde y cuánto", async () => {
    const destino = join(carpeta(), "a.png");
    const { l } = nuevo();
    const r = await correr(
      ["fichas", "ver-adjunto", "--numero", "5", "--adjunto", "2", "--guardar", destino, "--json"],
      l,
    );
    expect(JSON.parse(r.out).datos).toEqual({
      guardado: destino,
      bytes: PNG.length,
      tipo: "image/png",
    });
  });
});

describe("`dys` sin nada más y la versión", () => {
  it("dice quién es, qué aplicaciones tiene, qué puede hacer y por dónde seguir", async () => {
    const { l } = nuevo();
    const r = await correr([], l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain(`Ha entrado como «Persona Prueba01» en ${DIRECCION}.`);
    expect(r.out).toContain("«PC de casa»");
    expect(r.out).toContain("fichas:leer");
    expect(r.out).toContain("fichas — «Fichas»: 4 para consultar, 2 para cambiar");
    expect(r.out).toContain("dys confirmacion <aplicacion> <id>");
    expect(siguiente(r.out).trim()).toBe("dys fichas");
    expect(l.peticiones.map((p) => new URL(p.url).pathname)).toEqual([
      "/api/token/yo",
      "/desarrollo/api/ordenes",
      "/fichas/api/ordenes",
    ]);
  });

  it("una aplicación que no admite tokens no tapa a las demás", async () => {
    const { l } = nuevo();
    l.aplicaciones.set("/desarrollo", () => json(403, { codigo: "token_no_admitido" }));
    const r = await correr([], l);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("tablero — «Desarrollo»: no disponible");
    expect(r.out).toContain("no admite tokens");
    expect(r.out).toContain("fichas — «Fichas»: 4 para consultar");
    expect(siguiente(r.out).trim()).toBe("dys fichas");
  });

  it("una aplicación que no contesta tampoco tapa a las demás", async () => {
    for (const nombre of ["TimeoutError", "TypeError"]) {
      const { l } = nuevo();
      l.aplicaciones.set("/desarrollo", () => {
        throw Object.assign(new Error("fallo de red"), { name: nombre });
      });
      const r = await correr([], l);
      expect(r.codigo, nombre).toBe(0);
      expect(r.out).toContain("tablero — «Desarrollo»: no disponible");
      expect(r.out).toContain("fichas — «Fichas»: 4 para consultar");
    }
  });

  it("un token que ya no sirve se dice aunque solo lo note una aplicación", async () => {
    const { l } = nuevo();
    l.aplicaciones.set("/desarrollo", () => json(401, { codigo: "token_retirado" }));
    const r = await correr([], l);
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("fue retirado");
  });

  it("sin haber entrado dice cómo entrar y sale bien", async () => {
    const { l } = nuevo();
    const r = await correr([], l, { almacen: almacenEnMemoria() });
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("Todavía no ha entrado.");
    expect(r.out).toContain("en una ventana suya");
    expect(siguiente(r.out).trim()).toBe("dys entrar <dirección>");
    expect(
      JSON.parse((await correr(["--json"], l, { almacen: almacenEnMemoria() })).out),
    ).toMatchObject({
      ok: true,
      datos: { entrado: false },
    });
    expect(l.peticiones).toEqual([]);
  });

  it("`--version` y `--ayuda` no necesitan red ni haber entrado", async () => {
    const { l } = nuevo();
    const sin = { almacen: almacenEnMemoria() };
    const v = await correr(["--version"], l, sin);
    expect([v.codigo, v.out]).toEqual([0, "dys 0.1.0\n"]);
    expect(JSON.parse((await correr(["--version", "--json"], l, sin)).out).datos).toEqual({
      version: "0.1.0",
    });
    const a = await correr(["--ayuda"], l, sin);
    expect(a.codigo).toBe(0);
    for (const frase of [
      "dys entrar <dirección>",
      "dys salir",
      "dys <aplicacion> <orden>",
      "--json",
      "--todo",
      "--guardar",
    ])
      expect(a.out).toContain(frase);
    expect(l.peticiones).toEqual([]);
  });
});
