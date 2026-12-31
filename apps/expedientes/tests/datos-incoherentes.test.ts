import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { CUERPO_VACIO } from "../src/shared/alta.js";
import type { ResultadoBusqueda } from "../src/shared/busqueda.js";
import { MENSAJES } from "../src/shared/cambiar-tipo.js";
import { AM_GUARDADO_CON_PADRE } from "../src/shared/expediente-dominio.js";
import type { Ficha, NodoSuministrador } from "../src/shared/ficha.js";
import { crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

// Datos que el Access deja guardar y la web no crea (`CASOS`). Pueden estar ya en la base: todo se abre y termina,
// guardar otro campo no los toca y se corrigen desde la web.

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

const AM = 9401;
const LOTE = 9402; // del AM
const LOTE_PROPIO = 9403;
const BASADO_PROPIO = 9404;
const CRUZADO_LOTE = 9405;
const CRUZADO_BASADO = 9406;
const TIPO_ANTERIOR = 9407; // cuelga de LOTE y dice «Contrato Basado de AM»
const CICLO_DOS = 9408; // empresas: A bajo B y B bajo A
const CICLO_TRES = 9409; // empresas: A bajo B, B bajo C y C bajo A
const REPETIDA = 9410; // empresas: A dos veces en la raíz y B dos veces bajo la primera A
const AM_PROPIO = 9411;
const CASOS: [string, number][] = [
  ["lote que es su propio padre", LOTE_PROPIO],
  ["basado que es su propio padre", BASADO_PROPIO],
  ["lote que cuelga de su basado", CRUZADO_LOTE],
  ["basado que cuelga de ese lote", CRUZADO_BASADO],
  ["basado con el tipo del padre anterior", TIPO_ANTERIOR],
  ["ciclo de dos empresas", CICLO_DOS],
  ["ciclo de tres empresas", CICLO_TRES],
  ["empresa repetida en su nivel", REPETIDA],
  ["acuerdo marco que es su propio padre", AM_PROPIO],
];
const IDS = [AM, LOTE, ...CASOS.map(([, id]) => id)];
const [A, B, C, D] = [9401, 9402, 9403, 9404];

const LIMITE = { timeout: 10_000 };
const DE_LOTE = "Contrato Basado de Lote";
const DE_AM = "Contrato Basado de AM";

async function crear(
  id: number,
  clase: "am" | "lote" | "basado",
  padre: number | null,
  tipo: string,
) {
  const si = (c: string) => (c === clase ? "Sí" : "No");
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente, tipo,
     tipoinforme, estado, ambito, aplicaestado, agedysaplica, hpsaplica, postagedo, contratistaprincipal)
    VALUES (${id}, ${padre}, ${`Zzinc ${id}`}, ${`INC/${id}`}, ${`INC${id}`}, ${si("am")}, ${si("lote")},
            ${si("basado")}, 'No', ${tipo}, ${{ am: "AM", lote: "Lote", basado: "Basado" }[clase]}, 'Oferta',
            'DEFENSA', 'Sí', 'No', 'No', 'Sí', 'No')`.execute(bd.db);
}

/** Coloca las empresas y después a cada una bajo su padre (la posición en la lista), como si se hubieran movido. */
async function colocar(exp: number, empresas: number[], padres: (number | null)[]) {
  const { rows } = await sql<{
    id: number;
  }>`INSERT INTO expedientes_legacy.tbexpedientessuministradores
    (idexpediente, idsuministrador, contratistaprincipal, subcontratista, descripcon)
    SELECT ${exp}, e, 'Sí', 'No', 'Adjudicatario' FROM unnest(${empresas}::int[]) WITH ORDINALITY t(e, n)
    ORDER BY n RETURNING idexpedientesuministrador AS id`.execute(bd.db);
  const ids = rows.map((r) => r.id);
  for (const [i, padre] of padres.entries()) {
    if (padre === null) continue;
    await sql`UPDATE expedientes_legacy.tbexpedientessuministradores
      SET idpadre = ${ids[padre]}, contratistaprincipal = 'No', subcontratista = 'Sí'
      WHERE idexpedientesuministrador = ${ids[i]}`.execute(bd.db);
  }
  return ids;
}

let dos: number[];
let tres: number[];
let repetidas: number[];

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (${A}, 'Empresa A', 'B99940001', 'EMPA', 'No'), (${B}, 'Empresa B', 'B99940002', 'EMPB', 'No'),
           (${C}, 'Empresa C', 'B99940003', 'EMPC', 'No'), (${D}, 'Empresa D', 'B99940004', 'EMPD', 'No')`.execute(
    bd.db,
  );
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  for (const t of ["tbe2eenlaces", "tbe2ecola", "tbultimocambio"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}`.execute(bd.db);
  }
  for (const t of ["tbexpedientessuministradores", "tbexpedientes"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}
      WHERE idexpediente = ANY(${IDS}::int[])`.execute(bd.db);
  }
  await crear(AM, "am", null, "Acuerdo Marco");
  await crear(LOTE, "lote", AM, "Lote");
  await crear(AM_PROPIO, "am", AM_PROPIO, "Acuerdo Marco");
  await crear(LOTE_PROPIO, "lote", LOTE_PROPIO, "Lote");
  await crear(BASADO_PROPIO, "basado", BASADO_PROPIO, DE_LOTE);
  await crear(CRUZADO_LOTE, "lote", CRUZADO_BASADO, "Lote");
  await crear(CRUZADO_BASADO, "basado", CRUZADO_LOTE, DE_LOTE);
  await crear(TIPO_ANTERIOR, "basado", LOTE, DE_AM);
  for (const id of [CICLO_DOS, CICLO_TRES, REPETIDA]) await crear(id, "lote", null, "Lote");
  dos = await colocar(CICLO_DOS, [A, B], [1, 0]);
  tres = await colocar(CICLO_TRES, [A, B, C], [1, 2, 0]);
  repetidas = await colocar(REPETIDA, [A, A, B, B], [null, null, 0, 0]);
  app = await crearApp(bd, { ahora: () => new Date("2026-12-14T10:00:00Z") });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

async function pedir(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: object,
  estado = 200,
) {
  const res = await app.inject({ method, url, headers: cookie, payload });
  expect(res.statusCode, `${method} ${url}: ${res.body.slice(0, 300)}`).toBe(estado);
  return res;
}

/** Lo que define la incoherencia: padre, banderas y tipo de cada expediente, y las relaciones con sus empresas. */
async function foto() {
  const e =
    await sql`SELECT idexpediente AS id, idexpedientepadre AS padre, tipo, esam, eslote, esbasado, esexpediente
    FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY 1`.execute(
      bd.db,
    );
  const s = await sql`SELECT * FROM expedientes_legacy.tbexpedientessuministradores
    WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpedientesuministrador`.execute(bd.db);
  return {
    expedientes: e.rows as { id: number; padre: number | null; tipo: string }[],
    empresas: s.rows,
  };
}
const cabecera = async (id: number) => {
  const f = (await foto()).expedientes.find((x) => x.id === id);
  return f && [f.padre, f.tipo];
};

const forma = (nodos: NodoSuministrador[]): string =>
  nodos.map((n) => (n.hijos.length ? `${n.id}(${forma(n.hijos)})` : n.id)).join(" ");
const arbolDe = async (exp: number) =>
  forma((await pedir("GET", `/api/expedientes/${exp}`)).json<Ficha>().suministradores.nodos);

describe("abrir", LIMITE, () => {
  it.each(CASOS)("la ficha y lo que piden sus pestañas: %s", async (_n, id) => {
    const antes = await foto();
    const ficha = (await pedir("GET", `/api/expedientes/${id}`)).json<Ficha>();
    expect(ficha.titulo).toBe(`Zzinc ${id}`);
    for (const parte of ["edicion", "anexos", "e2e"]) {
      await pedir("GET", `/api/expedientes/${id}/${parte}`);
    }
    expect(await foto()).toEqual(antes);
  });

  it("la pestaña Empresas enseña cada empresa en ciclo o repetida, una vez por relación", async () => {
    expect(await arbolDe(CICLO_DOS)).toBe(`${dos[1]}(${dos[0]})`);
    expect(await arbolDe(CICLO_TRES)).toBe(`${tres[2]}(${tres[1]}(${tres[0]}))`);
    const [r1, r2, h1, h2] = repetidas;
    expect(await arbolDe(REPETIDA)).toBe(`${r1}(${h1} ${h2}) ${r2}`);
  });

  it("la bandeja y las búsquedas general, técnica y de hijos, sin repetir filas", async () => {
    const antes = await foto();
    const ids = (filas: { id: number }[]) => filas.map((f) => f.id).sort();
    const general = (await pedir("GET", "/api/busqueda?q=zzinc")).json<ResultadoBusqueda>();
    expect(ids(general.nodos)).toEqual(IDS);
    expect(general.recuentos).toEqual({ am: 2, individuales: 0, lotes: 6, basados: 3 });
    const uno = await pedir("GET", `/api/busqueda?idexp=${CRUZADO_LOTE}`);
    expect(ids(uno.json<ResultadoBusqueda>().nodos)).toEqual([CRUZADO_LOTE, CRUZADO_BASADO]);
    expect(ids((await pedir("GET", "/api/expedientes/tecnica?q=zzinc")).json().filas)).toEqual(IDS);
    expect(ids((await pedir("GET", "/api/expedientes?q=zzinc")).json().items)).toEqual(IDS);
    const hijos = await pedir("GET", `/api/busqueda/hijos?id=${CRUZADO_LOTE}`);
    expect(ids(hijos.json().nodos)).toEqual([CRUZADO_BASADO]);
    // Uno que es su propio padre no es hijo de sí mismo: si saliera, la búsqueda no abriría «Cambiar Tipo».
    const propios = await pedir("GET", `/api/busqueda/hijos?id=${LOTE_PROPIO}`);
    expect(propios.json().nodos).toEqual([]);
    expect(await foto()).toEqual(antes);
  });

  const lotes = [LOTE, LOTE_PROPIO, CRUZADO_LOTE, CICLO_DOS, CICLO_TRES, REPETIDA].join(",");
  const listas = `am=${AM},${AM_PROPIO}&lo=${lotes}&ba=${[BASADO_PROPIO, CRUZADO_BASADO, TIPO_ANTERIOR].join(",")}`;
  it.each([
    ["bandeja", "/api/expedientes/exportar.xlsx?q=zzinc"],
    ["búsqueda, completa", "/api/busqueda/exportar?q=zzinc&consulta=completa"],
    ["búsqueda, simple", "/api/busqueda/exportar?q=zzinc&consulta=simple"],
    ["técnica, completa", "/api/expedientes/tecnica/exportar.xlsx?q=zzinc&consulta=completa"],
    ["técnica, simple", "/api/expedientes/tecnica/exportar.xlsx?q=zzinc&consulta=simple"],
    ["informe unificado, completo", `/api/busqueda/informe-unificado?consulta=completa&${listas}`],
    ["informe unificado, simple", `/api/busqueda/informe-unificado?consulta=simple&${listas}`],
  ])("el Excel lleva cada expediente una vez: %s", async (_n, url) => {
    const antes = await foto();
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load((await pedir("GET", url)).rawPayload as unknown as ExcelJS.Buffer);
    const celdas: string[] = [];
    libro.worksheets[0]?.eachRow((fila) => {
      fila.eachCell((celda) => {
        if (String(celda.value).startsWith("Zzinc ")) celdas.push(String(celda.value));
      });
    });
    expect(celdas.sort()).toEqual(IDS.map((id) => `Zzinc ${id}`));
    expect(await foto()).toEqual(antes);
  });
});

describe("E2E", LIMITE, () => {
  it.each([
    ["su propio padre, lote", LOTE_PROPIO, [LOTE_PROPIO], 0],
    ["su propio padre, basado", BASADO_PROPIO, [BASADO_PROPIO], 0],
    ["cruzados, desde el lote", CRUZADO_LOTE, [CRUZADO_LOTE, CRUZADO_BASADO], 0],
    ["cruzados, desde el basado", CRUZADO_BASADO, [CRUZADO_BASADO, CRUZADO_LOTE], 0],
    ["tipo del padre anterior", TIPO_ANTERIOR, [AM, LOTE, TIPO_ANTERIOR], 0],
    ["ciclo de dos empresas", CICLO_DOS, [CICLO_DOS], 2],
    ["ciclo de tres empresas", CICLO_TRES, [CICLO_TRES], 3],
    ["empresa repetida", REPETIDA, [REPETIDA], 4],
  ])(
    "la familia, el JSON, encolar, guardar enlazado y desvincular: %s",
    async (_n, id, familia, empresasEsperadas) => {
      const antes = await foto();
      const arbol = (await pedir("GET", `/api/e2e/enlaces/${id}/familia`)).json();
      expect(arbol.miembros.map((m: { idExpediente: number }) => m.idExpediente)).toEqual(familia);

      type Json = { data: { idexpediente: number; suministradores: unknown[] }[] };
      const comprobar = (json: Json) => {
        expect(json.data.map((m) => m.idexpediente).sort()).toEqual([...familia].sort());
        const suyo = json.data.find((m) => m.idexpediente === id);
        expect(suyo?.suministradores).toHaveLength(empresasEsperadas);
      };
      comprobar((await pedir("POST", `/api/expedientes/${id}/e2e/json`)).json<Json>());

      expect((await pedir("POST", `/api/expedientes/${id}/e2e`)).json()).toMatchObject({
        accion: "enlazar",
        cantidad: familia.length,
      });
      await pedir("POST", `/api/expedientes/${id}/e2e/exportar`);
      expect(await foto()).toEqual(antes);
      await guardar(id, "Con aviso a E2E");
      const { rows } = await sql<{
        raiz: number;
        json: string;
      }>`SELECT idexpediente AS raiz, jsongenerado AS json
      FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db);
      expect(rows.map((r) => r.raiz)).toEqual([familia[0], familia[0], familia[0]]);
      for (const r of rows) comprobar(JSON.parse(r.json));
      expect((await pedir("POST", `/api/expedientes/${id}/e2e/desvincular`)).json().cantidad).toBe(
        familia.length,
      );
    },
  );
});

const cuerpo = (id: number, observaciones: string) => ({
  ...CUERPO_VACIO,
  ambito: "DEFENSA",
  aplicaestado: "Sí",
  agedys: "no",
  hpsaplica: "No",
  codexp: `INC/${id}`,
  titulo: `Zzinc ${id}`,
  nemotecnico: `INC${id}`,
  observaciones,
});
const guardar = (id: number, observaciones: string) =>
  pedir("PUT", `/api/expedientes/${id}`, cuerpo(id, observaciones));

describe("guardar otro campo", LIMITE, () => {
  it.each(CASOS.filter(([, id]) => id !== TIPO_ANTERIOR && id !== AM_PROPIO))(
    "se puede, una y otra vez, y el dato sigue igual: %s",
    async (_n, id) => {
      const antes = await foto();
      for (const texto of ["Primera", "Segunda"]) {
        await guardar(id, texto);
        const { rows } = await sql`SELECT observaciones FROM expedientes_legacy.tbexpedientes
          WHERE idexpediente = ${id}`.execute(bd.db);
        expect(rows).toEqual([{ observaciones: texto }]);
        expect(await foto()).toEqual(antes);
      }
    },
  );

  it("el tipo del padre anterior se recalcula con el padre actual, como al registrar en el Access", async () => {
    await guardar(TIPO_ANTERIOR, "Otra");
    expect(await cabecera(TIPO_ANTERIOR)).toEqual([LOTE, DE_LOTE]);
  });

  it("colocar otra empresa no toca las que están en ciclo ni las repetidas", async () => {
    const antes = await foto();
    for (const id of [CICLO_DOS, CICLO_TRES, REPETIDA]) {
      const alta = { idsuministrador: D, idpadre: null };
      await pedir("POST", `/api/expedientes/${id}/suministradores`, alta, 201);
    }
    const nuevas = (await foto()).empresas as { idsuministrador: number }[];
    expect(nuevas.filter((f) => f.idsuministrador !== D)).toEqual(antes.empresas);
  });

  it("derivar de un expediente con empresas en ciclo se rechaza, como en el Access, sin crear nada", async () => {
    const contar = () =>
      sql`SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes`.execute(bd.db);
    const antes = [await foto(), (await contar()).rows];
    const alta = {
      ...cuerpo(9499, ""),
      ordinal: "01",
      tipoAlta: "basado",
      idexpedientepadre: CICLO_TRES,
    };
    const res = await pedir("POST", "/api/expedientes", alta, 409);
    expect(res.json()).toEqual({ error: "Referencia circular entre padres del árbol." });
    expect([await foto(), (await contar()).rows]).toEqual(antes);
  });
});

describe("corregir desde la web", LIMITE, () => {
  const cambiar = (id: number, tipo: string, idpadre: number | null, estado = 200) =>
    pedir("POST", `/api/expedientes/${id}/cambiar-tipo`, { tipo, idpadre }, estado);

  it.each([
    ["un acuerdo marco que es su propio padre", AM_PROPIO, "lote", AM, "Lote"],
    ["un lote que es su propio padre", LOTE_PROPIO, "lote-de-acuerdo-marco", AM, "Lote"],
    ["un basado que es su propio padre", BASADO_PROPIO, "basado", LOTE, DE_LOTE],
    ["el tipo anterior, eligiendo el mismo padre", TIPO_ANTERIOR, "basado", LOTE, DE_LOTE],
  ])("cambiar de padre: %s", async (_n, id, tipo, padre, texto) => {
    await cambiar(id, tipo, padre);
    expect(await cabecera(id)).toEqual([padre, texto]);
  });

  it("cambiar de padre: un basado que no tiene", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idexpedientepadre = NULL
      WHERE idexpediente = ${TIPO_ANTERIOR}`.execute(bd.db);
    await cambiar(TIPO_ANTERIOR, "basado", LOTE);
    expect(await cabecera(TIPO_ANTERIOR)).toEqual([LOTE, DE_LOTE]);
  });

  it.each([
    ["sin padre", null],
    ["con un padre que no es acuerdo marco ni lote", CRUZADO_BASADO],
    ["que es su propio padre", BASADO_PROPIO],
  ])("un basado %s no se cambia mientras otros deriven de él; sin ellos, sí", async (_n, padre) => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idexpedientepadre = ${padre}
      WHERE idexpediente = ${BASADO_PROPIO}`.execute(bd.db);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idexpedientepadre = ${BASADO_PROPIO}
      WHERE idexpediente = ${TIPO_ANTERIOR}`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, ordinale2e, fechaalta, idusuarioalta)
      VALUES (${BASADO_PROPIO}, 1, '2026-01-01', 1)`.execute(bd.db);
    const antes = await foto();
    for (const [tipo, destino] of [["independiente", null] as const, ["basado", LOTE] as const]) {
      const res = await cambiar(BASADO_PROPIO, tipo, destino, 409);
      expect(res.json()).toEqual({ error: MENSAJES.derivadosBasado });
    }
    expect(await foto()).toEqual(antes);
    const { rows } = await sql`SELECT idexpediente FROM expedientes_legacy.tbultimocambio
      UNION ALL SELECT idexpediente FROM expedientes_legacy.tbe2ecola`.execute(bd.db);
    expect(rows).toEqual([]);
    // Lo que pide el mensaje: cambiar antes de padre al que deriva.
    await cambiar(TIPO_ANTERIOR, "basado", LOTE);
    await cambiar(BASADO_PROPIO, "basado", LOTE);
    expect(await cabecera(BASADO_PROPIO)).toEqual([LOTE, DE_LOTE]);
  });

  it("un acuerdo marco con padre no se guarda, y el mensaje dice el camino para que siga siéndolo", async () => {
    const antes = await foto();
    const url = `/api/expedientes/${AM_PROPIO}`;
    const res = await pedir("PUT", url, cuerpo(AM_PROPIO, "Otra"), 409);
    expect(res.json()).toEqual({ error: AM_GUARDADO_CON_PADRE });
    expect(await foto()).toEqual(antes);
    await cambiar(AM_PROPIO, "independiente", null);
    await cambiar(AM_PROPIO, "acuerdo-marco", null);
    expect(await cabecera(AM_PROPIO)).toEqual([null, "Acuerdo Marco"]);
    await guardar(AM_PROPIO, "Otra");
  });

  it("dos cruzados no se cambian ni se eliminan hasta corregir el basado, que deja libre al lote", async () => {
    const antes = await foto();
    await cambiar(CRUZADO_LOTE, "lote-de-acuerdo-marco", AM, 409);
    await pedir("DELETE", `/api/expedientes/${CRUZADO_LOTE}`, undefined, 409);
    await pedir("DELETE", `/api/expedientes/${CRUZADO_BASADO}`, undefined, 409);
    expect(await foto()).toEqual(antes);
    await cambiar(CRUZADO_BASADO, "basado", AM);
    await cambiar(CRUZADO_LOTE, "lote-de-acuerdo-marco", AM);
    expect(await cabecera(CRUZADO_BASADO)).toEqual([AM, DE_AM]);
    expect(await cabecera(CRUZADO_LOTE)).toEqual([AM, "Lote"]);
    await pedir("DELETE", `/api/expedientes/${CRUZADO_LOTE}`);
    expect(await cabecera(CRUZADO_LOTE)).toBeUndefined();
  });

  it.each([
    ["dos", CICLO_DOS, () => dos, () => `${dos[0]}`],
    ["tres", CICLO_TRES, () => tres, () => `${tres[0]}(${tres[2]})`],
  ])(
    "un ciclo de %s empresas se deshace moviendo una a la raíz, y luego se quita la que sobra",
    async (_n, exp, filas, queda) => {
      const url = (rel: number | undefined) => `/api/expedientes/${exp}/suministradores/${rel}`;
      const [primera, segunda] = filas();
      const antes = await foto();
      const res = await pedir("DELETE", url(segunda), undefined, 409);
      expect(res.json()).toEqual({ error: "Tiene dependencias." });
      expect(await foto()).toEqual(antes);
      await pedir("PATCH", url(primera), { idpadre: null });
      await pedir("DELETE", url(segunda)); // ya no tiene a nadie debajo
      expect(await arbolDe(exp)).toBe(queda());
    },
  );

  it("una empresa repetida en su nivel se quita o se mueve, y la otra se queda", async () => {
    const url = (rel: number | undefined) => `/api/expedientes/${REPETIDA}/suministradores/${rel}`;
    const [r1, r2, h1, h2] = repetidas;
    await pedir("DELETE", url(h2));
    await pedir("PATCH", url(r2), { idpadre: h1 });
    expect(await arbolDe(REPETIDA)).toBe(`${r1}(${h1}(${r2}))`);
  });

  it.each(CASOS.filter(([, id]) => id !== CRUZADO_LOTE && id !== CRUZADO_BASADO))(
    "se puede eliminar y no toca a los demás: %s",
    async (_n, id) => {
      const antes = await foto();
      await pedir("DELETE", `/api/expedientes/${id}`);
      const despues = await foto();
      expect(despues.expedientes).toEqual(antes.expedientes.filter((e) => e.id !== id));
    },
  );
});
