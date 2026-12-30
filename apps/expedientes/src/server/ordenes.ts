import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { criteriosBusquedaSchema, hijosBusquedaQuerySchema } from "../shared/busqueda.js";
import { criteriosTecnicosSchema } from "../shared/busqueda-tecnica.js";
import { consultaEnlacesSchema } from "../shared/e2e-gestor.js";
import { claveEntidadSchema, consultaEntidadSchema } from "../shared/entidades.js";
import { consultaExpedientesSchema } from "../shared/expedientes.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import {
  type Dato,
  type Ejemplo,
  type Limites,
  type Orden,
  type Ordenes,
  type ParteExpedientes,
  RUTA_ORDENES,
  VERSION_ORDENES,
} from "../shared/ordenes.js";
import { esTramitador } from "../shared/perfil.js";
import { consultaEmpresasSchema } from "../shared/suministradores.js";
import { tareaIdSchema } from "../shared/tareas.js";
import { puedeConToken } from "./ambitos.js";
import { idSchema as idEmpresaSchema } from "./entidades-escritura.js";
import type { Identidad } from "./identidad/puerto.js";

/*
 * Las órdenes de solo lectura que Expedientes ofrece a `dys` (`GET /api/ordenes`). Los límites y valores
 * cerrados de sus datos salen de los mismos esquemas de `shared/` que validan cada ruta. Quién ve cada orden
 * lo decide el mismo criterio de perfil que aplica la ruta (`esTramitador`), más los ámbitos del token si la
 * petición viene con uno. Ocultar una orden no autoriza ni impide: cada ruta decide en cada petición.
 */

type Js = {
  type?: string;
  enum?: unknown[];
  const?: unknown;
  anyOf?: Js[];
  properties?: Record<string, Js>;
  required?: string[];
  items?: Js;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  pattern?: string;
};

const aJson = (esquema: z.ZodType, io: "input" | "output"): Js =>
  z.toJSONSchema(esquema, { io, unrepresentable: "any" }) as Js;

const sinIndefinidos = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function limitesDe(js: Js | undefined): Limites {
  if (!js) return {};
  const valores = js.enum ?? (js.const !== undefined ? [js.const] : undefined);
  const minimo =
    js.minimum ?? (js.exclusiveMinimum !== undefined ? js.exclusiveMinimum + 1 : undefined);
  return sinIndefinidos({
    largoMin: js.minLength ?? js.minItems,
    largoMax: js.maxLength ?? js.maxItems,
    minimo: minimo !== undefined && minimo > -Number.MAX_SAFE_INTEGER ? minimo : undefined,
    maximo:
      js.maximum !== undefined && js.maximum < Number.MAX_SAFE_INTEGER ? js.maximum : undefined,
    patron: js.pattern,
    valores: valores?.map(String),
  });
}

const sinNulo = (js: Js): Js => {
  const resto = js.anyOf?.filter((m) => m.type !== "null");
  return resto?.length === 1 ? (resto[0] as Js) : js;
};

const TIPO_DE: Record<string, Dato["tipo"]> = {
  string: "texto",
  integer: "entero",
  number: "entero",
  boolean: "booleano",
  array: "lista",
  object: "objeto",
};

function datoDe(
  nombre: string,
  entrada: Js,
  salida: Js | undefined,
  requerido: boolean,
  ayuda: string,
): Dato {
  const dentro = sinNulo(entrada);
  const fuera = salida && sinNulo(salida);
  const tipoJs =
    fuera?.type === "array" || fuera?.type === "integer" || fuera?.type === "number"
      ? fuera.type
      : dentro.type;
  const tipo = TIPO_DE[tipoJs ?? ""] ?? (fuera?.enum ? "entero" : undefined);
  if (!tipo) throw new Error(`El dato «${nombre}» tiene una forma que no se sabe declarar.`);
  const limites = { ...limitesDe(fuera), ...limitesDe(dentro) };
  return {
    nombre,
    tipo,
    requerido,
    donde: "consulta",
    ayuda,
    limites: tipo === "objeto" ? {} : limites,
  };
}

type EsquemaConsulta = {
  esquema: z.ZodType;
  ayudas: Record<string, string>;
  restringe?: Record<string, Limites>;
};

function datosDeConsulta({ esquema, ayudas, restringe = {} }: EsquemaConsulta): Dato[] {
  const entrada = aJson(esquema, "input");
  const salida = aJson(esquema, "output");
  const propiedades = entrada.properties ?? {};
  for (const n of [...Object.keys(ayudas), ...Object.keys(restringe)]) {
    if (!(n in propiedades)) throw new Error(`«${n}» no es un dato del esquema.`);
  }
  return Object.entries(propiedades).map(([nombre, js]) => {
    const ayuda = ayudas[nombre];
    if (!ayuda) throw new Error(`Falta la ayuda del dato «${nombre}».`);
    const dato = datoDe(
      nombre,
      js,
      salida.properties?.[nombre],
      entrada.required?.includes(nombre) ?? false,
      ayuda,
    );
    return { ...dato, limites: { ...dato.limites, ...restringe[nombre] } };
  });
}

type DatoRuta = { tipo: "entero" | "texto"; ayuda: string; esquema?: z.ZodType; limites?: Limites };

function datosDeRuta(ruta: string, datos: Record<string, DatoRuta>): Dato[] {
  const nombres = [...ruta.matchAll(/:(\w+)/g)].map((m) => m[1] as string);
  for (const n of Object.keys(datos)) {
    if (!nombres.includes(n)) throw new Error(`«${n}» no es un parámetro de ${ruta}.`);
  }
  return nombres.map((nombre) => {
    const d = datos[nombre];
    if (!d) throw new Error(`Falta declarar el parámetro «:${nombre}» de ${ruta}.`);
    const desdeEsquema = d.esquema
      ? { ...limitesDe(aJson(d.esquema, "output")), ...limitesDe(aJson(d.esquema, "input")) }
      : {};
    return {
      nombre,
      tipo: d.tipo,
      requerido: true,
      donde: "ruta",
      ayuda: d.ayuda,
      limites: { ...desdeEsquema, ...d.limites },
    };
  });
}

type Declaracion = { orden: Orden; ofrecida: (identidad: Identidad) => boolean };

function declarar(spec: {
  nombre: string;
  explicacion: string;
  cuando: string;
  parte: ParteExpedientes;
  ruta: string;
  devuelve?: string[];
  enRuta?: Record<string, DatoRuta>;
  consulta?: EsquemaConsulta;
  ejemplo?: Partial<Ejemplo>;
  siguientes?: string[];
  ofrecida: (identidad: Identidad) => boolean;
}): Declaracion {
  const datos = [
    ...datosDeRuta(spec.ruta, spec.enRuta ?? {}),
    ...(spec.consulta ? datosDeConsulta(spec.consulta) : []),
  ];
  const orden: Orden = {
    nombre: spec.nombre,
    explicacion: spec.explicacion,
    cuando: spec.cuando,
    parte: spec.parte,
    nivel: "leer",
    confirmacionFuerte: false,
    metodo: "GET",
    ruta: spec.ruta,
    devuelve: spec.devuelve ?? ["application/json"],
    datos,
    ejemplo: {
      ruta: spec.ejemplo?.ruta ?? {},
      consulta: spec.ejemplo?.consulta ?? {},
    },
    siguientes: spec.siguientes ?? [],
  };
  return { orden, ofrecida: spec.ofrecida };
}

const siempre = () => true;
const soloTramitacion = (identidad: Identidad) => esTramitador(identidad.perfil);

const ID_EXPEDIENTE: DatoRuta = {
  tipo: "entero",
  ayuda: "Identificador numérico del expediente.",
  esquema: idExpedienteSchema,
  limites: { minimo: 0, maximo: 2_147_483_647 },
};

const ID_DOCUMENTO: DatoRuta = {
  tipo: "entero",
  ayuda: "Identificador numérico del documento anexo.",
  limites: { minimo: 0, maximo: 2_147_483_647, patron: "^\\d+$" },
};

const DECLARACIONES: Declaracion[] = [
  // ── Expedientes ─────────────────────────────────────────────────────────────────────────────
  declarar({
    nombre: "listar-expedientes",
    explicacion: "Lista expedientes paginados con filtros, búsqueda por texto y ordenación.",
    cuando: "Para explorar la bandeja de expedientes o filtrar por estado, órgano, fechas o tarea.",
    parte: "expedientes",
    ruta: "/api/expedientes",
    consulta: {
      esquema: consultaExpedientesSchema,
      ayudas: {
        page: "Número de página, empezando en 1 (por defecto 1).",
        size: "Número de expedientes por página (por defecto 50, máximo 200).",
        sort: "Columna por la que se ordena el resultado (por defecto codigo).",
        dir: "Sentido de la ordenación: asc o desc (por defecto asc).",
        q: "Palabras a buscar en el código, el título o el órgano de contratación.",
        estado: "Estado exacto del expediente.",
        organo: "Identificador numérico del órgano de contratación.",
        tipo: "Tipo de expediente: expediente, basado o acuerdo_marco.",
        adjudicado: "Si está adjudicado: Sí o No.",
        tarea: "Identificador de lista de tareas pendientes (2, 3, 4, 5 o 6).",
        adjudicacionDesde: "Fecha mínima de adjudicación (AAAA-MM-DD).",
        adjudicacionHasta: "Fecha máxima de adjudicación (AAAA-MM-DD).",
        finDesde: "Fecha mínima de fin de contrato (AAAA-MM-DD).",
        finHasta: "Fecha máxima de fin de contrato (AAAA-MM-DD).",
        ofertaDesde: "Fecha mínima de oferta (AAAA-MM-DD).",
        ofertaHasta: "Fecha máxima de oferta (AAAA-MM-DD).",
      },
      restringe: {
        tarea: { valores: ["2", "3", "4", "5", "6"] },
      },
    },
    ejemplo: { consulta: { page: "1", size: "20", sort: "codigo", dir: "asc" } },
    siguientes: ["ver-expediente", "filtros-expedientes", "listar-anexos"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "filtros-expedientes",
    explicacion: "Devuelve los valores disponibles para filtrar la bandeja de expedientes.",
    cuando: "Antes de listar expedientes si se necesita conocer los estados y órganos disponibles.",
    parte: "expedientes",
    ruta: "/api/expedientes/filtros",
    siguientes: ["listar-expedientes"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "ver-expediente",
    explicacion:
      "Devuelve la ficha completa de un expediente: datos generales, fechas, entidades, suministradores, hitos y modificados.",
    cuando: "Cuando se conoce el identificador del expediente y se necesita su detalle completo.",
    parte: "expedientes",
    ruta: "/api/expedientes/:id",
    enRuta: { id: ID_EXPEDIENTE },
    ejemplo: { ruta: { id: "1" } },
    siguientes: ["listar-anexos", "ver-enlace-expediente", "ver-suministrador"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "ver-enlace-expediente",
    explicacion: "Indica si un expediente tiene un enlace activo con la integración externa.",
    cuando: "Para comprobar el estado de vinculación de un expediente concreto.",
    parte: "expedientes",
    ruta: "/api/expedientes/:id/e2e",
    enRuta: { id: ID_EXPEDIENTE },
    ejemplo: { ruta: { id: "1" } },
    siguientes: ["ver-expediente", "ver-familia-enlace"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "busqueda-tecnica",
    explicacion:
      "Devuelve la lista plana de expedientes que cumplen los criterios de búsqueda simplificada.",
    cuando:
      "Para localizar expedientes por palabra clave, estado calculado, código, jefe de proyecto o contratista.",
    parte: "expedientes",
    ruta: "/api/expedientes/tecnica",
    consulta: {
      esquema: criteriosTecnicosSchema,
      ayudas: {
        q: "Palabras a buscar en el título, el nemotécnico, el código o el identificador.",
        estado: "Estado calculado del expediente.",
        codexp: "Código exacto del expediente (sin distinguir mayúsculas).",
        miembro: "Nombre del jefe de proyecto asignado.",
        empresa: "Contratistas principales separados por «|» (máximo 20).",
      },
    },
    ejemplo: { consulta: { q: "mantenimiento" } },
    siguientes: ["ver-expediente", "opciones-busqueda-tecnica"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "opciones-busqueda-tecnica",
    explicacion: "Devuelve los valores disponibles para los filtros de la búsqueda simplificada.",
    cuando:
      "Antes de usar la búsqueda simplificada para conocer estados, códigos, responsables y empresas.",
    parte: "expedientes",
    ruta: "/api/expedientes/tecnica/opciones",
    siguientes: ["busqueda-tecnica"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "buscar-arbol",
    explicacion:
      "Busca expedientes con criterios combinados y devuelve el árbol de acuerdos marco, lotes y basados con sus recuentos.",
    cuando:
      "Para búsquedas avanzadas o para ver la jerarquía entre acuerdos marco, lotes y basados.",
    parte: "expedientes",
    ruta: "/api/busqueda",
    consulta: {
      esquema: criteriosBusquedaSchema,
      ayudas: {
        q: "Palabras a buscar en el título, el nemotécnico, el código o el identificador.",
        estado: "Estado exacto del expediente.",
        contratista: "Texto contenido en el contratista principal.",
        pecal: "Si aplica PECAL: con o sin.",
        seguridad: "Grado de clasificación de seguridad.",
        ambito: "Ámbito del expediente.",
        codigo: "Código exacto del expediente.",
        idexp: "Identificador numérico exacto del expediente.",
        tecnico: "Nombre del responsable de seguridad.",
        calidad: "Nombre del responsable de calidad.",
        comercial: "Nombre del comercial asociado.",
        jp: "Nombre del jefe de proyecto.",
        rac: "Nombre del representante de aseguramiento de calidad.",
        postagedo: "Filtro de expedientes posteriores a AGEDO: no o solo.",
        e2e: "Si tiene enlace activo en la integración externa: si o no.",
      },
    },
    ejemplo: { consulta: { q: "defensa" } },
    siguientes: ["ver-hijos", "ver-expediente", "opciones-busqueda"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "ver-hijos",
    explicacion: "Devuelve los lotes y basados hijos directos de un acuerdo marco o de un lote.",
    cuando:
      "Al desplegar un nodo de la búsqueda en árbol para consultar sus descendientes directos.",
    parte: "expedientes",
    ruta: "/api/busqueda/hijos",
    consulta: {
      esquema: hijosBusquedaQuerySchema,
      ayudas: {
        id: "Identificador numérico del expediente padre.",
      },
    },
    ejemplo: { consulta: { id: "1" } },
    siguientes: ["ver-expediente", "ver-hijos"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "ultimo-cambio",
    explicacion: "Devuelve el texto de la última modificación registrada por la persona usuaria.",
    cuando: "Para consultar la referencia del último expediente modificado por el usuario actual.",
    parte: "expedientes",
    ruta: "/api/busqueda/ultimo-cambio",
    siguientes: ["buscar-arbol"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "opciones-busqueda",
    explicacion: "Devuelve los valores disponibles para los desplegables de la búsqueda en árbol.",
    cuando:
      "Antes de lanzar una búsqueda en árbol si se necesitan los valores válidos de cada filtro.",
    parte: "expedientes",
    ruta: "/api/busqueda/opciones",
    siguientes: ["buscar-arbol"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "ver-enlaces",
    explicacion:
      "Lista los expedientes raíz enlazados con la integración externa (activos, histórico o todos).",
    cuando: "Solo para personas tramitadoras. Para revisar las familias enlazadas o dadas de baja.",
    parte: "expedientes",
    ruta: "/api/e2e/enlaces",
    consulta: {
      esquema: consultaEnlacesSchema,
      ayudas: {
        modo: "Filtro de enlaces: activos (por defecto), historico o todos.",
        q: "Texto a buscar en el título, el nemotécnico, el código o el identificador.",
      },
    },
    ejemplo: { consulta: { modo: "activos" } },
    siguientes: ["ver-familia-enlace", "ver-cola-enlaces", "ver-expediente"],
    ofrecida: soloTramitacion,
  }),
  declarar({
    nombre: "ver-familia-enlace",
    explicacion:
      "Devuelve la familia completa de un expediente enlazado y el estado de cada miembro.",
    cuando:
      "Solo para personas tramitadoras. Para inspeccionar la jerarquía de un expediente en la integración externa.",
    parte: "expedientes",
    ruta: "/api/e2e/enlaces/:id/familia",
    enRuta: { id: ID_EXPEDIENTE },
    ejemplo: { ruta: { id: "1" } },
    siguientes: ["ver-enlaces", "ver-expediente"],
    ofrecida: soloTramitacion,
  }),
  declarar({
    nombre: "ver-cola-enlaces",
    explicacion:
      "Devuelve el estado de la cola de exportación de la integración externa (resumen de ayer y entradas recientes).",
    cuando:
      "Solo para personas tramitadoras. Para supervisar exportaciones pendientes, enviadas o fallidas.",
    parte: "expedientes",
    ruta: "/api/e2e/cola",
    siguientes: ["ver-enlaces"],
    ofrecida: soloTramitacion,
  }),
  declarar({
    nombre: "listar-catalogo-entidad",
    explicacion: "Consulta y filtra las entradas de uno de los catálogos auxiliares de entidades.",
    cuando:
      "Solo para personas tramitadoras. Para consultar comerciales, CPV, ejércitos, empresas, lugares, oficinas, órganos, PECAL, RAC o grados.",
    parte: "expedientes",
    ruta: "/api/entidades/:clave",
    enRuta: {
      clave: {
        tipo: "texto",
        ayuda: "Clave del catálogo auxiliar a consultar.",
        esquema: claveEntidadSchema,
      },
    },
    consulta: {
      esquema: consultaEntidadSchema,
      ayudas: {
        q: "Texto a buscar en el nombre (y en el CIF si el catálogo es empresas).",
      },
    },
    ejemplo: { ruta: { clave: "organos" } },
    siguientes: ["ver-suministrador"],
    ofrecida: soloTramitacion,
  }),

  // ── Suministradores ─────────────────────────────────────────────────────────────────────────
  declarar({
    nombre: "buscar-suministradores",
    explicacion: "Busca empresas en el catálogo de suministradores por nombre, CIF o nemotécnico.",
    cuando:
      "Solo para personas tramitadoras. Para localizar empresas o filtrar solo empresas propias.",
    parte: "suministradores",
    ruta: "/api/suministradores",
    consulta: {
      esquema: consultaEmpresasSchema,
      ayudas: {
        q: "Texto a buscar en el nombre, el CIF o el nemotécnico.",
        propias: "«1» limita el resultado a empresas propias; «0» devuelve todas.",
      },
    },
    ejemplo: { consulta: { propias: "0" } },
    siguientes: ["ver-suministrador"],
    ofrecida: soloTramitacion,
  }),
  declarar({
    nombre: "ver-suministrador",
    explicacion: "Devuelve el detalle de una empresa suministradora concreta.",
    cuando:
      "Cuando se conoce el identificador de la empresa y se necesitan sus datos fiscales y de contacto.",
    parte: "suministradores",
    ruta: "/api/suministradores/:id",
    enRuta: {
      id: {
        tipo: "entero",
        ayuda: "Identificador numérico de la empresa suministradora.",
        esquema: idEmpresaSchema,
        limites: { minimo: 1, maximo: 2_147_483_647 },
      },
    },
    ejemplo: { ruta: { id: "1" } },
    siguientes: ["buscar-suministradores"],
    ofrecida: siempre,
  }),

  // ── Documentos ──────────────────────────────────────────────────────────────────────────────
  declarar({
    nombre: "listar-anexos",
    explicacion: "Lista los documentos anexos asociados a un expediente.",
    cuando: "Para conocer qué documentos tiene adjuntos un expediente antes de descargar alguno.",
    parte: "documentos",
    ruta: "/api/expedientes/:id/anexos",
    enRuta: { id: ID_EXPEDIENTE },
    ejemplo: { ruta: { id: "1" } },
    siguientes: ["descargar-anexo", "ver-expediente"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "descargar-anexo",
    explicacion: "Descarga el contenido binario de un documento anexo de un expediente.",
    cuando: "Cuando se conoce el expediente y el identificador del documento anexo a descargar.",
    parte: "documentos",
    ruta: "/api/expedientes/:id/anexos/:doc",
    devuelve: ["application/octet-stream"],
    enRuta: { id: ID_EXPEDIENTE, doc: ID_DOCUMENTO },
    ejemplo: { ruta: { id: "1", doc: "1" } },
    siguientes: ["listar-anexos", "ver-expediente"],
    ofrecida: siempre,
  }),

  // ── Tareas ──────────────────────────────────────────────────────────────────────────────────
  declarar({
    nombre: "ver-tareas",
    explicacion:
      "Devuelve las cinco listas de tareas pendientes con su recuento, urgencia y primeros elementos.",
    cuando: "Para obtener un resumen rápido de los avisos y tareas pendientes del departamento.",
    parte: "tareas",
    ruta: "/api/tareas",
    siguientes: ["ver-informe-tarea", "ver-proximos", "listar-expedientes"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "ver-proximos",
    explicacion:
      "Devuelve los hitos, fines de contrato y fines de garantía previstos para los próximos 30 días.",
    cuando: "Para revisar el calendario de vencimientos próximos.",
    parte: "tareas",
    ruta: "/api/proximos",
    siguientes: ["ver-expediente", "ver-tareas"],
    ofrecida: siempre,
  }),
  declarar({
    nombre: "ver-informe-tarea",
    explicacion: "Devuelve el informe tabular completo de una lista de tareas pendientes concreta.",
    cuando:
      "Cuando se necesita el listado detallado de todos los expedientes o hitos de una tarea (tipos 2 a 6).",
    parte: "tareas",
    ruta: "/api/tareas/:tipo/informe",
    enRuta: {
      tipo: {
        tipo: "entero",
        ayuda: "Tipo de lista de tareas (2, 3, 4, 5 o 6).",
        esquema: tareaIdSchema,
        limites: { valores: ["2", "3", "4", "5", "6"] },
      },
    },
    ejemplo: { ruta: { tipo: "2" } },
    siguientes: ["ver-expediente", "ver-tareas"],
    ofrecida: siempre,
  }),
];

/** Todas las órdenes de solo lectura de Expedientes, para `ambitos.ts` y las pruebas. */
export const TODAS_LAS_ORDENES: readonly Orden[] = DECLARACIONES.map((d) => d.orden);

/**
 * Lo que `identidad` puede hacer ahora. Con un token personal se ofrece solo la intersección entre los ámbitos
 * del token y el perfil de la persona. Una orden solo nombra, como siguientes, las que también se ofrecen.
 */
export function ordenesDe(identidad: Identidad): Ordenes {
  const ofrecidas = DECLARACIONES.filter(
    (d) => (!identidad.token || puedeConToken(identidad.token, d.orden)) && d.ofrecida(identidad),
  ).map((d) => d.orden);
  const nombres = new Set(ofrecidas.map((o) => o.nombre));
  return {
    version: VERSION_ORDENES,
    ordenes: ofrecidas.map((o) => ({
      ...o,
      siguientes: o.siguientes.filter((s) => nombres.has(s)),
    })),
  };
}

export function registrarOrdenes(app: FastifyInstance): void {
  app.get(RUTA_ORDENES, async (request): Promise<Ordenes> => {
    const identidad = request.identidad;
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    return ordenesDe(identidad);
  });
}
