import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  type AltaCreada,
  altaProyectoSchema,
  type CampoAlta,
  consultaExpedientesSchema,
  MENSAJES_ALTA,
  type OpcionesAlta,
  type PersonaElegible,
  type RechazoAlta,
} from "../shared/alta-proyecto.js";
import type { Database } from "./db.js";
import { enTransaccion, guardarEstado } from "./escritura.js";
import {
  buscarExpedientes,
  JEFE_DE_PROYECTO,
  leerExpediente,
  PERSONA_DE_CALIDAD,
} from "./expedientes.js";
import { hoyEnMadrid } from "./fechas.js";
import { anotarHistorial, leerNcBloqueada, textoHistorialNc } from "./historial.js";
import { esDeCalidad } from "./identidad.js";
import { CORREOS_CALIDAD, noValidos } from "./nc-proyecto.js";

/*
 * El alta de una no conformidad de proyecto, con lo que necesita su formulario. Escribe lo mismo que el Access; las citas
 * `fichero:línea` son de su código y «OP» es NCProyectoOperaciones.cls.
 */

const RUTA = "/api/nc-proyecto";
const RUTA_OPCIONES = "/api/nc-proyecto/alta/opciones";
const RUTA_EXPEDIENTES = "/api/expedientes";
const SIN_BASE = "El alta no está disponible: esta instalación no tiene base de datos.";
const SOLO_CALIDAD = "Solo Calidad y los administradores dan de alta no conformidades.";
const DATOS_NO_VALIDOS = "Faltan datos o hay alguno que no es válido.";
const SIN_CODIGO = "Este expediente no tiene código. Elija otro";

/** Otra alta a la vez ha usado el mismo código: se calcula de nuevo. */
const NUMERACION = ["tbnoconformidades_codigonoconformidad"];

const TABLA = "noconformidades_legacy.tbnoconformidades";
type FilaNueva = Record<string, string | number | null>;

/** Las listas del formulario (Form_FormNCProyectoGeneral.cls:468-477). */
async function leerOpciones(db: Kysely<Database>): Promise<OpcionesAlta> {
  const [tipos, calidad, jefes] = await Promise.all([
    // constructor.bas:1439-1441.
    sql<OpcionesAlta["tipos"][number]>`SELECT idtipo AS id, coalesce(tipologia, '') AS nombre
      FROM noconformidades_legacy.tbtiposncproyectos ORDER BY nombre, id`.execute(db),
    // constructor.bas:399-403.
    sql<PersonaElegible>`SELECT ${PERSONA_DE_CALIDAD}
      FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.nombre <> '' AND u.correousuario IN (${CORREOS_CALIDAD})
      ORDER BY u.nombre, u.id`.execute(db),
    // Los responsables de expedientes, los que ya lo son en alguna NC (constructor.bas:5015-5052) y los de Calidad
    // (Entorno.cls:1501-1512).
    sql<PersonaElegible>`SELECT ${JEFE_DE_PROYECTO}
      FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.nombre <> '' AND u.usuariored <> '' AND (
        u.id IN (SELECT r.idusuario FROM expedientes_legacy.tbexpedientesresponsables r)
        OR lower(u.usuariored) IN (SELECT lower(n.responsabletelefonica)
          FROM noconformidades_legacy.tbnoconformidades n)
        OR u.correousuario IN (${CORREOS_CALIDAD}))
      ORDER BY u.nombre, u.id`.execute(db),
  ]);
  return { tipos: tipos.rows, calidad: calidad.rows, jefes: jefes.rows };
}

/** La fila que se guarda, sin su código, o todo lo que falta o no vale en lo que ha llegado. */
async function preparar(
  db: Kysely<Database>,
  cuerpo: unknown,
): Promise<{ fila: FilaNueva } | { campos: RechazoAlta["campos"] }> {
  // Lo que no es un objeto es un alta vacía.
  const peticion = z.looseObject({}).catch({}).parse(cuerpo);
  const leida = altaProyectoSchema.safeParse(peticion);
  const campos: RechazoAlta["campos"] = {};
  const rechazar = (campo: CampoAlta, mensaje = MENSAJES_ALTA[campo]) => {
    campos[campo] = mensaje;
  };
  for (const { path } of leida.error?.issues ?? []) rechazar(path[0] as CampoAlta);

  // Lo que se elige de una lista se comprueba aunque falle otro campo.
  const elegido = (campo: CampoAlta) =>
    altaProyectoSchema.shape[campo].safeParse(peticion[campo]).data;
  const [opciones, expediente] = await Promise.all([
    leerOpciones(db),
    leerExpediente(db, Number(elegido("idExpediente") ?? 0)),
  ]);
  const persona = (personas: PersonaElegible[], campo: CampoAlta) =>
    personas.find(({ valor }) => valor.trim() === elegido(campo));
  const calidad = persona(opciones.calidad, "responsableCalidad");
  const jefe = persona(opciones.jefes, "jefeProyecto");
  if (!expediente) rechazar("idExpediente");
  // El Access no escribe el código que falta y la base rechaza la fila (OP:369-374): la columna es obligatoria.
  else if (!expediente.codexp) rechazar("idExpediente", SIN_CODIGO);
  if (!opciones.tipos.some(({ id }) => id === elegido("idTipo"))) rechazar("idTipo");
  if (!calidad) rechazar("responsableCalidad");
  if (elegido("jefeProyecto") && !jefe) rechazar("jefeProyecto");
  if (!leida.success || !expediente || !calidad || Object.keys(campos).length > 0) {
    return { campos };
  }

  const alta = leida.data;
  const conControl = alta.requiereControlEficacia === "Sí";
  // OP:351-409 y, el control de eficacia, OP:1080-1091. Lo vacío no se escribe.
  return {
    fila: {
      esnoconformidad: -1,
      borrado: 0,
      requiereacr: -1,
      idexpediente: expediente.id,
      juridica: expediente.juridicas || null,
      juridicaexp: expediente.juridicas || null,
      codexp: expediente.codexp,
      expediente: expediente.codexp,
      nemotecnico: expediente.nemotecnico || null,
      responsablecalidad: calidad.valor,
      responsabletelefonica: jefe?.valor ?? null,
      descripcion: alta.descripcion,
      causayanalisraiz: alta.causa,
      causa: alta.causa,
      vehiculo: alta.vehiculo || null,
      codconcesionasociada: alta.concesion || null,
      idtipo: alta.idTipo,
      entidadresponsable: alta.entidadResponsable,
      detectadopor: alta.detectadoPor,
      fechaapertura: alta.fechaApertura,
      requierecontroleficacia: alta.requiereControlEficacia,
      motivonorequierecontroleficacia:
        (!conControl && alta.motivoNoRequiereControlEficacia) || null,
      fechaprevistacontroleficacia: (conControl && alta.fechaPrevistaControlEficacia) || null,
      controleficacia: (conControl && alta.controlEficacia) || null,
    },
  };
}

/** El siguiente al mayor de los que son «NC» y cuatro cifras (NCProyecto.cls:1632-1662). */
async function siguienteCodigo(trx: Transaction<Database>): Promise<string> {
  const { rows } = await sql<{ ultimo: number | null }>`
    SELECT max(substr(codigonoconformidad, 3)::int) AS ultimo
    FROM noconformidades_legacy.tbnoconformidades
    WHERE codigonoconformidad ~ '^NC[0-9]{4}$'`.execute(trx);
  return `NC${String((rows[0]?.ultimo ?? 0) + 1).padStart(4, "0")}`;
}

const guardar = (db: Kysely<Database>, fila: FilaNueva, persona: number): Promise<AltaCreada> =>
  enTransaccion(db, NUMERACION, async (trx) => {
    const codigo = await siguienteCodigo(trx);
    const nueva = await trx
      .withTables<{ [TABLA]: FilaNueva }>()
      .insertInto(TABLA)
      .values({ ...fila, codigonoconformidad: codigo })
      .returning("idnoconformidad")
      .executeTakeFirstOrThrow();
    const id = Number(nueva.idnoconformidad);
    await guardarEstado(trx, id, hoyEnMadrid());
    const nc = await leerNcBloqueada(trx, id);
    if (!nc) throw new Error("Falta la no conformidad recién creada");
    const entrada = { persona, de: "idnc", id, linea: textoHistorialNc(null, nc) } as const;
    await anotarHistorial(trx, { ...entrada, titulo: "Alta de NC" });
    // Con «Sí», el Access guarda aparte el control, aunque esté vacío, y repite el texto del alta (OP:555-557 y 1101).
    if (nc.requierecontroleficacia === "Sí") {
      await anotarHistorial(trx, { ...entrada, titulo: "Registrar Control de Eficacia" });
    }
    return { id, codigo };
  });

export function registrarAltaProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      for (const [method, url] of [
        ["GET", RUTA_OPCIONES],
        ["GET", RUTA_EXPEDIENTES],
        ["POST", RUTA],
      ] as const) {
        rutas.route({
          method,
          url,
          handler: async (_request, reply) => reply.code(503).send({ error: SIN_BASE }),
        });
      }
      return;
    }

    rutas.get(RUTA_OPCIONES, async () => leerOpciones(db));

    rutas.get(RUTA_EXPEDIENTES, async (request, reply) => {
      const consulta = consultaExpedientesSchema.safeParse(request.query);
      if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
      return buscarExpedientes(db, consulta.data);
    });

    rutas.post(RUTA, async ({ identidad, body }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const preparada = await preparar(db, body);
      if ("campos" in preparada) {
        const rechazo: RechazoAlta = { error: DATOS_NO_VALIDOS, campos: preparada.campos };
        return reply.code(400).send(rechazo);
      }
      // Firma quien actúa de verdad. El identificador de la identidad de desarrollo no es un número.
      const persona = Number(identidad.suplantacion?.actor.id ?? identidad.usuarioId) || 0;
      return reply.code(201).send(await guardar(db, preparada.fila, persona));
    });
  });
}
