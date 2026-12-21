import { spawnSync } from "node:child_process";
import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { APPLICATION_NAME } from "../scripts/cert/recorrido.js";
import { sembrar } from "../src/server/seed-datos.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Recorrido de certificación de las escrituras (scripts/cert/recorrido-escrituras.ts) contra una base
 * DESECHABLE que imita la del ensayo: réplica + semilla, un esquema `lanzadera_legacy` con sus personas
 * (la FK de los responsables apunta a ellas, como en el PostgreSQL común) y la marca de base común.
 * Nunca se conecta al servidor del ensayo.
 */

const tsx = new URL("../node_modules/tsx/dist/cli.mjs", import.meta.url).pathname.replace(
  /^\/(\w:)/,
  "$1",
);
const CLI = "scripts/cert/recorrido-escrituras.ts";

const ejecutar = (url: string | undefined) => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (url === undefined) delete env.DATABASE_URL;
  else env.DATABASE_URL = url;
  const r = spawnSync(process.execPath, [tsx, CLI], {
    encoding: "utf8",
    env,
    timeout: 540_000,
  });
  return { codigo: r.status, salida: r.stdout, errores: r.stderr };
};

const conNombre = (bd: BdTemporal) => `${bd.url}?application_name=${APPLICATION_NAME}`;

/** La base del ensayo en pequeño: réplica + semilla, Lanzadera con sus FK y la marca de base común. */
async function baseEnsayo(): Promise<BdTemporal> {
  const bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, nombre, correousuario, usuariored, esadministrador)
    SELECT n, 'Persona ' || n, 'persona' || n || '@ejemplo.invalid', 'persona' || n, 'No'
    FROM (SELECT generate_series(1, 40) AS n UNION ALL SELECT 900000 + generate_series(1, 16)) x(n)`.execute(
    bd.db,
  );
  // Como en el PostgreSQL común: los responsables son personas de la Lanzadera.
  await sql`ALTER TABLE expedientes_legacy.tbexpedientesresponsables ADD CONSTRAINT fk_lanzadera
    FOREIGN KEY (idusuario) REFERENCES lanzadera_legacy.tbusuariosaplicaciones (id)`.execute(bd.db);
  await sql`ALTER TABLE expedientes_legacy.tbexpedientes ADD CONSTRAINT fk_calidad
    FOREIGN KEY (idresponsablecalidad) REFERENCES lanzadera_legacy.tbusuariosaplicaciones (id)`.execute(
    bd.db,
  );
  await sql`ALTER TABLE expedientes_legacy.tbexpedientes ADD CONSTRAINT fk_seguridad
    FOREIGN KEY (idresponsableseguridad) REFERENCES lanzadera_legacy.tbusuariosaplicaciones (id)`.execute(
    bd.db,
  );
  // Los responsables son ids de la Lanzadera (issue #86): 1..40 y el rango 900001+ de la semilla.
  // La semilla no tiene responsables de seguridad.
  await sql`INSERT INTO expedientes_legacy.tbresponsablesporrol (idresponsableporrol, idusuario, rol)
    VALUES (100, 900012, 'Seguridad')`.execute(bd.db);
  const { nombre } = (
    await sql<{ nombre: string }>`SELECT current_database() AS nombre`.execute(bd.db)
  ).rows[0] as { nombre: string };
  await sql.raw(`ALTER DATABASE ${nombre} SET expedientes.base_comun = 'on'`).execute(bd.db);
  return bd;
}

/** Cada tabla de `expedientes_legacy` con si lleva `idexpediente` (las hijas del expediente). */
async function tablasLegacy(bd: BdTemporal) {
  const { rows } = await sql<{ tabla: string; hija: boolean }>`
    SELECT c.relname AS tabla,
      EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'idexpediente'
              AND NOT a.attisdropped) AS hija
    FROM pg_class c WHERE c.relnamespace = 'expedientes_legacy'::regnamespace AND c.relkind = 'r'
    ORDER BY 1`.execute(bd.db);
  return rows;
}

const idMaximo = async (bd: BdTemporal) =>
  (
    await sql<{
      m: number;
    }>`SELECT max(idexpediente) AS m FROM expedientes_legacy.tbexpedientes`.execute(bd.db)
  ).rows[0]?.m as number;

/**
 * Lo que existía antes: el número de filas de cada tabla (las hijas, solo las de los expedientes de
 * antes de la ejecución) y la huella de una muestra de expedientes con todas sus filas hijas.
 */
async function instantanea(bd: BdTemporal, maximo: number) {
  const tablas = await tablasLegacy(bd);
  const cuentas: Record<string, number> = {};
  for (const { tabla, hija } of tablas) {
    if (tabla === "tbultimocambio") continue;
    const donde = hija ? sql`WHERE idexpediente <= ${maximo}` : sql``;
    cuentas[tabla] = (
      await sql<{ n: number }>`SELECT count(*)::int AS n
        FROM ${sql.table(`expedientes_legacy.${tabla}`)} ${donde}`.execute(bd.db)
    ).rows[0]?.n as number;
  }
  const muestra = sql`(SELECT idexpediente FROM expedientes_legacy.tbexpedientes
    ORDER BY idexpediente LIMIT 40)`;
  const huellas: string[] = [];
  for (const { tabla } of tablas.filter((t) => t.hija)) {
    const t = sql.table(`expedientes_legacy.${tabla}`);
    const { rows } = await sql<{
      h: string;
    }>`SELECT md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h
      FROM ${t} x WHERE ${sql.ref("x.idexpediente")} IN ${muestra}`.execute(bd.db);
    huellas.push(`${tabla}:${rows[0]?.h}`);
  }
  return { cuentas, huellas };
}

describe("recorrido de certificación de las escrituras", () => {
  it("se niega sin application_name=expedientes-web-cert, antes de conectar y sin imprimir la URL", () => {
    const secreto = "clave-que-no-debe-salir";
    // Un puerto sin servidor: si intentara conectar, el error sería de conexión, no de application_name.
    const base = `postgres://usuario:${secreto}@127.0.0.1:1/ensayo`;
    for (const url of [
      base,
      `${base}?application_name=otra-aplicacion`,
      `${base}?options=application_name%3D${APPLICATION_NAME}`,
    ]) {
      const r = ejecutar(url);
      expect(r.codigo, r.errores).toBe(2);
      expect(r.errores).toContain(`application_name=${APPLICATION_NAME}`);
      expect(r.salida + r.errores).not.toContain(secreto);
      expect(r.salida + r.errores).not.toContain("postgres://");
      expect(r.salida).not.toMatch(/PASA|FALLA/);
    }
    const sin = ejecutar(undefined);
    expect(sin.codigo).toBe(2);
    expect(sin.errores).toContain("DATABASE_URL");
    // Cuatro arranques de tsx: unos 50 s en reposo y más con la suite completa en paralelo.
  }, 240_000);

  it("recorre todas las operaciones por la API y comprueba el estado de las tablas legacy", async () => {
    const bd = await baseEnsayo();
    try {
      // Detector de DDL: ninguna sentencia de la ejecución puede tocar `*_legacy` ni `public`.
      await sql`CREATE SCHEMA auditoria_ddl`.execute(bd.db);
      await sql`CREATE TABLE auditoria_ddl.ddl (objeto text, orden text)`.execute(bd.db);
      await sql`CREATE FUNCTION auditoria_ddl.anotar() RETURNS event_trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF tg_event = 'sql_drop' THEN
            INSERT INTO auditoria_ddl.ddl SELECT object_identity, 'DROP' FROM pg_event_trigger_dropped_objects();
          ELSE
            INSERT INTO auditoria_ddl.ddl SELECT object_identity, command_tag FROM pg_event_trigger_ddl_commands();
          END IF;
        END $$`.execute(bd.db);
      await sql`CREATE EVENT TRIGGER anotar_ddl ON ddl_command_end EXECUTE FUNCTION auditoria_ddl.anotar()`.execute(
        bd.db,
      );
      await sql`CREATE EVENT TRIGGER anotar_drop ON sql_drop EXECUTE FUNCTION auditoria_ddl.anotar()`.execute(
        bd.db,
      );
      // El detector funciona: una sonda en un esquema ajeno queda anotada. Luego se vacía el registro.
      await sql`CREATE TABLE auditoria_ddl.sonda (x int)`.execute(bd.db);
      expect(
        (
          await sql`SELECT 1 FROM auditoria_ddl.ddl WHERE objeto = 'auditoria_ddl.sonda'`.execute(
            bd.db,
          )
        ).rows,
      ).toHaveLength(1);
      await sql`DELETE FROM auditoria_ddl.ddl`.execute(bd.db);

      // Filas previas de otro expediente y de otra persona en las tablas compartidas: el recorrido no las toca.
      const otroExpediente = await sql<{ id: number }>`SELECT min(idexpediente) AS id
        FROM expedientes_legacy.tbexpedientes`.execute(bd.db);
      const previo = otroExpediente.rows[0]?.id as number;
      await sql`INSERT INTO expedientes_legacy.tbe2ecola (idexpediente, ordinale2e, fechadeteccion, tipoorigen,
          estado, idusuarioorigen, estadoimportacion)
        VALUES (${previo}, 987654, '2020-01-02 03:04:05', 'Manual', 'Pendiente', 39, 'Pendiente')`.execute(
        bd.db,
      );
      await sql`INSERT INTO expedientes_legacy.tbultimocambio (idexpediente, fechacambio, idusuariocambio)
        VALUES (${previo}, '2020-01-02 03:04:05', 39)`.execute(bd.db);
      const sembradas = async () =>
        (
          await sql<{ h: string }>`SELECT (SELECT string_agg(x::text, '|' ORDER BY x::text)
              FROM expedientes_legacy.tbe2ecola x WHERE idexpediente = ${previo}) || '#' ||
            (SELECT string_agg(x::text, '|' ORDER BY x::text)
              FROM expedientes_legacy.tbultimocambio x WHERE idusuariocambio = 39) AS h`.execute(
            bd.db,
          )
        ).rows[0]?.h;
      const huellaSembradas = await sembradas();
      expect(huellaSembradas).toContain("987654");
      const maximo = await idMaximo(bd);
      const antes = await instantanea(bd, maximo);
      // Las del recorrido: las de las demás personas (solo la sembrada es de otra persona).
      const roles = async () =>
        (
          await sql<{
            n: number;
          }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbultimocambio
            WHERE idusuariocambio IS DISTINCT FROM 39`.execute(bd.db)
        ).rows[0]?.n;
      expect(await roles()).toBe(0);

      const r = ejecutar(conNombre(bd));
      const lineas = r.salida.split("\n");
      expect(r.errores).not.toContain(bd.url);
      expect(r.salida).not.toContain(bd.url);
      expect(r.salida).not.toContain("postgres://");
      const fallos = lineas.filter((l) => l.startsWith("FALLA"));
      expect(fallos).toEqual([]);
      const resultado = /^RESULTADO (\d+)\/(\d+) /m.exec(r.salida);
      expect(resultado, `${r.salida}\n${r.errores}`).not.toBeNull();
      expect(resultado?.[1]).toBe(resultado?.[2]);
      expect(Number(resultado?.[2])).toBeGreaterThanOrEqual(359);
      expect(r.salida).toMatch(
        /PASA\s+\[personas\] persona de la Lanzadera \d+: .*es distinto del de la Lanzadera/,
      );
      // Gestor E2E (L13 de odd/tasks/gestor-e2e.md): cada escritura y el permiso, con su comprobación.
      for (const nombre of [
        /Exportar a E2E ahora: TbE2ECola gana una única fila de la raíz, Manual\/Pendiente\/Pendiente/,
        /Exportar a E2E ahora: OrdinalE2E de la cola de tbe2ecola_ordinale2e_seq/,
        /Exportar a E2E ahora: HashActual y HashUltimaExportacion de la raíz no cambian/,
        /Generar JSON: el miembro sin ordinal recibe el suyo de tbexpedientes_ordinale2e_seq/,
        /Generar JSON: descarga sin BOM y sin OrdinalE2E nulo/,
        /Generar JSON: no escribe TbE2ECola ni TbUltimoCambio/,
        /Desvincular \(Gestor\): enlaces vivos con FechaBaja .* «Baja desde form de Gestión»/,
        /Desvincular \(Gestor\): no toca otras familias ni las bajas anteriores/,
        /Permiso: una persona sin tramitador recibe 403 en exportar, json y desvincular/,
        /Permiso: no cambia nada \(huellas de TbE2ECola, TbE2EEnlaces y TbExpedientes\)/,
      ]) {
        expect(r.salida, String(nombre)).toMatch(
          new RegExp(`^PASA\\s+\\[gestor-e2e\\] ${nombre.source}`, "m"),
        );
      }
      expect(lineas.filter((l) => l.startsWith("PASA  [gestor-e2e]")).length).toBe(31);
      expect(r.codigo, r.errores).toBe(0);
      // Una línea PASA por comprobación y una sección por operación de S6.
      expect(lineas.filter((l) => l.startsWith("PASA")).length).toBe(Number(resultado?.[2]));
      for (const seccion of [
        "migracion",
        "personas",
        "alta-am",
        "registrar",
        "entidades",
        "suministradores",
        "hitos",
        "modificados",
        "alta-lote",
        "alta-basado",
        "cambiar-tipo",
        "e2e",
        "gestor-e2e",
        "eliminar",
        "secuencias",
        "intactos",
      ]) {
        expect(r.salida, seccion).toContain(`[${seccion}]`);
      }
      expect(r.salida).toMatch(/application_name=expedientes-web-cert/);

      // (b) Ni una sentencia DDL sobre `*_legacy` (ni `public`) en toda la ejecución.
      const ddl = (
        await sql<{ objeto: string }>`SELECT objeto FROM auditoria_ddl.ddl`.execute(bd.db)
      ).rows;
      expect(ddl.filter((f) => /_legacy/.test(f.objeto) || /^public\./.test(f.objeto))).toEqual([]);

      // (c) Lo que ya había no cambia: mismas filas y misma huella de una muestra de expedientes.
      const despues = await instantanea(bd, maximo);
      expect(despues.cuentas).toEqual(antes.cuentas);
      expect(despues.huellas).toEqual(antes.huellas);
      // T6 (L14 de odd/tasks/gestor-e2e.md): ningún resto de la ejecución en las tablas compartidas, y lo previo
      // de otro expediente y otra persona sigue igual.
      expect(await roles()).toBe(0);
      expect(await sembradas()).toBe(huellaSembradas);
      const restos: Record<string, number> = {};
      for (const { tabla, hija } of await tablasLegacy(bd)) {
        if (!hija) continue;
        const n = (
          await sql<{ n: number }>`SELECT count(*)::int AS n
            FROM ${sql.table(`expedientes_legacy.${tabla}`)} t
            WHERE t.idexpediente > ${maximo}`.execute(bd.db)
        ).rows[0]?.n as number;
        if (n > 0) restos[tabla] = n;
      }
      expect(restos).toEqual({});
      const finales = lineas.filter((l) => /^(PASA|FALLA|OMITE)/.test(l));
      expect(finales[finales.length - 1]).toMatch(
        /^PASA\s+\[restos\] ninguna fila de expedientes_legacy referencia a los \d+ expedientes creados .* sin excepciones\) y ningún expediente lleva la marca CERT-\w+ en el nemotécnico ni en el título$/,
      );
      // T7 (L15): cada expediente que la ejecución dejaba vivo se elimina, hijas primero, por su id.
      expect(
        lineas.filter((l) => /^INFO\s+limpieza: expediente \d+ eliminado$/.test(l)),
      ).toHaveLength(3);
      expect(r.salida).toMatch(/^INFO\s+limpieza: tbe2ecola .*\d+ filas/m);
      expect(r.salida).toMatch(/^INFO\s+limpieza: tbultimocambio .*\d+ filas/m);
      // T7 (L15): la ejecución no deja ningún expediente (ni nuevo ni con su marca); el previo sigue.
      const nuevos = (
        await sql<{ n: number }>`SELECT count(*)::int AS n
          FROM expedientes_legacy.tbexpedientes
          WHERE idexpediente > ${maximo} OR titulo LIKE '%CERT-%' OR nemotecnico LIKE '%CERT-%'`.execute(
          bd.db,
        )
      ).rows[0]?.n;
      expect(nuevos).toBe(0);
      expect(
        (
          await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
            WHERE idexpediente = ${previo}`.execute(bd.db)
        ).rows,
      ).toHaveLength(1);

      // Se puede repetir sobre la misma base: la persona ya mapeada se reutiliza, la limpieza no dejó su fila de
      // TbUltimoCambio y lo que dejó la primera ejecución cuenta ya como previo.
      const otra = ejecutar(conNombre(bd));
      expect(otra.salida.split("\n").filter((l) => l.startsWith("FALLA"))).toEqual([]);
      expect(otra.salida).toMatch(/^PASA\s+\[secuencias\] tbultimocambio\.id: /m);
      expect(otra.codigo, otra.errores).toBe(0);
    } finally {
      await bd.cerrar();
    }
  }, 900_000);

  it("falla (y sale con 1) si la base deja un Sí/No en NULL: las comprobaciones no son vacías", async () => {
    const bd = await baseEnsayo();
    try {
      await sql`CREATE FUNCTION public.anular_bandera() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.espreventa := NULL; RETURN NEW; END $$`.execute(bd.db);
      await sql`CREATE TRIGGER anular_bandera BEFORE INSERT ON expedientes_legacy.tbexpedientesresponsables
        FOR EACH ROW EXECUTE FUNCTION public.anular_bandera()`.execute(bd.db);
      const r = ejecutar(conNombre(bd));
      const fallos = r.salida.split("\n").filter((l) => l.startsWith("FALLA"));
      expect(fallos.some((l) => l.includes("H22 tbexpedientesresponsables"))).toBe(true);
      expect(r.salida).toMatch(/^RESULTADO (\d+)\/(\d+) /m);
      const [, pasan, total] = /^RESULTADO (\d+)\/(\d+) /m.exec(r.salida) ?? [];
      expect(Number(pasan)).toBeLessThan(Number(total));
      expect(r.codigo).toBe(1);
    } finally {
      await bd.cerrar();
    }
  }, 600_000);

  it("falla (y sale con 1) si la base guarda el id WEB de una persona en idusuario: el defecto #86 no pasa", async () => {
    const bd = await baseEnsayo();
    try {
      // Reproduce el defecto: el responsable se guarda con su id de `expedientes.usuarios`, no con el de la Lanzadera
      // (los ids web 1.. existen también en la Lanzadera de la prueba, así que la FK no lo impide).
      await sql`CREATE FUNCTION public.id_web() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          NEW.idusuario := coalesce((SELECT u.id FROM expedientes.usuarios u WHERE u.id_lanzadera = NEW.idusuario), NEW.idusuario);
          RETURN NEW;
        END $$`.execute(bd.db);
      await sql`CREATE TRIGGER id_web BEFORE INSERT ON expedientes_legacy.tbexpedientesresponsables
        FOR EACH ROW EXECUTE FUNCTION public.id_web()`.execute(bd.db);
      const r = ejecutar(conNombre(bd));
      const fallos = r.salida.split("\n").filter((l) => l.startsWith("FALLA"));
      expect(
        fallos.some((l) => l.includes("tbexpedientesresponsables.idusuario = ids de la Lanzadera")),
      ).toBe(true);
      expect(r.codigo).toBe(1);
    } finally {
      await bd.cerrar();
    }
  }, 600_000);
});
