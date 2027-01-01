import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { TIPOS_CERTIFICADOS } from "../../src/shared/tipos.js";
import { darPermisos } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const ROL = `seg_${randomBytes(6).toString("hex")}`;
let bd: BdTemporal;
beforeAll(async () => {
  bd = await crearBd(true);
  await sql.raw(`CREATE ROLE ${ROL}`).execute(bd.db);
  await darPermisos(ROL, (orden) => sql.raw(orden).execute(bd.db));
});
afterAll(async () => {
  await sql.raw(`DROP OWNED BY ${ROL}`).execute(bd.db);
  await sql.raw(`DROP ROLE ${ROL}`).execute(bd.db);
  await bd.cerrar();
});

const como = (orden: string) =>
  bd.db.transaction().execute(async (trx) => {
    await sql.raw(`SET LOCAL ROLE ${ROL}`).execute(trx);
    return sql.raw(orden).execute(trx);
  });

it.each([
  "SELECT count(*) FROM seguridad_legacy.tb0tiporegistros",
  "SELECT count(*) FROM seguridad_legacy.tb0adjuntos",
  "SELECT nextval('seguridad_legacy.tb0adjuntos_idadjunto_seq')",
  "SELECT count(*) FROM seguridad_legacy.tb0registrosrelacionados",
  "SELECT count(*) FROM seguridad_legacy.tb0herramientadocayuda",
  "SELECT count(*) FROM seguridad_legacy.tblog",
  "SELECT count(*) FROM seguridad_legacy.tbcorrespondencia",
  "SELECT id, nombre, correousuario, usuariored FROM lanzadera_legacy.tbusuariosaplicaciones",
  "SELECT correousuario, idaplicacion, esusuarioadministrador FROM lanzadera_legacy.tbusuariosaplicacionespermisos",
])("permite leer: «%s»", async (orden) => {
  await expect(como(orden)).resolves.toBeDefined();
});

it.each(TIPOS_CERTIFICADOS)(
  "permite INSERT (secuencia identidad), UPDATE y DELETE en tabla certificada #$id ($tabla)",
  async (tipo) => {
    const idInsertado = await bd.db.transaction().execute(async (trx) => {
      await sql.raw(`SET LOCAL ROLE ${ROL}`).execute(trx);
      const { rows } = await sql<{ id: number }>`
        INSERT INTO ${sql.table(`seguridad_legacy.${tipo.tabla}`)} (${sql.ref(tipo.asunto)})
        VALUES ('Prueba permiso escritura')
        RETURNING ${sql.ref(tipo.pk)}::int AS id`.execute(trx);
      const id = rows[0]?.id;
      expect(id).toBeTypeOf("number");
      expect(id).toBeGreaterThan(0);

      await sql`
        UPDATE ${sql.table(`seguridad_legacy.${tipo.tabla}`)}
        SET ${sql.ref(tipo.asunto)} = 'Prueba permiso actualizado'
        WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(trx);

      await sql`
        DELETE FROM ${sql.table(`seguridad_legacy.${tipo.tabla}`)}
        WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(trx);

      return id;
    });
    expect(idInsertado).toBeGreaterThan(0);
  },
);

it("permite INSERT (secuencia identidad), UPDATE y DELETE en tb0adjuntos", async () => {
  const idInsertado = await bd.db.transaction().execute(async (trx) => {
    await sql.raw(`SET LOCAL ROLE ${ROL}`).execute(trx);
    const { rows } = await sql<{ id: number }>`
      INSERT INTO seguridad_legacy.tb0adjuntos (
        idregistro,
        idtiporegistro,
        fechaadjunto,
        nombreadjuntolocal,
        nombreadjunto,
        adjuntoencriptado
      )
      VALUES (1, 13, timezone('Europe/Madrid', now())::timestamp(0), 'prueba.pdf', 'tmp_prueba', NULL)
      RETURNING idadjunto::int AS id`.execute(trx);
    const id = rows[0]?.id;
    expect(id).toBeTypeOf("number");
    expect(id).toBeGreaterThan(0);

    await sql`
      UPDATE seguridad_legacy.tb0adjuntos
      SET nombreadjunto = ${`13_${String(id).padStart(5, "0")}.pdf`}
      WHERE idadjunto = ${id}`.execute(trx);

    await sql`
      DELETE FROM seguridad_legacy.tb0adjuntos
      WHERE idadjunto = ${id}`.execute(trx);

    return id;
  });
  expect(idInsertado).toBeGreaterThan(0);
});

it("permite bloquear adjuntos y relaciones para borrar un registro", async () => {
  await expect(
    como(`LOCK TABLE seguridad_legacy.tb0adjuntos, seguridad_legacy.tb0registrosrelacionados
      IN SHARE ROW EXCLUSIVE MODE`),
  ).resolves.toBeDefined();
});

it("permite INSERT (secuencia identidad) y DELETE en tb0registrosrelacionados", async () => {
  const idInsertado = await bd.db.transaction().execute(async (trx) => {
    await sql.raw(`SET LOCAL ROLE ${ROL}`).execute(trx);
    const { rows } = await sql<{ id: number }>`
      INSERT INTO seguridad_legacy.tb0registrosrelacionados (
        idtiporegistroarelacionar,
        idregistroarelacionar,
        idtiporegistrorelacionado,
        idregistrorelacionado
      )
      VALUES (13, 1, 5, 1)
      RETURNING idregistrorelacion::int AS id`.execute(trx);
    const id = rows[0]?.id;
    expect(id).toBeTypeOf("number");
    expect(id).toBeGreaterThan(0);

    await sql`
      DELETE FROM seguridad_legacy.tb0registrosrelacionados
      WHERE idregistrorelacion = ${id}`.execute(trx);

    return id;
  });
  expect(idInsertado).toBeGreaterThan(0);
});

it.each([
  "SELECT 1 FROM seguridad_legacy.zzbaja_tb0tiporegistros",
  "SELECT 1 FROM seguridad_legacy.zzbaja_tbcorrespondencia",
  "SELECT 1 FROM seguridad_legacy.zzbaja_tb0adjuntos",
  "SELECT 1 FROM seguridad_legacy.zzbaja_tb0registrosrelacionados",
  "INSERT INTO seguridad_legacy.tblog (idlog, titulo) VALUES (1, 'x')",
  "UPDATE seguridad_legacy.tblog SET titulo = 'x'",
  "DELETE FROM seguridad_legacy.tblog",
  "UPDATE seguridad_legacy.tb0registrosrelacionados SET idregistrorelacionado = 2",
  "INSERT INTO seguridad_legacy.tb0tiporegistros (tiporegistro) VALUES ('x')",
  "UPDATE seguridad_legacy.tb0tiporegistros SET tiporegistro = 'x'",
  "DELETE FROM seguridad_legacy.tb0tiporegistros",
  "INSERT INTO seguridad_legacy.tb0herramientadocayuda (nombreformulario, nombrearchivoayuda) VALUES ('f', 'a')",
  "UPDATE seguridad_legacy.tb0herramientadocayuda SET nombrearchivoayuda = 'x'",
  "DELETE FROM seguridad_legacy.tb0herramientadocayuda",
  "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
  "INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario) VALUES ('prueba@seguridad.invalid')",
  "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'x'",
  "DELETE FROM lanzadera_legacy.tbusuariosaplicaciones",
  "SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos",
  "INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos (correousuario, idaplicacion) VALUES ('prueba@seguridad.invalid', 1)",
  "UPDATE lanzadera_legacy.tbusuariosaplicacionespermisos SET esusuariotecnico = 'Sí'",
  "DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos",
  "SELECT 1 FROM correos_legacy.tbcorreosenviados",
  "INSERT INTO correos_legacy.tbcorreosenviados (asunto, cuerpohtml) VALUES ('x', 0)",
])("rechaza con 42501: «%s»", async (orden) => {
  await expect(como(orden)).rejects.toMatchObject({ code: "42501" });
});
