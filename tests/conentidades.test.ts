import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Ambito,
  registrarEnlaceE2E,
  registrarExpEntidades,
} from "../src/server/conentidades.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Caché TbExpedientesConEntidades por ámbito: ExpedienteEntidadOperaciones.Registrar
 * (ExpedienteEntidadOperaciones.cls:17-167) con getExpEntidadDeExpediente (FUNCIONES UTILES.bas
 * :3207-3338) y las cadenas de Expediente.cls. Datos sintéticos; cada valor esperado está escrito a
 * mano, no calculado con el código que se prueba.
 */

let bd: BdTemporal;

const EXP = 7001;
const VACIO = 7002;
const OTRO = 7003;

/** Lo que el ámbito Todo debe calcular para EXP (las 20 columnas que escribe el legacy). */
const ESPERADO = {
  clasificacion: "Grado A",
  organocontratacion: "Órgano X",
  oficinaprograma: "Oficina Y",
  ejercito: "Tierra",
  responsablecalidad: "Ana Calidad",
  responsableseguridad: "Beto Seguridad",
  tipoparalista: "C",
  cadenapecal: "P2|P1",
  pecal: "Sí",
  cadenacontratistas: "ALFA",
  cadenasubcontratistas: "Beta Sistemas|GAMA",
  cadenacomerciales: "Com Dos|Com Uno",
  cadenajps: "Juan JP",
  cadenaracs: "RAC1|RAC2|RAC3|RAC4",
  cadenacorreoracs: "rac1@x.test;rac4@x.test",
  cadenahitos: "Entrega;05/03/2026|Revisión;06/04/2026 9:05:07|;",
  cadenalugares: "Madrid|Cádiz",
  ordinale2e: "42",
  enlazadoe2e: "Sí",
};
type Columna = keyof typeof ESPERADO;

/** Qué columnas escribe cada ámbito (ExpedienteEntidadOperaciones.cls:72-139). */
const COLUMNAS: Record<Exclude<Ambito, "Todo">, Columna[]> = {
  Cabecera: [
    "clasificacion",
    "organocontratacion",
    "oficinaprograma",
    "ejercito",
    "responsablecalidad",
    "responsableseguridad",
    "tipoparalista",
  ],
  PECAL: ["cadenapecal", "pecal"],
  Suministradores: ["cadenacontratistas", "cadenasubcontratistas"],
  Comerciales: ["cadenacomerciales"],
  Responsables: ["cadenajps"],
  RACs: ["cadenaracs", "cadenacorreoracs"],
  Hitos: ["cadenahitos"],
  Lugares: ["cadenalugares"],
  E2E: ["ordinale2e", "enlazadoe2e"],
};
/** Columnas de la caché que ningún ámbito escribe. */
const AJENAS = ["estado", "cadenasuministradores", "cadenajuridicas"] as const;

async function usuario(id: number, nombre: string) {
  await sql`INSERT INTO expedientes.usuarios (id, email, nombre, cargo, perfil, password_hash)
    OVERRIDING SYSTEM VALUE
    VALUES (${id}, ${`u${id}@ejemplo.invalid`}, ${nombre}, 'Cargo', 'Consulta', 'x')`.execute(bd.db);
}

beforeAll(async () => {
  bd = await crearBd();
  const q = (s: ReturnType<typeof sql>) => s.execute(bd.db);
  for (const [id, nombre] of [
    [9101, "Ana Calidad"],
    [9102, "Beto Seguridad"],
    [9103, "Juan JP"],
    [9104, "Eva Técnica"],
  ] as const) {
    await usuario(id, nombre);
  }
  await q(
    sql`INSERT INTO expedientes_legacy.tbgradosclasificacion (idgradoclasificacion, gradoclasificacion) VALUES (1, 'Grado A')`,
  );
  await q(
    sql`INSERT INTO expedientes_legacy.tborganoscontratacion (idorganocontratacion, organocontratacion) VALUES (1, 'Órgano X')`,
  );
  await q(
    sql`INSERT INTO expedientes_legacy.tboficinasprograma (idoficinaprograma, oficinaprograma) VALUES (1, 'Oficina Y')`,
  );
  await q(
    sql`INSERT INTO expedientes_legacy.tbejercitos (idejercito, ejercito) VALUES (1, 'Tierra')`,
  );
  await q(
    sql`INSERT INTO expedientes_legacy.tbpecal (idpecal, pecal) VALUES (1, 'P1'), (2, 'P2'), (3, 'N/A')`,
  );
  await q(sql`INSERT INTO expedientes_legacy.tbcomerciales (idcomercial, comercial)
    VALUES (1, 'Com Uno'), (2, 'Com Dos'), (3, ''), (4, 'Z'), (5, 'B')`);
  await q(sql`INSERT INTO expedientes_legacy.tbracs (idrac, rac, correo)
    VALUES (1, 'RAC1', 'rac1@x.test'), (2, 'RAC2', 'sin-arroba'), (3, 'RAC3', NULL),
           (4, 'RAC4', 'rac4@x.test')`);
  await q(sql`INSERT INTO expedientes_legacy.tblugaresejecucion (idlugarejecucion, lugarejecucion)
    VALUES (1, 'Madrid'), (2, 'Cádiz'), (11, 'L1'), (12, 'L2')`);
  await q(sql`INSERT INTO expedientes_legacy.tbsuministradores
      (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (1, 'Alfa', 'B1', 'ALFA', 'No'), (2, 'Beta Sistemas', 'B2', NULL, 'No'),
           (3, 'Gamma', 'B3', 'GAMA', 'No')`);
});
afterAll(async () => {
  await bd.cerrar();
});

/** Un expediente completo (EXP), uno sin datos hijos (VACIO) y otro sin fila de caché (OTRO). */
beforeEach(async () => {
  const ids = [EXP, VACIO, OTRO];
  for (const t of [
    "tbexpedientesconentidades",
    "tbexpedientespecal",
    "tbexpedientessuministradores",
    "tbexpedientescomerciales",
    "tbexpedientesresponsables",
    "tbexpedientesracs",
    "tbexpedienteshitos",
    "tbexpedienteslugaresejecucion",
    "tbe2eenlaces",
  ]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}
      WHERE idexpediente = ANY(${ids}::int[])`.execute(bd.db);
  }
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${ids}::int[])`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, esam, esexpediente, idgradoclasificacion, idorganocontratacion,
       idoficinaprograma, idejercito, idresponsablecalidad, idresponsableseguridad,
       agedysgenerico, ordinale2e)
    VALUES (${EXP}, 'No', 'Sí', 1, 1, 1, 1, 9101, 9102, 'No', 42),
           (${VACIO}, 'No', 'No', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
           (${OTRO}, 'Sí', 'No', NULL, NULL, NULL, NULL, NULL, NULL, 'No', NULL)`.execute(bd.db);
  // Los vínculos se insertan en un orden distinto al de los catálogos.
  await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
    VALUES (${EXP}, 2), (${EXP}, 1)`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientescomerciales (idexpediente, idcomercial)
    VALUES (${EXP}, 2), (${EXP}, 1)`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac)
    VALUES (${EXP}, 1), (${EXP}, 2), (${EXP}, 3), (${EXP}, 4)`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedienteslugaresejecucion (idexpediente, idlugarejecucion)
    VALUES (${EXP}, 1), (${EXP}, 2)`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpedientesuministrador, idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
    VALUES (1, ${EXP}, 1, NULL, 'Sí', 'No'), (2, ${EXP}, 2, NULL, 'No', 'Sí'),
           (3, ${EXP}, 3, 1, 'No', 'Sí')`.execute(bd.db);
  // El responsable 9199 no existe como persona: el legacy lo salta (Expediente.cls:1010-1012).
  await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, esjefeproyecto, correosiempre)
    VALUES (${EXP}, 9104, 'No', 'No'), (${EXP}, 9103, 'Sí', 'No'), (${EXP}, 9199, 'Sí', 'No')`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
    VALUES (${EXP}, 'Entrega', '2026-03-05 00:00:00'), (${EXP}, 'Revisión', '2026-04-06 09:05:07'),
           (${EXP}, NULL, NULL)`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbe2eenlaces
      (idexpediente, idusuarioalta, fechaalta, fechabaja, ordinale2e)
    VALUES (${EXP}, 1, '2026-01-01 00:00:00', NULL, 42)`.execute(bd.db);
});

const fila = async (id: number) =>
  (
    await sql<Record<string, unknown>>`SELECT * FROM expedientes_legacy.tbexpedientesconentidades
      WHERE idexpediente = ${id}`.execute(bd.db)
  ).rows[0];
const ejecutar = (ids: number[], ambito?: Ambito) =>
  bd.db.transaction().execute((trx) => registrarExpEntidades(trx, ids, ambito));

/** Una fila con un valor centinela en cada columna que un ámbito podría tocar. */
async function filaCentinela(id: number) {
  const columnas = [...Object.keys(ESPERADO), ...AJENAS];
  await sql`INSERT INTO expedientes_legacy.tbexpedientesconentidades (idexpediente, ${sql.join(
    columnas.map((c) => sql.id(c)),
  )}) VALUES (${id}, ${sql.join(columnas.map((c) => (c === "pecal" ? "No" : c === "enlazadoe2e" ? "No" : "X")))})`.execute(
    bd.db,
  );
  return (await fila(id)) as Record<string, unknown>;
}
const pick = (columnas: readonly Columna[]) =>
  Object.fromEntries(columnas.map((c) => [c, ESPERADO[c]]));

describe("registrarExpEntidades: Todo", () => {
  it("si no hay fila, la crea entera con el valor de cada columna que calcula el legacy", async () => {
    await ejecutar([EXP]);
    expect(await fila(EXP)).toEqual({
      idexpediente: EXP,
      ...ESPERADO,
      estado: null,
      cadenasuministradores: null,
      cadenajuridicas: null,
    });
  });

  it("si hay fila, reescribe todas las columnas de los bloques y no toca las que el legacy no escribe", async () => {
    const antes = await filaCentinela(EXP);
    await ejecutar([EXP], "Todo");
    expect(await fila(EXP)).toEqual({
      ...antes,
      ...ESPERADO,
    });
  });

  it("sin datos hijos: columnas NULL, PECAL «No» y EnlazadoE2E «No» (valor vacío = NULL)", async () => {
    await ejecutar([VACIO]);
    expect(await fila(VACIO)).toEqual({
      idexpediente: VACIO,
      clasificacion: null,
      organocontratacion: null,
      oficinaprograma: null,
      ejercito: null,
      responsablecalidad: null,
      responsableseguridad: null,
      tipoparalista: null,
      cadenapecal: null,
      pecal: "No",
      cadenacontratistas: null,
      cadenasubcontratistas: null,
      cadenacomerciales: null,
      cadenajps: null,
      cadenaracs: null,
      cadenacorreoracs: null,
      cadenahitos: null,
      cadenalugares: null,
      ordinale2e: null,
      enlazadoe2e: "No",
      estado: null,
      cadenasuministradores: null,
      cadenajuridicas: null,
    });
  });

  it("TipoParaLista: AM si es AM, vacío (NULL) si no es AM ni expediente", async () => {
    await ejecutar([OTRO]);
    expect((await fila(OTRO))?.tipoparalista).toBe("AM");
    await ejecutar([VACIO]);
    expect((await fila(VACIO))?.tipoparalista).toBeNull();
  });

  it("procesa varios expedientes y no crea fila para un id que no existe", async () => {
    await ejecutar([EXP, OTRO, 7999]);
    expect((await fila(EXP))?.cadenahitos).toBe(ESPERADO.cadenahitos);
    expect((await fila(OTRO))?.tipoparalista).toBe("AM");
    expect(await fila(7999)).toBeUndefined();
  });
});

describe("registrarExpEntidades: un ámbito", () => {
  for (const [ambito, columnas] of Object.entries(COLUMNAS) as [
    Exclude<Ambito, "Todo">,
    Columna[],
  ][]) {
    it(`${ambito}: escribe solo ${columnas.join(", ")}`, async () => {
      const antes = await filaCentinela(EXP);
      await ejecutar([EXP], ambito);
      expect(await fila(EXP)).toEqual({ ...antes, ...pick(columnas) });
    });

    it(`${ambito}: si no hay fila, la crea entera (como el AddNew con ámbito Todo)`, async () => {
      await ejecutar([EXP], ambito);
      expect(await fila(EXP)).toEqual({
        idexpediente: EXP,
        ...ESPERADO,
        estado: null,
        cadenasuministradores: null,
        cadenajuridicas: null,
      });
    });
  }

  it("Todo es la unión de los ámbitos", () => {
    expect(Object.values(COLUMNAS).flat().sort()).toEqual(Object.keys(ESPERADO).sort());
  });
});

describe("registrarExpEntidades: reglas de las cadenas", () => {
  const cadena = async (columna: string, ambito: Ambito) => {
    await ejecutar([EXP], ambito);
    return (await fila(EXP))?.[columna];
  };

  it("PECAL «N/A»: se guarda la cadena y el indicador es «No»", async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedientespecal WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
      VALUES (${EXP}, 3)`.execute(bd.db);
    await ejecutar([EXP], "PECAL");
    expect(await fila(EXP)).toMatchObject({ cadenapecal: "N/A", pecal: "No" });
  });

  it("el AGEDYS genérico «Sí» deja CadenaJPs vacía (NULL) aunque haya responsables", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET agedysgenerico = 'Sí'
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(await cadena("cadenajps", "Responsables")).toBeNull();
  });

  it("sin ningún responsable con JP distinto de «No», CadenaJPs queda vacía (Expediente.cls:1002-1004)", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientesresponsables SET esjefeproyecto = 'No'
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(await cadena("cadenajps", "Responsables")).toBeNull();
  });

  it("un JP sin valor cuenta como JP (distinto de «No»)", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientesresponsables
      SET esjefeproyecto = NULL WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(await cadena("cadenajps", "Responsables")).toBe("Eva Técnica|Juan JP");
  });

  it("como el legacy, los elementos vacíos del principio no cuentan y los demás se unen con '|'", async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedientescomerciales WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbexpedientescomerciales (idexpediente, idcomercial)
      VALUES (${EXP}, 3), (${EXP}, 4), (${EXP}, 5)`.execute(bd.db);
    expect(await cadena("cadenacomerciales", "Comerciales")).toBe("Z|B");
  });

  it("un elemento vacío intermedio se conserva", async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedientescomerciales WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbexpedientescomerciales (idexpediente, idcomercial)
      VALUES (${EXP}, 4), (${EXP}, 3), (${EXP}, 5)`.execute(bd.db);
    expect(await cadena("cadenacomerciales", "Comerciales")).toBe("Z||B");
  });

  it("los responsables que no son JP no entran en CadenaJPs: solo los JP, en el orden del legacy", async () => {
    // Eva (No) se insertó antes que Juan (Sí): el legacy devolvería «Eva Técnica|Juan JP».
    expect(await cadena("cadenajps", "Responsables")).toBe("Juan JP");
  });

  it("con varios JP, el orden y el separador son los del legacy ('|', por vínculo)", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientesresponsables SET esjefeproyecto = 'Sí'
      WHERE idexpediente = ${EXP} AND idusuario = 9104`.execute(bd.db);
    expect(await cadena("cadenajps", "Responsables")).toBe("Eva Técnica|Juan JP");
  });

  it("un vínculo repetido (lugar 12, 11, 12) se cuenta una vez, en su primera posición (Dictionary del legacy)", async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedienteslugaresejecucion
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedienteslugaresejecucion (idexpediente, idlugarejecucion)
      VALUES (${EXP}, 12), (${EXP}, 11), (${EXP}, 12)`.execute(bd.db);
    expect(await cadena("cadenalugares", "Lugares")).toBe("L2|L1");
  });

  it("RACs con vínculos repetidos: la cadena y los correos (con filtro «@») cuentan cada RAC una vez, en su primera posición", async () => {
    // El índice único (idexpediente, idrac) de la réplica lo impide; se quita solo en esta prueba.
    await sql`DROP INDEX expedientes_legacy.tbexpedientesracs_sec`.execute(bd.db);
    try {
      await sql`DELETE FROM expedientes_legacy.tbexpedientesracs WHERE idexpediente = ${EXP}`.execute(
        bd.db,
      );
      await sql`INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac)
        VALUES (${EXP}, 4), (${EXP}, 2), (${EXP}, 1), (${EXP}, 4), (${EXP}, 2), (${EXP}, 1)`.execute(
        bd.db,
      );
      await ejecutar([EXP], "RACs");
      expect(await fila(EXP)).toMatchObject({
        cadenaracs: "RAC4|RAC2|RAC1",
        cadenacorreoracs: "rac4@x.test;rac1@x.test",
      });
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientesracs WHERE idexpediente = ${EXP}`.execute(
        bd.db,
      );
      await sql`CREATE UNIQUE INDEX tbexpedientesracs_sec
        ON expedientes_legacy.tbexpedientesracs USING btree (idexpediente, idrac)`.execute(bd.db);
    }
  });

  it("PECAL «n/a» en minúsculas: se guarda la cadena y el indicador es «No»", async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedientespecal WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
    await sql`UPDATE expedientes_legacy.tbpecal SET pecal = 'n/a' WHERE idpecal = 3`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
      VALUES (${EXP}, 3)`.execute(bd.db);
    try {
      await ejecutar([EXP], "PECAL");
      expect(await fila(EXP)).toMatchObject({ cadenapecal: "n/a", pecal: "No" });
    } finally {
      await sql`UPDATE expedientes_legacy.tbpecal SET pecal = 'N/A' WHERE idpecal = 3`.execute(
        bd.db,
      );
    }
  });

  it("hitos: la hora se escribe como H:mm:ss de VBA (0:00:05 a las cero horas, 14:30:00 por la tarde)", async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
      VALUES (${EXP}, 'a', '2026-01-02 00:00:05'), (${EXP}, 'b', '2026-12-31 14:30:00')`.execute(
      bd.db,
    );
    expect(await cadena("cadenahitos", "Hitos")).toBe("a;02/01/2026 0:00:05|b;31/12/2026 14:30:00");
  });

  it("suministradores: nemotécnico vacío o NULL cae al nombre, ordena por nemotécnico y nombre y descarta los vacíos del principio", async () => {
    await sql`INSERT INTO expedientes_legacy.tbsuministradores
        (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
      VALUES (11, 'zeta', 'B11', '', 'No'), (12, '', 'B12', NULL, 'No'), (13, 'alfa', 'B13', NULL, 'No')`.execute(
      bd.db,
    );
    await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
        (idexpedientesuministrador, idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
      VALUES (4, ${EXP}, 11, NULL, 'Sí', 'No'), (5, ${EXP}, 12, NULL, 'Sí', 'No'),
             (6, ${EXP}, 13, NULL, 'Sí', 'No')`.execute(bd.db);
    try {
      expect(await cadena("cadenacontratistas", "Suministradores")).toBe("alfa|zeta");
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores
        WHERE idexpedientesuministrador IN (4, 5, 6)`.execute(bd.db);
      await sql`DELETE FROM expedientes_legacy.tbsuministradores
        WHERE idsuministrador IN (11, 12, 13)`.execute(bd.db);
    }
  });

  it("E2E: sin enlace vivo es «No» y conserva el ordinal residual; con baja no cuenta", async () => {
    await sql`UPDATE expedientes_legacy.tbe2eenlaces SET fechabaja = '2026-02-01 00:00:00'
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    await ejecutar([EXP], "E2E");
    expect(await fila(EXP)).toMatchObject({ enlazadoe2e: "No", ordinale2e: "42" });
  });
});

describe("registrarEnlaceE2E: fila que falta", () => {
  it("registrarEnlaceE2E crea la fila entera (ámbito Todo), no solo las columnas E2E", async () => {
    await bd.db.transaction().execute((trx) => registrarEnlaceE2E(trx, [EXP]));
    expect(await fila(EXP)).toEqual({
      idexpediente: EXP,
      ...ESPERADO,
      estado: null,
      cadenasuministradores: null,
      cadenajuridicas: null,
    });
  });

  it("registrarEnlaceE2E con fila solo cambia las dos columnas E2E", async () => {
    const antes = await filaCentinela(EXP);
    await bd.db.transaction().execute((trx) => registrarEnlaceE2E(trx, [EXP]));
    expect(await fila(EXP)).toEqual({ ...antes, ...pick(COLUMNAS.E2E) });
  });
});
