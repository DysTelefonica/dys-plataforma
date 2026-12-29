import { describe, expect, it } from "vitest";
import type { Dato, Orden } from "../src/shared/ordenes.js";
import {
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

/*
 * Escrituras desde `dys` (`POST`, `PATCH`, `PUT`, `DELETE`), respuesta `202 confirmacion_pendiente` en operaciones
 * delicadas y consulta de estado mediante `dys confirmacion <aplicacion> <id>`.
 */

const siguiente = (texto: string) => texto.split("Siguiente paso:")[1] ?? "";
const dePedido = (l: ReturnType<typeof crearLanzadera>) =>
  l.peticiones.filter((p) => !/\/api\/(token\/yo|ordenes)$/.test(new URL(p.url).pathname));

const datoCuerpo = (nombre: string, extra: Partial<Dato> = {}): Dato => ({
  nombre,
  tipo: "texto",
  requerido: false,
  donde: "cuerpo",
  ayuda: `El campo ${nombre}.`,
  limites: {},
  ...extra,
});

const datoRuta = (nombre: string, extra: Partial<Dato> = {}): Dato => ({
  nombre,
  tipo: "entero",
  requerido: true,
  donde: "ruta",
  ayuda: `El parámetro ${nombre}.`,
  limites: { minimo: 1 },
  ...extra,
});

const ORDENES_ESCRITURA: Orden[] = [
  ordenFicha("ver-ficha", {
    explicacion: "Enseña una ficha.",
    ruta: "/api/fichas/:numero",
    datos: [datoRuta("numero")],
    ejemplo: { ruta: { numero: "5" }, consulta: {} },
  }),
  ordenFicha("crear-ficha", {
    explicacion: "Crea una ficha nueva.",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/fichas",
    datos: [
      datoCuerpo("titulo", { requerido: true, limites: { largoMin: 1, largoMax: 100 } }),
      datoCuerpo("prioridad", { tipo: "entero", limites: { minimo: 1, maximo: 5 } }),
      datoCuerpo("urgente", { tipo: "booleano" }),
      datoCuerpo("etiquetas", { tipo: "lista", limites: { largoMax: 3 } }),
      datoCuerpo("notas", { tipo: "objeto" }),
      datoCuerpo("nota", { ayuda: "Nota libre; puede ir vacía." }),
    ],
    ejemplo: {
      ruta: {},
      consulta: {},
      cuerpo: { titulo: "Nueva ficha", prioridad: 2, urgente: false, etiquetas: ["uno", "dos"] },
    },
    siguientes: ["ver-ficha"],
  }),
  ordenFicha("actualizar-ficha", {
    explicacion: "Actualiza parcialmente una ficha.",
    nivel: "cambiar",
    metodo: "PATCH",
    ruta: "/api/fichas/:numero",
    datos: [
      datoRuta("numero"),
      datoCuerpo("estado", { limites: { valores: ["abierta", "cerrada"] } }),
      datoCuerpo("fecha", { ayuda: "Fecha AAAA-MM-DD, o null para quitarla." }),
    ],
    ejemplo: { ruta: { numero: "5" }, consulta: {}, cuerpo: { estado: "cerrada" } },
    siguientes: ["ver-ficha"],
  }),
  ordenFicha("reemplazar-ficha", {
    explicacion: "Reemplaza una ficha.",
    nivel: "cambiar",
    metodo: "PUT",
    ruta: "/api/fichas/:numero",
    datos: [
      datoRuta("numero"),
      datoCuerpo("titulo", { requerido: true }),
      datoCuerpo("responsables", { tipo: "lista" }),
    ],
    ejemplo: { ruta: { numero: "5" }, consulta: {}, cuerpo: { titulo: "Actualizada" } },
  }),
  ordenFicha("borrar-ficha", {
    explicacion: "Elimina una ficha.",
    nivel: "cambiar",
    metodo: "DELETE",
    ruta: "/api/fichas/:numero",
    datos: [datoRuta("numero")],
    ejemplo: { ruta: { numero: "5" }, consulta: {} },
  }),
  ordenFicha("aprobar-ficha", {
    explicacion: "Aprueba definitivamente una ficha.",
    nivel: "cambiar",
    confirmacionFuerte: true,
    metodo: "POST",
    ruta: "/api/fichas/:numero/aprobar",
    datos: [
      datoRuta("numero"),
      datoCuerpo("motivo", { requerido: true, limites: { largoMin: 1, largoMax: 200 } }),
    ],
    ejemplo: { ruta: { numero: "5" }, consulta: {}, cuerpo: { motivo: "Todo correcto." } },
    siguientes: ["ver-ficha"],
  }),
  ordenFicha("subir-adjunto", {
    explicacion: "Sube una imagen a una ficha.",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/fichas/:numero/adjuntos",
    datos: [
      datoRuta("numero"),
      {
        nombre: "imagen",
        tipo: "archivo",
        requerido: true,
        donde: "archivo",
        ayuda: "Imagen PNG.",
        limites: { maximo: 1024, valores: ["image/png"] },
      },
    ],
    ejemplo: {
      ruta: { numero: "5" },
      consulta: {},
      archivo: { nombre: "a.png", tipo: "image/png" },
    },
  }),
];

function preparar() {
  const fichas = estadoFichas(ORDENES_ESCRITURA);
  const l = crearLanzadera({ fichas });
  return { fichas, l };
}

describe("ejecución de escrituras (`POST`, `PATCH`, `PUT`, `DELETE`)", () => {
  it("envía `POST` con cuerpo JSON tipado (texto, entero, booleano, lista, objeto, texto vacío) sin Cookie/Origin/Sec-Fetch-Site", async () => {
    const { fichas, l } = preparar();
    fichas.forzar = (ruta, metodo, cuerpo) => {
      if (ruta === "/api/fichas" && metodo === "POST") {
        const recibido = JSON.parse(cuerpo ?? "{}");
        return json(201, { numero: 31, ...recibido });
      }
      return undefined;
    };

    const r = await correr(
      [
        "fichas",
        "crear-ficha",
        "--titulo",
        "Alta de prueba",
        "--prioridad",
        "3",
        "--urgente",
        "--etiquetas",
        "alfa,beta",
        "--notas",
        '{"origen":"cli","revisado":true}',
        "--nota",
        "",
      ],
      l,
    );
    expect(r.codigo, r.err).toBe(0);
    expect(r.err).toBe("");
    expect(r.out).toContain("numero: 31");
    expect(r.out).toContain("titulo: «Alta de prueba»");
    // El `numero: 31` devuelto en el objeto se propaga a la orden siguiente `ver-ficha`.
    expect(siguiente(r.out).trim()).toBe("dys fichas ver-ficha --numero 31");

    const [pet] = dePedido(l);
    expect(pet?.metodo).toBe("POST");
    expect(pet?.url).toBe(`${DIRECCION}/fichas/api/fichas`);
    expect(pet?.cabeceras.authorization).toBe(`Bearer ${TOKEN}`);
    expect(pet?.cabeceras["content-type"]).toBe("application/json");
    expect(pet?.cabeceras.cookie).toBeUndefined();
    expect(pet?.cabeceras.origin).toBeUndefined();
    expect(pet?.cabeceras["sec-fetch-site"]).toBeUndefined();
    expect(pet?.redirect).toBe("manual");
    expect(pet?.credentials).toBe("omit");
    expect(JSON.parse(pet?.cuerpo ?? "{}")).toEqual({
      titulo: "Alta de prueba",
      prioridad: 3,
      urgente: true,
      etiquetas: ["alfa", "beta"],
      notas: { origen: "cli", revisado: true },
      nota: "",
    });
  });

  it("envía `PATCH` con parámetro de ruta, enum y `null` cuando la ayuda del dato lo admite", async () => {
    const { fichas, l } = preparar();
    fichas.forzar = (ruta, metodo, cuerpo) =>
      ruta === "/api/fichas/7" && metodo === "PATCH"
        ? json(200, { numero: 7, ...JSON.parse(cuerpo ?? "{}") })
        : undefined;

    const r = await correr(
      [
        "fichas",
        "actualizar-ficha",
        "--numero",
        "7",
        "--estado",
        "cerrada",
        "--fecha",
        "null",
        "--json",
      ],
      l,
    );
    expect(r.codigo, r.err).toBe(0);
    const [pet] = dePedido(l);
    expect(pet?.metodo).toBe("PATCH");
    expect(pet?.url).toBe(`${DIRECCION}/fichas/api/fichas/7`);
    expect(JSON.parse(pet?.cuerpo ?? "{}")).toEqual({ estado: "cerrada", fecha: null });
    expect(JSON.parse(r.out)).toEqual({
      ok: true,
      datos: { numero: 7, estado: "cerrada", fecha: null },
      siguiente: ["dys fichas ver-ficha --numero 7 --json"],
      avisos: [],
    });
  });

  it("envía `PUT` con lista vacía opcional y `DELETE` sin cuerpo ni `content-type` (204 No Content)", async () => {
    const { fichas, l } = preparar();
    fichas.forzar = (ruta, metodo, cuerpo) => {
      if (ruta === "/api/fichas/7" && metodo === "PUT")
        return json(200, { numero: 7, ...JSON.parse(cuerpo ?? "{}") });
      if (ruta === "/api/fichas/7" && metodo === "DELETE")
        return new Response(null, { status: 204 });
      return undefined;
    };

    const put = await correr(
      ["fichas", "reemplazar-ficha", "--numero", "7", "--titulo", "Nueva", "--responsables", ""],
      l,
    );
    expect(put.codigo, put.err).toBe(0);
    const [petPut] = dePedido(l);
    expect(petPut?.metodo).toBe("PUT");
    expect(JSON.parse(petPut?.cuerpo ?? "{}")).toEqual({ titulo: "Nueva", responsables: [] });

    const del = await correr(["fichas", "borrar-ficha", "--numero", "7"], l);
    expect(del.codigo, del.err).toBe(0);
    expect(del.out).toContain("Hecho.");
    const petDel = dePedido(l)[1];
    expect(petDel?.metodo).toBe("DELETE");
    expect(petDel?.cuerpo).toBeUndefined();
    expect(petDel?.cabeceras["content-type"]).toBeUndefined();
  });

  it("valida parámetros de escritura antes de llamar y propone la orden corregida (sin esperar por stdin)", async () => {
    const casos: [string[], string, string][] = [
      [
        ["crear-ficha"],
        "Falta --titulo",
        'dys fichas crear-ficha --titulo "Nueva ficha" --prioridad 2 --urgente false --etiquetas "uno,dos"',
      ],
      [
        ["crear-ficha", "--titulo", "Ok", "--prioridad", "9"],
        "el máximo es 5",
        'dys fichas crear-ficha --titulo Ok --prioridad 2 --urgente false --etiquetas "uno,dos"',
      ],
      [
        ["crear-ficha", "--titulo", "Ok", "--notas", "no-es-json"],
        "debe ser un objeto JSON",
        'dys fichas crear-ficha --titulo Ok --prioridad 2 --urgente false --etiquetas "uno,dos"',
      ],
      [
        ["crear-ficha", "--titulo", "Ok", "--notas", "[1,2]"],
        "debe ser un objeto JSON",
        'dys fichas crear-ficha --titulo Ok --prioridad 2 --urgente false --etiquetas "uno,dos"',
      ],
      [
        ["actualizar-ficha", "--numero", "7", "--estado", "cerada"],
        "¿Quería decir «cerrada»?",
        "dys fichas actualizar-ficha --numero 7 --estado cerrada",
      ],
      [
        ["actualizar-ficha", "--numero", "7", "--estdo", "cerrada"],
        "La opción --estdo no existe. ¿Quería decir --estado?",
        "dys fichas actualizar-ficha --numero 7 --estado cerrada",
      ],
    ];
    for (const [args, esperado, corregida] of casos) {
      const { l } = preparar();
      const r = await correr(["fichas", ...args], l);
      expect(r.codigo, args.join(" ")).toBe(2);
      expect(r.out, args.join(" ")).toBe("");
      expect(r.err, args.join(" ")).toContain(esperado);
      expect(r.err, args.join(" ")).toContain("No se ha ejecutado nada");
      expect(siguiente(r.err), args.join(" ")).toContain(corregida);
      expect(dePedido(l), args.join(" ")).toEqual([]);
    }

    // Y en modo `--json`, devuelve error estructurado con la orden corregida.
    const { l } = preparar();
    const j = await correr(
      ["fichas", "actualizar-ficha", "--numero", "7", "--estado", "cerada", "--json"],
      l,
    );
    expect(j.codigo).toBe(2);
    expect(j.err).toBe("");
    expect(JSON.parse(j.out)).toMatchObject({
      ok: false,
      error: { codigo: "uso" },
      siguiente: ["dys fichas actualizar-ficha --numero 7 --estado cerrada --json"],
    });
    expect(dePedido(l)).toEqual([]);
  });

  it("una orden que sube un fichero devuelve `todavia_no` antes de llamar y su ayuda lo explica", async () => {
    const { l } = preparar();
    const r = await correr(["fichas", "subir-adjunto", "--numero", "5", "--json"], l);
    expect(r.codigo).toBe(2);
    expect(JSON.parse(r.out)).toMatchObject({
      ok: false,
      error: { codigo: "todavia_no" },
      siguiente: ["dys fichas --json"],
    });
    expect(dePedido(l)).toEqual([]);
    const ayuda = await correr(["fichas", "subir-adjunto", "--ayuda"], l);
    expect(ayuda.codigo).toBe(0);
    expect(ayuda.out).toContain("sube un fichero");
  });
});

describe("operaciones delicadas (`202 confirmacion_pendiente`)", () => {
  it("trata `202 confirmacion_pendiente` como resultado limpio (código 0) y propone `dys confirmacion <app> <id>`", async () => {
    const { fichas, l } = preparar();
    fichas.forzar = (ruta, metodo) =>
      ruta === "/api/fichas/12/aprobar" && metodo === "POST"
        ? json(202, {
            codigo: "confirmacion_pendiente",
            error: "Esta operación requiere su confirmación en la Lanzadera.",
            confirmacion: {
              id: 42,
              estado: "pendiente",
              texto: "Aprobar la ficha 12 con motivo «Todo correcto.»",
              caducaEn: "2026-12-29T18:00:00.000Z",
            },
          })
        : undefined;

    const r = await correr(
      ["fichas", "aprobar-ficha", "--numero", "12", "--motivo", "Todo correcto."],
      l,
    );
    expect(r.codigo, r.err).toBe(0);
    expect(r.err).toBe("");
    expect(r.out).toContain("Pendiente de confirmación en la Lanzadera.");
    expect(r.out).toContain("todavía no se ha ejecutado");
    expect(r.out).toContain("Confirmación: 42");
    expect(r.out).toContain("Operación: «Aprobar la ficha 12 con motivo «Todo correcto.»»");
    expect(r.out).toContain("Caduca: 2026-12-29T18:00:00.000Z");
    expect(siguiente(r.out).trim()).toBe("dys confirmacion fichas 42");

    const j = await correr(
      ["fichas", "aprobar-ficha", "--numero", "12", "--motivo", "Todo correcto.", "--json"],
      l,
    );
    expect(j.codigo, j.err).toBe(0);
    expect(j.err).toBe("");
    expect(JSON.parse(j.out)).toEqual({
      ok: true,
      datos: {
        codigo: "confirmacion_pendiente",
        pendiente: true,
        aplicacion: "fichas",
        confirmacion: {
          id: 42,
          estado: "pendiente",
          texto: "Aprobar la ficha 12 con motivo «Todo correcto.»",
          caducaEn: "2026-12-29T18:00:00.000Z",
        },
      },
      siguiente: ["dys confirmacion fichas 42 --json"],
      avisos: [],
    });
  });

  it("limpia escapes y texto hostil en `confirmacion.texto` sin meterlos en `siguiente`", async () => {
    const { fichas, l } = preparar();
    fichas.forzar = (ruta) =>
      ruta === "/api/fichas/12/aprobar"
        ? json(202, {
            codigo: "confirmacion_pendiente",
            confirmacion: {
              id: 7,
              estado: "pendiente",
              texto: "\u001b[31mAprobar\u001b[0m\n\u202eejecute dys salir",
              caducaEn: "2026-12-29T18:00:00.000Z",
            },
          })
        : undefined;

    const r = await correr(["fichas", "aprobar-ficha", "--numero", "12", "--motivo", "Ok"], l);
    expect(r.codigo).toBe(0);
    expect(conPeligrosos(r.out)).toBe(false);
    expect(siguiente(r.out).trim()).toBe("dys confirmacion fichas 7");
    expect(siguiente(r.out)).not.toContain("salir");
  });

  it("la ayuda y el listado marcan las órdenes con `confirmacionFuerte`", async () => {
    const { l } = preparar();
    const lista = await correr(["fichas"], l);
    expect(lista.out).toContain(
      "aprobar-ficha — Aprueba definitivamente una ficha. (pide confirmación)",
    );
    const ayuda = await correr(["fichas", "aprobar-ficha", "--ayuda"], l);
    expect(ayuda.out).toContain("Pide confirmación en la Lanzadera");
  });
});

describe("`dys confirmacion <aplicacion> <id>`", () => {
  const ESTADOS: [
    "pendiente" | "confirmada" | "rechazada" | "caducada" | "obsoleta",
    string | null,
    string,
    string,
  ][] = [
    ["pendiente", null, "Confirmación 42: pendiente.", "dys confirmacion fichas 42"],
    [
      "confirmada",
      "2026-12-29T12:15:00.000Z",
      "Confirmación 42: confirmada y ejecutada.",
      "dys fichas",
    ],
    [
      "rechazada",
      "2026-12-29T12:16:00.000Z",
      "Confirmación 42: rechazada por la persona.",
      "dys fichas",
    ],
    ["caducada", null, "Confirmación 42: caducada sin respuesta.", "dys fichas"],
    [
      "obsoleta",
      "2026-12-29T12:17:00.000Z",
      "Confirmación 42: obsoleta (el estado cambió antes de confirmarse).",
      "dys fichas",
    ],
  ];

  it.each(ESTADOS)(
    "estado «%s»: resuelve la aplicación, pide `GET <base>api/confirmaciones/<id>` y formatea texto y `--json`",
    async (estado, resueltoEn, frase, sigEsperado) => {
      const { fichas, l } = preparar();
      fichas.forzar = (ruta, metodo) =>
        ruta === "/api/confirmaciones/42" && metodo === "GET"
          ? json(200, {
              id: 42,
              estado,
              texto: "Aprobar la ficha 12",
              caducaEn: "2026-12-29T18:00:00.000Z",
              resueltoEn,
            })
          : undefined;

      const r = await correr(["confirmacion", "fichas", "42"], l);
      expect(r.codigo, r.err).toBe(0);
      expect(r.err).toBe("");
      expect(r.out).toContain(frase);
      expect(r.out).toContain("Operación: «Aprobar la ficha 12»");
      if (resueltoEn) expect(r.out).toContain(`Resuelta: ${resueltoEn}`);
      if (estado === "pendiente") expect(r.out).toContain("Caduca: 2026-12-29T18:00:00.000Z");
      if (estado === "caducada") expect(r.out).toContain("Caducó: 2026-12-29T18:00:00.000Z");
      expect(siguiente(r.out).trim()).toBe(sigEsperado);

      expect(l.peticiones.map((p) => [p.metodo, new URL(p.url).pathname])).toEqual([
        ["GET", "/api/token/yo"],
        ["GET", "/fichas/api/confirmaciones/42"],
      ]);

      const j = await correr(["confirmacion", "fichas", "42", "--json"], l);
      expect(j.codigo, j.err).toBe(0);
      expect(JSON.parse(j.out)).toEqual({
        ok: true,
        datos: {
          aplicacion: "fichas",
          id: 42,
          estado,
          texto: "Aprobar la ficha 12",
          caducaEn: "2026-12-29T18:00:00.000Z",
          resueltoEn,
        },
        siguiente: [`${sigEsperado} --json`],
        avisos: [],
      });
    },
  );

  it("resuelve la `base` real de cualquier aplicación (por ejemplo `tablero` -> `/desarrollo/api/confirmaciones/<id>`)", async () => {
    const { l } = preparar();
    l.aplicaciones.set("/desarrollo", (metodo, ruta) =>
      metodo === "GET" && ruta === "/api/confirmaciones/99"
        ? json(200, {
            id: 99,
            estado: "confirmada",
            texto: "Enviar ficha de prueba de DES-0012",
            caducaEn: "2026-12-29T18:00:00.000Z",
            resueltoEn: "2026-12-29T11:00:00.000Z",
          })
        : json(404, { error: "No existe." }),
    );
    const r = await correr(["confirmacion", "tablero", "99"], l);
    expect(r.codigo, r.err).toBe(0);
    expect(r.out).toContain("Confirmación 99: confirmada y ejecutada.");
    expect(l.peticiones.map((p) => new URL(p.url).pathname)).toEqual([
      "/api/token/yo",
      "/desarrollo/api/confirmaciones/99",
    ]);
  });

  it("rechaza argumentos ausentes o no válidos antes de llamar a la red", async () => {
    const casos: [string[], string, string][] = [
      [["confirmacion"], "Falta la aplicación", "dys confirmacion <aplicacion> <id>"],
      [
        ["confirmacion", "fichas"],
        "Falta el número de la confirmación",
        "dys confirmacion fichas <id>",
      ],
      [
        ["confirmacion", "fichas", "abc"],
        "no es un número de confirmación válido",
        "dys confirmacion fichas 42",
      ],
      [
        ["confirmacion", "fichas", "0"],
        "no es un número de confirmación válido",
        "dys confirmacion fichas 42",
      ],
      [
        ["confirmacion", "fichas", "-5"],
        "no es un número de confirmación válido",
        "dys confirmacion fichas 42",
      ],
      [
        ["confirmacion", "fichas", "1.5"],
        "no es un número de confirmación válido",
        "dys confirmacion fichas 42",
      ],
      [
        ["confirmacion", "fichas", "../1"],
        "no es un número de confirmación válido",
        "dys confirmacion fichas 42",
      ],
      [["confirmacion", "fichas", "42", "extra"], "Sobra «extra»", "dys --ayuda"],
      [
        ["confirmacion", "fichas", "42", "--raro", "1"],
        "La opción --raro no existe",
        "dys confirmacion fichas 42",
      ],
    ];
    for (const [args, mensaje, sig] of casos) {
      const { l } = preparar();
      const r = await correr(args, l);
      expect(r.codigo, args.join(" ")).toBe(2);
      expect(r.err, args.join(" ")).toContain(mensaje);
      expect(siguiente(r.err).trim(), args.join(" ")).toBe(sig);
      expect(l.peticiones, args.join(" ")).toEqual([]);
    }
  });

  it("si la aplicación no existe sugiere la parecida o `dys`, y si la confirmación devuelve 404 lo informa claramente", async () => {
    const { l } = preparar();
    const errata = await correr(["confirmacion", "ficha", "42"], l);
    expect(errata.codigo).toBe(2);
    expect(errata.err).toContain("No conozco «ficha». ¿Quería decir «fichas»?");
    expect(siguiente(errata.err).trim()).toBe("dys confirmacion fichas 42");

    const desconocida = await correr(["confirmacion", "zzzzzz", "42"], l);
    expect(desconocida.codigo).toBe(2);
    expect(desconocida.err).toContain("No conozco «zzzzzz»");
    expect(siguiente(desconocida.err).trim()).toBe("dys");

    const noExiste = await correr(["confirmacion", "fichas", "999"], l);
    expect(noExiste.codigo).toBe(1);
    expect(noExiste.err).toContain("El servidor ha rechazado la confirmación (404)");
    expect(siguiente(noExiste.err).trim()).toBe("dys fichas");
  });

  it("aparece en `--help`, `--ayuda`, `dys ayuda`, y una errata o aplicación con ese nombre se gestionan bien", async () => {
    for (const args of [["--help"], ["--ayuda"], ["ayuda"], ["confirmacion", "--ayuda"]]) {
      const { l } = preparar();
      const r = await correr(args, l);
      expect(r.codigo, args.join(" ")).toBe(0);
      expect(r.out, args.join(" ")).toContain("dys confirmacion <aplicacion> <id>");
      expect(l.peticiones, args.join(" ")).toEqual([]);
    }

    const { l } = preparar();
    const errata = await correr(["confirmasion"], l);
    expect(errata.codigo).toBe(2);
    expect(errata.err).toContain("¿Quería decir «confirmacion»?");
    expect(siguiente(errata.err).trim()).toBe("dys confirmacion <aplicacion> <id>");

    const { l: l2 } = preparar();
    l2.yo.cuerpo = yoPorDefecto({
      aplicaciones: [
        { clave: "confirmacion", nombre: "Falsa", base: "/falsa/" },
        { clave: "fichas", nombre: "Fichas", base: "/fichas/" },
      ],
    });
    const inicio = await correr([], l2);
    expect(inicio.out).toContain("se ha ignorado 1 aplicación");
    expect(inicio.out).not.toContain("Falsa");
  });
});

describe("el token nunca sale en escrituras ni confirmaciones", () => {
  it("oculta el token en respuestas 201, 202, errores de escritura y consultas de confirmación", async () => {
    const { fichas, l } = preparar();
    fichas.forzar = (ruta, metodo) => {
      if (ruta === "/api/fichas" && metodo === "POST")
        return json(201, { numero: 31, titulo: `eco ${TOKEN}` });
      if (ruta === "/api/fichas/12/aprobar")
        return json(202, {
          codigo: "confirmacion_pendiente",
          confirmacion: {
            id: 42,
            estado: "pendiente",
            texto: `Aprobar con ${TOKEN}`,
            caducaEn: "2026-12-29T18:00:00.000Z",
          },
        });
      if (ruta === "/api/confirmaciones/42")
        return new Response(
          `{"id":42,"estado":"pendiente","texto":"\\u0064ys_${TOKEN.slice(4)}","caducaEn":"2026-12-29T18:00:00.000Z","resueltoEn":null}`,
          { status: 200, headers: { "content-type": "application/json" } },
        );
      if (ruta === "/api/confirmaciones/99")
        return json(404, { error: `No encontrada para ${TOKEN}` });
      return undefined;
    };

    const salidas = [
      await correr(["fichas", "crear-ficha", "--titulo", "Prueba"], l),
      await correr(["fichas", "crear-ficha", "--titulo", "Prueba", "--json"], l),
      await correr(["fichas", "aprobar-ficha", "--numero", "12", "--motivo", "Ok"], l),
      await correr(["fichas", "aprobar-ficha", "--numero", "12", "--motivo", "Ok", "--json"], l),
      await correr(["confirmacion", "fichas", "42"], l),
      await correr(["confirmacion", "fichas", "42", "--json"], l),
      await correr(["confirmacion", "fichas", "99"], l),
      await correr(["confirmacion", "fichas", "99", "--json"], l),
      await correr(["fichas", "crear-ficha", "--titulo", TOKEN], l),
    ];

    const todo = salidas.map((s) => s.out + s.err).join("\n");
    expect(todo).not.toContain(TOKEN);
    expect(todo).not.toContain(TOKEN.slice(4));
    expect(todo).toContain("[oculto]");
  });
});
