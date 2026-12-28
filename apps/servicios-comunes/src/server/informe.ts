import { type Kysely, sql } from "kysely";
import {
  type Cifras,
  type Informe,
  type Semana,
  type TareaInforme,
  VERSION_INFORME,
} from "../shared/informe.js";
import { type Columna, codigoTarea, urlVinculo } from "../shared/tablero.js";
import type { Database } from "./db.js";

/*
 * Las cifras del informe, calculadas una sola vez aquí. `construirInforme` es una función pura sobre filas ya
 * leídas: no consulta la base ni el reloj, así que las fronteras de día y de semana se prueban con datos.
 */

const HUSO = "Europe/Madrid";
const DIA_MS = 86_400_000;

const aMs = (dia: string) => Date.parse(`${dia}T00:00:00Z`);
const deMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const sumarDias = (dia: string, n: number): string => deMs(aMs(dia) + n * DIA_MS);
export const diasEntre = (desde: string, hasta: string): number =>
  Math.round((aMs(hasta) - aMs(desde)) / DIA_MS);
/** El lunes de la semana del día dado. */
const lunesDe = (dia: string): string => {
  const diaSemana = new Date(aMs(dia)).getUTCDay(); // 0 domingo … 6 sábado
  return sumarDias(dia, -((diaSemana + 6) % 7));
};

const ABIERTAS: readonly Columna[] = ["desarrollo", "prueba", "rechazada"];

export type TareaCalculo = {
  id: number;
  aplicacion: string;
  titulo: string;
  columna: Columna;
  ronda: number | null;
  rondas: number;
  creada: string;
  fechaPrevista: string | null;
  fechaRealizacion: string | null;
  /** El día del último ingreso en «Aprobadas» (ficha o salto), solo mientras está en ellas; si no, `null`. */
  aprobada: string | null;
  /** Aprobada con un salto, sin ficha aprobada en su última ronda. */
  aprobadaSinFicha: boolean;
  /** El día del último ingreso en «Descartadas», solo mientras está en ellas; si no, `null`. */
  descartada: string | null;
  solicitantes: string[];
  resolutores: string[];
  vinculos: { ronda: number; tipo: "issue" | "pr"; repositorio: string; numero: number }[];
};

export type EntradaInforme = {
  tareas: readonly TareaCalculo[];
  aplicaciones: readonly { clave: string; nombre: string }[];
  desde: string;
  hasta: string;
  hoy: string;
  generadoEn: string;
  nombres: boolean;
  trazabilidad: boolean;
};

const cerrada = (t: TareaCalculo) => t.columna === "aprobada" || t.columna === "descartada";
const enPeriodo = (dia: string | null, desde: string, hasta: string) =>
  dia !== null && dia >= desde && dia <= hasta;

const vacias = (): Cifras => ({
  hechas: 0,
  enCurso: 0,
  planificadas: 0,
  propuestas: 0,
  retrasadas: 0,
  hechasSinFicha: 0,
});

export function construirInforme(e: EntradaInforme): Informe {
  const { desde, hasta, hoy } = e;
  const nombreDe = new Map(e.aplicaciones.map((a) => [a.clave, a.nombre]));
  const tareas = [...e.tareas].sort((x, y) => x.id - y.id);
  const retrasada = (t: TareaCalculo) =>
    !cerrada(t) && t.fechaPrevista !== null && t.fechaPrevista < hoy;

  const item = (t: TareaCalculo): TareaInforme => {
    const atraso = retrasada(t) ? diasEntre(t.fechaPrevista as string, hoy) : 0;
    return {
      id: t.id,
      codigo: codigoTarea(t.id),
      aplicacion: t.aplicacion,
      aplicacionNombre: nombreDe.get(t.aplicacion) ?? t.aplicacion,
      titulo: t.titulo,
      columna: t.columna,
      ronda: t.ronda,
      rondas: t.rondas,
      creadaEn: t.creada,
      fechaPrevista: t.fechaPrevista,
      fechaRealizacion: t.fechaRealizacion,
      fechaAprobacion: t.aprobada,
      aprobadaSinFicha: t.aprobadaSinFicha,
      fechaDescarte: t.descartada,
      retrasada: retrasada(t),
      diasRetraso: atraso,
      solicitantes: e.nombres ? t.solicitantes : null,
      resolutores: e.nombres ? t.resolutores : null,
      vinculos: e.trazabilidad
        ? t.vinculos.map((v) => ({ ...v, url: urlVinculo(v.tipo, v.repositorio, v.numero) }))
        : null,
    };
  };

  /** Suma una tarea a unas cifras: la misma regla para el resumen, cada aplicación y cada persona. */
  const contar = (c: Cifras, t: TareaCalculo) => {
    if (t.columna === "aprobada" && enPeriodo(t.aprobada, desde, hasta)) {
      c.hechas += 1;
      if (t.aprobadaSinFicha) c.hechasSinFicha += 1;
    } else if (ABIERTAS.includes(t.columna)) c.enCurso += 1;
    else if (t.columna === "planificada") c.planificadas += 1;
    else if (t.columna === "backlog") c.propuestas += 1;
    if (retrasada(t)) c.retrasadas += 1;
  };
  const cifrasDe = (lista: readonly TareaCalculo[]): Cifras => {
    const c = vacias();
    for (const t of lista) contar(c, t);
    return c;
  };

  const semanasDe = (lista: readonly TareaCalculo[]): Semana[] => {
    const semanas: Semana[] = [];
    for (let lunes = lunesDe(desde); lunes <= hasta; lunes = sumarDias(lunes, 7)) {
      // biome-ignore lint/complexity/useMathMinMax: son días en texto (AAAA-MM-DD), no números
      const ini = lunes < desde ? desde : lunes;
      const domingo = sumarDias(lunes, 6);
      // biome-ignore lint/complexity/useMathMinMax: son días en texto (AAAA-MM-DD), no números
      const fin = domingo > hasta ? hasta : domingo;
      const hastaFin = (campo: (t: TareaCalculo) => string | null) =>
        lista.filter((t) => {
          const dia = campo(t);
          return dia !== null && dia <= fin;
        }).length;
      const dentro = (campo: (t: TareaCalculo) => string | null) =>
        lista.filter((t) => enPeriodo(campo(t), ini, fin)).length;
      semanas.push({
        semana: lunes,
        creadas: dentro((t) => t.creada),
        aprobadas: dentro((t) => t.aprobada),
        descartadas: dentro((t) => t.descartada),
        pendientes:
          hastaFin((t) => t.creada) - hastaFin((t) => t.aprobada) - hastaFin((t) => t.descartada),
      });
    }
    return semanas;
  };

  const porPersona = (campo: "solicitantes" | "resolutores") => {
    const grupos = new Map<string, { nombre: string } & Cifras>();
    for (const t of tareas) {
      for (const nombre of t[campo]) {
        const clave = nombre.toLocaleLowerCase("es");
        let grupo = grupos.get(clave);
        if (!grupo) {
          grupo = { nombre, ...vacias() };
          grupos.set(clave, grupo);
        }
        contar(grupo, t);
      }
    }
    return [...grupos.values()].sort((x, y) => x.nombre.localeCompare(y.nombre, "es"));
  };

  const hechas = tareas
    .filter((t) => t.columna === "aprobada" && enPeriodo(t.aprobada, desde, hasta))
    .sort((x, y) => (y.aprobada as string).localeCompare(x.aprobada as string) || y.id - x.id);
  const orden = (c: Columna) => ABIERTAS.indexOf(c);
  const enCurso = tareas
    .filter((t) => ABIERTAS.includes(t.columna))
    .sort((x, y) => orden(x.columna) - orden(y.columna) || x.id - y.id);
  const sinFecha = "9999-12-31";
  const planificadas = tareas
    .filter((t) => t.columna === "planificada")
    .sort(
      (x, y) =>
        (x.fechaPrevista ?? sinFecha).localeCompare(y.fechaPrevista ?? sinFecha) || x.id - y.id,
    );
  const propuestas = tareas.filter((t) => t.columna === "backlog"); // ya por id: las más antiguas primero
  const atrasadas = tareas
    .filter(retrasada)
    .sort(
      (x, y) => (x.fechaPrevista as string).localeCompare(y.fechaPrevista as string) || x.id - y.id,
    );

  return {
    version: VERSION_INFORME,
    generadoEn: e.generadoEn,
    hoy,
    periodo: { desde, hasta },
    aplicaciones: e.aplicaciones.map(({ clave, nombre }) => ({ clave, nombre })),
    nombresIncluidos: e.nombres,
    trazabilidadIncluida: e.trazabilidad,
    resumen: {
      ...cifrasDe(tareas),
      total: tareas.length,
      descartadas: tareas.filter((t) => enPeriodo(t.descartada, desde, hasta)).length,
      creadas: tareas.filter((t) => enPeriodo(t.creada, desde, hasta)).length,
      sinAsignar: tareas.filter((t) => !cerrada(t) && t.resolutores.length === 0).length,
    },
    hecho: hechas.map(item),
    enCurso: enCurso.map(item),
    loQueFalta: { planificadas: planificadas.map(item), propuestas: propuestas.map(item) },
    retrasadas: atrasadas.map(item),
    semanas: semanasDe(tareas),
    porAplicacion: e.aplicaciones.map(({ clave, nombre }) => {
      const suyas = tareas.filter((t) => t.aplicacion === clave);
      return {
        clave,
        nombre,
        ...cifrasDe(suyas),
        total: suyas.length,
        descartadas: suyas.filter((t) => enPeriodo(t.descartada, desde, hasta)).length,
        semanas: semanasDe(suyas),
      };
    }),
    porSolicitante: e.nombres ? porPersona("solicitantes") : null,
    porResolutor: e.nombres ? porPersona("resolutores") : null,
  };
}

/** Las tareas de las aplicaciones dadas, con las fechas ya en días de Madrid, listas para `construirInforme`. */
export async function leerTareasInforme(
  db: Kysely<Database>,
  claves: readonly string[],
  trazabilidad: boolean,
): Promise<TareaCalculo[]> {
  if (claves.length === 0) return [];
  const filas = await db
    .selectFrom("desarrollo.tareas as t")
    .select((eb) => [
      "t.id",
      "t.aplicacion",
      "t.titulo",
      "t.columna",
      "t.solicitantes",
      "t.resolutores",
      sql<string>`to_char(t.creada_en at time zone ${HUSO}, 'YYYY-MM-DD')`.as("creada"),
      sql<string | null>`t.fecha_prevista::text`.as("fecha_prevista"),
      sql<string | null>`t.fecha_realizacion::text`.as("fecha_realizacion"),
      eb
        .selectFrom("desarrollo.rondas as r")
        .select(sql<number | null>`max(r.numero)`.as("n"))
        .whereRef("r.tarea_id", "=", "t.id")
        .as("ronda"),
      eb
        .selectFrom("desarrollo.rondas as r")
        .select(sql<number>`count(*)::int`.as("n"))
        .whereRef("r.tarea_id", "=", "t.id")
        .as("rondas"),
      // El último ingreso en la columna: por ficha aprobada o por salto, el más reciente.
      sql<string | null>`to_char((
        select max(x.momento) from (
          select r.ficha_en as momento from desarrollo.rondas r
            where r.tarea_id = t.id and r.ficha_resultado = 'aprobada'
          union all
          select m.momento from desarrollo.movimientos m
            where m.tarea_id = t.id and m.tipo = 'recolocar' and m.a = 'aprobada'
        ) x) at time zone ${HUSO}, 'YYYY-MM-DD')`.as("aprobada"),
      sql<string | null>`to_char((
        select max(m.momento) from desarrollo.movimientos m
          where m.tarea_id = t.id and m.tipo in ('descartar', 'recolocar') and m.a = 'descartada'
        ) at time zone ${HUSO}, 'YYYY-MM-DD')`.as("descartada"),
      eb
        .selectFrom("desarrollo.rondas as r")
        .select("r.ficha_resultado")
        .whereRef("r.tarea_id", "=", "t.id")
        .orderBy("r.numero", "desc")
        .limit(1)
        .as("ultima_ficha"),
    ])
    .where("t.aplicacion", "in", [...claves])
    .execute();

  const vinculos = new Map<number, TareaCalculo["vinculos"]>();
  if (trazabilidad && filas.length > 0) {
    const lista = await db
      .selectFrom("desarrollo.vinculos")
      .select(["tarea_id", "ronda", "tipo", "repositorio", "numero"])
      .where(
        "tarea_id",
        "in",
        filas.map((f) => f.id),
      )
      .orderBy("ronda")
      .orderBy("id")
      .execute();
    for (const v of lista) {
      const suyos = vinculos.get(v.tarea_id) ?? [];
      suyos.push({ ronda: v.ronda, tipo: v.tipo, repositorio: v.repositorio, numero: v.numero });
      vinculos.set(v.tarea_id, suyos);
    }
  }

  return filas.map((f) => ({
    id: f.id,
    aplicacion: f.aplicacion,
    titulo: f.titulo,
    columna: f.columna,
    ronda: f.ronda === null ? null : Number(f.ronda),
    rondas: Number(f.rondas),
    creada: f.creada,
    fechaPrevista: f.fecha_prevista,
    fechaRealizacion: f.fecha_realizacion,
    aprobada: f.columna === "aprobada" ? f.aprobada : null,
    aprobadaSinFicha: f.columna === "aprobada" && f.ultima_ficha !== "aprobada",
    descartada: f.columna === "descartada" ? f.descartada : null,
    solicitantes: f.solicitantes,
    resolutores: f.resolutores,
    vinculos: vinculos.get(f.id) ?? [],
  }));
}
