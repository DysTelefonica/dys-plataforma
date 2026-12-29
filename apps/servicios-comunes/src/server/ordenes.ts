import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { catalogoSchema, guardarRespuestaSchema, terminadoSchema } from "../shared/catalogo.js";
import { consultaInformeSchema } from "../shared/informe.js";
import {
  type Dato,
  type Ejemplo,
  type Limites,
  type Nivel,
  type Orden,
  type Ordenes,
  type Parte,
  RUTA_ORDENES,
  VERSION_ORDENES,
} from "../shared/ordenes.js";
import { PASOS } from "../shared/pasos.js";
import {
  altaTareaSchema,
  COLUMNAS,
  claveAplicacionSchema,
  comentarioSchema,
  completarVinculoSchema,
  consultaListaSchema,
  consultaPantallazoSchema,
  consultaVinculosSchema,
  descartarSchema,
  editarTareaSchema,
  fechasSchema,
  fichaSchema,
  moverSchema,
  PANTALLAZO_MAX_BYTES,
  personasTareaSchema,
  planificarSchema,
  quitarVinculoSchema,
  RESULTADOS_FICHA,
  recolocarSchema,
  retirarPantallazoSchema,
  TIPOS_PANTALLAZO,
  vincularSchema,
} from "../shared/tablero.js";
import { puedeConToken } from "./ambitos.js";
import type { Aplicacion } from "./config.js";
import type { Identidad } from "./identidad.js";
import { type Accion, type Actor, actorDePersona } from "./reglas.js";
import { XLSX } from "./resultados-catalogo.js";
import { entraEn } from "./rutas-catalogo.js";

/*
 * Las órdenes que el tablero ofrece a un programa de línea de órdenes común (`GET /api/ordenes`). Aquí se declara
 * cada una una sola vez. Los límites y los valores cerrados de sus datos no se escriben: se leen de los esquemas
 * de `shared/` que ya validan la ruta. Quién ve cada orden lo decide `reglas.ts`, la misma que decide la ruta:
 * ocultar no autoriza ni impide, la ruta sigue decidiendo en cada petición.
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

/** `entrada` es lo que se envía; `salida`, lo que queda tras transformarlo (aporta, por ejemplo, el «no vacío»). */
const aJson = (esquema: z.ZodType, io: "input" | "output"): Js =>
  z.toJSONSchema(esquema, { io, unrepresentable: "any" }) as Js;

const sinIndefinidos = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function limitesDe(js: Js | undefined): Limites {
  if (!js) return {};
  const valores = js.enum ?? (js.const !== undefined ? [js.const] : undefined);
  // Un entero «positivo» se escribe como mínimo exclusivo; los topes de un entero seguro no dicen nada.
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

/** Un dato que puede ser `null` es el mismo dato; lo que admite el nulo lo explica su ayuda. */
const sinNulo = (js: Js): Js => {
  const resto = js.anyOf?.filter((m) => m.type !== "null");
  return resto?.length === 1 ? (resto[0] as Js) : js;
};

const TIPO_DE: Record<string, Dato["tipo"]> = {
  string: "texto",
  integer: "entero",
  boolean: "booleano",
  array: "lista",
  object: "objeto",
};

function datoDe(
  nombre: string,
  entrada: Js,
  salida: Js | undefined,
  requerido: boolean,
  donde: "consulta" | "cuerpo",
  ayuda: string,
): Dato {
  const dentro = sinNulo(entrada);
  const fuera = salida && sinNulo(salida);
  // Varias formas posibles a la vez (por ejemplo «propuesta» o un número): no se puede decir con límites; lo dice la ayuda.
  if (dentro.anyOf) return { nombre, tipo: "texto", requerido, donde, ayuda, limites: {} };
  // Una consulta llega como texto: si el servidor la convierte en lista o en entero, esa es la forma del dato.
  const tipoJs = fuera?.type === "array" || fuera?.type === "integer" ? fuera.type : dentro.type;
  const tipo = TIPO_DE[tipoJs ?? ""];
  if (!tipo) throw new Error(`El dato «${nombre}» tiene una forma que no se sabe declarar.`);
  if (tipo === "lista") {
    const lista = (js: Js | undefined) => (js?.type === "array" ? js : undefined);
    return {
      nombre,
      tipo,
      requerido,
      donde,
      ayuda,
      limites: { ...limitesDe(lista(fuera)), ...limitesDe(lista(dentro)) },
      elemento: { ...limitesDe(lista(fuera)?.items), ...limitesDe(lista(dentro)?.items) },
    };
  }
  return {
    nombre,
    tipo,
    requerido,
    donde,
    ayuda,
    limites: tipo === "objeto" ? {} : { ...limitesDe(fuera), ...limitesDe(dentro) },
  };
}

type Esquema = {
  esquema: z.ZodType;
  /** Qué es cada dato, para quien lo lee. Ha de haber una por cada dato del esquema, y ninguna de más. */
  ayudas: Record<string, string>;
  /** Lo que esta orden admite de un dato y es menos que lo que admite el esquema. */
  restringe?: Record<string, Limites>;
};

function datosDe(
  donde: "consulta" | "cuerpo",
  { esquema, ayudas, restringe = {} }: Esquema,
): Dato[] {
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
      donde,
      ayuda,
    );
    return { ...dato, limites: { ...dato.limites, ...restringe[nombre] } };
  });
}

type DatoRuta = { tipo: "entero" | "texto"; ayuda: string; esquema?: z.ZodType };

function datosDeRuta(ruta: string, datos: Record<string, DatoRuta>): Dato[] {
  const nombres = [...ruta.matchAll(/:(\w+)/g)].map((m) => m[1] as string);
  for (const n of Object.keys(datos)) {
    if (!nombres.includes(n)) throw new Error(`«${n}» no es un parámetro de ${ruta}.`);
  }
  return nombres.map((nombre) => {
    const d = datos[nombre];
    if (!d) throw new Error(`Falta el parámetro «${nombre}» de ${ruta}.`);
    return {
      nombre,
      tipo: d.tipo,
      requerido: true,
      donde: "ruta",
      ayuda: d.ayuda,
      limites: d.esquema ? limitesDe(aJson(d.esquema, "input")) : {},
    };
  });
}

/** Lo que una orden necesita saber de quien pregunta para decidir si se la ofrece. */
type Contexto = {
  actor: Actor;
  /** En cuántos catálogos de funciones entra la persona. */
  catalogos: number;
};
type Ofrecida = (c: Contexto) => boolean;

/** Las del tablero: con papel y con permiso para esa acción en alguna aplicación, como lo exige la ruta. */
const puede =
  (accion: Accion): Ofrecida =>
  (c) =>
    c.actor.tienePapel && c.actor.puedeEnAlguna(accion);
/** Cualquier persona puede pedir la lista de catálogos: la ruta responde con los suyos, aunque no tenga ninguno. */
const cualquierPersona: Ofrecida = () => true;
const entraEnUnCatalogo: Ofrecida = (c) => c.catalogos > 0;
const administraUnCatalogo: Ofrecida = (c) => c.catalogos > 0 && c.actor.adminGeneral;

type Entrada = {
  nombre: string;
  explicacion: string;
  cuando: string;
  parte: Parte;
  nivel: Nivel;
  confirmacionFuerte?: boolean;
  metodo: Orden["metodo"];
  ruta: string;
  devuelve?: readonly string[];
  enRuta?: Record<string, DatoRuta>;
  consulta?: Esquema;
  cuerpo?: Esquema;
  /** Un fichero en el cuerpo: lo que se admite de él. */
  archivo?: { ayuda: string; maximo: number; tipos: readonly string[] };
  ejemplo: { ruta?: Record<string, string>; consulta?: Record<string, string> } & Pick<
    Ejemplo,
    "cuerpo" | "archivo"
  >;
  siguientes: string[];
  ofrecida: Ofrecida;
};

type Declaracion = { orden: Orden; ofrecida: Ofrecida };

function declarar(e: Entrada): Declaracion {
  const archivo: Dato[] = e.archivo
    ? [
        {
          nombre: "imagen",
          tipo: "archivo",
          requerido: true,
          donde: "archivo",
          ayuda: e.archivo.ayuda,
          limites: { maximo: e.archivo.maximo, valores: [...e.archivo.tipos] },
        },
      ]
    : [];
  return {
    ofrecida: e.ofrecida,
    orden: {
      nombre: e.nombre,
      explicacion: e.explicacion,
      cuando: e.cuando,
      parte: e.parte,
      nivel: e.nivel,
      confirmacionFuerte: e.confirmacionFuerte ?? false,
      metodo: e.metodo,
      ruta: e.ruta,
      devuelve: [...(e.devuelve ?? ["application/json"])],
      datos: [
        ...datosDeRuta(e.ruta, e.enRuta ?? {}),
        ...(e.consulta ? datosDe("consulta", e.consulta) : []),
        ...(e.cuerpo ? datosDe("cuerpo", e.cuerpo) : []),
        ...archivo,
      ],
      ejemplo: {
        ruta: e.ejemplo.ruta ?? {},
        consulta: e.ejemplo.consulta ?? {},
        ...(e.ejemplo.cuerpo !== undefined && { cuerpo: e.ejemplo.cuerpo }),
        ...(e.ejemplo.archivo && { archivo: e.ejemplo.archivo }),
      },
      siguientes: e.siguientes,
    },
  };
}

const TAREA: Record<string, DatoRuta> = {
  id: { tipo: "entero", ayuda: "Número de la tarea: de DES-0012, el 12." },
};
const APLICACION_CATALOGO: DatoRuta = {
  tipo: "texto",
  ayuda: "Clave de la aplicación cuyo catálogo se usa.",
  esquema: claveAplicacionSchema,
};
const MOTIVO = "Por qué se hace; queda en el historial.";

/** Los textos de la tarea tal como los pide el alta; la edición pide los mismos. */
const TEXTOS_TAREA = {
  titulo: "Título corto de la tarea.",
  descripcion: "Qué se pide y para qué.",
  pantalla: "Pantalla de la aplicación a la que se refiere; puede ir vacía.",
};
const AYUDA_SOLICITANTES = "Nombres de quienes piden el cambio, sin repetir.";
const AYUDA_RESOLUTORES = "Nombres de quienes lo resuelven, sin repetir; vacía si nadie.";
const DESTINOS_DEL_MOVIMIENTO_LIBRE = {
  de: "Columna en la que usted ve la tarea: si ya no está ahí, no se cambia nada.",
  motivo: "Por qué se mueve; queda en el historial.",
};

const DECLARACIONES: readonly Declaracion[] = [
  declarar({
    nombre: "listar-tareas",
    explicacion: "Lista las tareas de las aplicaciones que usted ve.",
    cuando:
      "Para saber qué tareas hay, en qué columna están y quién las pide. Se filtra por aplicación, columna o persona.",
    parte: "tareas",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/tareas",
    consulta: {
      esquema: consultaListaSchema,
      ayudas: {
        aplicacion: "Clave de la aplicación; sin ella, todas las que usted ve.",
        sinPr: "«true» deja solo las tareas en desarrollo cuya ronda no tiene ninguna PR.",
        solicitante: "Nombre exacto de quien pide el cambio, sin distinguir mayúsculas.",
        resolutor: "Nombre exacto de quien lo resuelve, sin distinguir mayúsculas.",
        columna: "Columnas separadas por comas; sin ella, todas.",
      },
    },
    ejemplo: { consulta: { aplicacion: "alfa", columna: "backlog,planificada" } },
    siguientes: ["ver-tarea", "crear-tarea"],
    ofrecida: puede("ver"),
  }),
  declarar({
    nombre: "ver-version",
    explicacion: "Consulta el commit desplegado de una aplicación.",
    cuando: "Para comprobar qué versión está instalada antes de pasar una tarea a prueba.",
    parte: "tareas",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/aplicaciones/:clave/version",
    enRuta: {
      clave: {
        tipo: "texto",
        ayuda: "Clave de la aplicación.",
        esquema: claveAplicacionSchema,
      },
    },
    ejemplo: { ruta: { clave: "alfa" } },
    siguientes: ["listar-tareas"],
    ofrecida: puede("ver"),
  }),
  declarar({
    nombre: "ver-tarea",
    explicacion: "Enseña una tarea entera: rondas, vínculos, historial y pantallazos.",
    cuando: "Cuando ya sabe el número de la tarea y necesita su detalle.",
    parte: "tareas",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/tareas/:id",
    enRuta: TAREA,
    ejemplo: { ruta: { id: "12" } },
    siguientes: ["comentar-tarea", "editar-tarea", "subir-pantallazo", "vincular", "enviar-ficha"],
    ofrecida: puede("ver"),
  }),
  declarar({
    nombre: "crear-tarea",
    explicacion: "Propone una tarea nueva en una aplicación.",
    cuando: "Cuando alguien pide un cambio que aún no tiene tarea. Nace en «Propuestas».",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas",
    cuerpo: {
      esquema: altaTareaSchema,
      ayudas: {
        aplicacion: "Clave de la aplicación donde se propone.",
        ...TEXTOS_TAREA,
        solicitantes: `${AYUDA_SOLICITANTES} Sin ellos, quien da de alta.`,
      },
    },
    ejemplo: {
      cuerpo: {
        aplicacion: "alfa",
        titulo: "Filtrar la bandeja por estado",
        descripcion: "Quiero ver solo las solicitudes pendientes sin recorrer toda la lista.",
        pantalla: "Bandeja",
        solicitantes: ["Persona Prueba01"],
      },
    },
    siguientes: ["ver-tarea", "subir-pantallazo", "editar-tarea"],
    ofrecida: puede("crear"),
  }),
  declarar({
    nombre: "editar-tarea",
    explicacion: "Cambia el título, la descripción o la pantalla de una tarea.",
    cuando:
      "Quien la propuso, mientras está en «Propuestas», o la administración general, salvo en «Aprobadas» y «Descartadas». Si otra persona cambió esos textos mientras tanto, no se guarda nada.",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "PUT",
    ruta: "/api/tareas/:id",
    enRuta: TAREA,
    cuerpo: {
      esquema: editarTareaSchema,
      ayudas: {
        titulo: "El título que queda.",
        descripcion: "La descripción que queda.",
        pantalla: "La pantalla que queda; puede ir vacía.",
        antes:
          "Los tres textos tal como usted los vio, con los nombres titulo, descripcion y pantalla. Al menos uno de los tres tiene que cambiar.",
      },
    },
    ejemplo: {
      ruta: { id: "12" },
      cuerpo: {
        titulo: "Filtrar la bandeja por estado y fecha",
        descripcion: "Quiero ver solo las solicitudes pendientes de la semana.",
        pantalla: "Bandeja",
        antes: {
          titulo: "Filtrar la bandeja por estado",
          descripcion: "Quiero ver solo las solicitudes pendientes.",
          pantalla: "Bandeja",
        },
      },
    },
    siguientes: ["ver-tarea", "comentar-tarea"],
    ofrecida: puede("editar"),
  }),
  declarar({
    nombre: "planificar-tarea",
    explicacion: "Pasa una propuesta a «Planificadas» con su fecha prevista.",
    cuando: "Cuando la administración decide que una propuesta se hará y ya sabe para cuándo.",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas/:id/planificar",
    enRuta: TAREA,
    cuerpo: {
      esquema: planificarSchema,
      ayudas: { fechaPrevista: "Día previsto, con la forma AAAA-MM-DD.", motivo: MOTIVO },
    },
    ejemplo: {
      ruta: { id: "12" },
      cuerpo: { fechaPrevista: "2027-02-15", motivo: "Entra en la entrega de febrero." },
    },
    siguientes: ["vincular", "cambiar-personas"],
    ofrecida: puede("planificar"),
  }),
  declarar({
    nombre: "descartar-tarea",
    explicacion: "Descarta una propuesta que no se hará.",
    cuando: "Cuando una propuesta ya no tiene sentido. No se borra: queda en «Descartadas».",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas/:id/descartar",
    enRuta: TAREA,
    cuerpo: { esquema: descartarSchema, ayudas: { motivo: MOTIVO } },
    ejemplo: { ruta: { id: "12" }, cuerpo: { motivo: "Ya lo cubre otra tarea." } },
    siguientes: ["ver-tarea"],
    ofrecida: puede("descartar"),
  }),
  declarar({
    nombre: "cambiar-fechas",
    explicacion: "Pone, cambia o quita la fecha prevista o la de realización.",
    cuando: "Cuando una fecha cambia. Lo que no se envía no cambia.",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "PUT",
    ruta: "/api/tareas/:id/fechas",
    enRuta: TAREA,
    cuerpo: {
      esquema: fechasSchema,
      ayudas: {
        fechaPrevista: "Día previsto, con la forma AAAA-MM-DD, o null para quitarlo.",
        fechaRealizacion: "Día de realización, con la forma AAAA-MM-DD, o null para quitarlo.",
        motivo: MOTIVO,
      },
    },
    ejemplo: {
      ruta: { id: "12" },
      cuerpo: { fechaPrevista: "2027-03-01", motivo: "Se retrasa la entrega." },
    },
    siguientes: ["ver-tarea"],
    ofrecida: puede("fechas"),
  }),
  declarar({
    nombre: "cambiar-personas",
    explicacion: "Cambia quién pide y quién resuelve la tarea.",
    cuando:
      "Cuando se asigna la tarea o cambia quién la pide. Cada lista que se envía sustituye a la anterior.",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "PUT",
    ruta: "/api/tareas/:id/personas",
    enRuta: TAREA,
    cuerpo: {
      esquema: personasTareaSchema,
      ayudas: {
        solicitantes: `${AYUDA_SOLICITANTES} Al menos uno.`,
        resolutores: AYUDA_RESOLUTORES,
      },
    },
    ejemplo: { ruta: { id: "12" }, cuerpo: { resolutores: ["Persona Prueba03"] } },
    siguientes: ["ver-tarea"],
    ofrecida: puede("personas"),
  }),
  declarar({
    nombre: "pasar-a-prueba",
    explicacion: "Pasa una tarea de «En desarrollo» a «Para prueba».",
    cuando:
      "Cuando la versión ya está instalada y la ronda tiene al menos una PR vinculada. Se guarda la versión que se prueba.",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas/:id/mover",
    enRuta: TAREA,
    cuerpo: {
      esquema: moverSchema,
      ayudas: { a: "Columna de destino." },
      // El único paso que se hace así viene de la tabla de pasos, no de aquí.
      restringe: { a: { valores: PASOS.filter((p) => p.via === "mover").map((p) => p.a) } },
    },
    ejemplo: { ruta: { id: "12" }, cuerpo: { a: "prueba" } },
    siguientes: ["ver-tarea", "enviar-ficha"],
    ofrecida: puede("mover"),
  }),
  declarar({
    nombre: "recolocar-tarea",
    explicacion:
      "Mueve una tarea a otra columna sin seguir los pasos normales, salvo a «Aprobadas» o «Rechazadas».",
    cuando:
      "Solo la administración general y en su nombre, para corregir una tarea mal colocada. No exige lo del paso normal: avisa de lo que falta.",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas/:id/recolocar",
    enRuta: TAREA,
    cuerpo: {
      esquema: recolocarSchema,
      ayudas: { ...DESTINOS_DEL_MOVIMIENTO_LIBRE, a: "Columna de destino." },
      restringe: {
        a: {
          valores: COLUMNAS.filter((c) => !(RESULTADOS_FICHA as readonly string[]).includes(c)),
        },
      },
    },
    ejemplo: {
      ruta: { id: "12" },
      cuerpo: {
        de: "backlog",
        a: "planificada",
        motivo: "Se había quedado en la columna equivocada.",
      },
    },
    siguientes: ["ver-tarea"],
    ofrecida: puede("recolocar"),
  }),
  declarar({
    nombre: "recolocar-a-resolucion",
    explicacion: "Mueve una tarea a «Aprobadas» o «Rechazadas» sin pasar por la ficha de prueba.",
    cuando:
      "Solo la administración general y en su nombre, cuando la prueba se hizo fuera de la ficha. Pide el «sí» fuerte de la persona. Aprobar así deja constancia de que no hay ficha.",
    parte: "aprobar",
    nivel: "cambiar",
    confirmacionFuerte: true,
    metodo: "POST",
    ruta: "/api/tareas/:id/recolocar",
    enRuta: TAREA,
    cuerpo: {
      esquema: recolocarSchema,
      ayudas: { ...DESTINOS_DEL_MOVIMIENTO_LIBRE, a: "«aprobada» o «rechazada»." },
      restringe: { a: { valores: [...RESULTADOS_FICHA] } },
    },
    ejemplo: {
      ruta: { id: "12" },
      cuerpo: { de: "prueba", a: "aprobada", motivo: "Se probó en persona, sin ficha." },
    },
    siguientes: ["ver-tarea"],
    ofrecida: puede("recolocar"),
  }),
  declarar({
    nombre: "enviar-ficha",
    explicacion: "Aprueba o rechaza una tarea que está «Para prueba», con su ficha de prueba.",
    cuando:
      "Quien propuso la tarea, o la administración general, después de probarla. Para rechazar hay que decir qué está mal. Aprobar pide una PR vinculada en la ronda. Pide el «sí» fuerte de la persona y no se hace en «Ver como» ni en «Actuar como».",
    parte: "aprobar",
    nivel: "cambiar",
    confirmacionFuerte: true,
    metodo: "POST",
    ruta: "/api/tareas/:id/ficha",
    enRuta: TAREA,
    cuerpo: {
      esquema: fichaSchema,
      ayudas: {
        ronda: "Número de la ronda que se ha probado: si ya no es la actual, no se guarda.",
        resultado: "«aprobada» o «rechazada».",
        probado: "Qué se ha probado.",
        mal: "Qué está mal; obligatorio al rechazar.",
      },
    },
    ejemplo: {
      ruta: { id: "12" },
      cuerpo: {
        ronda: 1,
        resultado: "aprobada",
        probado: "Probé el filtro con tres estados y funciona.",
      },
    },
    siguientes: ["ver-tarea"],
    ofrecida: puede("enviarFicha"),
  }),
  declarar({
    nombre: "comentar-tarea",
    explicacion: "Añade un comentario a una tarea.",
    cuando: "Para dejar constancia de algo o responder a otra persona, sin cambiar la tarea.",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas/:id/comentarios",
    enRuta: TAREA,
    cuerpo: { esquema: comentarioSchema, ayudas: { texto: "El comentario." } },
    ejemplo: {
      ruta: { id: "12" },
      cuerpo: { texto: "Falta decidir si el filtro recuerda la última elección." },
    },
    siguientes: ["ver-tarea"],
    ofrecida: puede("comentar"),
  }),
  declarar({
    nombre: "subir-pantallazo",
    explicacion: "Adjunta una imagen a la tarea.",
    cuando:
      "Para enseñar lo que se pide o lo que falla. En «Para prueba» va a la ronda en curso; en las demás columnas abiertas, a la propuesta.",
    parte: "tareas",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas/:id/pantallazos",
    enRuta: TAREA,
    consulta: {
      esquema: consultaPantallazoSchema,
      ayudas: {
        ronda:
          "«propuesta» o el número de la ronda de prueba a la que cree que va; si no coincide con lo que toca ahora, no se sube.",
      },
    },
    archivo: {
      ayuda: "La imagen, como cuerpo de la petición, con su tipo de medios.",
      maximo: PANTALLAZO_MAX_BYTES,
      tipos: TIPOS_PANTALLAZO,
    },
    ejemplo: { ruta: { id: "12" }, archivo: { nombre: "captura.png", tipo: "image/png" } },
    siguientes: ["ver-tarea"],
    ofrecida: puede("subirPantallazo"),
  }),
  declarar({
    nombre: "ver-pantallazo",
    explicacion: "Descarga la imagen de un pantallazo.",
    cuando: "Cuando necesita ver lo que enseña un pantallazo de la tarea.",
    parte: "tareas",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/tareas/:id/pantallazos/:pid",
    devuelve: TIPOS_PANTALLAZO,
    enRuta: {
      ...TAREA,
      pid: { tipo: "entero", ayuda: "Número del pantallazo, tal como lo da la tarea." },
    },
    ejemplo: { ruta: { id: "12", pid: "3" } },
    siguientes: ["ver-tarea"],
    ofrecida: puede("ver"),
  }),
  declarar({
    nombre: "retirar-pantallazo",
    explicacion: "Retira un pantallazo subido por error: su fichero se borra.",
    cuando:
      "Solo la administración general y en su nombre. No se puede deshacer. Pide el «sí» fuerte de la persona.",
    parte: "tareas",
    nivel: "cambiar",
    confirmacionFuerte: true,
    metodo: "POST",
    ruta: "/api/tareas/:id/pantallazos/:pid/retirar",
    enRuta: {
      ...TAREA,
      pid: { tipo: "entero", ayuda: "Número del pantallazo, tal como lo da la tarea." },
    },
    cuerpo: { esquema: retirarPantallazoSchema, ayudas: { motivo: MOTIVO } },
    ejemplo: {
      ruta: { id: "12", pid: "3" },
      cuerpo: { motivo: "Se veían datos que no debían verse." },
    },
    siguientes: ["ver-tarea"],
    ofrecida: puede("retirarPantallazo"),
  }),
  declarar({
    nombre: "buscar-vinculos",
    explicacion: "Dice qué tareas y rondas cubre una issue o una PR.",
    cuando: "Cuando se parte del código y hay que saber a qué tarea corresponde.",
    parte: "vinculos",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/vinculos",
    consulta: {
      esquema: consultaVinculosSchema,
      ayudas: {
        repositorio: "Repositorio, con la forma propietario/repo.",
        numero: "Número de la issue o de la PR.",
        tipo: "«issue» o «pr».",
      },
    },
    ejemplo: { consulta: { repositorio: "org-ejemplo/repo-alfa", numero: "100", tipo: "issue" } },
    siguientes: ["ver-tarea"],
    ofrecida: puede("ver"),
  }),
  declarar({
    nombre: "vincular",
    explicacion: "Añade una issue o una PR a la ronda en curso de la tarea.",
    cuando:
      "La primera issue de una ronda pasa la tarea a «En desarrollo». Con `ronda` y `motivo`, añade un enlace olvidado a una ronda ya cerrada.",
    parte: "vinculos",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas/:id/vinculos",
    enRuta: TAREA,
    cuerpo: {
      esquema: vincularSchema,
      ayudas: {
        tipo: "«issue» o «pr».",
        numero: "Número de la issue o de la PR.",
        repositorio:
          "Repositorio, con la forma propietario/repo; sin él, el de la aplicación de la tarea.",
        commit: "Solo para PR: commit de unión (de 7 a 40 caracteres hexadecimales).",
        fechaUnion: "Solo para PR: fecha y hora de unión en ISO 8601.",
        ronda: "Solo para una ronda ya cerrada: su número. Va siempre junto a `motivo`.",
        motivo:
          "Solo para una ronda ya cerrada: por qué se añade tarde. Va siempre junto a `ronda`.",
      },
    },
    ejemplo: { ruta: { id: "12" }, cuerpo: { tipo: "issue", numero: 100 } },
    siguientes: ["ver-tarea", "pasar-a-prueba"],
    ofrecida: puede("vincular"),
  }),
  declarar({
    nombre: "completar-vinculo",
    explicacion: "Guarda el commit y la fecha de unión de una PR ya vinculada.",
    cuando:
      "Cuando la PR se ha unido y ya consta su commit o su fecha de unión en la ronda abierta.",
    parte: "vinculos",
    nivel: "cambiar",
    metodo: "PATCH",
    ruta: "/api/tareas/:id/vinculos/:vid",
    enRuta: {
      ...TAREA,
      vid: { tipo: "entero", ayuda: "Número del vínculo, tal como lo da la tarea en su ronda." },
    },
    cuerpo: {
      esquema: completarVinculoSchema,
      ayudas: {
        commit: "Commit de unión de la PR (de 7 a 40 caracteres hexadecimales).",
        fechaUnion: "Fecha y hora de unión de la PR en ISO 8601.",
      },
    },
    ejemplo: {
      ruta: { id: "12", vid: "3" },
      cuerpo: { commit: "a1b2c3d", fechaUnion: "2026-12-28T10:00:00.000Z" },
    },
    siguientes: ["ver-tarea", "pasar-a-prueba"],
    ofrecida: puede("vincular"),
  }),
  declarar({
    nombre: "desvincular",
    explicacion: "Quita una issue o una PR de la ronda en curso.",
    cuando:
      "Cuando se vinculó por error. La ronda no puede quedarse sin issue, ni sin PR estando «Para prueba».",
    parte: "vinculos",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/tareas/:id/vinculos/:vid/quitar",
    enRuta: {
      ...TAREA,
      vid: { tipo: "entero", ayuda: "Número del vínculo, tal como lo da la tarea en su ronda." },
    },
    cuerpo: { esquema: quitarVinculoSchema, ayudas: { motivo: MOTIVO } },
    ejemplo: { ruta: { id: "12", vid: "3" }, cuerpo: { motivo: "Era de otra tarea." } },
    siguientes: ["ver-tarea"],
    ofrecida: puede("vincular"),
  }),
  declarar({
    nombre: "ver-informe",
    explicacion:
      "Da el informe de lo hecho, lo que se está haciendo y lo que falta, con las cifras calculadas.",
    cuando: "Para saber cómo va el trabajo en un periodo. Sin fechas, son los últimos 30 días.",
    parte: "informes",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/informe",
    consulta: {
      esquema: consultaInformeSchema,
      ayudas: {
        desde: "Primer día del periodo, con la forma AAAA-MM-DD.",
        hasta: "Último día del periodo, con la forma AAAA-MM-DD; sin él, hoy.",
        aplicacion: "Claves de aplicación separadas por comas; sin ellas, todas las que usted ve.",
        nombres: "«true» incluye los nombres de quienes piden y resuelven.",
        trazabilidad: "«true» añade las issues y PR de cada tarea.",
      },
    },
    ejemplo: { consulta: { desde: "2026-12-01", hasta: "2026-12-31", aplicacion: "alfa" } },
    siguientes: ["listar-tareas"],
    ofrecida: puede("ver"),
  }),
  declarar({
    nombre: "listar-catalogos",
    explicacion:
      "Lista los catálogos de funciones que usted puede responder, con lo que lleva respondido.",
    cuando: "Para saber qué catálogos hay. Sin ninguno, la lista sale vacía.",
    parte: "catalogo",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/catalogos",
    ejemplo: {},
    siguientes: ["ver-catalogo"],
    ofrecida: cualquierPersona,
  }),
  declarar({
    nombre: "ver-catalogo",
    explicacion: "Enseña el cuestionario de un catálogo y lo que usted ya ha respondido.",
    cuando: "Antes de responder: para ver las funciones y las respuestas que faltan.",
    parte: "catalogo",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/catalogos/:aplicacion",
    enRuta: { aplicacion: APLICACION_CATALOGO },
    ejemplo: { ruta: { aplicacion: "alfa" } },
    siguientes: ["responder-funcion", "terminar-catalogo"],
    ofrecida: entraEnUnCatalogo,
  }),
  declarar({
    nombre: "responder-funcion",
    explicacion: "Guarda su decisión y su comentario sobre una función del catálogo.",
    cuando:
      "Una vez por función; repetirla con lo mismo no cambia nada. Sin decisión ni comentario, quita la respuesta.",
    parte: "catalogo",
    nivel: "cambiar",
    metodo: "PUT",
    ruta: "/api/catalogos/:aplicacion/respuestas/:funcionId",
    enRuta: {
      aplicacion: APLICACION_CATALOGO,
      funcionId: {
        tipo: "texto",
        ayuda: "Identificador de la función, tal como lo da el catálogo.",
        esquema: catalogoSchema.shape.funciones.element.shape.id,
      },
    },
    cuerpo: {
      esquema: guardarRespuestaSchema,
      ayudas: {
        decision: "La decisión, o null si solo comenta.",
        comentario: "Comentario libre; puede ir vacío.",
      },
    },
    ejemplo: {
      ruta: { aplicacion: "alfa", funcionId: "INV-001" },
      cuerpo: { decision: "queda", comentario: "Se usa cada semana." },
    },
    siguientes: ["ver-catalogo", "terminar-catalogo"],
    ofrecida: entraEnUnCatalogo,
  }),
  declarar({
    nombre: "terminar-catalogo",
    explicacion: "Marca o desmarca «He terminado» en un catálogo.",
    cuando: "Cuando ha respondido todo lo que quería responder.",
    parte: "catalogo",
    nivel: "cambiar",
    metodo: "PUT",
    ruta: "/api/catalogos/:aplicacion/terminado",
    enRuta: { aplicacion: APLICACION_CATALOGO },
    cuerpo: {
      esquema: terminadoSchema,
      ayudas: { terminado: "«true» lo marca como terminado; «false» lo desmarca." },
    },
    ejemplo: { ruta: { aplicacion: "alfa" }, cuerpo: { terminado: true } },
    siguientes: ["ver-catalogo"],
    ofrecida: entraEnUnCatalogo,
  }),
  declarar({
    nombre: "ver-resultados-catalogo",
    explicacion: "Da los resultados de un catálogo: progreso, cuentas por función y comentarios.",
    cuando: "Solo la administración general. Lleva lo que ha respondido cada persona.",
    parte: "catalogo",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/catalogos/:aplicacion/resultados",
    enRuta: { aplicacion: APLICACION_CATALOGO },
    ejemplo: { ruta: { aplicacion: "alfa" } },
    siguientes: ["exportar-resultados-catalogo"],
    ofrecida: administraUnCatalogo,
  }),
  declarar({
    nombre: "exportar-resultados-catalogo",
    explicacion: "Descarga los resultados de un catálogo en una hoja de cálculo.",
    cuando: "Solo la administración general. Una fila por persona y función respondida.",
    parte: "catalogo",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/catalogos/:aplicacion/resultados.xlsx",
    devuelve: [XLSX],
    enRuta: { aplicacion: APLICACION_CATALOGO },
    ejemplo: { ruta: { aplicacion: "alfa" } },
    siguientes: ["ver-resultados-catalogo"],
    ofrecida: administraUnCatalogo,
  }),
];

/** Todas las órdenes del tablero, para quien las ofrece y para la prueba que las sujeta. */
export const TODAS_LAS_ORDENES: Orden[] = DECLARACIONES.map((d) => d.orden);

/**
 * Lo que `identidad` puede hacer ahora. Viendo como otra persona («ver») solo se lee; actuando, lo mismo que ella
 * salvo lo que `reglas.ts` reserva a quien lo hace en nombre propio. Con el pase de un token, además, solo lo que sus
 * ámbitos permiten (`ambitos.ts`); las delicadas se ofrecen con `confirmacionFuerte: true` cuando el token tiene su
 * ámbito. Una orden solo nombra, como siguientes, las que también se ofrecen.
 */
export function ordenesDe(
  identidad: Identidad,
  aplicaciones: readonly Aplicacion[],
  catalogos: readonly string[],
): Ordenes {
  const contexto: Contexto = {
    actor: actorDePersona(identidad, aplicaciones),
    catalogos: catalogos.filter((clave) => entraEn(identidad, clave)).length,
  };
  const soloLectura = identidad.suplantacion?.modo === "ver";
  const ofrecidas = DECLARACIONES.filter(
    (d) =>
      !(soloLectura && d.orden.nivel === "cambiar") &&
      (!identidad.token || puedeConToken(identidad.token, d.orden)) &&
      d.ofrecida(contexto),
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

/** `GET /api/ordenes`: solo personas. Una máquina recibe 403 y sigue con lo suyo. */
export function registrarOrdenes(
  app: FastifyInstance,
  aplicaciones: readonly Aplicacion[],
  catalogos: readonly string[],
): void {
  app.get(RUTA_ORDENES, { config: { maquina: false } }, async (request): Promise<Ordenes> => {
    const identidad = request.identidad;
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    return ordenesDe(identidad, aplicaciones, catalogos);
  });
}
