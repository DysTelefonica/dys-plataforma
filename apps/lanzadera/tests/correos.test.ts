import { randomBytes } from "node:crypto";
import { leerAjustesCorreo } from "@dys/correos";
import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { loadConfig, loadDatabaseUrl } from "../src/server/config.js";
import { encolarCorreo } from "../src/server/correos.js";
import { conBd, registroEnMemoria, SESSION_SECRET } from "./helpers.js";

/*
 * B3 y B4: lo que la Lanzadera pone en la cola común de correo, y su configuración. La cola se lee con el dueño de
 * la base de pruebas: el rol de la web solo puede añadir (tests/rol-lectura.test.ts).
 */
const REALES = leerAjustesCorreo({
  CORREO_DESTINATARIOS: "reales",
  CORREO_COPIA_OCULTA: "oculta@ejemplo.invalid",
});
const azar = () => randomBytes(6).toString("hex");

type Fila = {
  aplicacion: string | null;
  originador: string | null;
  destinatarios: string | null;
  destinatariosconcopia: string | null;
  destinatariosconcopiaoculta: string | null;
  asunto: string | null;
  cuerpo: string | null;
  cuerpohtml: number;
  fechagrabacion: string | null;
};
const COLUMNAS = sql`aplicacion, originador, destinatarios, destinatariosconcopia,
  destinatariosconcopiaoculta, asunto, cuerpo, cuerpohtml, fechagrabacion::text AS fechagrabacion`;
const filasDe = (asunto: string) =>
  conBd(async (db) => {
    const { rows } = await sql<Fila>`SELECT ${COLUMNAS} FROM correos_legacy.tbcorreosenviados
      WHERE asunto = ${asunto} ORDER BY idcorreo`.execute(db);
    return rows;
  });
const total = () =>
  conBd(async (db) => {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM correos_legacy.tbcorreosenviados`.execute(db);
    return rows[0]?.n ?? 0;
  });

/** Pone el mensaje con una conexión propia, como la web, y devuelve lo que contestó y lo que registró. */
async function poner(
  ajustes: ReturnType<typeof leerAjustesCorreo>,
  mensaje: Parameters<typeof encolarCorreo>[3],
) {
  const { lineas, logger, eventos } = registroEnMemoria();
  const resultado = await conBd((db) => encolarCorreo(db, ajustes, logger, mensaje));
  return { resultado, lineas, eventos: () => eventos().map((e) => e.event.action as string) };
}

describe("encolar un mensaje de la Lanzadera (B3)", () => {
  it("con «reales», va a sus destinatarios, con la copia oculta de la instalación y como «Lanzadera»", async () => {
    const asunto = `Asunto ${azar()}`;
    const { resultado, eventos } = await poner(REALES, {
      para: " uno@ejemplo.invalid ; dos@ejemplo.invalid ",
      asunto,
      cuerpo: "Cuerpo\r\ncon dos líneas",
    });
    expect(resultado).toBe("encolado");
    expect(eventos()).toEqual([]);
    const filas = await filasDe(asunto);
    expect(filas).toEqual([
      {
        aplicacion: "Lanzadera",
        originador: null,
        destinatarios: "uno@ejemplo.invalid;dos@ejemplo.invalid",
        destinatariosconcopia: null,
        destinatariosconcopiaoculta: "oculta@ejemplo.invalid",
        asunto,
        cuerpo: "Cuerpo\r\ncon dos líneas",
        cuerpohtml: 0,
        fechagrabacion: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
      },
    ]);
  });

  it.each([
    ["el usuario de red, sin espacios en los extremos", " uprueba01 ", "uprueba01"],
    ["hasta 50 caracteres, los que admite la columna", "u".repeat(51), "u".repeat(50)],
    ["nada si está en blanco", "  ", null],
    ["nada si la persona no lo tiene", null, null],
  ])("en el originador va %s", async (_caso, originador, guardado) => {
    const asunto = `Asunto ${azar()}`;
    await poner(REALES, { para: "uno@ejemplo.invalid", originador, asunto, cuerpo: "Cuerpo" });
    expect((await filasDe(asunto)).map((f) => f.originador)).toEqual([guardado]);
  });

  it("sin CORREO_COPIA_OCULTA no lleva copia oculta", async () => {
    const asunto = `Asunto ${azar()}`;
    await poner(leerAjustesCorreo({ CORREO_DESTINATARIOS: "reales" }), {
      para: "uno@ejemplo.invalid",
      asunto,
      cuerpo: "Cuerpo",
    });
    expect((await filasDe(asunto))[0]).toMatchObject({
      destinatarios: "uno@ejemplo.invalid",
      destinatariosconcopiaoculta: null,
    });
  });

  it.each([
    ["sin definir", undefined],
    ["vacío", ""],
    ["en mayúsculas", "REALES"],
    ["otra palabra", "si"],
    ["true", "true"],
    ["real", "real"],
  ])("con CORREO_DESTINATARIOS %s, solo va a quien lo provoca, sin copias", async (_c, valor) => {
    const asunto = `Asunto ${azar()}`;
    const ajustes = leerAjustesCorreo({
      CORREO_COPIA_OCULTA: "oculta@ejemplo.invalid",
      ...(valor === undefined ? {} : { CORREO_DESTINATARIOS: valor }),
    });
    const { resultado } = await poner(ajustes, {
      para: "real@ejemplo.invalid",
      propio: "yo@ejemplo.invalid",
      asunto,
      cuerpo: "Cuerpo",
    });
    expect(resultado).toBe("encolado");
    expect((await filasDe(asunto))[0]).toMatchObject({
      destinatarios: "yo@ejemplo.invalid",
      destinatariosconcopia: null,
      destinatariosconcopiaoculta: null,
    });
  });

  it("en pruebas y sin nadie a quien enviárselo, no encola y lo dice en el registro", async () => {
    const asunto = `Asunto ${azar()}`;
    const antes = await total();
    const { resultado, eventos } = await poner(leerAjustesCorreo({}), {
      para: "real@ejemplo.invalid",
      asunto,
      cuerpo: "Cuerpo",
    });
    expect(resultado).toBe("pruebas");
    expect(eventos()).toEqual(["correo.no_encolado_pruebas"]);
    expect(await total()).toBe(antes);
  });

  it.each([
    ["vacío", ""],
    ["sin arroba", "sin-arroba"],
    ["solo separadores", " ; ;"],
  ])(
    "sin destinatario con «@» (%s), no encola y lo dice en el registro sin la dirección ni el asunto",
    async (_c, para) => {
      const asunto = `Asunto-secreto ${azar()}`;
      const antes = await total();
      const { resultado, lineas, eventos } = await poner(REALES, {
        para,
        asunto,
        cuerpo: "Cuerpo-secreto",
      });
      expect(resultado).toBe("sin_destinatario");
      expect(eventos()).toEqual(["correo.sin_destinatario"]);
      expect(await total()).toBe(antes);
      const registro = lineas.join("");
      for (const dato of [asunto, "Cuerpo-secreto", para.trim()].filter(Boolean)) {
        expect(registro, dato).not.toContain(dato);
      }
    },
  );

  it("en pruebas, quien lo provoca sin «@» tampoco vale como destinatario", async () => {
    const antes = await total();
    const { resultado, eventos } = await poner(leerAjustesCorreo({}), {
      para: "real@ejemplo.invalid",
      propio: "sin-arroba",
      asunto: `Asunto ${azar()}`,
      cuerpo: "Cuerpo",
    });
    expect(resultado).toBe("pruebas");
    expect(eventos()).toEqual(["correo.no_encolado_pruebas"]);
    expect(await total()).toBe(antes);
  });

  it.each([
    ["vacío", ""],
    ["solo espacios", "   "],
  ])(
    "sin asunto (%s), no encola y lo dice en el registro sin la dirección ni el cuerpo",
    async (_c, asunto) => {
      const antes = await total();
      const { resultado, lineas, eventos } = await poner(REALES, {
        para: "secreta@ejemplo.invalid",
        asunto,
        cuerpo: "Cuerpo-secreto",
      });
      expect(resultado).toBe("sin_asunto");
      expect(eventos()).toEqual(["correo.sin_asunto"]);
      expect(await total()).toBe(antes);
      const registro = lineas.join("");
      for (const dato of ["secreta@ejemplo.invalid", "secreta", "Cuerpo-secreto"]) {
        expect(registro, dato).not.toContain(dato);
      }
    },
  );

  it("dentro de la transacción de quien llama: con ella se confirma y si se deshace, no queda", async () => {
    const { logger } = registroEnMemoria();
    const dentro = `Asunto ${azar()}`;
    const deshecho = `Asunto ${azar()}`;
    await conBd(async (db) => {
      await db.transaction().execute(async (trx) => {
        await encolarCorreo(trx, REALES, logger, {
          para: "uno@ejemplo.invalid",
          asunto: dentro,
          cuerpo: "Cuerpo",
        });
        // Otra conexión no la ve hasta que se confirme.
        expect(await filasDe(dentro)).toHaveLength(0);
      });
      await expect(
        db.transaction().execute(async (trx) => {
          await encolarCorreo(trx, REALES, logger, {
            para: "uno@ejemplo.invalid",
            asunto: deshecho,
            cuerpo: "Cuerpo",
          });
          throw new Error("se deshace");
        }),
      ).rejects.toThrow("se deshace");
    });
    expect(await filasDe(dentro)).toHaveLength(1);
    expect(await filasDe(deshecho)).toHaveLength(0);
  });
});

describe("configuración del correo (B4)", () => {
  const cargar = (extra: NodeJS.ProcessEnv) =>
    loadConfig({ DATABASE_URL: loadDatabaseUrl(), SESSION_SECRET, ...extra }).correo;

  it("sin definir nada, en pruebas y sin copia oculta", () => {
    expect(cargar({})).toEqual({ copiaOculta: "", errores: "", enPruebas: true });
  });

  it("solo la palabra «reales» envía a los destinatarios, y la copia oculta se lee tal cual la dice la instalación", () => {
    expect(
      cargar({ CORREO_DESTINATARIOS: "reales", CORREO_COPIA_OCULTA: " c@ejemplo.invalid " }),
    ).toMatchObject({
      enPruebas: false,
      copiaOculta: "c@ejemplo.invalid",
    });
    for (const valor of ["Reales", "real", "1", "true", ""]) {
      expect(cargar({ CORREO_DESTINATARIOS: valor }).enPruebas, valor).toBe(true);
    }
  });
});
