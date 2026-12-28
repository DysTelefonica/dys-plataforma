import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { TITULOS_TIPO } from "../shared/auditorias.js";
import {
  type AvisoAlta,
  envioSchema,
  MENSAJES_CORREO,
  type PropuestaCorreo,
  type RechazoCorreo,
  SIN_ACCIONES_NO_HAY_CORREO,
  separar,
} from "../shared/correos.js";
import type { FichaNcAuditoria } from "../shared/ficha-auditoria.js";
import type { FichaNc } from "../shared/ficha-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import type { Config } from "./config.js";
import {
  avisoPruebas,
  cuerpoAuditoria,
  cuerpoProyecto,
  enviador,
  numeroAuditoria,
  pagina,
  tituloAlta,
} from "./correo-html.js";
import { DATOS_NO_VALIDOS } from "./datos-proyecto.js";
import type { Database } from "./db.js";
import { SIN_BASE } from "./edicion-proyecto.js";
import { ahoraEnMadrid } from "./fechas.js";
import { leerFichaAuditoria } from "./ficha-auditoria.js";
import { ID_NO_VALIDO, NO_EXISTE } from "./ficha-comun.js";
import { leerFicha } from "./ficha-proyecto.js";
import { esDeCalidad, firmante, type Identidad } from "./identidad.js";
import { CORREOS_CALIDAD } from "./nc-proyecto.js";

/*
 * Los correos, como en el Access: la web añade una fila a la cola común y nada más; la envía el programa de siempre. Las
 * direcciones que el Access lleva en el código salen de la configuración. «FG» es FuncionesGenerales.bas.
 */

const SOLO_CALIDAD = "Solo Calidad y los administradores envían correos de una no conformidad.";
const SOLO_CALIDAD_VE = "Las auditorías solo las ven Calidad y los administradores.";
const SIN_CORREO = "En pruebas no se puede enviar: el usuario conectado no tiene correo.";
const SIN_CALIDAD = "No hay ningún usuario marcado como calidad que tenga correo.";

type Ajustes = Config["correo"];
type Fila = {
  aplicacion: string;
  para: string;
  copia: string;
  oculta: string;
  asunto: string;
  cuerpo: string;
};

/** Correo.cls:95-113. `cuerpohtml` va a 0 aunque el cuerpo sea HTML, como lo deja el Access. */
const encolar = (db: Kysely<Database>, originador: string, fila: Fila) =>
  sql`INSERT INTO correos_legacy.tbcorreosenviados (aplicacion, originador, destinatarios,
      destinatariosconcopia, destinatariosconcopiaoculta, asunto, cuerpo, cuerpohtml, fechagrabacion)
    VALUES (${fila.aplicacion}, ${originador}, ${fila.para || null}, ${fila.copia || null},
      ${fila.oculta || null}, ${fila.asunto.slice(0, 255)}, ${fila.cuerpo}, 0, ${ahoraEnMadrid()})`.execute(
    db,
  );

type Persona = { nombre: string; correo: string; usuario: string };
async function leerPersona(db: Kysely<Database>, id: number): Promise<Persona> {
  const { rows } = await sql<Persona>`SELECT coalesce(nombre, '') AS nombre,
      coalesce(correousuario, '') AS correo, coalesce(usuariored, '') AS usuario
    FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = ${id}`.execute(db);
  return rows[0] ?? { nombre: "", correo: "", usuario: "" };
}

/** Las de Calidad que tienen dirección, separadas por punto y coma (Entorno.cls:960-1005). */
async function leerCorreosCalidad(db: Kysely<Database>): Promise<string> {
  const { rows } = await sql<{ correos: string | null }>`
    SELECT string_agg(u.correousuario, ';' ORDER BY u.id) AS correos
    FROM lanzadera_legacy.tbusuariosaplicaciones u
    WHERE u.correousuario LIKE '%@%' AND u.correousuario IN (${CORREOS_CALIDAD})`.execute(db);
  return rows[0]?.correos ?? "";
}

/** En pruebas, solo a quien lo manda y sin copia (modCorreoPruebas.bas:37-79 y FG:3134-3166). */
export function aQuien(
  { enPruebas }: Pick<Ajustes, "enPruebas">,
  para: string,
  copia: string,
  propio: string,
) {
  return enPruebas
    ? { para: propio, copia: "", aviso: avisoPruebas(para, copia) }
    : { para, copia, aviso: "" };
}

/**
 * Lo que ya se ha puesto en la cola, por su clave: repetir una petición, por un doble clic o porque no llegó la respuesta,
 * no añade otra fila. En memoria, porque la cola no se puede leer; hay un solo servidor. Si falla, se puede repetir.
 */
function unaVez(maximo = 1_000) {
  const hechas = new Map<string, Promise<unknown>>();
  return async (clave: string, encolarla: () => Promise<unknown>): Promise<void> => {
    const antes = hechas.get(clave);
    const esta = antes ?? encolarla();
    if (!antes) {
      hechas.set(clave, esta);
      const [primera] = hechas.keys();
      if (hechas.size > maximo && primera) hechas.delete(primera);
    }
    try {
      await esta;
    } catch (error) {
      hechas.delete(clave);
      throw error;
    }
  };
}

/** Lo que cambia de una clase a otra. */
type Clase = {
  raiz: string;
  /** Lo que hace falta de la NC; `undefined` si no existe. */
  leer: (db: Kysely<Database>, id: number) => Promise<Leida | undefined>;
};
type Leida = {
  nombre: string;
  asunto: string;
  alta: string;
  /** Con lo que se abre la ventana: el jefe de proyecto o, en auditoría, nadie. */
  para: string;
  cuerpo: string;
  /** Al salir de una nueva se avisa a Calidad. */
  seAvisa: boolean;
};

async function deProyecto(db: Kysely<Database>, id: number): Promise<Leida | undefined> {
  const nc: FichaNc | undefined = await leerFicha(db, id, false);
  if (!nc) return undefined;
  const { rows } = await sql<{ correo: string | null }>`SELECT u.correousuario AS correo
    FROM noconformidades_legacy.tbnoconformidades n JOIN lanzadera_legacy.tbusuariosaplicaciones u
      ON lower(u.usuariored) = lower(n.responsabletelefonica)
    WHERE n.idnoconformidad = ${id} AND u.usuariored <> '' LIMIT 1`.execute(db);
  return {
    nombre: `NC ${nc.codigo}`,
    // Form_FormCorreo.cls:120 y FG:3207-3214.
    asunto: `Informe de NC de proyecto ${nc.codigo}`,
    alta: `Alta de No Conformidad de proyecto ${nc.codigo}`,
    para: rows[0]?.correo ?? "",
    cuerpo: cuerpoProyecto(nc),
    seAvisa: nc.acciones.length > 0,
  };
}

async function deAuditoria(db: Kysely<Database>, id: number): Promise<Leida | undefined> {
  const nc: FichaNcAuditoria | undefined = await leerFichaAuditoria(db, id);
  if (!nc) return undefined;
  const que = TITULOS_TIPO[nc.general.tipo as keyof typeof TITULOS_TIPO] ?? "";
  const cual = `${nc.auditoria} ${numeroAuditoria(nc)}`;
  return {
    nombre: `NC Auditoría ${numeroAuditoria(nc)}`,
    // Form_FormCorreo.cls:122 y FG:3261-3268.
    asunto: `Informe de ${que.toUpperCase()} de auditoría ${cual}`,
    alta: `Alta de ${que} de auditoría ${cual}`,
    para: "",
    cuerpo: cuerpoAuditoria(nc),
    // Form_FormNCAuditoria.cls:77: sin acciones, solo si no las requiere.
    seAvisa: nc.acciones.length > 0 || nc.general.requiereAccion !== "Sí",
  };
}

const AUDITORIA = "/api/nc-auditoria/:id";
const CLASES: Clase[] = [
  { raiz: "/api/nc-proyecto/:id", leer: deProyecto },
  { raiz: AUDITORIA, leer: deAuditoria },
];

export function registrarCorreos(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
  ajustes: Ajustes,
): void {
  // El doble clic en el pie de las listas del Access: la misma página que va en el correo, para verla. En proyectos, para
  // cualquiera; las de auditoría, solo para quien las ve. La ficha llega sin el recorte de los técnicos: si `cuerpoProyecto`
  // enseña algo más, hay que mirar que ellos lo puedan ver.
  for (const { raiz, leer } of CLASES) {
    app.get(`${raiz}/pagina`, async ({ params, identidad }, reply) => {
      if (raiz === AUDITORIA && !esDeCalidad(identidad)) {
        return reply.code(403).send({ error: SOLO_CALIDAD_VE });
      }
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const nc = await leer(db, id.data);
      if (!nc) return reply.code(404).send({ error: NO_EXISTE });
      return reply
        .type("text/html; charset=utf-8")
        .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store")
        .send(pagina(nc.nombre, nc.cuerpo));
    });
  }

  const encolarUnaVez = unaVez();
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra. En proyectos, un técnico no los envía
  // (Form_FormNCProyectoGestion.cls:924), y las de auditoría no las ve.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
      if (!db) return reply.code(503).send({ error: SIN_BASE });
    });

    for (const { raiz, leer } of CLASES) {
      /** La NC y quien está; sin ella, `undefined`. */
      const abrir = async (params: unknown, identidad: Identidad | null | undefined) => {
        const id = idSchema.safeParse((params as { id: string }).id);
        if (!id.success) return { estado: 400, error: ID_NO_VALIDO } as const;
        if (!db || !identidad) throw new Error("Falta la base de datos o la identidad");
        const [nc, persona] = await Promise.all([
          leer(db, id.data),
          leerPersona(db, firmante(identidad)),
        ]);
        return nc ? { db, nc, persona } : ({ estado: 404, error: NO_EXISTE } as const);
      };

      rutas.get(`${raiz}/correo`, async ({ params, identidad }, reply) => {
        const abierta = await abrir(params, identidad);
        if (abierta.error !== undefined)
          return reply.code(abierta.estado).send({ error: abierta.error });
        const { nc, persona } = abierta;
        return {
          para: nc.para,
          copia: "",
          asunto: nc.asunto,
          aviso: ajustes.enPruebas
            ? `EN PRUEBAS: el correo no se enviará a estos destinatarios; se enviará a ${persona.correo}.`
            : null,
        } satisfies PropuestaCorreo;
      });

      rutas.post(`${raiz}/correo`, async ({ params, identidad, body }, reply) => {
        const abierta = await abrir(params, identidad);
        if (abierta.error !== undefined)
          return reply.code(abierta.estado).send({ error: abierta.error });
        const { data, error } = envioSchema.safeParse(body);
        const campos: RechazoCorreo["campos"] = {};
        for (const { path, code } of error?.issues ?? []) {
          const campo = path[0] as keyof typeof campos;
          campos[campo] ??=
            campo !== "asunto"
              ? MENSAJES_CORREO.direccion
              : code === "too_big"
                ? MENSAJES_CORREO.asuntoLargo
                : MENSAJES_CORREO.asunto;
        }
        if (data && data.para === "" && data.copia === "") {
          campos.para = MENSAJES_CORREO.sinDestinatarios;
        }
        if (!data || Object.keys(campos).length > 0) {
          return reply.code(400).send({ error: DATOS_NO_VALIDOS, campos } satisfies RechazoCorreo);
        }
        const { nc, persona } = abierta;
        if (ajustes.enPruebas && persona.correo === "") {
          return reply.code(409).send({ error: SIN_CORREO });
        }
        const [para, copia] = [data.para, data.copia].map((d) => separar(d).join(";")) as [
          string,
          string,
        ];
        const destino = aQuien(ajustes, para, copia, persona.correo);
        // Solo es el mismo si no ha cambiado nada: con la dirección corregida, es otro.
        await encolarUnaVez(JSON.stringify([persona.usuario, data]), () =>
          encolar(abierta.db, persona.usuario, {
            aplicacion: "NoConformidades",
            para: destino.para,
            copia: destino.copia,
            oculta: ajustes.enPruebas ? "" : ajustes.copiaOculta,
            asunto: data.asunto,
            cuerpo: pagina(nc.nombre, destino.aviso + nc.cuerpo),
          }),
        );
        return { enCola: true, aviso: null } satisfies AvisoAlta;
      });

      // Form_FormNCProyecto.cls:75-83: al salir de la ficha recién dada de alta.
      rutas.post(`${raiz}/aviso-alta`, async ({ params, identidad }, reply) => {
        const abierta = await abrir(params, identidad);
        if (abierta.error !== undefined)
          return reply.code(abierta.estado).send({ error: abierta.error });
        const { nc, persona } = abierta;
        if (!nc.seAvisa) {
          return { enCola: false, aviso: SIN_ACCIONES_NO_HAY_CORREO } satisfies AvisoAlta;
        }
        const calidad = await leerCorreosCalidad(abierta.db);
        if (calidad === "") return reply.code(409).send({ error: SIN_CALIDAD });
        if (ajustes.enPruebas && persona.correo === "") {
          return reply.code(409).send({ error: SIN_CORREO });
        }
        const destino = aQuien(ajustes, calidad, persona.correo, persona.correo);
        // De cada una se avisa una vez.
        await encolarUnaVez(nc.alta, () =>
          encolar(abierta.db, persona.usuario, {
            aplicacion: "NoConformidades",
            para: destino.para,
            copia: destino.copia,
            oculta: ajustes.enPruebas ? "" : ajustes.copiaOculta,
            asunto: `${nc.alta}(No Conformidades)`,
            cuerpo: pagina(
              nc.nombre,
              enviador(persona) + tituloAlta(nc.alta) + destino.aviso + nc.cuerpo,
            ),
          }),
        );
        return { enCola: true, aviso: null } satisfies AvisoAlta;
      });
    }
  });
}

/**
 * Un error inesperado, a quien administra (FG:1132-1210): salvo en pruebas o si la instalación no dice a quién. No lleva su
 * texto, que puede traer datos o cómo se conecta el servidor, sino con qué buscarlo en el registro. No lanza: si tampoco
 * se puede encolar, queda en el registro y no se intenta otra vez.
 */
export async function avisarDelError(
  db: Kysely<Database> | undefined,
  ajustes: Ajustes,
  log: FastifyBaseLogger,
  {
    identidad,
    ruta,
    error,
    peticion,
  }: { identidad: Identidad | null | undefined; ruta: string; error: unknown; peticion: string },
): Promise<void> {
  if (!db || ajustes.enPruebas || ajustes.errores === "") return;
  try {
    const persona = identidad
      ? await leerPersona(db, firmante(identidad))
      : { nombre: "", usuario: "", correo: "" };
    await encolar(db, persona.usuario, {
      aplicacion: "NC",
      para: ajustes.errores,
      copia: "",
      oculta: "",
      asunto: `Error en NO CONFORMIDADES ${persona.nombre}`.trim(),
      cuerpo: [
        `PANTALLA DEL ERROR: ${ruta}`,
        `TIPO: ${error instanceof Error ? error.name : "Desconocido"} ${codigoDe(error)}`.trim(),
        `PETICIÓN: ${peticion}. El detalle está en el registro del servidor.`,
      ].join("\r\n"),
    });
  } catch (fallo) {
    log.error({ err: fallo }, "Error notice could not be queued");
  }
}

/** El código de PostgreSQL o de Node, si es de los suyos: letras, números y guiones bajos. */
function codigoDe(error: unknown): string {
  const { code } = (error ?? {}) as { code?: unknown };
  return typeof code === "string" && /^\w{1,40}$/.test(code) ? code : "";
}
