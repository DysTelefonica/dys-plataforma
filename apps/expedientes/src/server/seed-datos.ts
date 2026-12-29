import { type Insertable, type Kysely, sql } from "kysely";
import type { EstadoTitulo } from "../shared/estados.js";
import type { Perfil as PerfilUsuario } from "../shared/perfil.js";
import type { Database } from "./db.js";
import { ajustarIdentidades } from "./identidades.js";
import type { LegacyTables } from "./legacy-types.js";
import {
  CPVS,
  DESTINOS,
  EJERCITOS,
  ESTADO_TITULO_A_IDESTADO,
  ESTADOS,
  GRADOS,
  HITOS,
  LUGARES,
  OBJETOS,
  OFICINAS,
  ORGANOS,
  PECAL,
  PERIODOS_FACTURACION,
  SISTEMAS,
  SUMINISTRADORES,
} from "./seed-catalogos.js";

/** Las listas de «Mis tareas» se calculan respecto a esta fecha: la semilla es estable en el tiempo. */
export const FECHA_REFERENCIA = "2026-12-14";
const SEMILLA = 20261214;
const ESQUEMA = "expedientes_legacy";

type Fila<K extends keyof LegacyTables> = Insertable<LegacyTables[K]>;
type Expediente = Fila<"expedientes_legacy.tbexpedientes">;
type SiNo = "Sí" | "No";

const MS_DIA = 86_400_000;
const BASE = Date.parse(`${FECHA_REFERENCIA}T00:00:00Z`);
/** Fecha ISO a `n` días de la de referencia (negativo = pasado). */
const dia = (n: number): string => new Date(BASE + n * MS_DIA).toISOString().slice(0, 10);
const redondear = (n: number): number => Math.round(n * 100) / 100;
/** `ActualizarCadenaPECAL` (`ExpedienteOperaciones.cls:1580-1620`): ordenada por PECAL y unida con «|». */
const cadenaPecal = (xs: readonly string[]): string =>
  [...xs]
    .sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }))
    .join("|")
    .slice(0, 255);

/** Los ids sintéticos de la Lanzadera empiezan aquí: un rango reservado que no choca con ningún id real. */
export const ID_LANZADERA_BASE = 900000;

/**
 * Personas ficticias: una por id de persona (1..16), neutras («Responsable 01», «Tramitadora 01»,
 * «Consulta 01»…). Son los responsables de los expedientes. El perfil de cada una sale de su orden:
 * las dos primeras son Responsable, las tres últimas Consulta y el resto Tramitación.
 */
const NUM_PERSONAS = 16;
const GRUPOS: readonly { perfil: PerfilUsuario; nombre: string; cuantas: number }[] = [
  { perfil: "Responsable", nombre: "Responsable", cuantas: 2 },
  { perfil: "Tramitación", nombre: "Tramitadora", cuantas: NUM_PERSONAS - 5 },
  { perfil: "Consulta", nombre: "Consulta", cuantas: 3 },
];
export const PERSONAS = GRUPOS.flatMap((g) =>
  Array.from({ length: g.cuantas }, (_, k) => ({
    perfil: g.perfil,
    nombre: `${g.nombre} ${String(k + 1).padStart(2, "0")}`,
  })),
).map((p, i) => ({
  id: i + 1,
  /** El id de la Lanzadera de la persona: el que el legacy guarda en sus columnas de responsables. */
  idLanzadera: ID_LANZADERA_BASE + i + 1,
  nombre: p.nombre,
  perfil: p.perfil,
  correo: `${p.nombre.replace(" ", "").toLowerCase()}@ejemplo.invalid`,
}));

function mulberry32(semilla: number): () => number {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Perfil =
  | "am"
  | "preoferta"
  | "oferta"
  | "adjudicada"
  | "enejecucion"
  | "engarantia"
  | "cerrado"
  | "perdida"
  | "desestimada"
  | "noaplica" // APLICAESTADO = 'No': estado «NoAPlica»
  | "sinestado" // expediente recién creado: ESTADO sin valor (NULL)
  | "w1" // Estado desconocido
  | "w1ruido" // desconocido pero con APLICAESTADO = 'No': no entra
  | "w2" // fin de contrato en los próximos 15 días
  | "w3" // algún hito en los próximos 15 días
  | "w4" // adjudicado sin contrato
  | "w4ruido" // ídem con APLICAESTADO = 'No': no entra
  | "w5" // adjudicado de TSOL sin CodS4H
  | "w6"; // oferta sin decidir desde hace 45 días o más

/** Cuántos expedientes de cada perfil: 10 acuerdos marco + 140 = 150. */
const PERFILES: readonly [Perfil, number][] = [
  ["preoferta", 1],
  ["oferta", 4],
  ["adjudicada", 2],
  ["enejecucion", 8],
  ["engarantia", 20],
  ["cerrado", 37],
  ["perdida", 7],
  ["desestimada", 10],
  ["noaplica", 6],
  ["sinestado", 2],
  ["w1", 6],
  ["w1ruido", 2],
  ["w2", 7],
  ["w3", 6],
  ["w4", 7],
  ["w4ruido", 2],
  ["w5", 5],
  ["w6", 8],
];
const NUM_AM = 10;
/** Los AM 1..6 tienen lotes (2, 3 o 4 según su id); los AM 7..10 no. */
const AM_CON_LOTES = 6;
const lotesDelAm = (am: number): number => (am <= AM_CON_LOTES ? 2 + (am % 3) : 0);

/** Fechas como días respecto a la de referencia. */
type Plan = {
  estado: EstadoTitulo | null;
  aplicaEstado: SiNo;
  pre?: number;
  inilic?: number;
  oferta?: number;
  adj?: number;
  firma?: number;
  ini?: number;
  fin?: number;
  fing?: number;
  perd?: number;
  des?: number;
  kind: "AM" | "C" | "B";
  conContrato: boolean;
  tsolSolo?: boolean;
  /** Sin CodS4H: solo los perfiles que lo necesitan. */
  sinS4h?: boolean;
  aplicaS4h: SiNo;
  hitoEn?: number;
};

/** Las tablas que se siembran (la web no usa ni puebla la caché `tbexpedientesconentidades`). */
export type DatosSemilla = {
  [K in keyof LegacyTables as K extends `${typeof ESQUEMA}.tbexpedientesconentidades`
    ? never
    : K extends `${typeof ESQUEMA}.${infer T}`
      ? T
      : never]: Fila<K>[];
};

export function generarDatos(): DatosSemilla {
  const rnd = mulberry32(SEMILLA);
  const entre = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const prob = (p: number) => rnd() < p;
  const elegir = <T>(xs: readonly T[]): T => {
    const x = xs[Math.floor(rnd() * xs.length)];
    if (x === undefined) throw new Error("lista vacía");
    return x;
  };
  /** Entre 1 y `max` elementos distintos, en orden aleatorio. */
  const muestra = <T>(xs: readonly T[], min: number, max: number): T[] => {
    const copia = [...xs];
    for (let i = copia.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [copia[i], copia[j]] = [copia[j] as T, copia[i] as T];
    }
    return copia.slice(0, entre(min, max));
  };

  const d: DatosSemilla = {
    tbestados: ESTADOS.map(([estado, descripcion], i) => ({
      idestado: i + 1,
      estado,
      descripcion,
    })),
    tborganoscontratacion: ORGANOS.map((organocontratacion, i) => ({
      idorganocontratacion: i + 1,
      organocontratacion,
      descripcion: null,
    })),
    tboficinasprograma: OFICINAS.map((oficinaprograma, i) => ({
      idoficinaprograma: i + 1,
      oficinaprograma,
      descripcion: null,
    })),
    tbejercitos: EJERCITOS.map((ejercito, i) => ({
      idejercito: i + 1,
      ejercito,
      descripcion: null,
    })),
    tbgradosclasificacion: GRADOS.map((gradoclasificacion, i) => ({
      idgradoclasificacion: i + 1,
      gradoclasificacion,
      descripcion: null,
    })),
    tbpecal: PECAL.map((pecal, i) => ({ idpecal: i + 1, pecal, descripcion: null })),
    tbcpv: CPVS.map(([cpv, descripcion], i) => ({ idcpv: i + 1, cpv, descripcion })),
    tblugaresejecucion: LUGARES.map((lugarejecucion, i) => ({
      idlugarejecucion: i + 1,
      lugarejecucion,
      descripcion: null,
    })),
    tbcomerciales: [],
    tbracs: [],
    tbsuministradores: [],
    tbjuridicas: [],
    tbresponsablesporrol: [],
    tbexpedientes: [],
    tbexpedientesanualidades: [],
    tbexpedienteshitos: [],
    tbexpedientesmodificados: [],
    tbexpedientessuministradores: [],
    tbexpedientesjuridicas: [],
    tbexpedientescomerciales: [],
    tbexpedientescpvs: [],
    tbexpedienteslugaresejecucion: [],
    tbexpedientespecal: [],
    tbexpedientesracs: [],
    tbexpedientesresponsables: [],
  };

  const personas = PERSONAS;

  // Roles: 1-2 administran, 3-6 calidad, 7-11 técnicos.
  const roles = [
    ...[1, 2].map((u) => [u, "Administrador"] as const),
    ...[3, 4, 5, 6].map((u) => [u, "Calidad"] as const),
    ...[7, 8, 9, 10, 11].map((u) => [u, "Técnico"] as const),
  ];
  d.tbresponsablesporrol = roles.map(([idusuario, rol], i) => ({
    idresponsableporrol: i + 1,
    idusuario: ID_LANZADERA_BASE + idusuario,
    rol,
  }));

  d.tbcomerciales = personas.slice(0, 10).map((p, i) => ({
    idcomercial: i + 1,
    comercial: p.nombre,
    descripcion: null,
  }));
  d.tbracs = personas.slice(4, 16).map((p, i) => ({
    idrac: i + 1,
    rac: p.nombre,
    correo: p.correo,
    descripcion: null,
  }));

  d.tbsuministradores = SUMINISTRADORES.map(([nombre, nemotecnico, ciudad], i) => ({
    idsuministrador: i + 1,
    nombre,
    cif: `A99${String(i + 1).padStart(6, "0")}`,
    descripcion: null,
    tramitadorahps: prob(0.2) ? "Sí" : "No",
    nemotecnico,
    direccion: `Polígono Industrial ${elegir(["La Dehesa", "El Cerro", "Las Salinas", "Los Olivos"])}, nave ${entre(1, 40)}`,
    cp: String(entre(1000, 52999)).padStart(5, "0"),
    ciudad,
    consorciopropio: nemotecnico === "UDIN" ? "Sí" : "No",
  }));
  // Una jurídica por suministrador y una filial más en algunos.
  const juridicasDe = new Map<number, number[]>();
  for (const s of d.tbsuministradores) {
    const idsuministrador = s.idsuministrador as number;
    for (const sufijo of idsuministrador % 3 === 0 ? ["", " (filial)"] : [""]) {
      const idjuridica = d.tbjuridicas.length + 1;
      d.tbjuridicas.push({
        idjuridica,
        juridica: `${s.nombre}${sufijo}`,
        descripcion: null,
        idsuministrador,
      });
      juridicasDe.set(idsuministrador, [...(juridicasDe.get(idsuministrador) ?? []), idjuridica]);
    }
  }

  // ---- Expedientes ----
  const perfiles: Perfil[] = PERFILES.flatMap(([p, n]) => Array<Perfil>(n).fill(p));
  for (let i = perfiles.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [perfiles[i], perfiles[j]] = [perfiles[j] as Perfil, perfiles[i] as Perfil];
  }
  // Jerarquía: los expedientes que siguen a los AM son sus lotes (ids consecutivos por AM).
  const lotesPorAm = new Map<number, number[]>();
  const amDeLote = new Map<number, number>();
  let siguienteLote = NUM_AM + 1;
  for (let am = 1; am <= NUM_AM; am++) {
    const ids = Array.from({ length: lotesDelAm(am) }, () => siguienteLote++);
    lotesPorAm.set(am, ids);
    for (const lote of ids) amDeLote.set(lote, am);
  }
  const secuencia: Perfil[] = [...Array<Perfil>(NUM_AM).fill("am"), ...perfiles];

  const planDe = (perfil: Perfil): Plan => {
    const garantia = (fin: number) => fin + (prob(0.5) ? 365 : 730);
    switch (perfil) {
      case "am": {
        const ini = -entre(500, 800);
        const fin = entre(40, 380);
        return base("Ejecución", { adj: ini - 30, ini, fin, fing: garantia(fin), kind: "AM" });
      }
      case "preoferta":
        return base("PreOferta", { pre: entre(-60, 90), kind: "C", conContrato: false });
      case "oferta": {
        const oferta = entre(-44, 60);
        return base("Oferta", { oferta, conContrato: false });
      }
      case "adjudicada": {
        const adj = -entre(3, 40);
        const firma = entre(5, 40);
        const ini = firma + entre(0, 10);
        const fin = Math.min(ini + entre(200, 330), 380);
        return base("Adjudicada", { adj, firma, ini, fin, fing: garantia(fin) });
      }
      case "enejecucion":
      case "w2":
      case "w3":
      case "w5": {
        const ini = -entre(60, 700);
        let fin = ini + entre(400, 1100);
        if (fin < 20) fin = entre(20, 200);
        if (fin > 380) fin = entre(60, 380);
        if (perfil === "w2") fin = entre(0, 14);
        return base("Ejecución", {
          adj: ini - entre(15, 40),
          ini,
          fin,
          fing: garantia(fin),
          ...(perfil === "w3" ? { hitoEn: entre(0, 14) } : {}),
          ...(perfil === "w5" ? { tsolSolo: true, sinS4h: true } : {}),
          ...(perfil === "enejecucion" && prob(0.07) ? { sinS4h: true, aplicaS4h: "No" } : {}),
        });
      }
      case "engarantia": {
        const fin = -entre(20, 380);
        const ini = fin - entre(300, 500);
        return base("Garantía", { adj: ini - entre(15, 40), ini, fin, fing: entre(15, 400) });
      }
      case "cerrado": {
        const fin = -entre(430, 600);
        const ini = fin - entre(200, 260);
        return base("Cerrado", { adj: ini - 20, ini, fin, fing: fin + 365 });
      }
      case "perdida":
        return base("Perdido", { oferta: -entre(100, 500), perd: 0, conContrato: false });
      case "desestimada":
        return base("Desestimado", { oferta: -entre(100, 500), des: 0, conContrato: false });
      case "noaplica":
        return base("NoAPlica", { pre: -entre(5, 300), conContrato: false, aplicaEstado: "No" });
      case "sinestado":
        return base(null, { conContrato: false });
      case "w1":
        return base("Desconocido", { pre: -entre(5, 300), conContrato: false });
      case "w1ruido":
        // Con APLICAESTADO = 'No' el legacy calcula «NoAPlica» (`GetESTADOCalculado`, FUNCIONES UTILES.bas:4887-4892).
        return base("NoAPlica", { pre: -entre(5, 300), conContrato: false, aplicaEstado: "No" });
      case "w4":
        return base("Adjudicada", { adj: -entre(10, 200), conContrato: false });
      case "w4ruido":
        return base("NoAPlica", { adj: -entre(10, 200), conContrato: false, aplicaEstado: "No" });
      case "w6":
        return base("Oferta", { oferta: -entre(45, 300), conContrato: false });
    }
  };
  /** Completa lo común y encadena las fechas previas a la que ya marca el perfil. */
  function base(estado: Plan["estado"], parcial: Partial<Plan>): Plan {
    const plan: Plan = {
      estado,
      aplicaEstado: "Sí",
      kind: prob(0.25) ? "B" : "C",
      conContrato: true,
      aplicaS4h: "Sí",
      ...parcial,
    };
    // Cadena de preoferta -> licitación -> oferta -> adjudicación hacia atrás desde la primera conocida.
    const primera = plan.adj ?? plan.oferta ?? plan.pre;
    if (plan.adj !== undefined && plan.oferta === undefined) plan.oferta = plan.adj - entre(30, 90);
    if (plan.oferta !== undefined && plan.inilic === undefined)
      plan.inilic = plan.oferta - entre(15, 40);
    if (plan.inilic !== undefined && plan.pre === undefined && primera !== undefined) {
      plan.pre = plan.inilic - entre(10, 30);
    }
    if (plan.perd === 0) plan.perd = (plan.oferta ?? 0) + entre(30, 90);
    if (plan.des === 0) plan.des = (plan.oferta ?? 0) + entre(30, 90);
    return plan;
  }

  const importes = { lic: [Math.log(60_000), Math.log(40_000_000)] as const };
  /** Ninguna fecha de contrato ni de hito debe caer sin querer en la ventana de aviso (0..14). */
  const fueraDeVentana = (n: number) => (n >= 0 && n <= 14 ? n + 15 : n);
  const sigLink = {
    sum: 1,
    jur: 1,
    com: 1,
    cpv: 1,
    lug: 1,
    pec: 1,
    rac: 1,
    res: 1,
    hito: 1,
    anu: 1,
    mod: 1,
  };
  const tsolId = 1;

  secuencia.forEach((perfil, idx) => {
    const id = idx + 1;
    const plan = planDe(perfil);
    const fechaDia = (n: number | undefined) => (n === undefined ? null : dia(n));
    const conocidas = [plan.pre, plan.inilic, plan.oferta, plan.adj, plan.ini].filter(
      (n): n is number => n !== undefined,
    );
    const creacion = (conocidas.length ? Math.min(...conocidas) : -30) - entre(3, 20);
    const cambio = creacion + entre(0, Math.max(0, -creacion));

    const licitacion = redondear(
      Math.exp(importes.lic[0] + rnd() * (importes.lic[1] - importes.lic[0])),
    );
    const contratacion =
      plan.adj !== undefined ? redondear(licitacion * (0.78 + rnd() * 0.21)) : null;

    // Entidades
    const organo = entre(1, ORGANOS.length);
    const oficina = entre(1, OFICINAS.length);
    const ejercito = entre(1, EJERCITOS.length);
    const grado = entre(1, GRADOS.length);
    const calidad = ID_LANZADERA_BASE + entre(3, 6);
    const seguridad = ID_LANZADERA_BASE + entre(9, 12);
    const sistema = elegir(SISTEMAS);
    const anyo = new Date(BASE + creacion * MS_DIA).getUTCFullYear();
    const numero = String(id).padStart(4, "0");

    // Lotes: cuelgan de su AM. Basados: de un AM o, en los AM con lotes, la mitad de uno de sus lotes.
    // Individuales (C) y AM: sin padre.
    const amBasado = entre(1, NUM_AM);
    const esLote = amDeLote.has(id);
    const kind: "AM" | "C" | "L" | "B" = esLote ? "L" : plan.kind;
    const lotesDelBasado = lotesPorAm.get(amBasado) ?? [];
    let padre: number | null = null;
    if (esLote) padre = amDeLote.get(id) ?? null;
    else if (kind === "B") {
      const lote =
        id % 2 === 0 ? lotesDelBasado[id % Math.max(lotesDelBasado.length, 1)] : undefined;
      padre = lote ?? amBasado;
    }
    const ambito = elegir(["DEFENSA", "DEFENSA", "DEFENSA", "FUERA", "HPS"]);

    // Suministradores: contratista principal y, a veces, subcontratistas
    const idsSum = plan.tsolSolo
      ? [tsolId]
      : muestra(
          d.tbsuministradores.map((s) => s.idsuministrador as number),
          1,
          3,
        );
    let idPrincipalFila = 0;
    const principales: number[] = [];
    const subcontratistas: number[] = [];
    idsSum.forEach((sid, k) => {
      const idFila = sigLink.sum++;
      if (k === 0) idPrincipalFila = idFila;
      (k === 0 ? principales : subcontratistas).push(sid);
      d.tbexpedientessuministradores.push({
        idexpedientesuministrador: idFila,
        idexpediente: id,
        idsuministrador: sid,
        descripcon: null,
        contratistaprincipal: k === 0 ? "Sí" : "No",
        subcontratista: k === 0 ? "No" : "Sí",
        idpadre: k === 0 ? null : idPrincipalFila,
      });
      d.tbexpedientesjuridicas.push({
        idexpedientejuridica: sigLink.jur++,
        idexpediente: id,
        idjuridica: elegir(juridicasDe.get(sid) ?? []),
        idsuministrador: sid,
        contratistaprincipal: k === 0 ? "Sí" : "No",
        subcontratista: k === 0 ? "No" : "Sí",
      });
    });

    const comerciales = muestra(d.tbcomerciales, 1, 2);
    const cpvs = muestra(d.tbcpv, 1, 3);
    const lugares = muestra(d.tblugaresejecucion, 1, 2);
    const pecals = muestra(d.tbpecal, prob(0.3) ? 0 : 1, 2);
    const racs = muestra(d.tbracs, 1, 2);
    const resp = muestra(
      personas.map((p) => p.idLanzadera),
      2,
      4,
    );
    for (const c of comerciales) {
      d.tbexpedientescomerciales.push({
        idcomercialexpediente: sigLink.com++,
        idcomercial: c.idcomercial as number,
        idexpediente: id,
      });
    }
    for (const c of cpvs) {
      d.tbexpedientescpvs.push({
        idcpvexpediente: sigLink.cpv++,
        idcpv: c.idcpv as number,
        idexpediente: id,
      });
    }
    for (const l of lugares) {
      d.tbexpedienteslugaresejecucion.push({
        idexpedientelugarejecucion: sigLink.lug++,
        idexpediente: id,
        idlugarejecucion: l.idlugarejecucion as number,
      });
    }
    for (const p of pecals) {
      d.tbexpedientespecal.push({
        idpecalexpediente: sigLink.pec++,
        idexpediente: id,
        idpecal: p.idpecal as number,
      });
    }
    for (const r of racs) {
      d.tbexpedientesracs.push({
        idracexpediente: sigLink.rac++,
        idexpediente: id,
        idrac: r.idrac as number,
      });
    }
    resp.forEach((u, k) => {
      d.tbexpedientesresponsables.push({
        idexpedienteresponsable: sigLink.res++,
        idexpediente: id,
        idusuario: u,
        correosiempre: k === 0 || prob(0.3) ? "Sí" : "No",
        esjefeproyecto: k === 0 ? "Sí" : "No",
        espreventa: k === 1 && prob(0.5) ? "Sí" : "No",
      });
    });

    // Hitos, anualidades y modificados solo cuando hay contrato
    const hitos: string[] = [];
    if (plan.conContrato && plan.ini !== undefined && plan.fin !== undefined && contratacion) {
      const nHitos = entre(1, 3) + (plan.hitoEn !== undefined ? 1 : 0);
      for (let h = 0; h < nHitos; h++) {
        const designado = plan.hitoEn !== undefined && h === 0;
        const bruto =
          plan.ini + Math.floor(((h + 1) / (nHitos + 1)) * (plan.fin - plan.ini)) + entre(-10, 10);
        const fecha = designado ? (plan.hitoEn as number) : fueraDeVentana(bruto);
        const descripcion = elegir(HITOS);
        hitos.push(descripcion);
        d.tbexpedienteshitos.push({
          idhitoexpediente: sigLink.hito++,
          idexpediente: id,
          descripcion,
          fechahito: dia(fecha),
          fechagarantiahito: dia(fecha + 365),
          importe: redondear(contratacion * (0.1 + rnd() * 0.3)),
        });
      }
      const años = Math.min(
        new Date(BASE + plan.fin * MS_DIA).getUTCFullYear() -
          new Date(BASE + plan.ini * MS_DIA).getUTCFullYear() +
          1,
        5,
      );
      const primerAño = new Date(BASE + plan.ini * MS_DIA).getUTCFullYear();
      const periodo = elegir(PERIODOS_FACTURACION);
      for (let a = 0; a < años; a++) {
        const exenta = prob(0.1);
        const cuota = redondear(contratacion / años / 1.21);
        d.tbexpedientesanualidades.push({
          idanualidad: sigLink.anu++,
          idexpediente: id,
          año: primerAño + a,
          biiva: exenta ? 0 : cuota,
          biipsi: 0,
          biigic: 0,
          biexenta: exenta ? redondear(contratacion / años) : 0,
          iva: exenta ? 0 : redondear(cuota * 0.21),
          ipsi: 0,
          igic: 0,
          periodofacturacion: periodo,
        });
      }
      if (plan.estado !== "Adjudicada" && prob(0.3)) {
        const n = entre(1, 2);
        for (let m = 1; m <= n; m++) {
          const firma = Math.min(plan.ini + entre(60, 400) * m, -1);
          d.tbexpedientesmodificados.push({
            idexpedientemodificado: sigLink.mod++,
            idexpediente: id,
            nmodificado: `M${m}/${anyo}`,
            fechafirmamodificado: dia(firma),
            fechafinmodificado: dia(plan.fin + entre(30, 200)),
            descripcion: elegir([
              "Ampliación de plazo por retraso en la entrega de componentes.",
              "Incremento de cantidades dentro del límite del veinte por ciento.",
              "Cambio de cronograma de hitos acordado con el órgano de contratación.",
              "Actualización de especificaciones técnicas por obsolescencia.",
            ]),
          });
        }
      }
    }

    const sinS4h = plan.sinS4h === true;
    const exp: Expediente = {
      idexpediente: id,
      idexpedientepadre: padre,
      nemotecnico: `${sistema[1]}${String(anyo).slice(2)}-${numero}`,
      titulo: `${elegir(OBJETOS)} ${sistema[0]} ${elegir(DESTINOS)}`,
      importelicitacion: licitacion,
      importecontratacion: contratacion,
      codproyecto: `PRY-${String(entre(1, 400)).padStart(3, "0")}`,
      codexp: `${String(anyo).slice(2)}/${numero}`,
      codexplargo: `EXP-${anyo}-${numero}`,
      cods4h: plan.adj !== undefined && !sinS4h ? `S4H-${String(70000 + id)}` : null,
      fechainiciocontrato: fechaDia(plan.ini),
      fechafincontrato: fechaDia(plan.fin),
      fechafingarantia: fechaDia(plan.fing),
      esam: kind === "AM" ? "Sí" : "No",
      eslote: kind === "L" ? "Sí" : "No",
      esbasado: kind === "B" ? "Sí" : "No",
      esexpediente: kind === "C" ? "Sí" : "No",
      ordinal: String(id),
      idgradoclasificacion: grado,
      idorganocontratacion: organo,
      idoficinaprograma: oficina,
      idejercito: ejercito,
      accesosharepoint: `https://sharepoint.ejemplo.invalid/expedientes/${anyo}/${numero}`,
      observaciones: prob(0.2)
        ? "Pendiente de confirmar el calendario con el órgano de contratación."
        : null,
      fechacreacion: dia(creacion),
      idusuariocreacion: `usr-${String(entre(1, 11)).padStart(4, "0")}`,
      fechaultimocambio: dia(cambio),
      idusuarioultimocambio: `usr-${String(entre(1, 11)).padStart(4, "0")}`,
      // Como en los datos reales, `idestado` no es la fuente del estado y queda NULL en la mayoría.
      idestado: id % 5 < 2 && plan.estado ? (ESTADO_TITULO_A_IDESTADO[plan.estado] ?? null) : null,
      ambito,
      npedido: plan.adj !== undefined ? String(4500000000 + id * 17) : null,
      idresponsablecalidad: calidad,
      adjudicado: plan.adj !== undefined ? "Sí" : "No",
      enperiododeadjudicacion: plan.estado === "Oferta" ? "Sí" : "No",
      tipo:
        kind === "AM"
          ? "Acuerdo marco"
          : kind === "L"
            ? "Lote"
            : kind === "B"
              ? "Contrato basado"
              : "Contrato",
      tipoinforme: null,
      agedysaplica: prob(0.5) ? "Sí" : "No",
      agedysgenerico: "No",
      hpsaplica: ambito === "HPS" ? "Sí" : "No",
      cadenapecal: cadenaPecal(pecals.map((p) => p.pecal)),
      pecal: pecals.length ? "Sí" : "No",
      // Mayoría posterior a AGEDO («Sólo» es el valor por defecto): 4 de cada 6 «Sí», uno «No» y uno sin valor.
      postagedo: id % 6 === 0 ? "No" : id % 6 === 3 ? null : "Sí",
      fechapreoferta: fechaDia(plan.pre),
      aplicaestado: plan.aplicaEstado,
      fechainiciolicitacion: fechaDia(plan.inilic),
      fechaoferta: fechaDia(plan.oferta),
      fechaadjudicacion: fechaDia(plan.adj),
      fechafirmacontrato: fechaDia(
        plan.firma ?? (plan.ini !== undefined ? plan.ini - 3 : undefined),
      ),
      garantiameses:
        plan.fing !== undefined ? String(plan.fing - (plan.fin ?? 0) > 400 ? 24 : 12) : null,
      fechacertificacion:
        plan.estado === "Cerrado" || plan.estado === "Garantía" ? dia((plan.fin ?? 0) - 10) : null,
      fechaperdida: fechaDia(plan.perd),
      fechadesestimada: fechaDia(plan.des),
      estado: plan.estado,
      codigoactividad: `ACT-${String(entre(1, 60)).padStart(2, "0")}`,
      aplicatareas4h: plan.aplicaS4h,
      contratistaprincipal: principales[0] === tsolId ? "Sí" : "No",
      idresponsableseguridad: seguridad,
      objetocontrato: null,
      ordinale2e: 1000 + id,
      hashactual: null,
      hashultimaexportacion: null,
    };
    d.tbexpedientes.push(exp);
  });

  return d;
}

/** Orden de inserción: los padres antes que las hijas. */
const ORDEN: (keyof DatosSemilla & string)[] = [
  "tbestados",
  "tborganoscontratacion",
  "tboficinasprograma",
  "tbejercitos",
  "tbgradosclasificacion",
  "tbcomerciales",
  "tbcpv",
  "tblugaresejecucion",
  "tbpecal",
  "tbracs",
  "tbsuministradores",
  "tbjuridicas",
  "tbresponsablesporrol",
  "tbexpedientes",
  "tbexpedientesanualidades",
  "tbexpedienteshitos",
  "tbexpedientesmodificados",
  "tbexpedientessuministradores",
  "tbexpedientesjuridicas",
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedientesresponsables",
];

/**
 * Inserta la semilla con los ids explícitos y `ON CONFLICT DO NOTHING`: repetirla no duplica nada y
 * no toca filas existentes. No puebla la caché `tbexpedientesconentidades` (Opción B, SANEAMIENTO).
 * Después realinea las identidades, como haría el cargador legacy.
 */
export async function sembrar(db: Kysely<Database>): Promise<void> {
  const datos = generarDatos();
  await db.transaction().execute(async (trx) => {
    for (const tabla of ORDEN) {
      const filas = datos[tabla];
      if (filas.length === 0) continue;
      // El tipo de `values` no distingue la tabla elegida en tiempo de compilación.
      await trx
        .insertInto(`${ESQUEMA}.${tabla}` as keyof Database)
        .values(filas as never)
        .onConflict((oc) => oc.doNothing())
        .execute();
    }

    // Poblar `tbexpedientesrespcalidad` y `tbexpedientesrespseguridad` solo para usuarios que existan en
    // `lanzadera_legacy.tbusuariosaplicaciones` (FK), añadiendo al menos un secundario por tipo para UAT/fixtures.
    const { rows: usuariosLanzadera } = await sql<{ id: number }>`
      SELECT id FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY id`.execute(trx);
    if (usuariosLanzadera.length > 0) {
      const idsLanzadera = new Set(usuariosLanzadera.map((u) => u.id));
      const filasCalidad: { idexpediente: number; idusuario: number; esprincipal: number }[] = [];
      const filasSeguridad: { idexpediente: number; idusuario: number; esprincipal: number }[] = [];
      let conSecundarioCalidad = false;
      let conSecundarioSeguridad = false;

      for (const exp of datos.tbexpedientes) {
        const idExp = exp.idexpediente as number;
        const idCal = exp.idresponsablecalidad;
        if (typeof idCal === "number" && idCal > 0 && idsLanzadera.has(idCal)) {
          filasCalidad.push({ idexpediente: idExp, idusuario: idCal, esprincipal: -1 });
          if (!conSecundarioCalidad) {
            const secundario = usuariosLanzadera.find((u) => u.id !== idCal);
            if (secundario) {
              filasCalidad.push({ idexpediente: idExp, idusuario: secundario.id, esprincipal: 0 });
              conSecundarioCalidad = true;
            }
          }
        }
        const idSeg = exp.idresponsableseguridad;
        if (typeof idSeg === "number" && idSeg > 0 && idsLanzadera.has(idSeg)) {
          filasSeguridad.push({ idexpediente: idExp, idusuario: idSeg, esprincipal: -1 });
          if (!conSecundarioSeguridad) {
            const secundario = usuariosLanzadera.find((u) => u.id !== idSeg);
            if (secundario) {
              filasSeguridad.push({
                idexpediente: idExp,
                idusuario: secundario.id,
                esprincipal: 0,
              });
              conSecundarioSeguridad = true;
            }
          }
        }
      }

      if (filasCalidad.length > 0) {
        await trx
          .insertInto("expedientes_legacy.tbexpedientesrespcalidad")
          .values(filasCalidad)
          .onConflict((oc) => oc.doNothing())
          .execute();
      }
      if (filasSeguridad.length > 0) {
        await trx
          .insertInto("expedientes_legacy.tbexpedientesrespseguridad")
          .values(filasSeguridad)
          .onConflict((oc) => oc.doNothing())
          .execute();
      }
    }
  });
  await ajustarIdentidades(db, ESQUEMA);
  // Los ordinales sembrados (1000 + id) quedan por encima de la secuencia de los ordinales de miembro:
  // se adelanta para que Enlazar no choque con ellos (réplica 0014).
  await sql`SELECT setval(s, greatest((SELECT coalesce(max(ordinale2e), 0)
      FROM expedientes_legacy.tbexpedientes),
      coalesce(pg_sequence_last_value(s), 0), 1))
    FROM to_regclass('expedientes_legacy.tbexpedientes_ordinale2e_seq') AS s
    WHERE s IS NOT NULL`.execute(db);
}
