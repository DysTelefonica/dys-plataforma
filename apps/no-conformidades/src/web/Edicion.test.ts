import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ExpedienteElegible,
  MENSAJES_ALTA,
  type OpcionesAlta,
  type PersonaElegible,
} from "../shared/alta-proyecto";
import type { EdicionNc, ValoresNc } from "../shared/edicion-proyecto";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import { App } from "./App";
import { listas } from "./alta";
import { ErrorApi, guardarNcProyecto } from "./api";
import { CambiosTraidos, Conflicto } from "./Edicion";
import {
  aFormulario,
  comprobarEdicion,
  fusionar,
  hayCambios,
  partir,
  pierdeControl,
  textoCierre,
  textoConflicto,
} from "./reglas-edicion";

const CALIDAD: Me = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
const persona = (id: number, valor = `Persona Prueba0${id}`): PersonaElegible => ({
  id,
  valor,
  nombre: `Persona Prueba0${id}`,
});
const OPCIONES: OpcionesAlta = {
  tipos: [
    { id: 1, nombre: "Tipo de prueba 1" },
    { id: 2, nombre: "Tipo de prueba 2" },
  ],
  calidad: [persona(3), persona(4)],
  jefes: [persona(1, "prueba01"), persona(2, "prueba02")],
};
const EXPEDIENTE: ExpedienteElegible = {
  id: 1,
  codexp: "EXP-PRUEBA-01",
  nemotecnico: "PRUEBA UNO",
  titulo: "Expediente de prueba 1",
  juridicas: "Jurídica Prueba A",
  responsableCalidad: persona(3),
  jefeProyecto: persona(1, "prueba01"),
};
const BASE: ValoresNc = {
  idExpediente: 1,
  descripcion: "Descripción de prueba",
  causa: "Causa\r\nde prueba",
  idTipo: 1,
  fechaApertura: "2026-02-01",
  detectadoPor: "Cliente",
  entidadResponsable: "Telefónica",
  responsableCalidad: "Persona Prueba03",
  jefeProyecto: "prueba01",
  requiereControlEficacia: "Sí",
  fechaPrevistaControlEficacia: "2099-06-01",
  controlEficacia: "Plan de prueba",
  motivoNoRequiereControlEficacia: "",
  vehiculo: "",
  concesion: "",
};
/** Como están muchas de las antiguas. */
const ANTIGUA: ValoresNc = {
  ...BASE,
  responsableCalidad: "",
  requiereControlEficacia: "No",
  fechaPrevistaControlEficacia: "",
  controlEficacia: "",
};
const de = (base: ValoresNc, expediente: ExpedienteElegible | null = EXPEDIENTE) =>
  partir(base, expediente, OPCIONES.calidad);

const limpio = (html: string) => html.replaceAll("<!-- -->", "");
const leido = (html: string) =>
  limpio(html)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("con qué empieza la edición", () => {
  it("con lo guardado; sin responsable de Calidad, con el del expediente", () => {
    expect(de(BASE).puesto).toEqual({ ...aFormulario(BASE), idExpediente: "1", idTipo: "1" });
    expect(de(ANTIGUA).puesto.responsableCalidad).toBe("Persona Prueba03");
    // De Calidad se propone solo a quien se ofrece.
    const antiguo = { ...EXPEDIENTE, responsableCalidad: persona(9) };
    expect(de(ANTIGUA, antiguo).puesto.responsableCalidad).toBe("");
    expect(de({ ...BASE, responsableCalidad: "Otra" }).puesto.responsableCalidad).toBe("Otra");
  });

  it("sin jefe de proyecto, con el del expediente, si lo tiene", () => {
    const sinJefe = { ...BASE, jefeProyecto: "" };
    expect(de(sinJefe).puesto.jefeProyecto).toBe("prueba01");
    expect(de(sinJefe, { ...EXPEDIENTE, jefeProyecto: null }).puesto.jefeProyecto).toBe("");
    expect(de(sinJefe, null).puesto.jefeProyecto).toBe("");
    expect(de({ ...BASE, jefeProyecto: "prueba02" }).puesto.jefeProyecto).toBe("prueba02");
  });

  it("si el expediente ya no existe, hay que elegir otro", () => {
    const { base, puesto } = de(BASE, null);
    expect(comprobarEdicion(puesto, base, false).errores).toEqual({
      idExpediente: MENSAJES_ALTA.idExpediente,
    });
  });

  it("lo guardado que ya no se ofrece se ofrece como valor actual, y lo demás no se repite", () => {
    const actuales = aFormulario({
      ...BASE,
      idTipo: 9,
      entidadResponsable: "Entidad antigua",
      responsableCalidad: "Persona Prueba09",
      jefeProyecto: "PRUEBA02",
    });
    const con = listas(OPCIONES, actuales);
    expect(con.idTipo?.[0]).toEqual({ valor: "9", texto: "Tipo 9 (valor actual)" });
    expect(con.entidadResponsable?.[0]?.texto).toBe("Entidad antigua (valor actual)");
    expect(con.responsableCalidad?.[0]?.texto).toBe("Persona Prueba09 (valor actual)");
    expect(con.jefeProyecto?.[0]).toEqual({
      valor: "PRUEBA02",
      texto: "Persona Prueba02 (valor actual)",
    });
    expect(con.detectadoPor).toHaveLength(4);
    expect(listas(OPCIONES, aFormulario(BASE))).toEqual(listas(OPCIONES));
  });
});

describe("lo que se graba", () => {
  it("sin tocar nada no hay cambios; el responsable propuesto lo es", () => {
    expect(hayCambios(de(BASE).puesto, BASE, false)).toBe(false);
    // Los espacios de alrededor y los saltos de línea del navegador no cuentan: el servidor tampoco los cuenta.
    const casi = { ...de(BASE).puesto, causa: " Causa\nde prueba " };
    expect(hayCambios(casi, BASE, false)).toBe(false);
    expect(hayCambios(de(ANTIGUA).puesto, ANTIGUA, false)).toBe(true);
  });

  it("el jefe de proyecto propuesto también es un cambio, y se envía; si se quita, no", () => {
    const sinJefe = { ...BASE, jefeProyecto: "" };
    const { puesto } = de(sinJefe);
    for (const vinculada of [false, true]) {
      expect(hayCambios(puesto, sinJefe, vinculada)).toBe(true);
      expect(comprobarEdicion(puesto, sinJefe, vinculada).cambio?.valores).toEqual({
        ...sinJefe,
        jefeProyecto: "prueba01",
      });
    }
    expect(hayCambios({ ...puesto, jefeProyecto: "" }, sinJefe, false)).toBe(false);
  });

  it("lo que no se ha tocado va como llegó", () => {
    const { cambio } = comprobarEdicion({ ...de(BASE).puesto, vehiculo: "Uno" }, BASE, false);
    expect(cambio).toEqual({ base: BASE, valores: { ...BASE, vehiculo: "Uno" } });
  });

  it("falta el motivo de una antigua; lo que ya no se ofrece vale si no se cambia, y vacío no", () => {
    const { puesto } = de(ANTIGUA);
    expect(comprobarEdicion(puesto, ANTIGUA, false).errores).toEqual({
      motivoNoRequiereControlEficacia: MENSAJES_ALTA.motivoNoRequiereControlEficacia,
    });
    const rara = { ...BASE, entidadResponsable: "Entidad antigua", detectadoPor: "Otro" };
    const valores = { ...de(rara).puesto, causa: "Otra" };
    expect(comprobarEdicion(valores, rara, false).errores).toEqual({});
    const vacia = { ...rara, entidadResponsable: "" };
    expect(comprobarEdicion(de(vacia).puesto, vacia, false).errores).toEqual({
      entidadResponsable: MENSAJES_ALTA.entidadResponsable,
    });
  });

  it("de «Sí» a «No» el plan sale vacío; si se vuelve a «Sí», es el que había", () => {
    const no = {
      ...de(BASE).puesto,
      requiereControlEficacia: "No",
      motivoNoRequiereControlEficacia: "Motivo",
    };
    expect(comprobarEdicion(no, BASE, false).cambio?.valores).toMatchObject({
      requiereControlEficacia: "No",
      fechaPrevistaControlEficacia: "",
      controlEficacia: "",
    });
    const vuelta = { ...no, requiereControlEficacia: "Sí" };
    expect(hayCambios(vuelta, BASE, false)).toBe(false);
  });

  it("solo pregunta si se pierde un plan o un resultado", () => {
    const no = (base: ValoresNc) => ({ ...de(base).puesto, requiereControlEficacia: "No" });
    const sinPlan = { ...BASE, fechaPrevistaControlEficacia: "", controlEficacia: "" };
    const vacia = { prevista: null, control: "", fecha: null, resultado: "", conforme: "" };
    expect(pierdeControl(no(BASE), BASE, vacia)).toBe(true);
    expect(pierdeControl(no(sinPlan), sinPlan, vacia)).toBe(false);
    expect(pierdeControl(no(sinPlan), sinPlan, { ...vacia, resultado: "Bien" })).toBe(true);
    expect(pierdeControl(de(BASE).puesto, BASE, vacia)).toBe(false);
    expect(pierdeControl(no(ANTIGUA), ANTIGUA, null)).toBe(false);
  });

  it("de una vinculada solo cuenta lo suyo", () => {
    const { puesto } = de(BASE);
    expect(hayCambios({ ...puesto, causa: "Otra", jefeProyecto: "" }, BASE, true)).toBe(false);
    const { cambio, errores } = comprobarEdicion({ ...puesto, descripcion: "" }, BASE, true);
    expect(cambio).toBeUndefined();
    expect(errores).toEqual({ descripcion: MENSAJES_ALTA.descripcion });
    const sinCausa = { ...BASE, causa: "", idTipo: null };
    const suya = { ...de(sinCausa).puesto, descripcion: "Otra" };
    expect(comprobarEdicion(suya, sinCausa, true).errores).toEqual({});
  });
});

describe("cuando otra persona la ha cambiado", () => {
  const fusion = (mio: object, ahora: Partial<ValoresNc>, base = BASE) =>
    fusionar(de(base), { ...de(base).puesto, ...mio }, de({ ...base, ...ahora }));

  it("lo que no se ha tocado toma el valor de ahora; lo propio se conserva", () => {
    expect(fusion({ vehiculo: "Mío" }, { idTipo: 2 })).toEqual({
      valores: { ...de(BASE).puesto, vehiculo: "Mío", idTipo: "2" },
      traidos: ["idTipo"],
      choques: [],
    });
  });

  it("lo que han cambiado las dos se queda como lo tiene quien edita", () => {
    const { valores, traidos, choques } = fusion(
      { descripcion: "Mía", causa: "" },
      { descripcion: "Suya", causa: "Otra" },
    );
    expect(valores).toMatchObject({ descripcion: "Mía", causa: "" });
    expect([traidos, choques]).toEqual([[], ["descripcion", "causa"]]);
  });

  it("si las dos han puesto lo mismo, no hay nada que decir", () => {
    const { valores, traidos, choques } = fusion(
      { descripcion: "Igual " },
      { descripcion: "Igual" },
    );
    expect([valores.descripcion, traidos, choques]).toEqual(["Igual ", [], []]);
  });

  it("un segundo conflicto parte de lo que ya se trajo", () => {
    const primera = fusion({ descripcion: "Mía" }, { descripcion: "Suya", idTipo: 2 });
    const antes = de({ ...BASE, descripcion: "Suya", idTipo: 2 });
    const ahora = de({ ...BASE, descripcion: "Suya", idTipo: 1, vehiculo: "Otro" });
    const segunda = fusionar(antes, primera.valores, ahora);
    expect(segunda.valores).toMatchObject({ descripcion: "Mía", idTipo: "1", vehiculo: "Otro" });
    expect([segunda.traidos, segunda.choques]).toEqual([["idTipo", "vehiculo"], []]);
  });

  it("el responsable propuesto no es de quien edita: vale el que haya puesto la otra persona", () => {
    const { valores, traidos } = fusion({}, { responsableCalidad: "Persona Prueba04" }, ANTIGUA);
    expect([valores.responsableCalidad, traidos]).toEqual([
      "Persona Prueba04",
      ["responsableCalidad"],
    ]);
    expect(fusion({}, { vehiculo: "Otro" }, ANTIGUA).valores.responsableCalidad).toBe(
      "Persona Prueba03",
    );
  });

  it("si se ha escrito el plan y la otra persona dice «No», el plan sigue a la vista", () => {
    const { valores, choques } = fusion(
      { controlEficacia: "Mi plan" },
      {
        requiereControlEficacia: "No",
        motivoNoRequiereControlEficacia: "Motivo",
        fechaPrevistaControlEficacia: "",
        controlEficacia: "",
      },
    );
    expect(valores).toMatchObject({ requiereControlEficacia: "Sí", controlEficacia: "Mi plan" });
    expect(choques).toEqual(["requiereControlEficacia", "controlEficacia"]);
  });
});

describe("lo que se dice", () => {
  afterEach(() => vi.useRealTimers());

  it("quién la ha cambiado y cuándo, con el día si no ha sido hoy", () => {
    vi.useFakeTimers({ now: new Date("2026-12-27T12:00:00Z") });
    const quien = "Persona Prueba04";
    expect(textoConflicto(quien, "2026-12-27T10:42:31")).toBe(
      "No se ha grabado: Persona Prueba04 ha cambiado esta no conformidad a las 10:42.",
    );
    expect(textoConflicto(quien, "2026-12-26T23:05:00")).toBe(
      "No se ha grabado: Persona Prueba04 ha cambiado esta no conformidad el 26/12/2026 a las 23:05.",
    );
    expect(textoConflicto(null, null)).toBe(
      "No se ha grabado: otra persona ha cambiado esta no conformidad.",
    );
  });

  it("si se cierra o se reabre, con la frase del Access", () => {
    const cierre = (estadoAntes: string | null, estado: string | null) =>
      textoCierre({ codigo: "NC0004", estadoAntes, estado });
    expect(cierre("CERRADAPTECE", "Cerrada")).toBe("La NC de proyecto pasa a estar cerrada");
    expect(cierre("Cerrada", "CERRADAPTECE")).toBe("La NC de proyecto ha dejado de estar cerrada");
    for (const estado of ["Cerrada", "ENEJECUCION"]) expect(cierre(estado, estado)).toBeUndefined();
    expect(cierre(null, "Cerrada")).toBeUndefined();
  });

  it("el conflicto y lo que se ha traído", () => {
    const cuerpo = { quien: "Persona Prueba04", cuando: "2026-01-02T10:42:00" };
    const error = new ErrorApi(409, "cambiada", "No se ha grabado", undefined, cuerpo);
    const comunes = { error, trayendo: false, ocupado: false, alTraer: () => {} };
    const html = renderToString(
      createElement(Conflicto, { ...comunes, falloAlTraer: new TypeError("Failed to fetch") }),
    );
    expect(html).toContain('class="note amb" role="alert"');
    expect(leido(html)).toContain("Persona Prueba04 ha cambiado esta no conformidad el 02/01/2026");
    expect(html).toContain("Traer los cambios y conservar lo mío</button>");
    expect(html).toContain("No se han podido traer los cambios.");

    const traido = renderToString(
      createElement(CambiosTraidos, {
        quien: "Persona Prueba04",
        traidos: [{ campo: "idTipo", texto: "Tipo de prueba 2" }],
        choques: ["descripcion"],
      }),
    );
    expect(leido(traido)).toBe(
      "Ya tiene los cambios de Persona Prueba04. Revise y vuelva a grabar. Tipología: lo ha cambiado a «Tipo de prueba 2». Usted no lo había tocado, así que se ha puesto ese valor. Descripción: lo han cambiado las dos personas. Se conserva lo de usted; lo otro está junto al campo.",
    );
  });
});

const FICHA: FichaNc = {
  id: 4,
  codigo: "NC0004",
  estado: "ENEJECUCION",
  original: null,
  general: {
    expediente: "PRUEBA UNO (EXP-PRUEBA-01)",
    juridica: "Jurídica Prueba A",
    descripcion: "Descripción de prueba",
    causa: "Causa",
    tipo: "Tipo de prueba 1",
    entidadResponsable: "Telefónica",
    detectadoPor: "Cliente",
    responsableCalidad: "Persona Prueba03",
    jefeProyecto: "Persona Prueba01",
    vehiculo: "",
    concesion: "",
    riesgos: [],
    apertura: "2026-02-01",
    cierrePrevisto: null,
    cierre: null,
    requiereControl: "Sí",
    motivoNoRequiere: "",
  },
  porCompletar: [],
  acciones: [],
  eficacia: null,
  replanificaciones: [],
  notas: "",
  documentos: [],
  motivoBorrado: null,
};

/** La aplicación en esa dirección, con lo que ya ha contestado la API. */
function pintar(
  ruta: string | { pathname: string; state: unknown },
  { me = CALIDAD, nc = {}, edicion = {} }: { me?: Me; nc?: object; edicion?: Partial<EdicionNc> },
): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  cliente.setQueryData(["me"], me);
  cliente.setQueryData(["opciones-alta"], OPCIONES);
  cliente.setQueryData(["ficha-nc", "4"], { ...FICHA, ...nc });
  if (FICHA.estado === { ...FICHA, ...nc }.estado) {
    cliente.setQueryData(["edicion-nc", 4], {
      codigo: "NC0004",
      vinculadaA: null,
      valores: BASE,
      expediente: EXPEDIENTE,
      ...edicion,
    });
  }
  const router = createMemoryRouter([{ path: "*", element: createElement(App) }], {
    initialEntries: [ruta],
  });
  const html = renderToString(
    createElement(
      QueryClientProvider,
      { client: cliente },
      createElement(RouterProvider, { router }),
    ),
  );
  return /<main.*<\/main>/s.exec(limpio(html))?.[0] ?? "";
}

describe("la pantalla", () => {
  it("cada botón lleva a su dirección; un técnico no los tiene, y una borrada solo admite otra vinculada", () => {
    const enlaces = ['href="/proyecto/4/editar"', 'href="/proyecto/4/vinculada"'];
    const html = pintar("/proyecto/4", {});
    for (const enlace of enlaces) expect(html).toContain(enlace);
    const tecnico = pintar("/proyecto/4", { me: { ...CALIDAD, rol: "tecnico" } });
    const borrada = pintar("/proyecto/4", { nc: { estado: "BORRADA", motivoBorrado: "" } });
    for (const enlace of enlaces) expect(tecnico).not.toContain(enlace);
    expect(enlaces.map((enlace) => borrada.includes(enlace))).toEqual([false, true]);
    expect(tecnico).not.toContain("Editar");
  });

  it("se abre en la pestaña General, con el expediente primero y sin avisos", () => {
    const html = pintar("/proyecto/4/editar", {});
    expect(html).toMatch(/id="pestana-general"[^>]*aria-selected="true"/);
    expect(html.indexOf("Expediente elegido")).toBeLessThan(html.indexOf("Cambiar el expediente"));
    expect(html).toContain("Plan de prueba</textarea>");
    expect(html).toContain("El código, el estado y las fechas de cierre se calculan solos.");
    expect(html).not.toMatch(/role="alert"|class="note|valor actual/);
  });

  it("lo que ya faltaba se dice en calma, antes de ningún error", () => {
    const html = pintar("/proyecto/4/editar", { edicion: { valores: ANTIGUA } });
    const aviso = /<section class="note blu faltan".*?<\/section>/s.exec(html)?.[0] ?? "";
    expect(leido(aviso)).toBe(
      "A esta no conformidad le faltan datos que ahora son obligatorios: Escriba el motivo de que no requiera control de eficacia",
    );
    expect(html).toContain("No tenía: se propone el del expediente.");
    expect(html).not.toMatch(/note red|aria-invalid|class="err"/);
  });

  it("dice que el jefe de proyecto se propone, solo si no tenía", () => {
    const propuesto = "No tenía: se propone el del expediente.";
    const valores = { ...BASE, jefeProyecto: "" };
    const html = pintar("/proyecto/4/editar", { edicion: { valores } });
    expect(html).toMatch(new RegExp(`id="alta-jefeProyecto-ayuda"[^>]*>${propuesto}`));
    expect(html).toContain('<option value="prueba01" selected="">');
    expect(html).not.toContain("Falta, pero se puede grabar sin él.");
    expect(pintar("/proyecto/4/editar", {})).not.toContain(propuesto);
  });

  it("de una vinculada, lo de la original se ve y no se cambia", () => {
    const html = pintar("/proyecto/4/editar", {
      edicion: { vinculadaA: { id: 7, codigo: "NC0007" } },
    });
    expect(html).toMatch(/Está vinculada a <a [^>]*href="\/proyecto\/7"[^>]*>NC0007<\/a>/);
    expect(html).toContain("Sale del expediente: cambia al elegir otro.");
    const fijo = (campo: string) =>
      new RegExp(`<[^>]*id="alta-${campo}"[^>]*>`).exec(html)?.[0].includes("disabled");
    for (const c of ["causa", "idTipo", "entidadResponsable", "vehiculo", "jefeProyecto"]) {
      expect([c, fijo(c)]).toEqual([c, true]);
    }
    for (const c of ["requiereControlEficacia", "fechaPrevistaControlEficacia"]) {
      expect([c, fijo(c)]).toEqual([c, true]);
    }
    for (const c of ["descripcion", "fechaApertura", "detectadoPor", "responsableCalidad"]) {
      expect([c, fijo(c)]).toEqual([c, false]);
    }
  });

  it("quien sale del formulario por otra pestaña llega a ella, y en una borrada se avisa una vez", () => {
    const nc = { estado: "BORRADA", motivoBorrado: "" };
    for (const pestana of ["general", "notas"]) {
      const html = pintar({ pathname: "/proyecto/4", state: { pestana } }, { nc });
      expect(html).toMatch(new RegExp(`id="pestana-${pestana}"[^>]*aria-selected="true"`));
      expect(html.match(/Está borrada\. Para cambiarla/g)).toHaveLength(1);
    }
  });

  it("una borrada no se edita, y a un técnico le dice que no es para él", () => {
    const borrada = pintar("/proyecto/4/editar", { nc: { estado: "BORRADA", motivoBorrado: "" } });
    expect(borrada).toContain("Está borrada. Para cambiarla, primero hay que habilitarla.");
    expect(borrada).not.toContain("<form");
    const tecnico = pintar("/proyecto/4/editar", { me: { ...CALIDAD, rol: "tecnico" } });
    expect(leido(tecnico)).toBe(
      "Edición de no conformidad de proyecto Solo Calidad y los administradores cambian no conformidades.",
    );
  });
});

describe("lo que se pide a la API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("se guarda con un PUT, y un conflicto trae quién y cuándo", async () => {
    const cuerpo = { error: "No", codigo: "cambiada", quien: "Persona Prueba04", cuando: null };
    const pedir = vi.fn(async (_url: string, _opciones: RequestInit) =>
      Response.json(cuerpo, { status: 409 }),
    );
    vi.stubGlobal("fetch", pedir);
    const cambio = { base: BASE, valores: { ...BASE, vehiculo: "Uno" } };
    const error = await guardarNcProyecto(CALIDAD, 4, cambio).catch((e: unknown) => e);
    expect(error).toMatchObject({ estado: 409, codigo: "cambiada", cuerpo });
    const [url, opciones] = pedir.mock.calls[0] ?? [];
    expect(url).toMatch(/\/api\/nc-proyecto\/4$/);
    expect(opciones?.method).toBe("PUT");
    expect(JSON.parse(String(opciones?.body))).toEqual(cambio);
  });
});
