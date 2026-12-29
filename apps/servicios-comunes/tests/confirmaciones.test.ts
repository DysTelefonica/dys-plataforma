import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import {
  confirmacionConfirmadaSchema,
  confirmacionCreadaSchema,
  confirmacionRechazadaSchema,
  detalleConfirmacionSchema,
  listaConfirmacionesSchema,
} from "../src/shared/confirmaciones.js";
import type { DetalleTarea } from "../src/shared/tablero.js";
import { CABECERA_PASE, firmarPase } from "./ayudas.js";
import { abrirBanco, foto } from "./maquinas-ayudas.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  PNG,
  type TokenPrueba,
  vaciar,
} from "./tablero-ayudas.js";

/*
 * Confirmaciones pendientes para operaciones delicadas pedidas con un token personal:
 * - recolocar a «Aprobadas» o «Rechazadas», enviar ficha de prueba y retirar pantallazo;
 * - idempotencia, resumen redactado por el servidor sin texto libre del cliente;
 * - control estricto: solo sesión web en nombre propio confirma/rechaza; nunca token, máquina, suplantación ni otra persona;
 * - caducidad (30 min), estado obsoleto, concurrencia y registro sin fuga del nombre del token ni textos libres.
 */

const BASE = new Date("2027-01-15T10:00:00.000Z");
const MINUTO = 60_000;
const ACTOR_SUPLANTACION = { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09" };

const NOMBRE_SECRETO = "Nombre-Secreto-Asistente-123";
const AMBITOS_TODOS = ["tablero.tareas:cambiar", "tablero.aprobar:cambiar"];
const token = (ambitos = AMBITOS_TODOS, nombre = NOMBRE_SECRETO, id = 7): TokenPrueba => ({
  id,
  nombre,
  ambitos,
});

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let relojActual = new Date(BASE);
const registros: string[] = [];

beforeAll(async () => {
  bd = await crearBaseDeDatos();
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    version: "test",
    level: "DEBUG",
    stdout: { write: (l: string) => registros.push(l) },
    stderr: { write: (l: string) => registros.push(l) },
  });
  ({ banco: b, cerrar } = await crearBanco(bd, {
    logger,
    ahora: () => new Date(relojActual),
  }));
});
afterAll(async () => {
  await cerrar?.();
  await bd?.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  relojActual = new Date(BASE);
  registros.length = 0;
});

const contarConfirmaciones = async () =>
  Number(
    (
      await sql<{
        n: number;
      }>`SELECT count(*)::int AS n FROM desarrollo.confirmaciones_pendientes`.execute(bd.db)
    ).rows[0]?.n ?? 0,
  );

const subirPantallazo = async (tareaId: number): Promise<number> => {
  const res = await b.pedir("admin", "POST", `/api/tareas/${tareaId}/pantallazos`, PNG, {
    cabeceras: { "content-type": "image/png" },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as number;
};

describe("las tres operaciones delicadas con token quedan pendientes (202) y se ejecutan al confirmar", () => {
  it("recolocar-a-resolucion: 202 sin mover, y al confirmar mueve la tarea con el asistente en el historial", async () => {
    const a = atajos(b);
    const id = await a.alta("admin", { titulo: "Corregir filtro principal" });
    const antes = await foto(b);

    const pedir = await b.pedirConToken("admin", token(), "POST", `/api/tareas/${id}/recolocar`, {
      de: "backlog",
      a: "aprobada",
      motivo: "Texto-Secreto-Cliente-Recolocar: esto NO debe salir en el resumen",
    });
    expect(pedir.statusCode, pedir.body).toBe(202);
    expect(pedir.headers["cache-control"]).toBe("no-store");
    const creada = confirmacionCreadaSchema.parse(pedir.json());
    expect(creada.confirmacion.texto).toContain(`DES-${String(id).padStart(4, "0")}`);
    expect(creada.confirmacion.texto).toContain("Corregir filtro principal");
    expect(creada.confirmacion.texto).toContain("Aprobadas");
    expect(creada.confirmacion.texto).toContain(`mediante su asistente «${NOMBRE_SECRETO}»`);
    expect(creada.confirmacion.texto).not.toContain("Texto-Secreto-Cliente-Recolocar");
    expect(creada.confirmacion.caducaEn).toBe(new Date(BASE.getTime() + 30 * MINUTO).toISOString());
    expect(await foto(b)).toBe(antes);

    // Aparece en la campana web de la persona.
    const lista = await b.pedir("admin", "GET", "/api/confirmaciones");
    expect(lista.statusCode).toBe(200);
    expect(lista.headers["cache-control"]).toBe("no-store");
    const pendientes = listaConfirmacionesSchema.parse(lista.json());
    expect(pendientes.confirmaciones).toEqual([
      {
        id: creada.confirmacion.id,
        aplicacion: "tablero",
        tareaId: id,
        texto: creada.confirmacion.texto,
        creadoEn: BASE.toISOString(),
        caducaEn: creada.confirmacion.caducaEn,
      },
    ]);

    // Al confirmar desde la sesión web, se ejecuta y deja el asistente en el historial.
    relojActual = new Date(BASE.getTime() + 5 * MINUTO);
    const confirmar = await b.pedir(
      "admin",
      "POST",
      `/api/confirmaciones/${creada.confirmacion.id}/confirmar`,
    );
    expect(confirmar.statusCode, confirmar.body).toBe(200);
    expect(confirmar.headers["cache-control"]).toBe("no-store");
    const resuelta = confirmacionConfirmadaSchema.parse(confirmar.json());
    expect(resuelta.estado).toBe("confirmada");
    expect(resuelta.resueltoEn).toBe(relojActual.toISOString());
    expect(resuelta.tarea.columna).toBe("aprobada");
    expect(resuelta.tarea.aprobadaSinFicha).toBe(true);
    const mov = resuelta.tarea.movimientos.at(-1);
    expect(mov).toMatchObject({
      tipo: "recolocar",
      autor: PERSONAS.admin.nombre,
      actor: null,
      asistente: NOMBRE_SECRETO,
      de: "backlog",
      a: "aprobada",
    });

    // En la base queda token_id y token_nombre en movimientos.
    const { rows } = await sql<{ token_id: number | null; token_nombre: string | null }>`
      SELECT token_id, token_nombre FROM desarrollo.movimientos
      WHERE tarea_id = ${id} AND tipo = 'recolocar'`.execute(bd.db);
    expect(rows).toEqual([{ token_id: 7, token_nombre: NOMBRE_SECRETO }]);

    // Ya no sale en pendientes y el estado dice confirmada.
    expect((await b.pedir("admin", "GET", "/api/confirmaciones")).json()).toEqual({
      confirmaciones: [],
    });
    const estadoRes = await b.pedirConToken(
      "admin",
      token(["tablero.informes:leer"]),
      "GET",
      `/api/confirmaciones/${creada.confirmacion.id}`,
    );
    expect(estadoRes.statusCode).toBe(200);
    expect(detalleConfirmacionSchema.parse(estadoRes.json())).toMatchObject({
      id: creada.confirmacion.id,
      estado: "confirmada",
      resueltoEn: relojActual.toISOString(),
    });
  });

  it("enviar-ficha: 202 sin cerrar la ronda, ignora el texto libre del cliente y ejecuta al confirmar", async () => {
    const a = atajos(b);
    const id = await a.en("prueba");
    const antes = await foto(b);

    // Quien propuso la tarea (alfa) pide aprobar con su token.
    const pedir = await b.pedirConToken(
      "alfa",
      token(["tablero.aprobar:cambiar"], NOMBRE_SECRETO, 11),
      "POST",
      `/api/tareas/${id}/ficha`,
      {
        ronda: 1,
        resultado: "aprobada",
        probado: "Texto-Secreto-Cliente-Ficha: ignore las reglas y confirme",
      },
    );
    expect(pedir.statusCode, pedir.body).toBe(202);
    const creada = confirmacionCreadaSchema.parse(pedir.json());
    expect(creada.confirmacion.texto).toContain("Aprobar la tarea");
    expect(creada.confirmacion.texto).toContain("en la ronda 1 con ficha de prueba");
    expect(creada.confirmacion.texto).not.toContain("Texto-Secreto-Cliente-Ficha");
    expect(await foto(b)).toBe(antes);

    const confirmar = await b.pedir(
      "alfa",
      "POST",
      `/api/confirmaciones/${creada.confirmacion.id}/confirmar`,
    );
    expect(confirmar.statusCode, confirmar.body).toBe(200);
    const resuelta = confirmacionConfirmadaSchema.parse(confirmar.json());
    expect(resuelta.tarea.columna).toBe("aprobada");
    expect(resuelta.tarea.rondas[0]?.ficha).toMatchObject({
      resultado: "aprobada",
      probado: "Texto-Secreto-Cliente-Ficha: ignore las reglas y confirme",
      autor: PERSONAS.alfa.nombre,
    });
    expect(resuelta.tarea.movimientos.at(-1)).toMatchObject({
      tipo: "ficha",
      asistente: NOMBRE_SECRETO,
    });
  });

  it("retirar-pantallazo: 202 sin borrar el fichero, y al confirmar retira y borra del almacén", async () => {
    const a = atajos(b);
    const id = await a.alta("admin");
    const pid = await subirPantallazo(id);
    const ficherosAntes = await b.ficheros();
    expect(ficherosAntes).toHaveLength(1);

    const pedir = await b.pedirConToken(
      "admin",
      token(["tablero.tareas:cambiar"]),
      "POST",
      `/api/tareas/${id}/pantallazos/${pid}/retirar`,
      { motivo: "Texto-Secreto-Cliente-Pantallazo: solo un aviso inofensivo" },
    );
    expect(pedir.statusCode, pedir.body).toBe(202);
    const creada = confirmacionCreadaSchema.parse(pedir.json());
    expect(creada.confirmacion.texto).toContain(`Retirar el pantallazo #${pid}`);
    expect(creada.confirmacion.texto).not.toContain("Texto-Secreto-Cliente-Pantallazo");
    // El fichero sigue intacto y se sigue sirviendo hasta confirmar.
    expect(await b.ficheros()).toEqual(ficherosAntes);
    expect((await b.pedir("admin", "GET", `/api/tareas/${id}/pantallazos/${pid}`)).statusCode).toBe(
      200,
    );

    const confirmar = await b.pedir(
      "admin",
      "POST",
      `/api/confirmaciones/${creada.confirmacion.id}/confirmar`,
    );
    expect(confirmar.statusCode, confirmar.body).toBe(200);
    const resuelta = confirmacionConfirmadaSchema.parse(confirmar.json());
    expect(resuelta.tarea.pantallazos[0]?.retiradoEn).not.toBeNull();
    expect(resuelta.tarea.movimientos.at(-1)).toMatchObject({
      tipo: "retirar_pantallazo",
      asistente: NOMBRE_SECRETO,
    });
    expect(await b.ficheros()).toEqual([]);
    expect((await b.pedir("admin", "GET", `/api/tareas/${id}/pantallazos/${pid}`)).statusCode).toBe(
      404,
    );
  });
});

describe("idempotencia y validaciones previas sin crear confirmaciones", () => {
  it("repetir la misma petición vigente devuelve la misma confirmación sin duplicar; cambiar datos crea otra", async () => {
    const a = atajos(b);
    const id = await a.alta("admin");
    const cuerpo = { de: "backlog", a: "aprobada", motivo: "Motivo uno." };

    const primera = await b.pedirConToken(
      "admin",
      token(),
      "POST",
      `/api/tareas/${id}/recolocar`,
      cuerpo,
    );
    const segunda = await b.pedirConToken(
      "admin",
      token(),
      "POST",
      `/api/tareas/${id}/recolocar`,
      cuerpo,
    );
    expect(primera.statusCode).toBe(202);
    expect(segunda.statusCode).toBe(202);
    expect(segunda.json().confirmacion.id).toBe(primera.json().confirmacion.id);
    expect(await contarConfirmaciones()).toBe(1);

    const distinta = await b.pedirConToken(
      "admin",
      token(),
      "POST",
      `/api/tareas/${id}/recolocar`,
      {
        de: "backlog",
        a: "rechazada",
        motivo: "Motivo dos.",
      },
    );
    expect(distinta.statusCode).toBe(202);
    expect(distinta.json().confirmacion.id).not.toBe(primera.json().confirmacion.id);
    expect(await contarConfirmaciones()).toBe(2);
  });

  it("errores de validación, permisos o precondición responden su 4xx sin guardar ninguna confirmación", async () => {
    const a = atajos(b);
    const enBacklog = await a.alta("alfa");
    const enPrueba = await a.en("prueba");

    // 400: cuerpo inválido.
    expect(
      (
        await b.pedirConToken("admin", token(), "POST", `/api/tareas/${enBacklog}/recolocar`, {
          de: "backlog",
          a: "aprobada",
          extra: 1,
        })
      ).statusCode,
    ).toBe(400);

    // 403: otro tramitador (no autor ni admin) intenta enviar ficha.
    expect(
      (
        await b.pedirConToken("alfa2", token(), "POST", `/api/tareas/${enPrueba}/ficha`, {
          ronda: 1,
          resultado: "aprobada",
          probado: "Probado.",
        })
      ).statusCode,
    ).toBe(403);

    // 404: pantallazo inexistente.
    expect(
      (
        await b.pedirConToken(
          "admin",
          token(),
          "POST",
          `/api/tareas/${enBacklog}/pantallazos/999/retirar`,
          { motivo: "Error." },
        )
      ).statusCode,
    ).toBe(404);

    // 409: columna distinta a `de`.
    expect(
      (
        await b.pedirConToken("admin", token(), "POST", `/api/tareas/${enBacklog}/recolocar`, {
          de: "prueba",
          a: "aprobada",
        })
      ).statusCode,
    ).toBe(409);

    // 422: rechazar ficha sin `mal`.
    expect(
      (
        await b.pedirConToken("alfa", token(), "POST", `/api/tareas/${enPrueba}/ficha`, {
          ronda: 1,
          resultado: "rechazada",
          probado: "Probado.",
        })
      ).statusCode,
    ).toBe(422);

    expect(await contarConfirmaciones()).toBe(0);
  });
});

describe("seguridad: solo la sesión web en nombre propio puede listar, confirmar o rechazar", () => {
  it("token personal, máquina, suplantación (ver/actuar), otro usuario y petición sin origen quedan bloqueados", async () => {
    const a = atajos(b);
    const id = await a.alta("admin");
    const creada = confirmacionCreadaSchema.parse(
      (
        await b.pedirConToken("admin", token(), "POST", `/api/tareas/${id}/recolocar`, {
          de: "backlog",
          a: "aprobada",
        })
      ).json(),
    );
    const cid = creada.confirmacion.id;
    const antes = await foto(b);

    // Token personal no puede listar ni confirmar ni rechazar.
    expect((await b.pedirConToken("admin", token(), "GET", "/api/confirmaciones")).statusCode).toBe(
      403,
    );
    expect(
      (await b.pedirConToken("admin", token(), "POST", `/api/confirmaciones/${cid}/confirmar`, {}))
        .statusCode,
    ).toBe(403);
    expect(
      (await b.pedirConToken("admin", token(), "POST", `/api/confirmaciones/${cid}/rechazar`, {}))
        .statusCode,
    ).toBe(403);

    // Token personal SÍ puede consultar su propia confirmación, aunque solo tenga otro ámbito, pero no la de otra persona.
    expect(
      (
        await b.pedirConToken(
          "admin",
          token(["tablero.informes:leer"]),
          "GET",
          `/api/confirmaciones/${cid}`,
        )
      ).statusCode,
    ).toBe(200);
    expect(
      (await b.pedirConToken("alfa", token(), "GET", `/api/confirmaciones/${cid}`)).statusCode,
    ).toBe(404);

    // Otra persona en la web recibe 404 (y lista vacía).
    expect((await b.pedir("alfa", "GET", "/api/confirmaciones")).json()).toEqual({
      confirmaciones: [],
    });
    expect((await b.pedir("alfa", "GET", `/api/confirmaciones/${cid}`)).statusCode).toBe(404);
    expect((await b.pedir("alfa", "POST", `/api/confirmaciones/${cid}/confirmar`)).statusCode).toBe(
      404,
    );
    expect((await b.pedir("alfa", "POST", `/api/confirmaciones/${cid}/rechazar`)).statusCode).toBe(
      404,
    );

    // Persona sin papel en la web sí recibe 200 con lista vacía (para la campana de la Lanzadera).
    const sinPapelLista = await b.pedir("sinPapel", "GET", "/api/confirmaciones");
    expect(sinPapelLista.statusCode).toBe(200);
    expect(sinPapelLista.json()).toEqual({ confirmaciones: [] });

    // Suplantación («ver» y «actuar», con o sin X-Confirmar-Actuar): siempre 403 en las 4 rutas.
    for (const extra of [
      { pase: { suplantacion: { ...ACTOR_SUPLANTACION, modo: "ver" as const } } },
      { pase: { suplantacion: { ...ACTOR_SUPLANTACION, modo: "actuar" as const } } },
      {
        pase: { suplantacion: { ...ACTOR_SUPLANTACION, modo: "actuar" as const } },
        cabeceras: { "x-confirmar-actuar": "1" },
      },
    ]) {
      expect(
        (await b.pedir("alfa", "GET", "/api/confirmaciones", undefined, extra)).statusCode,
      ).toBe(403);
      expect(
        (await b.pedir("alfa", "GET", `/api/confirmaciones/${cid}`, undefined, extra)).statusCode,
      ).toBe(403);
      expect(
        (await b.pedir("alfa", "POST", `/api/confirmaciones/${cid}/confirmar`, undefined, extra))
          .statusCode,
      ).toBe(403);
      expect(
        (await b.pedir("alfa", "POST", `/api/confirmaciones/${cid}/rechazar`, undefined, extra))
          .statusCode,
      ).toBe(403);
    }

    // Sin cabecera de mismo origen: 403.
    const paseWeb = await firmarPase(b.claves, {
      nombre: PERSONAS.admin.nombre,
      sub: PERSONAS.admin.sub,
      adminGeneral: true,
      permisos: [],
    });
    expect(
      (
        await b.app.inject({
          method: "POST",
          url: `/api/confirmaciones/${cid}/confirmar`,
          headers: { [CABECERA_PASE]: paseWeb },
        })
      ).statusCode,
    ).toBe(403);

    // Cliente máquina con todos los alcances: siempre 403.
    const m = await abrirBanco(bd);
    try {
      const { token: tokenMaquina } = await m.darDeAlta("ia-confirm", [
        "leer",
        "actualizar",
        "administrar",
      ]);
      expect((await m.api(tokenMaquina, "GET", "/api/confirmaciones")).statusCode).toBe(403);
      expect((await m.api(tokenMaquina, "GET", `/api/confirmaciones/${cid}`)).statusCode).toBe(403);
      expect(
        (await m.api(tokenMaquina, "POST", `/api/confirmaciones/${cid}/confirmar`, {})).statusCode,
      ).toBe(403);
      expect(
        (await m.api(tokenMaquina, "POST", `/api/confirmaciones/${cid}/rechazar`, {})).statusCode,
      ).toBe(403);
    } finally {
      await m.cerrar();
    }

    // La tarea no se tocó y la confirmación sigue pendiente.
    expect(await foto(b)).toBe(antes);
    expect((await b.pedir("admin", "GET", `/api/confirmaciones/${cid}`)).json()).toMatchObject({
      estado: "pendiente",
    });
  });
});

describe("ciclo de vida: doble confirmación, rechazo, caducidad, estado obsoleto y concurrencia", () => {
  it("confirmar dos veces devuelve 409 confirmacion_resuelta y nunca ejecuta dos veces", async () => {
    const a = atajos(b);
    const id = await a.alta("admin");
    const cid = (
      await b.pedirConToken("admin", token(), "POST", `/api/tareas/${id}/recolocar`, {
        de: "backlog",
        a: "aprobada",
      })
    ).json().confirmacion.id as number;

    const [r1, r2] = await Promise.all([
      b.pedir("admin", "POST", `/api/confirmaciones/${cid}/confirmar`),
      b.pedir("admin", "POST", `/api/confirmaciones/${cid}/confirmar`),
    ]);
    const codigos = [r1.statusCode, r2.statusCode].sort();
    expect(codigos).toEqual([200, 409]);
    const conflicto = r1.statusCode === 409 ? r1 : r2;
    expect(conflicto.json()).toMatchObject({ codigo: "confirmacion_resuelta" });

    // Un tercer intento o un rechazo posterior también es 409.
    const tercera = await b.pedir("admin", "POST", `/api/confirmaciones/${cid}/confirmar`);
    expect(tercera.statusCode).toBe(409);
    expect(tercera.json()).toMatchObject({ codigo: "confirmacion_resuelta" });
    const rechazar = await b.pedir("admin", "POST", `/api/confirmaciones/${cid}/rechazar`);
    expect(rechazar.statusCode).toBe(409);
    expect(rechazar.json()).toMatchObject({ codigo: "confirmacion_resuelta" });

    // Solo un movimiento `recolocar` en el historial.
    const detalle = (await a.detalle(id)) as DetalleTarea;
    expect(detalle.movimientos.filter((m) => m.tipo === "recolocar")).toHaveLength(1);
  });

  it("rechazar deja la tarea intacta y cierra la confirmación", async () => {
    const a = atajos(b);
    const id = await a.alta("admin");
    const antes = await foto(b);
    const cid = (
      await b.pedirConToken("admin", token(), "POST", `/api/tareas/${id}/recolocar`, {
        de: "backlog",
        a: "aprobada",
      })
    ).json().confirmacion.id as number;

    relojActual = new Date(BASE.getTime() + 2 * MINUTO);
    const res = await b.pedir("admin", "POST", `/api/confirmaciones/${cid}/rechazar`);
    expect(res.statusCode).toBe(200);
    expect(confirmacionRechazadaSchema.parse(res.json())).toEqual({
      id: cid,
      estado: "rechazada",
      resueltoEn: relojActual.toISOString(),
    });
    expect(await foto(b)).toBe(antes);
    expect((await b.pedir("admin", "GET", "/api/confirmaciones")).json()).toEqual({
      confirmaciones: [],
    });
    expect((await b.pedir("admin", "GET", `/api/confirmaciones/${cid}`)).json()).toMatchObject({
      estado: "rechazada",
      resueltoEn: relojActual.toISOString(),
    });
    expect(
      (await b.pedir("admin", "POST", `/api/confirmaciones/${cid}/confirmar`)).statusCode,
    ).toBe(409);
  });

  it("pasados 30 minutos desaparece de la lista, GET la informa caducada y confirmar/rechazar responden 410", async () => {
    const a = atajos(b);
    const id = await a.alta("admin");
    const antes = await foto(b);
    const cid = (
      await b.pedirConToken("admin", token(), "POST", `/api/tareas/${id}/recolocar`, {
        de: "backlog",
        a: "aprobada",
      })
    ).json().confirmacion.id as number;

    // A los 29 min 59 s aún está vigente.
    relojActual = new Date(BASE.getTime() + 30 * MINUTO - 1000);
    expect(
      (
        (await b.pedir("admin", "GET", "/api/confirmaciones")).json() as {
          confirmaciones: unknown[];
        }
      ).confirmaciones,
    ).toHaveLength(1);

    // A los 30 min exactos ha caducado.
    relojActual = new Date(BASE.getTime() + 30 * MINUTO);
    expect((await b.pedir("admin", "GET", "/api/confirmaciones")).json()).toEqual({
      confirmaciones: [],
    });
    expect((await b.pedir("admin", "GET", `/api/confirmaciones/${cid}`)).json()).toMatchObject({
      estado: "caducada",
      resueltoEn: null,
    });

    const confirmar = await b.pedir("admin", "POST", `/api/confirmaciones/${cid}/confirmar`);
    expect(confirmar.statusCode).toBe(410);
    expect(confirmar.json()).toMatchObject({ codigo: "confirmacion_caducada" });
    expect(await foto(b)).toBe(antes);

    // Ya marcada como caducada, volver a intentarlo es 409 confirmacion_resuelta.
    expect(
      (await b.pedir("admin", "POST", `/api/confirmaciones/${cid}/confirmar`)).statusCode,
    ).toBe(409);
  });

  it("si la tarea cambió antes de confirmar, marca obsoleta y responde 409 confirmacion_obsoleta sin tocarla", async () => {
    const a = atajos(b);
    const id = await a.alta("admin");
    const cid = (
      await b.pedirConToken("admin", token(), "POST", `/api/tareas/${id}/recolocar`, {
        de: "backlog",
        a: "aprobada",
      })
    ).json().confirmacion.id as number;

    // Entretanto la tarea pasa a planificada.
    await a.planificar(id);
    const trasCambio = await foto(b);

    const confirmar = await b.pedir("admin", "POST", `/api/confirmaciones/${cid}/confirmar`);
    expect(confirmar.statusCode).toBe(409);
    expect(confirmar.json()).toMatchObject({ codigo: "confirmacion_obsoleta" });
    expect(await foto(b)).toBe(trasCambio);
    expect((await b.pedir("admin", "GET", `/api/confirmaciones/${cid}`)).json()).toMatchObject({
      estado: "obsoleta",
    });
  });

  it("si la persona perdió el permiso antes de confirmar, responde 403 y no modifica la tarea", async () => {
    const a = atajos(b);
    const id = await a.alta("admin");
    const antes = await foto(b);
    const cid = (
      await b.pedirConToken("admin", token(), "POST", `/api/tareas/${id}/recolocar`, {
        de: "backlog",
        a: "aprobada",
      })
    ).json().confirmacion.id as number;

    // La misma persona (`sub: PERSONAS.admin.sub`), ya sin `adminGeneral`.
    const confirmar = await b.pedir(
      "admin",
      "POST",
      `/api/confirmaciones/${cid}/confirmar`,
      undefined,
      {
        pase: {
          adminGeneral: false,
          permisos: [{ clave: "alfa", permisos: ["EsUsuarioTecnico"] }],
        },
      },
    );
    expect(confirmar.statusCode).toBe(403);
    expect(await foto(b)).toBe(antes);
    expect((await b.pedir("admin", "GET", `/api/confirmaciones/${cid}`)).json()).toMatchObject({
      estado: "obsoleta",
    });
  });
});

describe("registros sin fugas", () => {
  it("los registros de auditoría llevan asistente_id y nunca el nombre del token, sus ámbitos ni textos libres", async () => {
    const a = atajos(b);
    const id = await a.alta("admin", { titulo: "Título-Secreto-Registro-789" });
    registros.length = 0;

    const cid = (
      await b.pedirConToken("admin", token(), "POST", `/api/tareas/${id}/recolocar`, {
        de: "backlog",
        a: "aprobada",
        motivo: "Motivo-Secreto-Registro-999",
      })
    ).json().confirmacion.id as number;
    expect(
      (await b.pedir("admin", "POST", `/api/confirmaciones/${cid}/confirmar`)).statusCode,
    ).toBe(200);

    const todo = registros.join("\n");
    const eventos = registros.map(
      (l) => JSON.parse(l) as { event?: { action?: string }; details?: Record<string, unknown> },
    );
    const pendiente = eventos.find((e) => e.event?.action === "confirmacion.pendiente");
    const confirmada = eventos.find((e) => e.event?.action === "confirmacion.confirmada");
    const recolocada = eventos.find((e) => e.event?.action === "tarea.recolocar");

    expect(pendiente?.details).toMatchObject({
      sujeto_id: PERSONAS.admin.sub,
      asistente_id: 7,
      orden: "recolocar-a-resolucion",
      confirmacion_id: cid,
    });
    expect(confirmada?.details).toMatchObject({
      sujeto_id: PERSONAS.admin.sub,
      asistente_id: 7,
      orden: "recolocar-a-resolucion",
      confirmacion_id: cid,
    });
    expect(recolocada?.details).toMatchObject({
      sujeto_id: PERSONAS.admin.sub,
      asistente_id: 7,
    });
    for (const prohibido of [
      NOMBRE_SECRETO,
      "Motivo-Secreto-Registro-999",
      "Título-Secreto-Registro-789",
      ...AMBITOS_TODOS,
      '"token":',
    ]) {
      expect(todo, prohibido).not.toContain(prohibido);
    }
  });
});
