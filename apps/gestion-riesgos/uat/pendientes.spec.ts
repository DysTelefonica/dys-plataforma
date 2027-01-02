import { readFileSync } from "node:fs";
import { elementosDe, loVe, type Pantallas } from "@dys/ui/pantallas";
import { expect, type Page } from "@playwright/test";
import type { ArbolRespuesta, PlanArbol, RiesgoArbol } from "../src/shared/arbol.js";
import type { FichaRiesgoRespuesta } from "../src/shared/ficha-riesgo.js";
import type { Me } from "../src/shared/me.js";
import type { DatosProyectoRespuesta } from "../src/shared/proyecto.js";
import {
  claveCategoriaCalidadSchema,
  claveCategoriaTecnicoSchema,
  type TareasRespuesta,
} from "../src/shared/tareas.js";
import {
  destinoDe,
  numero,
  type Origen,
  rutaDe,
  rutaDePendiente,
} from "../src/web/pendientes/destinos.js";
import { PENDIENTES, type Pendiente } from "../src/web/pendientes/lista.js";
import { captura, test, titulo } from "./ayudas.js";
import type { Puerta, RespuestaSimuladaApi } from "./puerta.js";

const PANTALLAS: Pantallas = JSON.parse(
  readFileSync(new URL("../src/web/pendientes/pantallas.json", import.meta.url), "utf8"),
);
const ROLES = ["calidad", "tecnico"] as const;

const PROYECTO = { idProyecto: 1, proyecto: "EXP-PRUEBA-01", nombreProyecto: "Proyecto de prueba" };

const accion = {
  id: "PMA|1",
  idAccion: 1,
  tipoPlan: "PM" as const,
  codigo: "A01",
  descripcion: "Acción de prueba",
  responsable: "Persona Prueba02",
  fechaInicio: "2026-12-01",
  fechaFinPrevista: "2027-02-01",
  fechaFinReal: null,
  esUltimaAccion: true,
  estado: "Activa",
  vencida: false,
  incompleto: false as const,
  anexos: 0,
};

const plan: PlanArbol = {
  id: "PM|1",
  idPlan: 1,
  tipo: "PM",
  codigo: "PM01",
  disparador: "Plan de prueba",
  estado: "Activo",
  fechaActivacion: "2026-12-01",
  fechaDesactivacion: null,
  incompleto: false,
  motivoIncompleto: null,
  anexos: 0,
  acciones: [accion],
};

const riesgo: RiesgoArbol = {
  id: "R|101",
  idRiesgo: 101,
  codigo: "R-001",
  codigoUnico: "EXP-PRUEBA-01-R001",
  descripcion: "Riesgo de prueba",
  causaRaiz: "Causa de prueba",
  estado: "Detectado",
  fechaEstado: "2026-12-02",
  priorizacion: 1,
  impactoGlobal: "Alto",
  vulnerabilidad: "Medio",
  valoracion: "Alto",
  plazo: "Alto",
  calidad: "Medio",
  coste: "Bajo",
  mitigacion: "Reducir",
  contingencia: "Definida",
  requierePlanContingencia: false,
  fechaDetectado: "2026-10-14",
  detectadoPor: "Persona Prueba02",
  entidadDetecta: "Jurídica Prueba",
  origen: "Proyecto",
  codigoBiblioteca: null,
  esAlto: false,
  esPrincipal: false,
  retirado: false,
  retiradoSinVisar: false,
  incompleto: false,
  motivoIncompleto: null,
  anexos: 0,
  historico: [],
  planes: [plan],
};

const ARBOL: ArbolRespuesta = {
  proyecto: {
    ...PROYECTO,
    idExpediente: 1,
    nombreParaNodo: null,
    codigoDocumento: "GR-PRUEBA",
    juridica: "Jurídica Prueba",
    cliente: "Organismo Prueba",
    responsableCalidad: "Persona Prueba03",
    enUte: false,
    cerrado: false,
    fechaPrevistaCierre: "2027-09-30",
    fechaCierre: null,
    fechaFirmaContrato: null,
  },
  ediciones: [
    { idEdicion: 2, edicion: 2, fechaEdicion: null, fechaPublicacion: null, publicada: false },
    {
      idEdicion: 1,
      edicion: 1,
      fechaEdicion: null,
      fechaPublicacion: "2026-10-15",
      publicada: true,
    },
  ],
  edicion: {
    id: "ED|2",
    idEdicion: 2,
    edicion: 2,
    publicada: false,
    fechaEdicion: "2026-12-01",
    fechaPublicacion: null,
    fechaMaxProximaPublicacion: "2027-03-01",
    fechaPreparadaParaPublicar: "2026-12-20",
    propuestaRechazadaFecha: "2026-12-22",
    propuestaRechazadaMotivo: "Falta una evidencia de prueba",
    elaborado: "Persona Prueba02",
    revisado: "Persona Prueba01",
    aprobado: "Persona Prueba03",
    entregadoACliente: false,
    comentarios: null,
    nombreArchivoInforme: null,
    incompleto: false,
    motivosIncompleto: [],
    anexos: 0,
    suministradores: 0,
    fechaUltimoCambio: "2026-12-28 16:40",
    usuarioUltimoCambio: "Persona Prueba01",
  },
  riesgos: [riesgo],
  publicabilidad: {
    publicable: true,
    totalIncompletos: 0,
    edicionIncompleta: false,
    riesgosIncompletos: 0,
    planesIncompletos: 0,
  },
  totalAnexosProyecto: 0,
};

/** 101 has nothing pending; 102 has its acceptance and 103 its retirement waiting for Calidad. */
function ficha(idRiesgo: number): FichaRiesgoRespuesta {
  return {
    proyecto: { ...PROYECTO, codigoDocumento: null, cerrado: false },
    edicion: {
      idEdicion: 2,
      edicion: 2,
      publicada: false,
      fechaEdicion: null,
      fechaPublicacion: null,
    },
    riesgo: {
      ...riesgo,
      idRiesgo,
      idEdicion: 2,
      requiereRiesgoBiblioteca: false,
      fechaMaterializado: idRiesgo === 102 ? "2026-12-10" : null,
      fechaRetirado: idRiesgo === 103 ? "2026-12-11" : null,
      fechaCerrado: null,
      fechaMitigacionAceptar: null,
      justificacionAceptacion: idRiesgo === 102 ? "Justificación de prueba" : null,
      fechaJustificacionAceptacion: idRiesgo === 102 ? "2026-12-12" : null,
      fechaAprobacionAceptacion: null,
      fechaRechazoAceptacion: null,
      justificacionRetiro: idRiesgo === 103 ? "Justificación de prueba" : null,
      fechaJustificacionRetiro: idRiesgo === 103 ? "2026-12-11" : null,
      fechaAprobacionRetiro: null,
      fechaRechazoRetiro: null,
      retirado: idRiesgo === 103,
    },
    planes: [plan],
    materializaciones: [],
    ncsVinculadas: [],
    anexos: [],
    historico: [],
  };
}

const DATOS: DatosProyectoRespuesta = {
  datosGenerales: {
    idProyecto: 1,
    idExpediente: 1,
    codExp: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto de prueba",
    titulo: "Contrato de prueba",
    juridica: "Jurídica Prueba",
    cliente: null,
    responsableCalidad: "Persona Prueba03",
    fechaInicioContrato: null,
    fechaFinContrato: null,
    fechaCierre: null,
    fechaMaxProximaPublicacion: null,
    paraInformeAvisos: true,
    enUte: false,
    codigoDocumento: "GR-PRUEBA",
    correoRac: null,
    elaborado: null,
    revisado: null,
    aprobado: null,
  },
  edicionActiva: { idEdicion: 2, edicion: 1, publicada: false },
  responsables: [],
  riesgosOferta: [],
  suministradores: [],
};

/** Every category with one element, whose title is its own key. */
function tareas(rol: Me["rol"]): TareasRespuesta {
  const claves =
    rol === "tecnico" ? claveCategoriaTecnicoSchema.options : claveCategoriaCalidadSchema.options;
  return {
    perfil: rol,
    alcance: "mias",
    fechaReferencia: "2027-01-02",
    total: claves.length,
    urgentes: 0,
    categorias: claves.map((clave, i) => ({
      clave,
      titulo: clave,
      explicacion: `Qué hay que hacer en ${clave}.`,
      urgente: false,
      total: 1,
      elementos: [
        {
          id: clave,
          ...PROYECTO,
          responsableCalidad: null,
          idEdicion: 2,
          edicion: 2,
          idRiesgo: i % 2 ? 102 : null,
          codigoRiesgo: i % 2 ? "R-001" : null,
          idMaterializacion: null,
          fechaReferencia: null,
          diasHastaLimite: null,
          detalle: null,
          tipoDestino: i % 2 ? "ficha" : "arbol",
          rutaDestino: i % 2 ? "/gestiones/1/riesgos/102" : "/gestiones/1/arbol?edicionId=2",
        },
      ],
    })),
  };
}

const ok = (cuerpo: unknown): RespuestaSimuladaApi => ({ estado: 200, cuerpo });

/** A door for one role, with the API simulated. `/api/me` comes from the real server unless given. */
function simular(puerta: Puerta, rol: Me["rol"], escrituras: string[], me?: Me): void {
  puerta.interceptarApi = (rutaApp, metodo) => {
    const { pathname } = new URL(`http://local${rutaApp}`);
    if (metodo !== "GET") {
      if (pathname === "/api/ultimo-proyecto") return { estado: 204, cuerpo: "" };
      escrituras.push(`${metodo} ${pathname}`);
      return { estado: 500, cuerpo: {} };
    }
    if (pathname === "/api/me") return me && ok(me);
    if (pathname === "/api/tareas/resumen") return ok({ total: 0, urgentes: 0 });
    if (pathname === "/api/tareas") return ok(tareas(rol));
    if (pathname === "/api/ultimo-proyecto") return ok({ ...PROYECTO, fecha: "2027-01-02 09:00" });
    if (pathname === "/api/gestiones/opciones-filtro") return ok({ responsables: [], calidad: [] });
    if (pathname === "/api/gestiones") return ok({ total: 0, gestiones: [] });
    if (pathname === "/api/gestiones/1/arbol") return ok(ARBOL);
    if (pathname === "/api/gestiones/1/proyecto") return ok(DATOS);
    if (pathname === "/api/gestiones/1/anexos")
      return ok({ proyecto: PROYECTO, total: 0, anexos: [] });
    const enFicha = /^\/api\/gestiones\/1\/riesgos\/(\d+)$/.exec(pathname);
    if (enFicha) return ok(ficha(Number(enFicha[1])));
    if (pathname === "/api/biblioteca") return ok({ total: 0, familias: [], elementos: [] });
    if (pathname === "/api/expedientes/buscar") return ok({ total: 0, expedientes: [] });
    return undefined;
  };
}

const NODOS = { edicion: "ED|2", riesgo: "R|101", plan: "PM|1", accion: "PMA|1" } as const;
const PESTANAS = { oferta: /Riesgos de oferta/, suministradores: /Suministradores/ } as const;

function ruta(p: Pendiente): string {
  switch (p.lugar) {
    case "menu":
      return "/";
    case "gestiones":
      return "/gestiones";
    case "nueva":
      return "/gestiones/nueva";
    case "datos":
    case "oferta":
    case "suministradores":
      return "/gestiones/1/proyecto";
    case "proyecto":
    case "vista":
    case "edicion":
    case "riesgo":
    case "plan":
    case "accion":
      return "/gestiones/1/arbol";
    case "identificacion":
    case "planes":
    case "aceptacion": {
      if (p.si === "retirado" || p.si === "retiradaPorVisar") return "/gestiones/1/riesgos/103";
      return `/gestiones/1/riesgos/${p.si ? 102 : 101}`;
    }
    case "anexos":
      return "/gestiones/1/anexos";
    case "biblioteca":
      return "/biblioteca";
    case "tareas":
    case "categoria":
      return "/tareas";
    case "publicacion":
      return "/gestiones/1/publicacion";
    case "indicadores":
      return "/indicadores";
    case "versiones":
      return "/versiones";
  }
}

/** What the address of a screen says about the gestión and the risk. */
function origenDe(direccion: string): Origen {
  const partes = /^\/gestiones\/(\d+)(?:\/riesgos\/(\d+))?/.exec(direccion);
  return { gestion: numero(partes?.[1]), riesgo: numero(partes?.[2]) };
}

/** The painted screen on top: the dialog, or the page. */
const pintada = (page: Page, clave: string) =>
  PANTALLAS[clave]?.dialogo ? page.getByRole("dialog") : page.locator(".pp");

async function llegar(page: Page, p: Pendiente): Promise<void> {
  const arbol = page.getByRole("tree", { name: "Jerarquía de riesgos de la edición" });
  if (p.lugar in NODOS) {
    await arbol.locator(`.tree-row[data-id="${NODOS[p.lugar as keyof typeof NODOS]}"]`).click();
  }
  if (p.lugar in PESTANAS) {
    await page.getByRole("tab", { name: PESTANAS[p.lugar as keyof typeof PESTANAS] }).click();
  }
  if (p.lugar === "datos") await page.getByRole("tab", { name: /Datos generales/ }).click();
  if (p.categorias) {
    await page.getByRole("button", { name: new RegExp(`^${p.categorias[0]}`) }).click();
  }
}

test(titulo("PD01"), async ({ page, abrir }) => {
  test.setTimeout(240_000);
  const escrituras: string[] = [];
  const puertas = {
    calidad: await abrir({ permisos: { EsUsuarioCalidad: true } }),
    tecnico: await abrir({ permisos: { EsUsuarioTecnico: true } }),
  };
  simular(puertas.calidad, "calidad", escrituras);
  simular(puertas.tecnico, "tecnico", escrituras);

  let abierta = "";
  for (const pendiente of PENDIENTES) {
    const rol = !pendiente.roles || pendiente.roles.includes("tecnico") ? "tecnico" : "calidad";
    const destino = `${puertas[rol].url}/riesgos${ruta(pendiente)}`;
    if (destino !== abierta) {
      await page.goto(destino);
      abierta = destino;
    }
    await llegar(page, pendiente);
    const zona =
      pendiente.lugar === "menu"
        ? page.getByRole("navigation", { name: "Menú principal de Gestión de Riesgos" })
        : page.getByRole("main");
    const suyo = `[data-pendiente="${pendiente.clave}"]`;
    const boton = zona.locator(`${suyo}:is(a, button), ${suyo} > a`);
    const donde = `${pendiente.clave} en ${pendiente.lugar}`;
    await expect(boton, donde).toHaveCount(1);
    await expect(boton, donde).toBeVisible();
    await expect(boton, donde).toContainText(pendiente.nombre);
    await expect(boton, donde).toContainText("Próximamente");
    const pantalla = rutaDePendiente(pendiente.clave, rol, origenDe(ruta(pendiente)));
    if (pantalla) {
      await expect(boton, donde).toHaveAttribute("href", `/riesgos${pantalla}`);
      continue;
    }
    await expect(boton, donde).toHaveAttribute("aria-disabled", "true");
    await boton.dispatchEvent("click");
  }
  // A pending action calls nothing.
  expect(escrituras).toEqual([]);

  for (const [nombre, direccion, ancho] of [
    ["menu", "/", 1366],
    ["arbol", "/gestiones/1/arbol", 1366],
    ["ficha", "/gestiones/1/riesgos/102", 1366],
    ["publicacion", "/gestiones/1/publicacion", 1366],
    ["tareas", "/tareas", 1366],
    ["datos", "/gestiones/1/proyecto", 1366],
    ["arbol-movil", "/gestiones/1/arbol", 390],
    ["inicio-movil", "/", 390],
  ] as const) {
    await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
    await page.goto(`${puertas.calidad.url}/riesgos${direccion}`);
    await expect(page.locator("[data-pendiente]").first()).toBeVisible();
    await page.screenshot({
      path: `uat/.resultados/evidencias/PD01-${nombre}.png`,
      fullPage: true,
    });
  }
});

const PD02 = [
  "[GR-010/abrir-los-riesgos-del-ultimo]",
  "[GR-012/administrador-ve-como-tecnico]",
  "[GR-020/volver-a-la-sesion-propia]",
  "[GR-049/elegir-la-edicion]",
  "[GR-050/mostrar-retirados-y-descripciones]",
  "[GR-052/estado-y-ultimo-cambio]",
  "[GR-058/ver-los-datos-de-la-edicion]",
  "[GR-181/ver-el-motivo-del-rechazo]",
  "[GR-110/ver-el-estado-de-la-propuesta]",
  "[GR-119/explicacion-de-la-categoria]",
  "[GR-120/abrir-la-edicion]",
  "[GR-121/abrir-el-riesgo]",
  "[GR-123/explicacion-de-la-categoria]",
  "[GR-124/abrir-la-edicion]",
  "[GR-125/abrir-el-riesgo]",
  "[GR-126/abrir-el-riesgo]",
  "[GR-127/abrir-el-riesgo]",
  "[GR-198/elegir-descripcion-o-estado]",
  "[GR-199/ver-el-ultimo-cambio]",
  "[GR-211/ver-el-estado-en-el-arbol]",
].join(" ");

test(`${titulo("PD02")} ${PD02}`, async ({ page, abrir }) => {
  const calidad = await abrir({ permisos: { EsUsuarioCalidad: true } });
  simular(calidad, "calidad", []);
  const base = `${calidad.url}/riesgos`;

  await page.goto(`${base}/ultimo-proyecto`);
  await expect(page).toHaveURL(`${base}/gestiones/1/arbol`);

  await expect(page.locator("footer").last()).toContainText(
    "Último cambio: 2026-12-28 16:40 · Persona Prueba01",
  );
  const detalle = page.getByRole("region", { name: "Detalle del nodo seleccionado" });
  await expect(detalle.getByText("Detectado", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Etiqueta: Descripción" }).click();
  await expect(page.getByRole("button", { name: "Etiqueta: Estado" })).toBeVisible();
  await page.getByRole("treeitem").first().click();
  await expect(detalle.getByRole("heading", { name: "Datos de la edición" })).toBeVisible();
  await expect(detalle.getByText("Persona Prueba02")).toBeVisible();
  await expect(detalle.getByText("Propuesta para publicación (2026-12-20)")).toBeVisible();
  await expect(detalle.getByText("Falta una evidencia de prueba")).toBeVisible();
  await expect(page.getByLabel("Seleccionar edición").locator("option")).toHaveText([
    "Ed. 2 (Activa)",
    "Ed. 1 (Publicada)",
  ]);

  const tecnico = await abrir({ permisos: { EsUsuarioTecnico: true } });
  simular(tecnico, "tecnico", []);
  for (const [puerta, rol] of [
    [calidad, "calidad"],
    [tecnico, "tecnico"],
  ] as const) {
    for (const categoria of tareas(rol).categorias) {
      await page.goto(`${puerta.url}/riesgos/tareas`);
      await page.getByRole("button", { name: new RegExp(`^${categoria.clave}`) }).click();
      await expect(page.getByText(categoria.explicacion)).toBeVisible();
      const destino = categoria.elementos[0]?.rutaDestino ?? "";
      await page.getByRole("link", { name: /^Abrir (ficha|árbol)$/ }).click();
      await expect(page).toHaveURL(`${puerta.url}/riesgos${destino}`);
    }
  }

  const suplantando = await abrir({ permisos: { EsUsuarioTecnico: true } });
  simular(suplantando, "tecnico", [], {
    nombre: "Persona Prueba02",
    rol: "tecnico",
    tablero: false,
    suplantacion: { actor: "Persona Prueba01", modo: "ver" },
  });
  await page.goto(`${suplantando.url}/riesgos/gestiones`);
  await expect(page.getByText("Quien mira es")).toContainText("Persona Prueba01");
  await captura(page, "PD02", "-ver-como");
  await page.getByRole("link", { name: "Salir desde la Lanzadera" }).click();
  await expect(page).toHaveURL(`${suplantando.url}/`);
});

test(titulo("PD03"), async ({ page, abrir }) => {
  test.setTimeout(240_000);
  const puertas = {
    calidad: await abrir({ permisos: { EsUsuarioCalidad: true } }),
    tecnico: await abrir({ permisos: { EsUsuarioTecnico: true } }),
  };
  const pedidas = new Set<string>();
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith("/riesgos/api/")) pedidas.add(pathname);
  });
  for (const rol of ROLES) simular(puertas[rol], rol, []);
  for (const ancho of [1366, 390]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
      const rol = ROLES.find((r) => loVe(r, pantalla)) ?? "calidad";
      await page.goto(`${puertas[rol].url}/riesgos${rutaDe(clave, { gestion: "1" })}`);
      const zona = pintada(page, clave);
      await expect(
        zona.getByRole("heading", { name: pantalla.titulo, exact: true }).first(),
        clave,
      ).toBeVisible();
      const aviso = zona.getByRole("note", { name: "Próximamente" });
      await expect(aviso, clave).toHaveCount(1);
      await expect(aviso, clave).toBeVisible();
      await expect(zona.locator("input, select, textarea"), clave).toHaveCount(0);
      // One empty row in each list, in every tab.
      const listas = elementosDe(pantalla).filter((e) => "tabla" in e && e.columnas.length > 0);
      await expect(zona.locator("tbody tr"), clave).toHaveCount(listas.length);
      for (const pestana of pantalla.pestanas ?? []) {
        await zona.getByRole("tab", { name: pestana.titulo, exact: true }).click();
        await expect(
          zona.getByRole("tabpanel", { name: pestana.titulo, exact: true }),
          clave,
        ).toBeVisible();
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${clave} a ${ancho}`,
      ).toBeLessThanOrEqual(ancho);
      await captura(page, "PD03", `-${clave}-${ancho}`);
    }
  }
  const ajenas = /\/(me|marco|healthz|avisos|resumen)$/;
  expect([...pedidas].filter((r) => !ajenas.test(r))).toEqual([]);
});

test(titulo("PD04"), async ({ page, abrir }) => {
  test.setTimeout(240_000);
  const puertas = {
    calidad: await abrir({ permisos: { EsUsuarioCalidad: true } }),
    tecnico: await abrir({ permisos: { EsUsuarioTecnico: true } }),
  };
  for (const rol of ROLES) simular(puertas[rol], rol, []);

  // Every action opens its screen, which says what it was opened for and marks it.
  for (const rol of ROLES) {
    for (const { clave, nombre, roles } of PENDIENTES) {
      const destino = destinoDe(clave, rol);
      const direccion = rutaDePendiente(clave, rol, { gestion: "1" });
      if (!destino || !direccion || (roles && !roles.includes(rol))) continue;
      await page.goto(`${puertas[rol].url}/riesgos${direccion}`);
      const zona = pintada(page, destino.pantalla);
      const donde = `${rol} ${direccion}`;
      await expect(zona.getByRole("note", { name: "Próximamente" }), donde).toContainText(
        `Aquí estará: ${nombre}`,
      );
      if (destino.marca?.length) {
        await expect(zona.getByText("Señalado", { exact: true }).first(), donde).toBeVisible();
      }
    }
  }

  // From the record of a risk to its painted screen, its window and back.
  const base = `${puertas.calidad.url}/riesgos`;
  await page.goto(`${base}/gestiones/1/riesgos/101`);
  await page.getByRole("link", { name: /^Materializar el riesgo/ }).click();
  const titular = page.getByRole("heading", { name: "Ficha del riesgo", level: 1 });
  await expect(titular).toBeFocused();
  const pestana = (nombre: string) => page.getByRole("tab", { name: nombre, exact: true });
  await expect(pestana("Materializado")).toHaveAttribute("aria-selected", "true");
  const ventana = page.getByRole("dialog", { name: "Materialización del riesgo" });
  for (const cerrar of [
    () => page.keyboard.press("Escape"),
    () => ventana.getByRole("button", { name: "Cerrar" }).last().click(),
  ]) {
    await pestana("Materializado").click();
    await page.getByRole("link", { name: "Materializar riesgo" }).click();
    await expect(ventana).toBeVisible();
    await cerrar();
    await expect(ventana).toHaveCount(0);
    await expect(titular).toBeVisible();
  }

  // The tabs with the keyboard.
  await pestana("General").focus();
  await page.keyboard.press("ArrowRight");
  await expect(pestana("General, sin biblioteca")).toBeFocused();
  await expect(pestana("General, sin biblioteca")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(pestana("General")).toHaveAttribute("aria-selected", "true");

  // A button that does nothing asks nothing of the server and stays.
  const antes = page.url();
  await page.getByRole("button", { name: "Grabar", exact: true }).press("Enter");
  expect(page.url()).toBe(antes);

  // The help of this same screen.
  await page.getByRole("button", { name: "Ayuda de esta pantalla" }).click();
  const ayuda = page.locator("#panel-ayuda-contextual");
  await expect(ayuda).toContainText("Acciones marcadas como «Próximamente»");
  await page.keyboard.press("Escape");
  await expect(ayuda).toHaveCount(0);
  await captura(page, "PD04");
  await page.getByRole("link", { name: "Volver a Ficha completa del riesgo" }).click();
  await expect(page).toHaveURL(`${base}/gestiones/1/riesgos/101`);

  // From the tree to the publication of each profile, and back to the tree.
  for (const [rol, nombre] of [
    ["calidad", "Publicación por Calidad"],
    ["tecnico", "Publicación de la edición"],
  ] as const) {
    const gestion = `${puertas[rol].url}/riesgos/gestiones/1`;
    await page.goto(`${gestion}/arbol`);
    await page.getByRole("link", { name: "Publicación", exact: true }).click();
    await expect(page.getByRole("heading", { name: nombre, level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Ver motivos" }).click();
    await expect(page.getByRole("dialog", { name: "Motivos del rechazo" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(`${gestion}/publicacion`);
    await page.getByRole("link", { name: "Volver a Árbol de riesgos" }).click();
    await expect(page).toHaveURL(`${gestion}/arbol`);
  }
});

test(titulo("PD05"), async ({ page, abrir }) => {
  test.setTimeout(120_000);
  for (const rol of ROLES) {
    const permiso = rol === "calidad" ? "EsUsuarioCalidad" : "EsUsuarioTecnico";
    const puerta = await abrir({ permisos: { [permiso]: true } });
    simular(puerta, rol, []);
    for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
      const donde = `${clave} con ${rol}`;
      // Under its own name, as the address of the publication is chosen by profile.
      await page.goto(`${puerta.url}/riesgos/pantallas/${clave}`);
      if (!loVe(rol, pantalla)) {
        await expect(page.getByText("No se ha encontrado esta pantalla."), donde).toBeVisible();
        await expect(page.locator(".pp, dialog"), donde).toHaveCount(0);
        continue;
      }
      const zona = pintada(page, clave);
      await expect(zona.getByRole("note", { name: "Próximamente" }), donde).toBeVisible();
      const suyos = elementosDe(pantalla).filter((e) => "boton" in e && loVe(rol, e));
      await expect(zona.locator(".pp-botones .btn"), donde).toHaveCount(suyos.length);
    }
    await captura(page, "PD05", `-${rol}`);
  }
});
