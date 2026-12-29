import { describe, expect, it } from "vitest";
import { correr, crearLanzadera, DIRECCION, estadoFichas, json } from "./dys-ayudas.js";

/*
 * Lo que `dys` dice de los códigos de la puerta y del tablero para un token: cada uno con su frase y su consejo, y la
 * orden que lo arregla solo cuando cambiar de token lo arregla.
 */

const siguiente = (texto: string) => texto.split("Siguiente paso:")[1] ?? "";

const DE_LA_PUERTA: [string, number, string][] = [
  ["token_necesario", 401, "esperaba un token"],
  ["token_mal_formado", 401, "no tiene la forma de un token"],
  ["token_con_sesion", 400, "un token y una sesión"],
];
const ANTERIORES: [string, number, object][] = [
  ["token_desconocido", 401, {}],
  ["token_caducado", 401, {}],
  ["token_retirado", 401, {}],
  ["token_sin_ambito", 403, { ambito: "fichas:leer" }],
  ["token_no_admitido", 403, {}],
  ["token_persona_no_admitida", 403, {}],
  ["demasiados_intentos", 429, {}],
];

async function mensaje(codigo: string, estado: number, extra: object = {}) {
  const l = crearLanzadera({ fichas: estadoFichas() });
  l.yo.fallo = json(estado, { codigo, ...extra });
  const r = await correr([], l);
  const [primera = "", ...consejo] = r.err.split("\n\nSiguiente paso:")[0]?.split("\n\n") ?? [];
  return { r, l, primera, consejo: consejo.join("\n") };
}

describe("los códigos nuevos de un token tienen su propio texto", () => {
  it.each(DE_LA_PUERTA)(
    "%s (%i): una frase y un consejo propios, sin repetir la petición",
    async (codigo, estado, frase) => {
      const { r, l, primera } = await mensaje(codigo, estado);
      expect(r.codigo, codigo).toBe(1);
      expect(r.out).toBe("");
      expect(r.err, codigo).toContain(frase);
      expect(r.err).not.toContain(codigo);
      expect(primera.length).toBeGreaterThan(20);
      expect(l.peticiones, codigo).toHaveLength(1);
    },
  );

  it("un token que no llega o no es un token se arregla entrando con otro; una sesión de más no", async () => {
    for (const codigo of ["token_necesario", "token_mal_formado"]) {
      const { r } = await mensaje(codigo, 401);
      expect(siguiente(r.err).trim(), codigo).toBe(`dys entrar ${DIRECCION}`);
    }
    const { r } = await mensaje("token_con_sesion", 400);
    expect(r.err).not.toContain("Siguiente paso");
    expect(r.err).not.toContain("dys entrar");
  });

  it("`confirmacion_no_disponible`, que dice una aplicación al pedir una orden, tiene su texto y no propone entrar de nuevo", async () => {
    const fichas = estadoFichas();
    fichas.forzar = (ruta) =>
      ruta.startsWith("/api/fichas")
        ? json(403, { codigo: "confirmacion_no_disponible" })
        : undefined;
    const l = crearLanzadera({ fichas });
    const r = await correr(["fichas", "listar-fichas", "--json"], l);
    expect(r.codigo).toBe(1);
    const j = JSON.parse(r.out);
    expect(j.error.codigo).toBe("confirmacion_no_disponible");
    expect(j.error.mensaje).toContain("confirmación expresa");
    expect(j.siguiente).toEqual([]);
    const texto = await correr(["fichas", "listar-fichas"], l);
    expect(texto.err).toContain("confirmación expresa");
    expect(texto.err).not.toContain("Siguiente paso");
  });

  it("los tres de la puerta dicen cosas distintas entre sí y distintas de los siete que `dys` ya decía, cada uno con su consejo", async () => {
    const todos: [string, number, object][] = [
      ...DE_LA_PUERTA.map(([c, e]) => [c, e, {}] as [string, number, object]),
      ...ANTERIORES,
    ];
    const frases = new Set<string>();
    const consejos = new Set<string>();
    for (const [codigo, estado, extra] of todos) {
      const { primera, consejo } = await mensaje(codigo, estado, extra);
      frases.add(primera);
      consejos.add(consejo);
    }
    expect(frases.size).toBe(todos.length);
    expect(consejos.size).toBe(todos.length);
  });
});
