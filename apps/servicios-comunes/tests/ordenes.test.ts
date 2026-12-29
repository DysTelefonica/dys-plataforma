import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { TODAS_LAS_ORDENES } from "../src/server/ordenes.js";
import { XLSX } from "../src/server/resultados-catalogo.js";
import { COMENTARIO_MAX, decisionSchema } from "../src/shared/catalogo.js";
import {
  NIVELES,
  type Nivel,
  type Orden,
  ordenesSchema,
  PARTES,
  type Parte,
  VERSION_ORDENES,
} from "../src/shared/ordenes.js";
import {
  COLUMNAS,
  MOTIVO_MAX,
  NOMBRE_PERSONA_MAX,
  PANTALLAZO_MAX_BYTES,
  PERSONAS_MAX,
  RESULTADOS_FICHA,
  TEXTO_MAX,
  TIPOS_PANTALLAZO,
  TITULO_MAX,
} from "../src/shared/tablero.js";
import { inventado } from "./catalogo-inventado.js";
import { abrirBanco, rutasDelServidor } from "./maquinas-ayudas.js";
import {
  EXCEPCIONES,
  enviar,
  PERFILES,
  preparar,
  problemasDeCobertura,
  VARIAS_ORDENES,
  variantes,
} from "./ordenes-ayudas.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  vaciar,
} from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let carpeta: string;

beforeAll(async () => {
  carpeta = await mkdtemp(join(tmpdir(), "ordenes-"));
  for (const clave of ["alfa", "beta"]) {
    await writeFile(join(carpeta, `${clave}.json`), JSON.stringify(inventado(clave)));
  }
  bd = await crearBaseDeDatos();
  ({ banco: b, cerrar } = await crearBanco(bd, { carpetaCatalogos: carpeta }));
});
afterAll(async () => {
  await cerrar?.();
  await bd?.cerrar();
  await rm(carpeta, { recursive: true, force: true });
});

const nombresDe = (ordenes: Orden[]) => ordenes.map((o) => o.nombre);
const ofrecidasA = async (perfil: (typeof PERFILES)[number]) => {
  const res = await b.pedir(perfil.quien, "GET", "/api/ordenes", undefined, perfil.extra);
  expect(res.statusCode, res.body).toBe(200);
  return ordenesSchema.parse(res.json()).ordenes;
};
const perfil = (nombre: string) => {
  const p = PERFILES.find((x) => x.nombre === nombre);
  if (!p) throw new Error(`Perfil desconocido: ${nombre}`);
  return p;
};

/** Parte, nivel y «sí» fuerte de cada orden (S6, S19, S21). */
const ESPERADAS: Record<string, [Parte, Nivel, boolean]> = {
  "listar-tareas": ["tareas", "leer", false],
  "ver-version": ["tareas", "leer", false],
  "ver-tarea": ["tareas", "leer", false],
  "crear-tarea": ["tareas", "cambiar", false],
  "editar-tarea": ["tareas", "cambiar", false],
  "planificar-tarea": ["tareas", "cambiar", false],
  "descartar-tarea": ["tareas", "cambiar", false],
  "cambiar-fechas": ["tareas", "cambiar", false],
  "cambiar-personas": ["tareas", "cambiar", false],
  "pasar-a-prueba": ["tareas", "cambiar", false],
  "recolocar-tarea": ["tareas", "cambiar", false],
  "recolocar-a-resolucion": ["aprobar", "cambiar", true],
  "enviar-ficha": ["aprobar", "cambiar", true],
  "comentar-tarea": ["tareas", "cambiar", false],
  "subir-pantallazo": ["tareas", "cambiar", false],
  "ver-pantallazo": ["tareas", "leer", false],
  "retirar-pantallazo": ["tareas", "cambiar", true],
  "buscar-vinculos": ["vinculos", "leer", false],
  vincular: ["vinculos", "cambiar", false],
  "completar-vinculo": ["vinculos", "cambiar", false],
  desvincular: ["vinculos", "cambiar", false],
  "ver-informe": ["informes", "leer", false],
  "listar-catalogos": ["catalogo", "leer", false],
  "ver-catalogo": ["catalogo", "leer", false],
  "responder-funcion": ["catalogo", "cambiar", false],
  "terminar-catalogo": ["catalogo", "cambiar", false],
  "ver-resultados-catalogo": ["catalogo", "leer", false],
  "exportar-resultados-catalogo": ["catalogo", "leer", false],
};
const CATALOGO_PARA_TODOS = ["listar-catalogos"];
const CATALOGO_PARA_QUIEN_ENTRA = ["ver-catalogo", "responder-funcion", "terminar-catalogo"];

describe("la declaración (S6)", () => {
  it("es el formato 1, válido, con nombres únicos y una frase por orden", () => {
    const ordenes = TODAS_LAS_ORDENES;
    expect(ordenesSchema.parse({ version: VERSION_ORDENES, ordenes }).version).toBe(1);
    expect(new Set(nombresDe(ordenes)).size).toBe(ordenes.length);
    for (const o of ordenes) {
      expect(o.explicacion, o.nombre).not.toContain("\n");
      expect(PARTES).toContain(o.parte);
      expect(NIVELES).toContain(o.nivel);
      expect(
        o.datos.every((d) => d.ayuda.length > 0),
        o.nombre,
      ).toBe(true);
    }
  });

  it("quien lo lee con un formato anterior ignora los campos nuevos, y otra aplicación tiene sus propias partes", () => {
    const [orden] = TODAS_LAS_ORDENES;
    const leida = ordenesSchema.parse({
      version: VERSION_ORDENES,
      ordenes: [{ ...orden, parte: "fichas", novedad: "un campo que aún no existe" }],
      otraNovedad: 1,
    });
    expect(leida.ordenes).toEqual([{ ...orden, parte: "fichas" }]);
  });

  it("cada orden tiene su parte, su nivel y su confirmación fuerte", () => {
    expect(nombresDe(TODAS_LAS_ORDENES).sort()).toEqual(Object.keys(ESPERADAS).sort());
    for (const o of TODAS_LAS_ORDENES) {
      expect([o.parte, o.nivel, o.confirmacionFuerte], o.nombre).toEqual(ESPERADAS[o.nombre]);
    }
  });

  it("toda orden que cambia algo usa un método que escribe y toda lectura es un GET", () => {
    for (const o of TODAS_LAS_ORDENES) {
      expect(o.metodo === "GET", o.nombre).toBe(o.nivel === "leer");
    }
  });

  it("el movimiento libre son dos órdenes sobre la misma ruta: a «Aprobadas» o «Rechazadas» pide `aprobar` y el «sí» fuerte (S21)", () => {
    const libre = TODAS_LAS_ORDENES.find((o) => o.nombre === "recolocar-tarea") as Orden;
    const resolucion = TODAS_LAS_ORDENES.find(
      (o) => o.nombre === "recolocar-a-resolucion",
    ) as Orden;
    expect([libre.metodo, libre.ruta]).toEqual([resolucion.metodo, resolucion.ruta]);
    const destino = (o: Orden) => o.datos.find((d) => d.nombre === "a")?.limites.valores ?? [];
    expect(destino(resolucion)).toEqual([...RESULTADOS_FICHA]);
    expect(destino(libre)).toEqual(COLUMNAS.filter((c) => !RESULTADOS_FICHA.includes(c as never)));
    expect([...destino(libre), ...destino(resolucion)].sort()).toEqual([...COLUMNAS].sort());
    expect(libre.parte).toBe("tareas");
    expect([resolucion.parte, resolucion.confirmacionFuerte]).toEqual(["aprobar", true]);
  });

  it("los límites y los valores cerrados salen de los esquemas compartidos, no de una copia", () => {
    const dato = (orden: string, nombre: string) => {
      const o = TODAS_LAS_ORDENES.find((x) => x.nombre === orden) as Orden;
      return o.datos.find((d) => d.nombre === nombre) as NonNullable<Orden["datos"][number]>;
    };
    expect(dato("crear-tarea", "titulo").limites.largoMax).toBe(TITULO_MAX);
    expect(dato("crear-tarea", "descripcion").limites.largoMax).toBe(TEXTO_MAX);
    expect(dato("crear-tarea", "solicitantes").limites.largoMax).toBe(PERSONAS_MAX);
    expect(dato("crear-tarea", "solicitantes").elemento?.largoMax).toBe(NOMBRE_PERSONA_MAX);
    expect(dato("descartar-tarea", "motivo").limites.largoMax).toBe(MOTIVO_MAX);
    expect(dato("listar-tareas", "columna").elemento?.valores).toEqual([...COLUMNAS]);
    expect(dato("responder-funcion", "decision").limites.valores).toEqual(decisionSchema.options);
    expect(dato("responder-funcion", "comentario").limites.largoMax).toBe(COMENTARIO_MAX);
    expect(dato("subir-pantallazo", "imagen").limites).toEqual({
      maximo: PANTALLAZO_MAX_BYTES,
      valores: [...TIPOS_PANTALLAZO],
    });
  });

  it("no lleva textos de la base de datos ni el nombre de quien pregunta", async () => {
    await vaciar(bd.db);
    const id = await atajos(b).alta("admin", {
      titulo: "TITULO-DE-LA-BASE",
      descripcion: "DESCRIPCION-DE-LA-BASE",
    });
    await b.pedir("admin", "POST", `/api/tareas/${id}/comentarios`, {
      texto: "COMENTARIO-DE-LA-BASE",
    });
    const texto = (await b.pedir("admin", "GET", "/api/ordenes")).body;
    for (const prohibido of ["DE-LA-BASE", PERSONAS.admin.nombre, "TITULO", "COMENTARIO"]) {
      expect(texto).not.toContain(prohibido);
    }
  });

  it("es solo para personas: un cliente máquina con todos los alcances recibe 403", async () => {
    const m = await abrirBanco(bd, { carpetaCatalogos: carpeta });
    try {
      const { token } = await m.darDeAlta("ia-ordenes", ["leer", "actualizar", "administrar"]);
      const res = await m.api(token, "GET", "/api/ordenes");
      expect(res.statusCode).toBe(403);
      expect(res.json()).not.toHaveProperty("ordenes");
      expect((await m.api(undefined, "GET", "/api/ordenes")).statusCode).toBe(401);
    } finally {
      await m.cerrar();
    }
  });
});

describe("cobertura de la API (S8)", () => {
  it("cada ruta de /api tiene su orden o una excepción con motivo, y cada orden apunta a una ruta real", () => {
    const rutas = rutasDelServidor(b.app);
    expect(rutas).toContain("POST /api/tareas/:id/ficha");
    expect(rutas.filter((r) => r.includes("/api/")).length).toBeGreaterThan(25);
    expect(
      problemasDeCobertura({
        rutas,
        ordenes: TODAS_LAS_ORDENES,
        excepciones: EXCEPCIONES,
        varias: VARIAS_ORDENES,
      }),
    ).toEqual([]);
  });
});

describe("lo declarado es lo que admite la ruta (S8)", () => {
  it.each(TODAS_LAS_ORDENES.map((o) => [o.nombre, o] as const))(
    "%s: el ejemplo se hace, y cada dato obligatorio, límite y valor cerrado lo comprueba la ruta",
    async (_nombre, orden) => {
      await vaciar(bd.db);
      const administracion = perfil("administración general");
      const envio = await preparar(b, administracion, orden);

      // El ejemplo trae todo lo obligatorio y nada que la orden no declare.
      const declarados = (donde: string) =>
        orden.datos.filter((d) => d.donde === donde).map((d) => d.nombre);
      expect(
        Object.keys(envio.consulta).every((k) => declarados("consulta").includes(k)),
        "consulta",
      ).toBe(true);
      expect(
        Object.keys((envio.cuerpo ?? {}) as object).every((k) => declarados("cuerpo").includes(k)),
        "cuerpo",
      ).toBe(true);
      for (const d of orden.datos.filter((x) => x.requerido)) {
        const presente =
          d.donde === "ruta"
            ? d.nombre in envio.ruta
            : d.donde === "consulta"
              ? d.nombre in envio.consulta
              : d.donde === "archivo"
                ? envio.archivo !== undefined
                : d.nombre in ((envio.cuerpo ?? {}) as object);
        expect(presente, `${d.nombre} falta en el ejemplo`).toBe(true);
      }

      // Cada rechazo se comprueba antes del éxito: no cambia nada.
      for (const v of variantes(orden, envio)) {
        const res = await enviar(b, administracion, orden, v.envio);
        expect(v.esperados, `${v.que}: ${res.statusCode} ${res.body}`).toContain(res.statusCode);
      }

      const res = await enviar(b, administracion, orden, envio);
      expect(res.statusCode, res.body).toBeGreaterThanOrEqual(200);
      expect(res.statusCode, res.body).toBeLessThan(300);
      const tipo = String(res.headers["content-type"]).split(";")[0] as string;
      expect(orden.devuelve, `devuelve ${tipo}`).toContain(tipo);
      if (orden.nombre === "exportar-resultados-catalogo") expect(tipo).toBe(XLSX);
      if (orden.nombre === "ver-pantallazo")
        expect(TIPOS_PANTALLAZO as readonly string[]).toContain(tipo);
    },
    60_000,
  );
});

describe("el único paso de `pasar-a-prueba`", () => {
  it("cada columna real que su `restringe` excluye la rechaza la ruta y la tarea no se mueve", async () => {
    const orden = TODAS_LAS_ORDENES.find((o) => o.nombre === "pasar-a-prueba") as Orden;
    const admitidas = orden.datos.find((d) => d.nombre === "a")?.limites.valores ?? [];
    expect(admitidas).toEqual(["prueba"]);
    const excluidas = COLUMNAS.filter((c) => !admitidas.includes(c));
    expect(excluidas).toHaveLength(COLUMNAS.length - 1);
    const administracion = perfil("administración general");
    for (const columna of excluidas) {
      await vaciar(bd.db);
      const envio = await preparar(b, administracion, orden);
      const res = await enviar(b, administracion, orden, { ...envio, cuerpo: { a: columna } });
      expect(res.statusCode, `${columna}: ${res.body}`).toBeGreaterThanOrEqual(400);
      expect(res.statusCode, `${columna}: ${res.body}`).toBeLessThan(500);
      expect((await atajos(b).detalle(Number(envio.ruta.id))).columna, columna).toBe("desarrollo");
    }
  }, 60_000);
});

describe("quién ve qué (S7, S21)", () => {
  it.each(PERFILES.map((p) => [p.nombre, p] as const))(
    "%s: toda orden que se ofrece la admite la ruta y toda que no, la rechaza",
    async (_nombre, p) => {
      const ofrecidas = await ofrecidasA(p);
      const nombres = new Set(nombresDe(ofrecidas));
      // Una orden solo nombra, como siguientes, las que también se ofrecen.
      for (const o of ofrecidas) {
        const completa = TODAS_LAS_ORDENES.find((x) => x.nombre === o.nombre) as Orden;
        expect(o, o.nombre).toEqual({
          ...completa,
          siguientes: completa.siguientes.filter((s) => nombres.has(s)),
        });
      }
      const fallos: string[] = [];
      for (const orden of TODAS_LAS_ORDENES) {
        await vaciar(bd.db);
        const res = await enviar(b, p, orden, await preparar(b, p, orden));
        const detalle = `${res.statusCode} ${res.body.slice(0, 120)}`;
        if (nombres.has(orden.nombre)) {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            fallos.push(`${orden.nombre}: se ofrece y la ruta responde ${detalle}`);
          }
        } else if (
          res.statusCode !== 403 &&
          !(orden.parte === "catalogo" && res.statusCode === 404)
        ) {
          fallos.push(`${orden.nombre}: no se ofrece y la ruta no la rechaza: ${detalle}`);
        }
      }
      expect(fallos).toEqual([]);
    },
    180_000,
  );

  it("la administración general ve todas; sin papel, solo listar catálogos", async () => {
    expect(nombresDe(await ofrecidasA(perfil("administración general")))).toEqual(
      nombresDe(TODAS_LAS_ORDENES),
    );
    expect(nombresDe(await ofrecidasA(perfil("sin papel")))).toEqual(CATALOGO_PARA_TODOS);
  });

  it("quien solo entra en un catálogo ve el catálogo y nada del tablero", async () => {
    expect(nombresDe(await ofrecidasA(perfil("solo catálogo")))).toEqual([
      ...CATALOGO_PARA_TODOS,
      ...CATALOGO_PARA_QUIEN_ENTRA,
    ]);
  });

  it("un tramitador no ve lo que solo hace la administración, y ve la ficha de las tareas que propuso", async () => {
    expect(nombresDe(await ofrecidasA(perfil("tramitador"))).sort()).toEqual(
      [
        "listar-tareas",
        "ver-version",
        "ver-tarea",
        "crear-tarea",
        "editar-tarea",
        "enviar-ficha",
        "comentar-tarea",
        "subir-pantallazo",
        "ver-pantallazo",
        "buscar-vinculos",
        "ver-informe",
        ...CATALOGO_PARA_TODOS,
        ...CATALOGO_PARA_QUIEN_ENTRA,
      ].sort(),
    );
  });

  it("viendo como otra persona («ver») solo se ofrece leer", async () => {
    const ofrecidas = await ofrecidasA(perfil("tramitador visto en «ver»"));
    expect(nombresDe(ofrecidas).sort()).toEqual(
      [
        "listar-tareas",
        "ver-version",
        "ver-tarea",
        "ver-pantallazo",
        "buscar-vinculos",
        "ver-informe",
        "listar-catalogos",
        "ver-catalogo",
      ].sort(),
    );
    expect(ofrecidas.every((o) => o.nivel === "leer")).toBe(true);
  });

  it("actuando como otra persona («actuar») se ofrece lo suyo, salvo la ficha, que no se envía suplantando", async () => {
    const propias = nombresDe(await ofrecidasA(perfil("tramitador")));
    const actuando = nombresDe(await ofrecidasA(perfil("tramitador en «actuar»")));
    expect(actuando).toEqual(propias.filter((n) => n !== "enviar-ficha"));
  });
});
