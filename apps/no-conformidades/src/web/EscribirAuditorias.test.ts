import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Auditorias } from "../shared/auditorias";
import type { OpcionesAltaNcAuditoria, ValoresNcAuditoria } from "../shared/escritura-nc-auditoria";
import type { FichaNcAuditoria } from "../shared/ficha-auditoria";
import type { Me } from "../shared/me";
import { App } from "./App";
import { EditarAuditoria, EliminarAuditoria } from "./AuditoriaVentanas";
import type { ErrorApi } from "./api";
import { borrarAuditoria, crearNcAuditoria, guardarNcAuditoria } from "./api-auditorias";
import {
  borrarDocumento,
  crearDocumento,
  editarTarea,
  fetchEdicionAccion,
  grabarNota,
} from "./api-ficha";
import {
  abrirNc,
  conPropuesto,
  fraseEstado,
  impedimento,
  preguntaDocumento,
} from "./edicion-ficha";
import { PantallaEditable } from "./FichaEditable";

const CALIDAD: Me = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
const TECNICO: Me = { ...CALIDAD, rol: "tecnico" };
const ACTUANDO: Me = {
  ...CALIDAD,
  suplantacion: { actor: "Persona Prueba05", modo: "actuar" },
};

const DOCUMENTO = { id: 7, titulo: "Plan", archivo: "AU_w7.pdf" };
const EXTERNA: Auditorias["items"][number] = {
  id: 2,
  nombre: "2026_Externa",
  tipo: "Externa",
  inicio: "2026-11-16",
  fin: "2026-11-20",
  noConformidades: 3,
  documentos: [DOCUMENTO],
};
const INTERNA = {
  ...EXTERNA,
  ...{ id: 1, nombre: "2026_Interna", tipo: "Interna", noConformidades: 0, documentos: [] },
};
const LISTA: Auditorias = { anios: [2026], items: [EXTERNA, INTERNA] };
const OPCIONES: OpcionesAltaNcAuditoria = {
  tipos: [
    { valor: "NC", nombre: "No conformidad" },
    { valor: "OB", nombre: "Observación" },
  ],
  puntosNorma: ["4.4.1 [8.1]"],
  responsables: [{ id: 3, valor: "Persona Prueba03", nombre: "Persona Prueba03" }],
};
const VALORES: ValoresNcAuditoria = {
  tipo: "NC",
  requiereAccion: "Sí",
  motivoNoAccion: "",
  descripcion: "Registro sin firmar.",
  causa: "Nadie lo revisa.",
  puntoNorma: "4.4.1 [8.1]",
  responsable: "Persona Prueba09",
  requiereControlEficacia: "Sí",
  motivoNoRequiereControlEficacia: "",
  fechaPrevistaControlEficacia: "",
  controlEficacia: "",
  fechaApertura: "2026-11-20",
};
const comunes = {
  ...{ responsable: "Persona Prueba09", inicio: null, finPrevisto: null, finReal: null },
  ...{ notas: "", cambios: 0 },
};
const FICHA: FichaNcAuditoria = {
  id: 5,
  auditoria: "2026_Externa",
  numero: "3",
  estado: "ENEJECUCION",
  general: {
    ...{ tipo: "NC", puntoNorma: "4.4.1 [8.1]", responsable: "Persona Prueba09" },
    ...{ descripcion: "Registro sin firmar.", causa: "Nadie lo revisa." },
    ...{ apertura: "2026-11-20", cierrePrevisto: null, cierre: null },
    ...{ requiereAccion: "Sí", motivoNoAccion: "", requiereControl: "Sí", motivoNoRequiere: "" },
  },
  porCompletar: [],
  acciones: [
    {
      ...{ ...comunes, id: 51, numero: 1, texto: "Corregir", estado: "ACTIVA" as const },
      tareas: [
        {
          ...{ ...comunes, id: 511, numero: 1, texto: "Revisar", estado: "ACTIVA" as const },
          documentos: [],
        },
      ],
    },
  ],
  eficacia: { prevista: null, control: "", fecha: null, resultado: "", conforme: "" },
  replanificaciones: [],
  notas: "Una nota.",
  documentos: [],
  motivoBorrado: null,
};
const SIN_ACCION: FichaNcAuditoria = {
  ...FICHA,
  estado: "Cerrada",
  general: { ...FICHA.general, requiereAccion: "No", requiereControl: "No" },
  eficacia: null,
};
const BORRADA: FichaNcAuditoria = { ...FICHA, estado: "BORRADA", motivoBorrado: "Repetida." };

const leido = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function aHtml(elemento: ReactElement, ruta: string | object, cliente: QueryClient): string {
  const router = createMemoryRouter([{ path: "*", element: elemento }], {
    initialEntries: [ruta],
  });
  return renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(RouterProvider, { router }),
    ),
  ).replaceAll("<!-- -->", "");
}

/** La aplicación en esa dirección, con lo que ya ha contestado la API. */
function pintar(
  ruta: string | { pathname: string; state: unknown },
  {
    me = CALIDAD,
    lista = LISTA,
    nc = FICHA,
    valores = VALORES,
  }: { me?: Me; lista?: Auditorias; nc?: FichaNcAuditoria; valores?: ValoresNcAuditoria } = {},
): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  cliente.setQueryData(["me"], me);
  cliente.setQueryData(["auditorias", ""], lista);
  cliente.setQueryData(["opciones-alta-auditoria"], OPCIONES);
  cliente.setQueryData(["opciones-nc-auditoria"], { auditorias: lista.items, responsables: [] });
  cliente.setQueryData(["ficha-nc-auditoria", "5"], nc);
  if (nc.estado !== "BORRADA") {
    const { auditoria, numero } = nc;
    cliente.setQueryData(["edicion-nc-auditoria", 5], { auditoria, numero, valores });
  }
  return /<main.*<\/main>/s.exec(aHtml(createElement(App), ruta, cliente))?.[0] ?? "";
}
const ventana = (elemento: ReactElement, me = CALIDAD) =>
  aHtml(createElement(PantallaEditable, { me }, elemento), "/", new QueryClient());
const nada = { cerrar: () => {}, alTerminar: () => {} };
const etiquetas = (html: string) =>
  [...html.matchAll(/<label for="[^"]+">(.*?)<\/label>/g)].map(([, texto = ""]) => leido(texto));
const control = (html: string, campo: string) =>
  new RegExp(`<[^>]*id="alta-${campo}"[^>]*>`).exec(html)?.[0] ?? "";

describe("la lista de auditorías", () => {
  it("cada una lleva a lo suyo y se puede cambiar y eliminar", () => {
    const html = pintar("/auditorias");
    for (const texto of [
      'href="/nc-auditoria?auditoria=2"',
      'aria-label="Ver (3) no conformidades de 2026_Externa"',
      'href="/nueva-nc-auditoria?auditoria=2"',
      'aria-label="Ver (1) documentos de 2026_Externa"',
      'href="/auditorias/2/documentos"',
      'aria-label="Añadir un documento a 2026_Interna"',
      'aria-label="Editar 2026_Interna"',
      'aria-label="Eliminar 2026_Externa"',
    ]) {
      expect(html).toContain(texto);
    }
    expect(html).not.toContain("Próximamente");
    expect(html).not.toContain("<dialog");
  });

  it("sin ninguna, dice por dónde se empieza", () => {
    const html = leido(pintar("/auditorias", { lista: { anios: [], items: [] } }));
    expect(html).toContain("Todavía no hay ninguna auditoría Empiece con «Nueva auditoría».");
  });

  it("la entrada del menú abre la ventana de crearla, con los tres datos obligatorios", () => {
    const html = pintar("/nueva-auditoria");
    const dialogo = /<dialog.*<\/dialog>/s.exec(html)?.[0] ?? "";
    expect(leido(dialogo)).toContain("Nueva auditoría Los tres datos son obligatorios.");
    expect(etiquetas(dialogo)).toEqual(["Tipo *", "Fecha de inicio *", "Fecha final *"]);
    expect(html).toContain("2 auditorías");
  });

  it("con documentos, el tipo no se cambia y dice por qué", () => {
    const con = ventana(createElement(EditarAuditoria, { ...nada, auditoria: EXTERNA }));
    expect(con).toContain("No se puede cambiar el año ni el tipo. Las fechas sí, dentro de 2026.");
    expect(control(con, "tipo")).toContain('disabled=""');
    expect(control(con, "fechaInicio")).not.toContain("disabled");
    const sin = ventana(createElement(EditarAuditoria, { ...nada, auditoria: INTERNA }));
    expect(sin).not.toContain("Tiene documentos");
    expect(control(sin, "tipo")).not.toContain("disabled");
  });

  it("con alguna no conformidad no se puede eliminar; sin ellas, pregunta", () => {
    const con = ventana(createElement(EliminarAuditoria, { ...nada, auditoria: EXTERNA }));
    expect(leido(con)).toBe(
      "No se puede eliminar 2026_Externa Tiene al menos una no conformidad asociada. También cuentan las que están borradas. Entendido",
    );
    const sin = ventana(createElement(EliminarAuditoria, { ...nada, auditoria: INTERNA }));
    expect(leido(sin)).toBe(
      "¿Eliminar la auditoría 2026_Interna? No se puede deshacer. Eliminar Cancelar",
    );
  });

  it("viendo como otra persona se abre, pero no se puede grabar ni eliminar", () => {
    const viendo: Me = {
      ...CALIDAD,
      suplantacion: { actor: "Persona Prueba05", modo: "ver" },
    };
    for (const que of [EditarAuditoria, EliminarAuditoria]) {
      const html = ventana(createElement(que, { ...nada, auditoria: INTERNA }), viendo);
      expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>(Grabar|Eliminar)/);
      expect(html).toContain("en solo lectura: no puede grabar.");
    }
  });
});

describe("los documentos de una auditoría", () => {
  it("en su propia dirección, con lo necesario para cambiarlos", () => {
    const html = pintar("/auditorias/2/documentos");
    expect(leido(html)).toContain(
      "2026_Externa Auditoría externa, del 16/11/2026 al 20/11/2026 Documentos de la auditoría Añadir documento Solo los de la propia auditoría. Los de cada no conformidad están en su ficha. Título Fichero Cambiar Plan AU_w7.pdf Cambiar título Eliminar",
    );
    expect(pintar("/auditorias/1/documentos")).toContain("Todavía no tiene documentos.");
    expect(pintar("/auditorias/9/documentos")).toContain("Esa auditoría no existe o ya no está.");
  });
});

describe("el alta de una no conformidad de auditoría", () => {
  it("lleva los campos del dibujo, en su orden", () => {
    const html = pintar("/nueva-nc-auditoria");
    expect(etiquetas(html)).toEqual([
      "Auditoría *",
      "Tipo *",
      "Descripción *",
      "Causa raíz y análisis *",
      "Punto de la norma *",
      "Responsable de la implantación *",
      "Fecha de apertura *",
    ]);
    expect(html).toContain('<option value="(otro)">Otro: escribirlo</option>');
    expect(html).toContain("Otra persona: escribir su nombre</option>");
    expect(html).not.toMatch(/role="alert"|class="err"|Motivo de que/);
  });

  it("desde una auditoría, es la suya; si no existe o no se dice, se elige", () => {
    const desde = pintar("/nueva-nc-auditoria?auditoria=2");
    expect(control(desde, "auditoria")).toContain('disabled=""');
    expect(desde).toContain('<option value="2" selected="">2026_Externa</option>');
    for (const ruta of ["/nueva-nc-auditoria", "/nueva-nc-auditoria?auditoria=99"]) {
      expect(control(pintar(ruta), "auditoria")).not.toContain("disabled");
    }
  });
});

describe("la edición de una no conformidad de auditoría", () => {
  const RUTA = "/nc-auditoria/5/editar";

  it("se abre en «General», con lo guardado que ya no se ofrece como valor actual", () => {
    const html = pintar(RUTA);
    expect(html).toMatch(/id="pestana-general"[^>]*aria-selected="true"/);
    expect(html).toContain("Persona Prueba09 (valor actual)</option>");
    expect(html).toContain("Si lo cambia, conserva su número.");
    expect(control(html, "tipo")).not.toContain("disabled");
    expect(html).not.toContain('role="alert"');
  });

  it("con documentos, suyos o de sus tareas, el tipo también se puede cambiar", () => {
    const html = pintar(RUTA, { nc: { ...FICHA, documentos: [DOCUMENTO] } });
    expect(control(html, "tipo")).not.toContain("disabled");
    expect(html).not.toContain("Tiene documentos");
  });

  it("lo que ya faltaba se dice en calma; sin acciones, «Sí» al control no se puede elegir", () => {
    const valores = { ...VALORES, requiereAccion: "No", requiereControlEficacia: "Sí" };
    const html = pintar(RUTA, { nc: SIN_ACCION, valores });
    const aviso = /<section class="note blu faltan".*?<\/section>/s.exec(html)?.[0] ?? "";
    expect(leido(aviso)).toBe(
      "A esta no conformidad le faltan datos que ahora son obligatorios: Escriba el motivo de que no requiera acciones correctivas Escriba el motivo de que no requiera control de eficacia",
    );
    // El resumen lleva a la respuesta que sí se puede dar.
    expect(control(html, "requiereControlEficacia")).toContain('checked=""');
    expect(control(html, "requiereControlEficacia")).not.toContain("disabled");
    expect(html).toContain("tampoco requiere control de eficacia.");
  });

  it("una borrada no se edita, y a un técnico no se le enseña nada", () => {
    const borrada = pintar(RUTA, { nc: BORRADA });
    expect(borrada).toContain("Está borrada. Para cambiarla, primero hay que habilitarla.");
    expect(borrada).not.toContain("<form");
    for (const ruta of [
      RUTA,
      "/nueva-auditoria",
      "/nueva-nc-auditoria",
      "/auditorias/2/documentos",
    ]) {
      expect(leido(pintar(ruta, { me: TECNICO }))).toBe(
        "Auditorías Las auditorías solo las ven Calidad y los administradores.",
      );
    }
  });
});

describe("la ficha de una no conformidad de auditoría", () => {
  const en = (pestana: string, nc = FICHA) =>
    pintar({ pathname: "/nc-auditoria/5", state: { pestana } }, { nc });

  it("se cambia todo, también eliminando acciones y tareas", () => {
    const html = en("acciones");
    expect(html).toContain('href="/nc-auditoria/5/editar"');
    expect(html).toContain(">Borrar</button>");
    expect(html).toContain("Añadir acción");
    expect(html).toContain('aria-label="Editar la tarea 1.1"');
    expect(html).toContain('aria-label="Añadir una tarea a la acción 1"');
    expect(html).toContain("Eliminar la acción");
    expect(html).toContain("Eliminar la tarea");
    expect(en("notas")).toContain("Eliminar la nota");
    expect(en("eficacia")).toContain("En qué consiste");
    expect(en("documentos")).toContain("Los de la auditoría están en «Auditorías».");
  });

  it("una que no requiere acciones enseña las que tiene, sin cambiarlas, y dice por qué tampoco tiene control", () => {
    const html = en("acciones", SIN_ACCION);
    expect(leido(html)).toContain(
      "En «General» dice que no requiere acciones correctivas: no se pueden añadir ni cambiar.",
    );
    expect(html).toContain("1. Corregir");
    expect(html).not.toMatch(/Añadir|Editar la|Eliminar/);
    expect(en("documentos", SIN_ACCION)).toContain("Añadir documento");
    expect(leido(en("eficacia", SIN_ACCION))).toContain(
      "No requiere acciones correctivas, así que no tiene control de eficacia. Se cambia en «General».",
    );
    const general = { ...FICHA.general, requiereControl: "No" };
    expect(leido(en("eficacia", { ...FICHA, general, eficacia: null }))).toContain(
      "Tiene marcado que no requiere control de eficacia. Se cambia en «General».",
    );
  });

  it("borrada, se cambia lo que se puede y se dice que hay que confirmarlo; los datos generales, no", () => {
    const general = en("general", BORRADA);
    expect(general).toContain(">Habilitar</button>");
    expect(general).toContain("Está borrada. Para cambiar");
    expect(general).not.toMatch(/Añadir|Editar|Eliminar|Grabar|<textarea/);
    for (const pestana of ["eficacia", "notas"]) {
      expect(en(pestana, BORRADA)).toContain("Está borrada. Al grabar se le pedirá");
    }
    const acciones = en("acciones", BORRADA);
    expect(leido(acciones)).toContain("Puede añadir y eliminar acciones y tareas, confirmándolo");
    expect(acciones).toMatch(/disabled="" aria-label="Editar la acción 1"/);
    expect(acciones).toMatch(/disabled="" aria-label="Editar la tarea 1.1"/);
    expect(acciones).toMatch(/class="btn mini rojo" aria-label="Eliminar la tarea 1.1"/);
    const [accion] = FICHA.acciones;
    const [tarea] = accion?.tareas ?? [];
    if (!accion || !tarea) throw new Error("Falta la tarea");
    const suyo = { id: 8, titulo: "Acta", archivo: "AR01_w8.pdf" };
    const conDos = {
      ...BORRADA,
      acciones: [{ ...accion, tareas: [{ ...tarea, documentos: [suyo] }] }],
      documentos: [DOCUMENTO, suyo],
    };
    const documentos = en("documentos", conDos);
    expect(documentos).toContain("Añadir documento");
    expect(documentos).toContain('aria-label="Eliminar Acta"');
    expect(documentos).not.toMatch(/aria-label="(Eliminar|Cambiar el título de) Plan"/);
    // Si además no requiere acciones, las suyas siguen cerradas.
    const sinAccion = { ...conDos, general: SIN_ACCION.general };
    expect(en("acciones", sinAccion)).not.toMatch(/Añadir|Editar la|Eliminar/);
    expect(en("documentos", sinAccion)).not.toContain('aria-label="Eliminar');
  });

  it("dice lo que se acaba de grabar, si se viene de su formulario", () => {
    const hecho = "Creada: no conformidad 3 de 2026_Externa";
    const atencion = "Falta un fichero.";
    const html = pintar({ pathname: "/nc-auditoria/5", state: { hecho, atencion } });
    expect(html).toContain(`<b>${hecho}</b>`);
    expect(html).toContain(`<p class="note amb"><b>${atencion}</b></p>`);
  });
});

describe("lo que cambia con la clase", () => {
  it("cómo se llama, sin original, y quién se propone", () => {
    expect(abrirNc(FICHA)).toMatchObject({
      base: "nc-auditoria",
      codigo: "2026_Externa · 3",
      original: null,
      sinAccion: false,
      responsable: "Persona Prueba09",
    });
    expect(abrirNc(SIN_ACCION).sinAccion).toBe(true);
    const sinIndicar = { ...FICHA, general: { ...FICHA.general, requiereControl: "" } };
    expect(impedimento(abrirNc(sinIndicar), "calidad", "eficacia")).toContain(
      "No tiene indicado si requiere control de eficacia.",
    );
  });

  it("el responsable de la implantación se ofrece aunque se haya escrito a mano", () => {
    const nombres = (nombre: string) =>
      conPropuesto(OPCIONES.responsables, nombre).map((p) => p.valor);
    expect(nombres("Persona Prueba09")).toEqual(["Persona Prueba03", "Persona Prueba09"]);
    expect(nombres("Persona Prueba03")).toEqual(["Persona Prueba03"]);
    expect(nombres("")).toEqual(["Persona Prueba03"]);
  });

  it("las frases no hablan de proyecto", () => {
    const frase = (estadoAntes: string, estado: string) =>
      fraseEstado({ estadoAntes, estado }, "nc-auditoria");
    expect(frase("ENEJECUCION", "Cerrada")).toBe("La no conformidad pasa a estar cerrada");
    expect(frase("Cerrada", "ENEJECUCION")).toBe("La no conformidad ha dejado de estar cerrada");
    expect(preguntaDocumento("nc-auditoria")).toBe(
      "Se elimina también el fichero, salvo que lo use otro documento. No se puede deshacer.",
    );
    expect(preguntaDocumento("nc-proyecto")).toBe(
      "Se elimina también el fichero y no se puede recuperar.",
    );
  });
});

describe("lo que se envía", () => {
  afterEach(() => vi.unstubAllGlobals());
  const espiar = (respuesta: object, status = 200) => {
    const pedir = vi.fn(async (_url: string, _opciones: RequestInit) =>
      Response.json(respuesta, { status }),
    );
    vi.stubGlobal("fetch", pedir);
    return () => {
      const [url = "", opciones] = pedir.mock.calls[0] ?? [];
      return {
        ruta: `${opciones?.method ?? "GET"} ${url.replace(/^.*\/api/, "/api")}`,
        confirmada: new Headers(opciones?.headers).get("X-Confirmar-Actuar"),
        cuerpo: opciones?.body,
      };
    };
  };
  const GUARDADA = {
    ...{ id: 5, numero: "3", tipo: "NC", estadoAntes: null, estado: "ENEJECUCION" },
    aviso: null,
  };
  const DE_AUDITORIA = { base: "nc-auditoria", id: 5 } as const;

  it("cada cosa a su ruta, y confirmada si se actúa como otra persona", async () => {
    const base = { tipo: "Externa", fechaInicio: "2026-11-16", fechaFin: "2026-11-20" };
    const tarea = {
      ...{ tarea: "Revisar", inicio: "", finPrevisto: "", finReal: "" },
      ...{ responsable: "", notas: "" },
    };
    const fichero = new File(["contenido"], "plan.pdf");
    const documento = { tarea: "", titulo: "Plan", fichero };
    const casos: [object, () => Promise<unknown>, string][] = [
      [
        { ficherosNoEliminados: 0, aviso: null },
        () => borrarAuditoria(ACTUANDO, 2, { base, documentos: [] }),
        "DELETE /api/auditorias/2",
      ],
      [GUARDADA, () => crearNcAuditoria(ACTUANDO, "2", VALORES), "POST /api/auditorias/2/nc"],
      [
        GUARDADA,
        () => guardarNcAuditoria(ACTUANDO, 5, { base: VALORES, valores: VALORES }),
        "PUT /api/nc-auditoria/5",
      ],
      [
        GUARDADA,
        () => grabarNota(ACTUANDO, DE_AUDITORIA, { base: "", nota: "x" }),
        "PUT /api/nc-auditoria/5/nota",
      ],
      [
        GUARDADA,
        () => editarTarea(ACTUANDO, DE_AUDITORIA, 511, { base: tarea, valores: tarea, motivo: "" }),
        "PUT /api/nc-auditoria/5/tareas/511",
      ],
      [
        DOCUMENTO,
        () => crearDocumento(ACTUANDO, { base: "auditorias", id: 2 }, documento),
        "POST /api/auditorias/2/documentos",
      ],
    ];
    for (const [respuesta, pedir, ruta] of casos) {
      const visto = espiar(respuesta);
      await pedir();
      expect(visto()).toMatchObject({ ruta, confirmada: "1" });
    }
  });

  it("una acción de auditoría se abre con su huella, que hace falta para eliminarla", async () => {
    const accion = {
      numero: 1,
      valores: { accion: "Corregir", responsable: "", notas: "" },
      ...{ tareas: [511], documentos: 0, replanificaciones: 0 },
      huella: "7-abc",
    };
    const visto = espiar(accion);
    expect(await fetchEdicionAccion(DE_AUDITORIA, 51)).toMatchObject({ huella: "7-abc" });
    expect(visto().ruta).toBe("GET /api/nc-auditoria/5/acciones/51/edicion");
  });

  it("lo que hay que confirmar se pregunta y, solo si se acepta, se repite confirmado", async () => {
    const falta = { error: "Es la única.", codigo: "sin-confirmar", confirmar: "evidencia" };
    const enviadas: (string | null)[] = [];
    vi.stubGlobal("fetch", async (_url: string, { headers }: RequestInit) => {
      const confirmado = new Headers(headers).get("X-Confirmar-Cambio");
      enviadas.push(confirmado);
      return confirmado
        ? Response.json({ ficheroEliminado: true, aviso: null })
        : Response.json(falta, { status: 409 });
    });
    const borrar = (si: boolean) => {
      const preguntar = vi.fn(async () => si);
      const hecho = borrarDocumento({ ...CALIDAD, preguntar } as Me, DE_AUDITORIA, 7, "Plan");
      return { preguntar, hecho };
    };
    const no = borrar(false);
    await expect(no.hecho).rejects.toMatchObject({ texto: "No se ha guardado ningún cambio." });
    expect(no.preguntar).toHaveBeenCalledWith("Es la única.");
    expect(enviadas).toEqual([null]);
    await expect(borrar(true).hecho).resolves.toMatchObject({ ficheroEliminado: true });
    expect(enviadas).toEqual([null, null, "evidencia"]);
  });

  it("un rechazo al eliminar trae lo que ha dicho el servidor", async () => {
    const error = "Tiene al menos una no conformidad asociada. No se puede eliminar.";
    espiar({ error }, 409);
    const base = { tipo: "", fechaInicio: "", fechaFin: "" };
    await expect(borrarAuditoria(CALIDAD, 2, { base, documentos: [] })).rejects.toMatchObject({
      estado: 409,
      texto: error,
    } satisfies Partial<ErrorApi>);
  });
});
