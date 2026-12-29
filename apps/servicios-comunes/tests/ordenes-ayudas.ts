import type { LightMyRequestResponse } from "fastify";
import type { Dato, Orden } from "../src/shared/ordenes.js";
import { atajos, type Banco, JPEG, PNG, type Quien } from "./tablero-ayudas.js";

/*
 * Lo que comparten las pruebas de `GET /api/ordenes`: la comprobación de cobertura (con una función pura, para poder
 * probarla con entradas pequeñas), los perfiles de persona, el estado que necesita cada orden para poder ejecutarse y
 * el envío de su ejemplo y de sus variantes a la aplicación real.
 */

/** Las rutas de `/api` que ninguna orden cubre, y por qué. Sin motivo, no vale. */
export const EXCEPCIONES: Record<string, string> = {
  "GET /api/healthz": "La comprobación de salud la lee la puerta, no una persona.",
  "POST /api/token":
    "Es la entrada de los clientes máquina, con su secreto: el programa de las personas no la usa.",
  "GET /api/yo-maquina": "Dice quién es un cliente máquina: las órdenes son solo de personas.",
  "GET /api/me":
    "Dice quién es la persona y qué aplicaciones ve: el programa lo pregunta por su cuenta, no es una orden.",
  "GET /api/ordenes": "Es la propia declaración de las órdenes.",
  "GET /api/confirmaciones":
    "Lista las confirmaciones pendientes para la campana web de la Lanzadera: solo sesión web en nombre propio.",
  "GET /api/confirmaciones/:id":
    "Consulta el estado de una confirmación pendiente tras un 202: el programa la consulta por su cuenta.",
  "POST /api/confirmaciones/:id/confirmar":
    "Confirma una operación delicada desde la sesión web de la persona: nunca se ofrece como orden de CLI.",
  "POST /api/confirmaciones/:id/rechazar":
    "Rechaza una operación delicada desde la sesión web de la persona: nunca se ofrece como orden de CLI.",
};

/** Rutas que cubren varias órdenes a propósito, y cuántas: el movimiento libre pide una parte u otra según la columna. */
export const VARIAS_ORDENES: Record<string, number> = { "POST /api/tareas/:id/recolocar": 2 };

export type Declarada = Pick<Orden, "nombre" | "metodo" | "ruta" | "datos" | "siguientes">;

/** Todo lo que no cuadra entre las rutas reales, las órdenes y las excepciones; vacío si todo cuadra. */
export function problemasDeCobertura(entrada: {
  rutas: readonly string[];
  ordenes: readonly Declarada[];
  excepciones: Record<string, string>;
  varias: Record<string, number>;
}): string[] {
  const { ordenes, excepciones, varias } = entrada;
  const rutas = new Set(entrada.rutas.filter((r) => /^[A-Z]+ \/api(\/|$)/.test(r)));
  const problemas: string[] = [];
  const nombres = ordenes.map((o) => o.nombre);
  const clave = (o: Declarada) => `${o.metodo} ${o.ruta}`;

  for (const n of new Set(nombres.filter((n, i) => nombres.indexOf(n) !== i))) {
    problemas.push(`El nombre «${n}» está repetido.`);
  }
  const porRuta = new Map<string, string[]>();
  for (const o of ordenes) {
    for (const s of o.siguientes) {
      if (!nombres.includes(s))
        problemas.push(`La orden «${o.nombre}» nombra a «${s}», que no existe.`);
    }
    if (!rutas.has(clave(o))) {
      problemas.push(
        `La orden «${o.nombre}» apunta a ${clave(o)}, que no es una ruta del servidor.`,
      );
    }
    porRuta.set(clave(o), [...(porRuta.get(clave(o)) ?? []), o.nombre]);
    const enRuta = [...o.ruta.matchAll(/:(\w+)/g)].map((m) => m[1] as string).sort();
    const declarados = o.datos
      .filter((d) => d.donde === "ruta")
      .map((d) => d.nombre)
      .sort();
    if (enRuta.join() !== declarados.join()) {
      problemas.push(
        `La orden «${o.nombre}» declara como datos de la ruta [${declarados}] y la ruta tiene [${enRuta}].`,
      );
    }
  }
  for (const r of rutas) {
    const cubren = porRuta.get(r) ?? [];
    if (r in excepciones) {
      if (cubren.length > 0) {
        problemas.push(
          `La ruta ${r} está en las excepciones y la cubre «${cubren}»: sobra la excepción.`,
        );
      }
      continue;
    }
    const esperadas = varias[r] ?? 1;
    if (cubren.length === 0) problemas.push(`La ruta ${r} no tiene orden ni excepción.`);
    else if (cubren.length !== esperadas) {
      problemas.push(
        `La ruta ${r} la cubren ${cubren.length} órdenes (${cubren}) y debe cubrirla ${esperadas}.`,
      );
    }
  }
  for (const [r, motivo] of Object.entries(excepciones)) {
    if (!rutas.has(r)) problemas.push(`La excepción ${r} no es una ruta del servidor: sobra.`);
    if (motivo.trim() === "") problemas.push(`La excepción ${r} no dice su motivo.`);
  }
  for (const r of Object.keys(varias)) {
    if (!rutas.has(r))
      problemas.push(`La ruta ${r}, con varias órdenes, no es una ruta del servidor.`);
  }
  return problemas;
}

const ACTOR = { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09" };

export type Extra = { pase?: object; cabeceras?: Record<string, string> };
export type Perfil = {
  nombre: string;
  quien: Quien;
  extra?: Extra;
  /** Quién propone las tareas del escenario: la propia persona si puede, y si no la administración. */
  autor: Quien;
};

/** A una administración general no se la suplanta (el pase se rechaza): «ver» y «actuar» son siempre de un tramitador. */
export const PERFILES: Perfil[] = [
  { nombre: "administración general", quien: "admin", autor: "admin" },
  { nombre: "tramitador", quien: "alfa", autor: "alfa" },
  { nombre: "sin papel", quien: "sinPapel", autor: "admin" },
  { nombre: "solo catálogo", quien: "otroPermiso", autor: "admin" },
  {
    nombre: "tramitador visto en «ver»",
    quien: "alfa",
    autor: "alfa",
    extra: { pase: { suplantacion: { ...ACTOR, modo: "ver" } } },
  },
  {
    nombre: "tramitador en «actuar»",
    quien: "alfa",
    autor: "alfa",
    extra: {
      pase: { suplantacion: { ...ACTOR, modo: "actuar" } },
      cabeceras: { "x-confirmar-actuar": "1" },
    },
  },
];

type Contexto = { b: Banco; a: ReturnType<typeof atajos>; autor: Quien; orden: Orden };
type Escenario = (c: Contexto) => Promise<Record<string, string>>;

const conTarea: Escenario = async ({ a, autor }) => ({ id: String(await a.alta(autor)) });
const nada: Escenario = async () => ({});

async function enDesarrollo({ a, autor }: Contexto) {
  const id = await a.alta(autor);
  await a.planificar(id);
  await a.issue(id, 100);
  await a.pr(id, 200);
  return id;
}
async function enPrueba(c: Contexto) {
  const id = await enDesarrollo(c);
  await c.a.aPrueba(id);
  return id;
}
async function conPantallazo({ b, a, autor }: Contexto) {
  const id = await a.alta(autor);
  const res = await b.pedir("admin", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
    cabeceras: { "content-type": "image/png" },
  });
  if (res.statusCode !== 201) throw new Error(`pantallazo: ${res.statusCode} ${res.body}`);
  return { id: String(id), pid: String(res.json().id) };
}

/** El estado en que cada orden puede ejecutarse con su ejemplo; devuelve los números reales de la ruta. */
export const ESCENARIOS: Record<string, Escenario> = {
  "listar-tareas": async (c) => {
    await conTarea(c);
    return {};
  },
  "ver-version": nada,
  "ver-tarea": conTarea,
  "crear-tarea": nada,
  "editar-tarea": async ({ a, autor, orden }) => {
    const antes = (orden.ejemplo.cuerpo as { antes: object }).antes;
    return { id: String(await a.alta(autor, antes)) };
  },
  "planificar-tarea": conTarea,
  "descartar-tarea": conTarea,
  "cambiar-fechas": conTarea,
  "cambiar-personas": conTarea,
  "pasar-a-prueba": async (c) => ({ id: String(await enDesarrollo(c)) }),
  "recolocar-tarea": conTarea,
  "recolocar-a-resolucion": async (c) => ({ id: String(await enPrueba(c)) }),
  "enviar-ficha": async (c) => ({ id: String(await enPrueba(c)) }),
  "comentar-tarea": conTarea,
  "subir-pantallazo": conTarea,
  "ver-pantallazo": conPantallazo,
  "retirar-pantallazo": conPantallazo,
  "buscar-vinculos": nada,
  vincular: async ({ a, autor }) => {
    const id = await a.alta(autor);
    await a.planificar(id);
    return { id: String(id) };
  },
  "completar-vinculo": async (c) => {
    const id = await enDesarrollo(c);
    const vinculo = (await c.a.detalle(id)).rondas[0].prs[0].id;
    return { id: String(id), vid: String(vinculo) };
  },
  desvincular: async (c) => {
    const id = await enDesarrollo(c);
    const vinculo = (await c.a.detalle(id)).rondas[0].prs[0].id;
    return { id: String(id), vid: String(vinculo) };
  },
  "ver-informe": nada,
  "listar-catalogos": nada,
  "ver-catalogo": nada,
  "responder-funcion": nada,
  "terminar-catalogo": nada,
  "ver-resultados-catalogo": nada,
  "exportar-resultados-catalogo": nada,
};

/** Lo que se envía: los parámetros de la ruta, la consulta, el cuerpo y, si lo hay, el fichero (o `"ninguno"`). */
export type Envio = {
  ruta: Record<string, string>;
  consulta: Record<string, string>;
  cuerpo?: unknown;
  archivo?: { tipo: string } | "ninguno";
};

export const direccion = (orden: Orden, envio: Envio): string => {
  const ruta = orden.ruta.replace(/:(\w+)/g, (_, n: string) =>
    encodeURIComponent(envio.ruta[n] ?? `FALTA-${n}`),
  );
  const consulta = new URLSearchParams(envio.consulta).toString();
  return consulta ? `${ruta}?${consulta}` : ruta;
};

/** Prepara el estado de la orden y devuelve su ejemplo con los números reales de la ruta. */
export async function preparar(b: Banco, perfil: Perfil, orden: Orden): Promise<Envio> {
  const escenario = ESCENARIOS[orden.nombre];
  if (!escenario) throw new Error(`Falta el escenario de la orden «${orden.nombre}».`);
  const reales = await escenario({ b, a: atajos(b), autor: perfil.autor, orden });
  const { ruta, consulta, cuerpo, archivo } = orden.ejemplo;
  return {
    ruta: { ...ruta, ...reales },
    consulta: { ...consulta },
    ...(cuerpo !== undefined && { cuerpo: structuredClone(cuerpo) }),
    ...(archivo && { archivo: { tipo: archivo.tipo } }),
  };
}

export function enviar(
  b: Banco,
  perfil: Perfil,
  orden: Orden,
  envio: Envio,
): Promise<LightMyRequestResponse> {
  const url = direccion(orden, envio);
  if (orden.ejemplo.archivo) {
    const dado = envio.archivo ?? "ninguno";
    const tipo = dado === "ninguno" ? orden.ejemplo.archivo.tipo : dado.tipo;
    return b.pedir(
      perfil.quien,
      orden.metodo,
      url,
      dado === "ninguno" ? undefined : imagenDe(tipo),
      {
        ...perfil.extra,
        cabeceras: { ...perfil.extra?.cabeceras, "content-type": tipo },
      },
    );
  }
  return b.pedir(perfil.quien, orden.metodo, url, envio.cuerpo as object | undefined, perfil.extra);
}

const imagenDe = (tipo: string): Buffer => (tipo === "image/jpeg" ? JPEG : PNG);

export type Variante = { que: string; envio: Envio; esperados: number[] };

/** Lo que la orden dice de sus datos, llevado a la petición: cada una ha de ser rechazada por la ruta real. */
export function variantes(orden: Orden, base: Envio): Variante[] {
  const salida: Variante[] = [];
  const cambiar = (d: Dato, que: string, valor: unknown | undefined, esperados = [400]) => {
    const envio: Envio = {
      ...base,
      consulta: { ...base.consulta },
      ...(base.cuerpo !== undefined && { cuerpo: structuredClone(base.cuerpo) }),
    };
    if (d.donde === "archivo") {
      envio.archivo = valor === undefined ? "ninguno" : { tipo: String(valor) };
    } else {
      const sitio = (d.donde === "consulta" ? envio.consulta : envio.cuerpo) as Record<
        string,
        unknown
      >;
      if (valor === undefined) delete sitio[d.nombre];
      else sitio[d.nombre] = valor;
    }
    salida.push({ que: `${orden.nombre}: ${d.nombre} ${que}`, envio, esperados });
  };
  const enLista = (d: Dato, elementos: unknown[]) =>
    d.donde === "consulta" ? elementos.join(",") : elementos;

  for (const d of orden.datos.filter((x) => x.donde !== "ruta")) {
    const esperados = d.donde === "archivo" ? [400, 415] : [400];
    if (d.requerido) cambiar(d, "quitado", undefined, esperados);
    if (d.donde === "archivo") {
      cambiar(d, "de un tipo no admitido", "image/gif", esperados);
      continue;
    }
    const { limites, elemento } = d;
    if (d.tipo === "lista") {
      if (elemento?.valores) cambiar(d, "fuera de los valores cerrados", enLista(d, ["zzz"]));
      if (limites.largoMax !== undefined) {
        const sobran = Array.from({ length: limites.largoMax + 1 }, (_, i) => `Persona Prueba${i}`);
        cambiar(d, "con más elementos que el máximo", enLista(d, sobran));
      }
      if (elemento?.largoMax !== undefined) {
        cambiar(
          d,
          "con un elemento más largo que el máximo",
          enLista(d, ["x".repeat(elemento.largoMax + 1)]),
        );
      }
      continue;
    }
    if (limites.valores) cambiar(d, "fuera de los valores cerrados", "zzz");
    if (d.tipo === "texto" && limites.largoMax !== undefined) {
      cambiar(d, "más largo que el máximo", "x".repeat(limites.largoMax + 1));
    }
    if (d.tipo === "entero" && limites.maximo !== undefined) {
      cambiar(
        d,
        "por encima del máximo",
        d.donde === "consulta" ? String(limites.maximo + 1) : limites.maximo + 1,
      );
    }
    if (d.tipo === "entero" && limites.minimo !== undefined) {
      cambiar(d, "por debajo del mínimo", limites.minimo - 1);
    }
  }
  return salida;
}
