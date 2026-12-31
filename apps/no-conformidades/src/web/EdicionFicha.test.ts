import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PersonaElegible } from "../shared/alta-proyecto";
import { MAX_BYTES_DOCUMENTO } from "../shared/documentos-proyecto";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import type { ValoresTarea } from "../shared/tareas-proyecto";
import { ErrorApi } from "./api";
import { borrarNota, crearDocumento, crearTarea, editarTarea, habilitar } from "./api-ficha";
import { BorrarNc } from "./BorrarNc";
import { CampoFichero } from "./CampoFichero";
import { EdicionAcciones, FormularioTarea } from "./EdicionAcciones";
import { EdicionDocumentos } from "./EdicionDocumentos";
import { EdicionEficacia } from "./EdicionEficacia";
import { EdicionNotas } from "./EdicionNotas";
import {
  alGrabar,
  alLlegar,
  alRechazar,
  avisoSigueCerrada,
  avisoVinculadas,
  cambiar,
  cargarAhora,
  comprobarDocumento,
  comprobarFichero,
  conflictoDe,
  conservarLoMio,
  deQuien,
  diferencias,
  empezar,
  estaSucio,
  fraseAlEliminar,
  fraseEstado,
  impedimento,
  opcionesResponsable,
  pideTarea,
  preguntaAccion,
  preguntaTarea,
  recienNoConforme,
  tituloDe,
  valorDe,
} from "./edicion-ficha";
import { FichaEditable } from "./FichaEditable";
import { NoGrabado } from "./Formulario";

const CALIDAD: Me = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
const TECNICO: Me = { nombre: "Persona Prueba01", rol: "tecnico", tablero: false };
const VIENDO: Me = { ...CALIDAD, suplantacion: { actor: "Persona Prueba05", modo: "ver" } };
const JEFES: PersonaElegible[] = [
  { id: 1, valor: "prueba01", nombre: "Persona Prueba01" },
  { id: 2, valor: "prueba02", nombre: "Persona Prueba02" },
];
const VALORES: ValoresTarea = {
  tarea: "Imprimir",
  inicio: "2026-12-01",
  finPrevisto: "2026-12-20",
  finReal: "",
  responsable: "prueba01",
  notas: "",
};
const comunes = {
  responsable: "Persona Prueba01",
  inicio: null,
  finPrevisto: null,
  finReal: null,
  notas: "",
  cambios: 0,
};
const tarea = (id: number, numero: number, documentos: FichaNc["documentos"] = []) => ({
  ...comunes,
  id,
  numero,
  texto: `Tarea ${id}`,
  estado: "REGISTRADA" as const,
  documentos,
});
const DOCUMENTOS: FichaNc["documentos"] = [
  { id: 1, titulo: "Foto", archivo: "NC0004_01.jpg" },
  { id: 2, titulo: "Lista", archivo: "NC0004_AR0412_01.pdf" },
  { id: 3, titulo: "Presupuesto", archivo: "NC0004_AR0999_01.pdf", deTareaEliminada: true },
];
const NC: FichaNc = {
  id: 4,
  codigo: "NC0004",
  estado: "ENEJECUCION",
  original: null,
  general: {
    ...{ expediente: "", juridica: "", descripcion: "", causa: "", tipo: "" },
    ...{ entidadResponsable: "", detectadoPor: "", responsableCalidad: "" },
    ...{ vehiculo: "", concesion: "", motivoNoRequiere: "" },
    jefeProyecto: "Persona Prueba01",
    riesgos: [],
    apertura: null,
    cierrePrevisto: null,
    cierre: null,
    requiereControl: "Sí",
  },
  porCompletar: [],
  acciones: [
    {
      ...comunes,
      id: 41,
      numero: 1,
      texto: "Corregir",
      estado: "ACTIVA",
      tareas: [tarea(411, 1), tarea(412, 2, DOCUMENTOS.slice(1, 2))],
    },
    { ...comunes, id: 42, numero: 2, texto: "Cambiar", estado: "SINACCIONES", tareas: [] },
  ],
  eficacia: {
    prevista: "2027-02-15",
    control: "Revisar",
    fecha: null,
    resultado: "",
    conforme: "",
  },
  replanificaciones: [],
  notas: "Una nota.",
  documentos: DOCUMENTOS,
  motivoBorrado: null,
};
const ORIGINAL = { id: 7, codigo: "NC0007", estado: "ENEJECUCION" as const };
const VINCULADA: FichaNc = { ...NC, original: ORIGINAL };
const BORRADA: FichaNc = { ...NC, estado: "BORRADA", motivoBorrado: "Por error." };

const leido = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Una parte de la ficha, como la ve esa persona. */
function pintar(parte: ReactElement, nc: FichaNc = NC, me: Me = CALIDAD): string {
  const cliente = new QueryClient();
  const router = createMemoryRouter([
    { path: "*", element: createElement(FichaEditable, { nc, me }, parte) },
  ]);
  return renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(RouterProvider, { router }),
    ),
  ).replaceAll("<!-- -->", "");
}
const eficacia = (nc: FichaNc = NC) =>
  createElement(EdicionEficacia, { eficacia: nc.eficacia as NonNullable<FichaNc["eficacia"]> });

describe("quién puede cambiar y cuándo", () => {
  it("dice por qué no se puede, con el texto de cada pestaña", () => {
    const nada = (nc: FichaNc, rol: Me["rol"] = "calidad") =>
      (["acciones", "eficacia", "notas", "documentos"] as const).map((p) =>
        impedimento(nc, rol, p),
      );
    expect(nada(NC)).toEqual([undefined, undefined, undefined, undefined]);
    expect(nada(NC, "tecnico")).toEqual([
      "Solo Calidad y los administradores cambian las acciones y las tareas.",
      "Solo Calidad y los administradores cambian el control de eficacia.",
      "Solo Calidad y los administradores pueden cambiarlo.",
      "Solo Calidad y los administradores pueden cambiarlo.",
    ]);
    expect(nada(VINCULADA)).toEqual([
      "Está vinculada a NC0007: las acciones y tareas son las de la original y se cambian allí.",
      "Está vinculada a NC0007: el control de eficacia es el de la original y se cambia allí.",
      "Está vinculada a NC0007: es lo de la original y se cambia allí.",
      "Está vinculada a NC0007: es lo de la original y se cambia allí.",
    ]);
    const habilitarla = "Está borrada. Para cambiarla, primero hay que habilitarla.";
    expect(nada(BORRADA)).toEqual([
      "Está borrada. Para cambiar sus acciones, primero hay que habilitarla.",
      ...[habilitarla, habilitarla, habilitarla],
    ]);
    const sinIndicar = { ...NC, general: { ...NC.general, requiereControl: "" } };
    expect(impedimento(sinIndicar, "calidad", "eficacia")).toBe(
      "No tiene indicado si requiere control de eficacia. Se cambia en «General».",
    );
  });

  it.each([
    ["acciones", () => createElement(EdicionAcciones), "Añadir acción"],
    ["control", eficacia, "Grabar"],
    ["notas", () => createElement(EdicionNotas), "Eliminar la nota"],
    ["documentos", () => createElement(EdicionDocumentos), "Añadir documento"],
  ])("%s: solo Calidad ve cómo cambiarlo", (_parte, parte, boton) => {
    expect(pintar(parte())).toContain(boton);
    for (const [nc, me] of [
      [NC, TECNICO],
      [VINCULADA, CALIDAD],
      [BORRADA, CALIDAD],
    ] as const) {
      // A las tareas de una vinculada, solo un documento: es la prueba siguiente.
      const html = pintar(parte(), nc, me).replace(/<button[^>]* a la tarea .*?<\/button>/g, "");
      expect(html).not.toMatch(/Añadir|Editar|Eliminar|Grabar|Cambiar título|<textarea/);
      expect(html).toContain('<p class="note">');
    }
  });

  it("en una vinculada, Calidad añade documentos a las tareas de la original si esta los admite", () => {
    const botones = (nc: FichaNc, me = CALIDAD) =>
      pintar(createElement(EdicionAcciones), nc, me).match(
        /Añadir un documento a la tarea \d\.\d/g,
      );
    const de = (cambios: object) => ({ ...VINCULADA, original: { ...ORIGINAL, ...cambios } });
    expect(botones(VINCULADA)).toEqual([
      "Añadir un documento a la tarea 1.1",
      "Añadir un documento a la tarea 1.2",
    ]);
    expect(leido(pintar(createElement(EdicionAcciones), VINCULADA))).toContain(
      "se cambian allí. Desde aquí solo se pueden añadir documentos a sus tareas.",
    );
    const suya: FichaNc = { ...VINCULADA, estado: "BORRADA" };
    const cerradas = [NC, suya, de({ estado: "BORRADA" }), de({ vinculada: true })];
    expect(cerradas.map((nc) => botones(nc))).toEqual([null, null, null, null]);
    expect(botones(VINCULADA, TECNICO)).toBeNull();
  });

  it("viendo como otra persona, no se puede grabar y dice por qué", () => {
    for (const parte of [eficacia, () => createElement(EdicionNotas)]) {
      const html = pintar(parte(), NC, VIENDO);
      expect(html).toMatch(/type="submit"[^>]*aria-disabled="true" aria-describedby/);
      expect(html).toContain("en solo lectura: no puede grabar.");
    }
  });

  it("con datos generales por completar, no se añaden acciones ni tareas", () => {
    const html = pintar(createElement(EdicionAcciones), { ...NC, porCompletar: ["general"] });
    expect(html).toContain("Faltan datos en «General». Complételos para poder añadir acciones.");
    expect(html).not.toContain("Añadir");
    expect(html).toContain('aria-label="Editar la acción 1"');
  });

  it("en la cabecera, «Borrar» o «Habilitar»; a un técnico, nada", () => {
    const cabecera = (nc: FichaNc, me = CALIDAD) => leido(pintar(createElement(BorrarNc), nc, me));
    expect(cabecera(NC)).toBe("Borrar");
    expect(cabecera(VINCULADA)).toBe("Borrar");
    expect(cabecera(BORRADA)).toBe("Habilitar");
    expect(cabecera(NC, TECNICO)).toBe("");
  });
});

describe("lo que se dice", () => {
  it("al cambiar el estado, las frases del Access", () => {
    const frase = (estadoAntes: string | null, estado: string) =>
      fraseEstado({ estadoAntes, estado });
    expect(frase("ENEJECUCION", "ENEJECUCION")).toBeUndefined();
    expect(frase("ENEJECUCION", "Cerrada")).toBe("La NC de proyecto pasa a estar cerrada");
    expect(frase("Cerrada", "ENEJECUCION")).toBe("La NC de proyecto ha dejado de estar cerrada");
    expect(frase("Cerrada", "CERRADAPTECE")).toBe("La NC de proyecto ha dejado de estar cerrada");
    expect(frase("ENEJECUCION", "CERRADAPTECE")).toBe(
      "Esta tarea cierra las acciones de la No Conformidad. Su estado pasa a ser «Cerrada Pendiente de control de eficacia»; pasará a «Cerrada» cuando se registre un control de eficacia conforme.",
    );
    expect(frase("ENEJECUCION", "CERRADAPTECECADUCADA")).toContain("eficacia caducada»");
    // Al eliminar una, lo que cierra las acciones no es «esta tarea».
    const alEliminar = (estadoAntes: string | null, estado: string) =>
      fraseAlEliminar({ estadoAntes, estado });
    expect(alEliminar("ENEJECUCION", "CERRADAPTECE")).toBe(
      "Su estado pasa a ser «Cerrada Pendiente de control de eficacia».",
    );
    expect(alEliminar("ENEJECUCION", "Cerrada")).toBe("La NC de proyecto pasa a estar cerrada");
    expect(alEliminar("ENEJECUCION", "ENEJECUCION")).toBeUndefined();
    // Quitar un «no conforme» no es cosa de ninguna tarea.
    expect(frase("CERRADACENOCONFORME", "CERRADAPTECE")).toBeUndefined();
  });

  it("tras una acción nueva, avisa solo si sigue cerrada", () => {
    expect(avisoSigueCerrada({ estado: "Cerrada" })).toBe(
      "La no conformidad sigue cerrada. Añada una tarea a la acción para que vuelva a estar en ejecución.",
    );
    expect(avisoSigueCerrada({ estado: "ACSSINTAREAS" })).toBeUndefined();
  });

  it("antes de eliminar, cuánto se va, cuánto se queda y que no se deshace", () => {
    expect(preguntaAccion("Corregir", 0, { documentos: 0, replanificaciones: 0 })).toBe(
      "«Corregir». No se puede deshacer.",
    );
    expect(preguntaAccion("Corregir", 1, { documentos: 1, replanificaciones: 1 })).toBe(
      "«Corregir». Se elimina junto con su tarea. Se elimina también 1 replanificación. Su documento se conserva en «Documentos». No se puede deshacer.",
    );
    expect(preguntaAccion("Corregir", 2, { documentos: 3, replanificaciones: 4 })).toBe(
      "«Corregir». Se elimina junto con sus 2 tareas. Se eliminan también 4 replanificaciones. Sus 3 documentos se conservan en «Documentos». No se puede deshacer.",
    );
    expect(preguntaTarea("Imprimir", { documentos: 0, replanificaciones: 2 })).toBe(
      "«Imprimir». Se eliminan también 2 replanificaciones. No se puede deshacer.",
    );
  });

  it("al borrar, cuántas vinculadas tiene y cuáles", () => {
    expect(avisoVinculadas([])).toBeUndefined();
    expect(avisoVinculadas(["NC0030"])).toBe(
      "Tiene una vinculada, NC0030. No se borra y seguirá enseñando los datos de esta.",
    );
    expect(avisoVinculadas(["NC0030", "NC0031", "NC0032"])).toBe(
      "Tiene 3 vinculadas: NC0030, NC0031 y NC0032. No se borran y seguirán enseñando los datos de esta.",
    );
  });

  it("de quién es cada documento", () => {
    expect(DOCUMENTOS.map((d) => deQuien(NC, d))).toEqual([
      "No conformidad",
      "Tarea 1.2",
      "De una tarea eliminada",
    ]);
    expect(deQuien(VINCULADA, { id: 9, titulo: "", archivo: "" })).toBe("De NC0007");
    const html = leido(pintar(createElement(EdicionDocumentos)));
    expect(html).toContain("Lista Tarea 1.2 NC0004_AR0412_01.pdf Cambiar título Eliminar");
  });
});

describe("el formulario de una tarea", () => {
  it("pide el motivo solo si cambia un fin previsto que ya tenía", () => {
    const motivo = (finPrevisto: string, base?: ValoresTarea) =>
      pideTarea({ ...VALORES, finPrevisto }, base, 0).motivo;
    expect(motivo("2027-01-15", VALORES)).toBe(true);
    expect(motivo("2026-12-20", VALORES)).toBe(false);
    expect(motivo("2027-01-15", { ...VALORES, finPrevisto: "" })).toBe(false);
    expect(motivo("2027-01-15")).toBe(false);
  });

  it("pide la evidencia al terminarla, si no tiene documentos", () => {
    const fin = { ...VALORES, finReal: "2026-12-26" };
    expect(pideTarea(fin, VALORES, 0).evidencia).toBe(true);
    expect(pideTarea(fin, undefined, 0).evidencia).toBe(true);
    expect(pideTarea(fin, VALORES, 1).evidencia).toBe(false);
    expect(pideTarea(fin, fin, 0).evidencia).toBe(false);
    expect(pideTarea(VALORES, fin, 0).evidencia).toBe(false);
  });

  it("avisa si el fin previsto es anterior al inicio", () => {
    const avisa = (finPrevisto: string) =>
      pideTarea({ ...VALORES, finPrevisto }, VALORES, 0).finAntesDelInicio;
    expect(avisa("2026-11-30")).toBe(true);
    expect(avisa("2026-12-01")).toBe(false);
    expect(avisa("")).toBe(false);
  });

  it("lleva los campos del dibujo, y el responsable de la acción", () => {
    const [accion] = NC.acciones;
    if (!accion) throw new Error("Falta la acción");
    const html = pintar(
      createElement(FormularioTarea, {
        accion,
        guardada: undefined,
        jefes: JEFES,
        nombreResponsable: "",
        cerrar: () => {},
      }),
    );
    const etiquetas = [...html.matchAll(/<label for="[^"]+">(.*?)<\/label>/g)];
    expect(etiquetas.map(([, texto = ""]) => leido(texto))).toEqual([
      ...["Tarea *", "Inicio", "Fin previsto", "Fin real", "Responsable", "Notas"],
    ]);
    expect(html).toContain('<option value="prueba01" selected="">Persona Prueba01</option>');
    expect(leido(html)).toContain("Añadir tarea Acción 1. Corregir");
  });

  it("un responsable que ya no se ofrece sigue en la lista; con dos iguales no se elige ninguno", () => {
    expect(opcionesResponsable(JEFES, "prueba09", "Persona Prueba09")[0]).toEqual({
      valor: "prueba09",
      texto: "Persona Prueba09",
    });
    expect(opcionesResponsable(JEFES, "prueba01", "")).toHaveLength(2);
    expect(valorDe(JEFES, "Persona Prueba02")).toBe("prueba02");
    expect(
      valorDe([...JEFES, { id: 3, valor: "x", nombre: "Persona Prueba02" }], "Persona Prueba02"),
    ).toBe("");
  });
});

describe("los ficheros", () => {
  it("el título propuesto es el nombre sin extensión", () => {
    expect(tituloDe("Lista de equipos.v2.pdf")).toBe("Lista de equipos.v2");
    expect(tituloDe("sin extension")).toBe("sin extension");
  });

  it("comprueba la extensión y el tamaño con los mensajes del servidor", () => {
    expect(comprobarFichero({ name: "a.PDF", size: MAX_BYTES_DOCUMENTO })).toBeUndefined();
    expect(comprobarFichero({ name: "a.exe", size: 1 })).toMatch(
      /^Ese tipo de fichero no se admite/,
    );
    expect(comprobarFichero({ name: "pdf", size: 1 })).toMatch(/^Ese tipo/);
    expect(comprobarFichero({ name: "a.pdf", size: MAX_BYTES_DOCUMENTO + 1 })).toBe(
      "El fichero supera el tamaño máximo de 50 MB.",
    );
    expect(comprobarDocumento(" ", undefined)).toEqual({
      fichero: "Elija un fichero",
      titulo: "Escriba el título",
    });
    expect(comprobarDocumento("a".repeat(256), { name: "a.pdf", size: 1 })).toEqual({
      titulo: "No puede pasar de 255 caracteres",
    });
  });

  it("lo que se admite se lee antes de elegir", () => {
    const html = renderToString(
      createElement(CampoFichero, {
        campo: "fichero",
        etiqueta: "Fichero",
        error: undefined,
        elegir: () => {},
      }),
    );
    expect(html).toMatch(/aria-describedby="alta-fichero-ayuda"/);
    expect(leido(html)).toMatch(/Se admiten: pdf, doc, .*yml\. Tamaño máximo: 50 MB\.$/);
  });
});

describe("lo escrito no se pierde", () => {
  const BASE = { accion: "Corregir", notas: "", responsable: "" };
  const cambiada = (ahora: object, cuando = "2026-12-27T10:42:07") =>
    new ErrorApi(
      409,
      "cambiada",
      "No se ha grabado: Persona Prueba04 ha cambiado esta acción.",
      undefined,
      { cuando, ...ahora },
    );

  it("la ficha que llega otra vez solo se copia si no hay nada escrito", () => {
    const nueva = { ...BASE, notas: "De otra persona" };
    expect(alLlegar(empezar(BASE), nueva)).toEqual(empezar(nueva));
    const escrito = cambiar(empezar(BASE), { notas: "Mía" });
    expect(alLlegar(escrito, BASE)).toBe(escrito);
    expect(alLlegar(escrito, nueva)).toMatchObject({ base: BASE, valores: { notas: "Mía" } });
  });

  it("un rechazo deja lo escrito y dice cada cosa en su sitio", () => {
    const escrito = cambiar(empezar(BASE), { accion: "" });
    const mal = alRechazar(escrito, new ErrorApi(400, undefined, "Faltan", { accion: "Escriba" }));
    expect(mal).toMatchObject({ valores: { accion: "" }, errores: { accion: "Escriba" } });
    expect(mal.fallo).toBeUndefined();
    expect(cambiar(mal, { notas: "x" }).errores).toEqual({ accion: "Escriba" });
    expect(cambiar(mal, { accion: "x" }).errores).toEqual({});
    const otro = new ErrorApi(409, undefined, "Está borrada.", undefined);
    expect(alRechazar(escrito, otro)).toMatchObject({ valores: { accion: "" }, fallo: otro });
    expect(estaSucio(alGrabar(escrito, escrito.valores))).toBe(false);
  });

  it("un conflicto dice quién y a qué hora, y el día si no es hoy", () => {
    const frase = (error: unknown) => conflictoDe(error, "2026-12-27")?.frase;
    expect(frase(cambiada({ nota: "" }))).toBe(
      "No se ha grabado: Persona Prueba04 ha cambiado esta acción a las 10:42.",
    );
    expect(frase(cambiada({ nota: "" }, "2026-12-26T09:05:00"))).toBe(
      "No se ha grabado: Persona Prueba04 ha cambiado esta acción el 26/12/2026 a las 09:05.",
    );
    expect(conflictoDe(new ErrorApi(409, undefined, "No hay cambios"))).toBeUndefined();
    expect(conflictoDe(cambiada({ titulo: "Otro" }))?.ahora).toEqual({ titulo: "Otro" });
  });

  it("deja conservar lo suyo, sin deshacer lo de la otra persona, o cargar lo de ahora", () => {
    const ahora = { accion: "Corregir todo", notas: "Suya", responsable: "" };
    const f = alRechazar(cambiar(empezar(BASE), { notas: "Mía" }), cambiada({ valores: ahora }));
    expect(diferencias(f)).toEqual([
      { campo: "accion", ahora: "Corregir todo", suyo: "Corregir", tocado: false },
      { campo: "notas", ahora: "Suya", suyo: "Mía", tocado: true },
    ]);
    expect(conservarLoMio(f)).toMatchObject({
      base: ahora,
      valores: { accion: "Corregir todo", notas: "Mía", responsable: "" },
    });
    expect(conservarLoMio(f).conflicto).toBeUndefined();
    expect(cargarAhora(f)).toMatchObject({ base: ahora, valores: ahora });
    // La ficha todavía no ha llegado otra vez: lo cargado no vuelve a lo de antes.
    expect(alLlegar(cargarAhora(f), BASE)).toMatchObject({ base: ahora, valores: ahora });
    expect(alLlegar(cargarAhora(f), ahora).valores).toEqual(ahora);
    const html = renderToString(
      createElement(NoGrabado, {
        de: {
          ...f,
          sinSitio: [],
          aviso: { current: null },
          cargar: () => {},
          conservar: () => {},
        },
        etiquetas: { accion: "Acción correctiva", notas: "Notas" },
      }),
    );
    const texto = leido(html.replaceAll("<!-- -->", ""));
    expect(texto).toContain("Notas Guardado ahora: Suya En su pantalla: Mía");
    expect(texto).toContain("Conservar lo mío Cargar lo guardado ahora");
  });

  it("solo un resultado nuevo que no es conforme pregunta por nuevas acciones", () => {
    const v = { fechaPrevista: "", control: "", fecha: "", resultado: "", conforme: "" };
    const no = { ...v, conforme: "No" };
    expect(recienNoConforme(v, no)).toBe(true);
    expect(recienNoConforme(no, { ...no, control: "Otro" })).toBe(false);
    expect(recienNoConforme(v, { ...v, conforme: "Sí" })).toBe(false);
  });
});

describe("lo que se envía", () => {
  afterEach(() => vi.unstubAllGlobals());
  const GUARDADA = { codigo: "NC0004", estadoAntes: null, estado: "ENEJECUCION" };
  const espiar = (respuesta: object) => {
    const pedir = vi.fn(async (_url: string, _opciones: RequestInit) => Response.json(respuesta));
    vi.stubGlobal("fetch", pedir);
    return () => {
      const [url = "", opciones] = pedir.mock.calls[0] ?? [];
      const cabeceras = new Headers(opciones?.headers);
      return {
        ruta: `${opciones?.method} ${url.replace(/^.*\/api/, "/api")}`,
        cuerpo: opciones?.body,
        confirmada: cabeceras.get("X-Confirmar-Actuar"),
        tipo: cabeceras.get("Content-Type"),
      };
    };
  };
  const actuando: Me = {
    ...CALIDAD,
    suplantacion: { actor: "Persona Prueba05", modo: "actuar" },
  };
  const fichero = new File(["contenido"], "lista.pdf");

  it("una tarea sin evidencia va como JSON; con ella, como formulario y también confirmada", async () => {
    const cuerpo = { base: VALORES, valores: VALORES, motivo: "" };
    let visto = espiar(GUARDADA);
    await editarTarea(CALIDAD, 4, 411, cuerpo);
    expect(visto()).toMatchObject({
      ruta: "PUT /api/nc-proyecto/4/tareas/411",
      tipo: "application/json",
      confirmada: null,
    });
    visto = espiar(GUARDADA);
    await crearTarea(actuando, 4, 41, VALORES, { fichero, titulo: "Lista" });
    const enviado = visto();
    expect(enviado).toMatchObject({
      ruta: "POST /api/nc-proyecto/4/acciones/41/tareas",
      confirmada: "1",
      // El navegador pone el tipo, con el separador del formulario.
      tipo: null,
    });
    const datos = enviado.cuerpo as FormData;
    expect(JSON.parse(String(datos.get("datos")))).toEqual(VALORES);
    expect(datos.get("tituloEvidencia")).toBe("Lista");
    expect((datos.get("evidencia") as File).name).toBe("lista.pdf");
  });

  it("un documento, a la no conformidad o a su tarea", async () => {
    const documento = { id: 9, titulo: "Lista", archivo: "NC0004_w9.pdf" };
    for (const [de, ruta] of [
      ["", "POST /api/nc-proyecto/4/documentos"],
      ["411", "POST /api/nc-proyecto/4/tareas/411/documentos"],
    ] as const) {
      const visto = espiar(documento);
      await crearDocumento(actuando, 4, { tarea: de, titulo: "Lista", fichero });
      expect(visto()).toMatchObject({ ruta, confirmada: "1", tipo: null });
    }
  });

  it("quitar la nota lleva la que se miraba; habilitar no lleva nada", async () => {
    let visto = espiar(GUARDADA);
    await borrarNota(CALIDAD, 4, "Una nota.");
    expect(visto()).toMatchObject({
      ruta: "DELETE /api/nc-proyecto/4/nota",
      cuerpo: '{"base":"Una nota."}',
    });
    visto = espiar(GUARDADA);
    await habilitar(CALIDAD, 4);
    expect(visto()).toMatchObject({
      ruta: "DELETE /api/nc-proyecto/4/borrado",
      cuerpo: undefined,
      tipo: null,
    });
  });
});
