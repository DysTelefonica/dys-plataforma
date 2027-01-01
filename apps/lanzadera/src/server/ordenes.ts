import {
  type Dato,
  type Ejemplo,
  type Nivel,
  type Orden,
  type Ordenes,
  RUTA_ORDENES,
  VERSION_ORDENES,
} from "@dys/identidad/ordenes";
import type { FastifyInstance } from "fastify";
import { CORREO_MAX, NOMBRE_MAX, TEXTO_MAX, USUARIO_RED_MAX } from "../shared/personas.js";
import { requerirTokenAdmin, responderError, type UsoTokens } from "./uso-tokens.js";

/*
 * Órdenes de personas y permisos que la Lanzadera ofrece a la línea de órdenes común (`GET /api/ordenes`, contrato
 * v1 de `@dys/identidad/ordenes`). Solo se responden a tokens personales de personas administradoras globales,
 * filtradas por los ámbitos efectivos del token. Todas las escrituras llevan `confirmacionFuerte: true` y quedan
 * pendientes de confirmación explícita en la campana de la Lanzadera.
 */

/** Comprueba si `ambitos` incluye el permiso pedido (`:cambiar` implica `:leer`). */
export function tieneAmbito(
  ambitos: readonly string[],
  aplicacion: string,
  parte: string,
  nivel: Nivel,
): boolean {
  return (
    ambitos.includes(`${aplicacion}.${parte}:cambiar`) ||
    (nivel === "leer" && ambitos.includes(`${aplicacion}.${parte}:leer`))
  );
}

type Declaracion = {
  orden: Orden;
  ofrecida: (ambitos: readonly string[]) => boolean;
};

type Entrada = {
  nombre: string;
  explicacion: string;
  cuando: string;
  parte: string;
  nivel: Nivel;
  confirmacionFuerte?: boolean;
  metodo: Orden["metodo"];
  ruta: string;
  datos?: Dato[];
  ejemplo?: { ruta?: Record<string, string>; consulta?: Record<string, string> } & Pick<
    Ejemplo,
    "cuerpo"
  >;
  siguientes: string[];
  ofrecida: (ambitos: readonly string[]) => boolean;
};

function declarar(e: Entrada): Declaracion {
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
      devuelve: ["application/json"],
      datos: e.datos ?? [],
      ejemplo: {
        ruta: e.ejemplo?.ruta ?? {},
        consulta: e.ejemplo?.consulta ?? {},
        ...(e.ejemplo?.cuerpo !== undefined ? { cuerpo: e.ejemplo.cuerpo } : {}),
      },
      siguientes: e.siguientes,
    },
  };
}

const ID_PERSONA: Dato = {
  nombre: "id",
  tipo: "entero",
  requerido: true,
  donde: "ruta",
  ayuda: "Identificador numérico de la persona en la Lanzadera.",
  limites: { minimo: 1 },
};

const ID_APLICACION: Dato = {
  nombre: "idAplicacion",
  tipo: "entero",
  requerido: true,
  donde: "ruta",
  ayuda:
    "Identificador numérico de la aplicación en el catálogo de permisos (se obtiene al consultar los permisos o las opciones de alta).",
  limites: { minimo: 1 },
};

const EJEMPLO_DATOS = {
  nombre: "Persona Ejemplo",
  matricula: "M-0001",
  usuarioRed: "uejemplo01",
  telefono: "910 000 001",
  movil: null,
  responsable: null,
  administrador: false,
  activado: true,
};

const DECLARACIONES: readonly Declaracion[] = [
  declarar({
    nombre: "listar-personas",
    explicacion:
      "Lista todas las personas registradas en la Lanzadera con su identificador, correo, estado y administración global.",
    cuando:
      "Cuando necesite localizar el identificador de una persona antes de consultar su ficha, sus datos o sus permisos.",
    parte: "datos",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/personas",
    siguientes: [
      "ver-ficha-persona",
      "ver-datos-persona",
      "ver-permisos-persona",
      "ver-opciones-alta",
    ],
    ofrecida: (a) =>
      tieneAmbito(a, "personas", "datos", "leer") ||
      tieneAmbito(a, "personas", "registro", "leer") ||
      tieneAmbito(a, "permisos", "aplicaciones", "leer") ||
      tieneAmbito(a, "permisos", "administracion-global", "leer"),
  }),
  declarar({
    nombre: "ver-ficha-persona",
    explicacion: "Consulta la ficha completa de solo lectura de una persona.",
    cuando:
      "Cuando ya conoce el identificador de la persona y necesita ver sus datos, estado, fechas y responsable.",
    parte: "datos",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/admin/personas/:id/ficha",
    datos: [ID_PERSONA],
    ejemplo: { ruta: { id: "1" } },
    siguientes: ["ver-datos-persona", "ver-permisos-persona"],
    ofrecida: (a) => tieneAmbito(a, "personas", "datos", "leer"),
  }),
  declarar({
    nombre: "ver-datos-persona",
    explicacion:
      "Consulta los datos editables actuales de una persona y la lista de responsables elegibles.",
    cuando:
      "Antes de solicitar una modificación de datos, activación o administración global: devuelve el bloque «anterior» exacto que exige la edición.",
    parte: "datos",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/admin/personas/:id/datos",
    datos: [ID_PERSONA],
    ejemplo: { ruta: { id: "1" } },
    siguientes: ["editar-datos-persona", "ver-ficha-persona"],
    ofrecida: (a) =>
      tieneAmbito(a, "personas", "datos", "leer") ||
      tieneAmbito(a, "personas", "registro", "leer") ||
      tieneAmbito(a, "permisos", "administracion-global", "leer"),
  }),
  declarar({
    nombre: "ver-permisos-persona",
    explicacion: "Consulta los permisos actuales de una persona en cada aplicación del catálogo.",
    cuando:
      "Para revisar a qué aplicaciones entra una persona y obtener los valores «anterior» antes de cambiar o quitar permisos.",
    parte: "aplicaciones",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/admin/personas/:id/permisos",
    datos: [ID_PERSONA],
    ejemplo: { ruta: { id: "1" } },
    siguientes: ["cambiar-permisos-persona", "quitar-permisos-persona"],
    ofrecida: (a) => tieneAmbito(a, "permisos", "aplicaciones", "leer"),
  }),
  declarar({
    nombre: "ver-opciones-alta",
    explicacion:
      "Devuelve el catálogo de aplicaciones disponibles para asignar permisos y las personas elegibles como responsables.",
    cuando:
      "Antes de solicitar el alta de una persona nueva cuando quiera conocer los identificadores de aplicaciones o los responsables válidos.",
    parte: "registro",
    nivel: "leer",
    metodo: "GET",
    ruta: "/api/admin/alta/opciones",
    siguientes: ["alta-persona"],
    ofrecida: (a) => tieneAmbito(a, "personas", "registro", "leer"),
  }),
  declarar({
    nombre: "alta-persona",
    explicacion:
      "Solicita el registro de una persona nueva en la Lanzadera y, si se indica, sus permisos iniciales.",
    cuando:
      "Cuando necesite dar de alta a una persona. Si incluye «permisos», el token necesita además «permisos.aplicaciones:cambiar». Queda pendiente de su confirmación en la campana de la Lanzadera.",
    parte: "registro",
    nivel: "cambiar",
    confirmacionFuerte: true,
    metodo: "POST",
    ruta: "/api/admin/personas",
    datos: [
      {
        nombre: "correo",
        tipo: "texto",
        requerido: true,
        donde: "cuerpo",
        ayuda:
          "Dirección de correo electrónico de la persona. Si esta instalación exige correo corporativo, el rechazo indica el formato esperado.",
        limites: { largoMax: CORREO_MAX },
      },
      {
        nombre: "nombre",
        tipo: "texto",
        requerido: true,
        donde: "cuerpo",
        ayuda: "Nombre y apellidos de la persona. No puede coincidir con los de otra persona.",
        limites: { largoMin: 1, largoMax: NOMBRE_MAX },
      },
      {
        nombre: "matricula",
        tipo: "texto",
        requerido: false,
        donde: "cuerpo",
        ayuda:
          "Matrícula de la persona. Obligatoria, salvo que ya figure en la Lanzadera de Access: entonces no se admite.",
        limites: { largoMax: TEXTO_MAX },
      },
      {
        nombre: "usuarioRed",
        tipo: "texto",
        requerido: false,
        donde: "cuerpo",
        ayuda:
          "Usuario de red corporativo. Obligatorio, salvo que la persona ya figure en la Lanzadera de Access: entonces no se admite.",
        limites: { largoMax: USUARIO_RED_MAX },
      },
      {
        nombre: "telefono",
        tipo: "texto",
        requerido: false,
        donde: "cuerpo",
        ayuda: "Teléfono fijo; puede omitirse o ir en null.",
        limites: { largoMax: TEXTO_MAX },
      },
      {
        nombre: "movil",
        tipo: "texto",
        requerido: false,
        donde: "cuerpo",
        ayuda: "Teléfono móvil; puede omitirse o ir en null.",
        limites: { largoMax: TEXTO_MAX },
      },
      {
        nombre: "responsable",
        tipo: "texto",
        requerido: false,
        donde: "cuerpo",
        ayuda:
          "Usuario de red de la persona responsable (entre las devueltas por «ver-opciones-alta»); puede omitirse o ir en null.",
        limites: { largoMax: USUARIO_RED_MAX },
      },
      {
        nombre: "permisos",
        tipo: "lista",
        requerido: false,
        donde: "cuerpo",
        ayuda:
          "Permisos iniciales por aplicación ({ idAplicacion, permisos }). Si incluye elementos, requiere también «permisos.aplicaciones:cambiar».",
        limites: { largoMax: 100 },
      },
    ],
    ejemplo: {
      cuerpo: {
        correo: "persona.ejemplo@ejemplo.invalid",
        nombre: "Persona Nueva Ejemplo",
        matricula: "M-0100",
        usuarioRed: "uejemplo100",
        telefono: "910 000 100",
      },
    },
    siguientes: ["listar-personas", "ver-ficha-persona", "ver-permisos-persona"],
    ofrecida: (a) => tieneAmbito(a, "personas", "registro", "cambiar"),
  }),
  declarar({
    nombre: "editar-datos-persona",
    explicacion:
      "Solicita modificar los datos, la activación o la condición de administración global de una persona.",
    cuando:
      "Tras consultar «ver-datos-persona». Cambiar campos de perfil requiere «personas.datos:cambiar»; cambiar «activado» requiere «personas.registro:cambiar»; cambiar «administrador» requiere «permisos.administracion-global:cambiar». Queda pendiente de su confirmación en la campana de la Lanzadera.",
    parte: "datos",
    nivel: "cambiar",
    confirmacionFuerte: true,
    metodo: "PUT",
    ruta: "/api/admin/personas/:id/datos",
    datos: [
      ID_PERSONA,
      {
        nombre: "anterior",
        tipo: "objeto",
        requerido: true,
        donde: "cuerpo",
        ayuda:
          "Bloque «datos» exacto devuelto por «ver-datos-persona»: si ha cambiado mientras tanto, no se tramita nada.",
        limites: {},
      },
      {
        nombre: "nuevo",
        tipo: "objeto",
        requerido: true,
        donde: "cuerpo",
        ayuda:
          "Bloque «datos» completo con los valores nuevos que desea solicitar (nombre, matricula, usuarioRed, telefono, movil, responsable, administrador y activado). «matricula» y «usuarioRed» no pueden quedar sin valor, aunque antes no lo tuvieran. «nuncaCaduca» se envía igual que en «anterior», o se omite en los dos: solo se cambia desde la ficha.",
        limites: {},
      },
    ],
    ejemplo: {
      ruta: { id: "1" },
      cuerpo: {
        anterior: EJEMPLO_DATOS,
        nuevo: { ...EJEMPLO_DATOS, telefono: "910 000 200" },
      },
    },
    siguientes: ["ver-datos-persona", "ver-ficha-persona"],
    ofrecida: (a) =>
      tieneAmbito(a, "personas", "datos", "cambiar") ||
      tieneAmbito(a, "personas", "registro", "cambiar") ||
      tieneAmbito(a, "permisos", "administracion-global", "cambiar"),
  }),
  declarar({
    nombre: "cambiar-permisos-persona",
    explicacion:
      "Solicita guardar o actualizar los permisos de una persona en una aplicación concreta.",
    cuando:
      "Tras consultar «ver-permisos-persona». Debe marcar al menos un permiso en «nuevo». Queda pendiente de su confirmación en la campana de la Lanzadera.",
    parte: "aplicaciones",
    nivel: "cambiar",
    confirmacionFuerte: true,
    metodo: "PUT",
    ruta: "/api/admin/personas/:id/permisos/:idAplicacion",
    datos: [
      ID_PERSONA,
      ID_APLICACION,
      {
        nombre: "anterior",
        tipo: "objeto",
        requerido: true,
        donde: "cuerpo",
        ayuda:
          "Valores legacy exactos devueltos por «ver-permisos-persona» para esa aplicación, o null si no tenía fila.",
        limites: {},
      },
      {
        nombre: "nuevo",
        tipo: "objeto",
        requerido: true,
        donde: "cuerpo",
        ayuda:
          "Objeto con los seis indicadores booleanos (EsUsuarioAdministrador, EsUsuarioCalidad, EsUsuarioEconomia, EsUsuarioSecretaria, EsUsuarioTecnico y EsUsuarioCalidadAvisos), al menos uno en true.",
        limites: {},
      },
    ],
    ejemplo: {
      ruta: { id: "1", idAplicacion: "19" },
      cuerpo: {
        anterior: null,
        nuevo: {
          EsUsuarioAdministrador: false,
          EsUsuarioCalidad: false,
          EsUsuarioEconomia: false,
          EsUsuarioSecretaria: false,
          EsUsuarioTecnico: true,
          EsUsuarioCalidadAvisos: false,
        },
      },
    },
    siguientes: ["ver-permisos-persona"],
    ofrecida: (a) => tieneAmbito(a, "permisos", "aplicaciones", "cambiar"),
  }),
  declarar({
    nombre: "quitar-permisos-persona",
    explicacion: "Solicita retirar todos los permisos de una persona en una aplicación concreta.",
    cuando:
      "Tras consultar «ver-permisos-persona», cuando desee dejar a la persona sin acceso a esa aplicación. Queda pendiente de su confirmación en la campana de la Lanzadera.",
    parte: "aplicaciones",
    nivel: "cambiar",
    confirmacionFuerte: true,
    metodo: "DELETE",
    ruta: "/api/admin/personas/:id/permisos/:idAplicacion",
    datos: [
      ID_PERSONA,
      ID_APLICACION,
      {
        nombre: "anterior",
        tipo: "objeto",
        requerido: true,
        donde: "cuerpo",
        ayuda: "Valores legacy exactos devueltos por «ver-permisos-persona» para esa aplicación.",
        limites: {},
      },
    ],
    ejemplo: {
      ruta: { id: "1", idAplicacion: "19" },
      cuerpo: {
        anterior: {
          EsUsuarioAdministrador: "No",
          EsUsuarioCalidad: "No",
          EsUsuarioEconomia: "No",
          EsUsuarioSecretaria: "No",
          EsUsuarioTecnico: "Sí",
          EsUsuarioSinAcceso: "No",
          EsUsuarioCalidadAvisos: "No",
        },
      },
    },
    siguientes: ["ver-permisos-persona"],
    ofrecida: (a) => tieneAmbito(a, "permisos", "aplicaciones", "cambiar"),
  }),
];

/** Todas las órdenes declaradas por la Lanzadera. */
export const TODAS_LAS_ORDENES: readonly Orden[] = DECLARACIONES.map((d) => d.orden);

/** Las órdenes de la Lanzadera que un token con `ambitos` puede descubrir ahora. */
export function ordenesDe(ambitos: readonly string[]): Ordenes {
  const ofrecidas = DECLARACIONES.filter((d) => d.ofrecida(ambitos)).map((d) => d.orden);
  const nombres = new Set(ofrecidas.map((o) => o.nombre));
  return {
    version: VERSION_ORDENES,
    ordenes: ofrecidas.map((o) => ({
      ...o,
      siguientes: o.siguientes.filter((s) => nombres.has(s)),
    })),
  };
}

/** `GET /api/ordenes`: solo tokens personales de personas administradoras globales. */
export function registrarOrdenes(app: FastifyInstance, uso: UsoTokens): void {
  if (!uso.activo) return;
  app.get(RUTA_ORDENES, async (request, reply): Promise<Ordenes | undefined> => {
    reply.header("Cache-Control", "no-store");
    if (request.tokenValor === null) {
      await responderError(request, reply, { codigo: "token_necesario" });
      return undefined;
    }
    const token = await requerirTokenAdmin(uso, request, reply);
    if (!token) return undefined;
    return ordenesDe(token.ambitos);
  });
}
