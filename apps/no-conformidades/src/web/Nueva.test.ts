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
import type { Me } from "../shared/me";
import { App } from "./App";
import {
  cambiarAlta,
  cambioDeControl,
  cambiosDeExpediente,
  comprobarAlta,
  type DatosAlta,
  nombreExpediente,
  type ValoresAlta,
  valoresIniciales,
} from "./alta";
import { crearNcProyecto, ErrorApi, fetchExpedientes } from "./api";

import { Campo, Resumen } from "./NuevaCampos";
import { ListaExpedientes } from "./NuevaExpediente";
import { Fallo } from "./NuevaMarco";

const CALIDAD: Me = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
const persona = (id: number, valor?: string): PersonaElegible => {
  const nombre = `Persona Prueba0${id}`;
  return { id, valor: valor ?? nombre, nombre };
};
const OPCIONES: OpcionesAlta = {
  tipos: [{ id: 2, nombre: "Tipo de prueba 2" }],
  calidad: [persona(3), persona(4)],
  jefes: [persona(1, "prueba01"), persona(2, "prueba02")],
};
const EXPEDIENTE: ExpedienteElegible = {
  id: 1,
  codexp: "EXP-PRUEBA-01",
  nemotecnico: "PRUEBA UNO",
  titulo: "Expediente de prueba 1",
  juridicas: "Jurídica Prueba A|Jurídica Prueba B",
  responsableCalidad: persona(3),
  jefeProyecto: persona(1, "prueba01"),
};
const COMPLETA: ValoresAlta = {
  ...valoresIniciales(),
  idExpediente: "1",
  descripcion: "Descripción de prueba",
  causa: "Causa de prueba",
  idTipo: "2",
  detectadoPor: "Provedor",
  entidadResponsable: "Telefónica",
  responsableCalidad: "Persona Prueba03",
  requiereControlEficacia: "Sí",
};

const limpio = (html: string) => html.replaceAll("<!-- -->", "");
const leido = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** La aplicación en esa dirección, con lo que ya ha contestado la API. */
function pintar(
  entrada: string | { pathname: string; state: unknown },
  { me = CALIDAD, opciones, error }: { me?: Me; opciones?: OpcionesAlta; error?: Error } = {},
): string {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false, retryOnMount: false } },
  });
  cliente.setQueryData(["me"], me);
  if (opciones) cliente.setQueryData(["opciones-alta"], opciones);
  if (error) {
    cliente
      .getQueryCache()
      .build(cliente, { queryKey: ["opciones-alta"] })
      .setState({ status: "error", error });
  }
  const router = createMemoryRouter([{ path: "*", element: createElement(App) }], {
    initialEntries: [entrada],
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

describe("las reglas del alta", () => {
  afterEach(() => vi.useRealTimers());

  it("empieza vacía y con la apertura de hoy en Madrid", () => {
    vi.useFakeTimers({ now: new Date("2026-12-26T23:30:00Z") });
    const { fechaApertura, ...resto } = valoresIniciales();
    expect(fechaApertura).toBe("2026-12-27");
    expect(new Set(Object.values(resto))).toEqual(new Set([""]));
  });

  it("dice todo lo que falta a la vez, con los mensajes del servidor; el jefe de proyecto no", () => {
    const { alta, errores } = comprobarAlta({ ...valoresIniciales(), fechaApertura: "" });
    expect(alta).toBeUndefined();
    const faltan = [
      "idExpediente",
      "descripcion",
      "causa",
      "idTipo",
      "fechaApertura",
      "detectadoPor",
      "entidadResponsable",
      "responsableCalidad",
      "requiereControlEficacia",
    ] as const;
    expect(errores).toEqual(Object.fromEntries(faltan.map((c) => [c, MENSAJES_ALTA[c]])));
  });

  it("con «Sí», el plan es opcional; con «No», el motivo es obligatorio", () => {
    expect(comprobarAlta(COMPLETA)).toMatchObject({ alta: { idExpediente: 1, idTipo: 2 } });
    expect(comprobarAlta({ ...COMPLETA, requiereControlEficacia: "No" }).errores).toEqual({
      motivoNoRequiereControlEficacia: "Escriba el motivo de que no requiera control de eficacia",
    });
  });

  it("al corregir un campo se quita su error y ningún otro; con solo espacios sigue", () => {
    const datos: DatosAlta = {
      valores: { ...COMPLETA, causa: "", descripcion: "" },
      errores: { causa: "a", descripcion: "b" },
    };
    expect(cambiarAlta(datos, { causa: "Causa" }).errores).toEqual({ descripcion: "b" });
    expect(cambiarAlta(datos, { causa: " " }).errores).toEqual(datos.errores);
    // Uno que solo rechaza el servidor se quita al cambiar el campo.
    const rechazada: DatosAlta = { valores: COMPLETA, errores: { responsableCalidad: "Otro" } };
    expect(cambiarAlta(rechazada, { responsableCalidad: "Persona Prueba04" }).errores).toEqual({});
  });

  it("el expediente pone a sus personas; lo que él no tiene se queda como estaba", () => {
    expect(cambiosDeExpediente(EXPEDIENTE, OPCIONES.calidad)).toEqual({
      idExpediente: "1",
      responsableCalidad: "Persona Prueba03",
      jefeProyecto: "prueba01",
    });
    const sinNadie = { ...EXPEDIENTE, responsableCalidad: null, jefeProyecto: null };
    expect(cambiosDeExpediente(sinNadie, OPCIONES.calidad)).toEqual({ idExpediente: "1" });
    // De Calidad se guarda solo a quien se ofrece.
    const antiguo = { ...EXPEDIENTE, responsableCalidad: persona(9) };
    expect(cambiosDeExpediente(antiguo, OPCIONES.calidad).responsableCalidad).toBe("");
  });

  it("solo pregunta antes de perder algo escrito", () => {
    expect(cambioDeControl(COMPLETA, "Sí").pregunta).toBeUndefined();
    expect(cambioDeControl(COMPLETA, "No").pregunta).toBeUndefined();
    const conMotivo = { ...COMPLETA, motivoNoRequiereControlEficacia: "Motivo" };
    expect(cambioDeControl(conMotivo, "Sí")).toEqual({
      a: "Sí",
      cambios: { requiereControlEficacia: "Sí", motivoNoRequiereControlEficacia: "" },
      pregunta:
        "Ya existen motivos de No Requiere Control de Eficacia. Al cambiar a «Sí» se perderán. ¿Continuar?",
    });
    for (const plan of [
      { controlEficacia: "Plan" },
      { fechaPrevistaControlEficacia: "2027-01-10" },
    ]) {
      const { cambios, pregunta } = cambioDeControl({ ...COMPLETA, ...plan }, "No");
      expect(pregunta).toContain("Al cambiar a «No» se perderán. ¿Continuar?");
      expect(cambios).toMatchObject({ fechaPrevistaControlEficacia: "", controlEficacia: "" });
    }
  });

  it("nombra el expediente por lo que tenga", () => {
    expect(nombreExpediente(EXPEDIENTE)).toBe("PRUEBA UNO (EXP-PRUEBA-01)");
    expect(nombreExpediente({ ...EXPEDIENTE, nemotecnico: "" })).toBe("EXP-PRUEBA-01");
    expect(nombreExpediente({ ...EXPEDIENTE, codexp: "" })).toBe("PRUEBA UNO");
  });
});

describe("la pantalla", () => {
  it("lleva los campos del dibujo, en su orden, cada uno con su etiqueta", () => {
    const html = pintar("/nueva", { opciones: OPCIONES });
    const etiquetas = [...html.matchAll(/<label for="([^"]+)">(.*?)<\/label>/g)];
    expect(etiquetas.map(([, , texto = ""]) => leido(texto))).toEqual([
      "Buscar expediente *",
      "Responsable de Calidad del expediente",
      "Descripción *",
      "Causa raíz y análisis *",
      "Tipología *",
      "Fecha de apertura *",
      "Detectado por *",
      "Entidad responsable *",
      "Responsable de Calidad *",
      "Jefe de proyecto",
      "Vehículo",
      "Condor",
    ]);
    for (const [, id] of etiquetas) expect(html).toContain(`id="${id}"`);
    expect(html).toContain('<option value="Provedor">Proveedor</option>');
    expect(html).toMatch(/aria-label="Riesgos asociados">.*Elegir o quitar riesgos asociados/);
    expect(html).toContain('role="radiogroup"');
    // Ni avisos ni nada del control de eficacia hasta que se elige.
    expect(html).not.toMatch(/Falta|Fecha prevista|Motivo de que|role="alert"/);
    expect(html).toMatch(/<button[^>]*class="btn pri"[^>]*>Grabar<\/button>/);
  });

  it("viendo como otra persona se abre, pero no se puede grabar y dice por qué", () => {
    const suplantacion = { actor: "Persona Prueba05", modo: "ver" as const };
    const html = pintar("/nueva", { me: { ...CALIDAD, suplantacion }, opciones: OPCIONES });
    expect(html).toMatch(
      /<button[^>]*aria-disabled="true" aria-describedby="alta-barra"[^>]*>Grabar/,
    );
    expect(html).toMatch(/id="alta-barra">Está viendo la aplicación como otra persona/);
    const actuando = { ...suplantacion, modo: "actuar" as const };
    const otra = pintar("/nueva", {
      me: { ...CALIDAD, suplantacion: actuando },
      opciones: OPCIONES,
    });
    expect(otra).not.toMatch(/<button[^>]*aria-disabled="true"[^>]*>Grabar/);
  });

  it("a un técnico le dice que no es para él, como en auditorías", () => {
    const html = pintar("/nueva", { me: { ...CALIDAD, rol: "tecnico" }, opciones: OPCIONES });
    expect(leido(html)).toBe(
      "Alta de no conformidad de proyecto Solo Calidad y los administradores dan de alta no conformidades.",
    );
    expect(html).toContain('class="note amb" role="alert"');
  });

  it("si no llega lo que necesita, dice qué ha pasado y deja reintentar", () => {
    expect(pintar("/nueva")).toContain("Cargando…");
    const sinBase = new ErrorApi(503, undefined, "El alta no está disponible.");
    expect(pintar("/nueva", { error: sinBase })).toContain("<b>El alta no está disponible.</b>");
    const html = pintar("/nueva", { error: new TypeError("Failed to fetch") });
    expect(html).toContain("No se ha podido preparar el alta.");
    expect(html).toContain("Reintentar</button>");
  });

  it("la ficha dice que se ha registrado, si se viene del alta", () => {
    const hecho = "Registro correcto de la NC de Proyecto NC0901";
    const html = pintar({ pathname: "/proyecto/901", state: { hecho } });
    expect(html).toMatch(new RegExp(`role="status" tabindex="-1"><b>${hecho}</b>`, "i"));
    expect(pintar("/proyecto/901")).not.toContain("note grn");
  });
});

describe("las partes", () => {
  const campo = (errores: DatosAlta["errores"], falta?: string) =>
    limpio(
      renderToString(
        createElement(Campo, {
          campo: "jefeProyecto",
          etiqueta: "Jefe de proyecto",
          ayuda: "Ayuda",
          falta,
          opciones: [],
          valores: valoresIniciales(),
          errores,
          poner: () => {},
        }),
      ),
    );

  it("cada campo enlaza su error, su ayuda y su aviso", () => {
    expect(campo({})).toContain('aria-describedby="alta-jefeProyecto-ayuda"');
    expect(campo({})).not.toContain("aria-invalid");
    const html = campo({ jefeProyecto: "No vale" }, "Falta");
    expect(html).toContain(
      'aria-invalid="true" aria-describedby="alta-jefeProyecto-error alta-jefeProyecto-ayuda alta-jefeProyecto-falta"',
    );
    expect(html).toContain('id="alta-jefeProyecto-error">No vale</span>');
    expect(html).toContain('id="alta-jefeProyecto-falta">Falta</span>');
  });

  it("el resumen cuenta lo que falta, en el orden de la pantalla", () => {
    const resumen = (errores: DatosAlta["errores"], valores = valoresIniciales()) =>
      leido(limpio(renderToString(createElement(Resumen, { valores, errores }))));
    expect(resumen({ causa: "Escriba la causa raíz" })).toBe(
      "No se ha grabado. Falta un dato: Escriba la causa raíz",
    );
    expect(resumen({ causa: "Causa", idExpediente: "Expediente" })).toBe(
      "No se ha grabado. Faltan 2 datos: Expediente Causa",
    );
    expect(resumen({ idExpediente: "Este no tiene código" }, COMPLETA)).toBe(
      "No se ha grabado. Hay que corregir un dato: Este no tiene código",
    );
  });

  it("un rechazo dice entero lo que ha dicho el servidor; sin respuesta, que se compruebe", () => {
    const fallo = (error: unknown) =>
      leido(limpio(renderToString(createElement(Fallo, { error }))));
    const texto =
      "Su cuenta no tiene usuario de red en la Lanzadera. Pida a quien la administra que lo añada.";
    expect(fallo(new ErrorApi(409, undefined, texto))).toBe(texto);
    for (const error of [new TypeError("Failed to fetch"), new ErrorApi(502)]) {
      expect(fallo(error)).toMatch(/^No ha llegado la respuesta.*Lo que ha escrito sigue aquí\./);
    }
    expect(fallo(new ErrorApi(401, undefined, "Inicie sesión"))).toContain("Su sesión ha caducado");
  });

  it("la lista de expedientes va en páginas, y mientras busca no se puede elegir", () => {
    const lista = (page: number, ocupada = false) =>
      limpio(
        renderToString(
          createElement(ListaExpedientes, {
            lista: { total: 101, page, size: 50, paginas: 3, items: [EXPEDIENTE] },
            ocupada,
            alElegir: () => {},
            alPasar: () => {},
          }),
        ),
      );
    const primera = lista(1);
    expect(primera).toContain('aria-label="Elegir PRUEBA UNO (EXP-PRUEBA-01)"');
    expect(primera).toContain("1 a 1 de 101");
    expect(primera).toMatch(/disabled="">Anterior/);
    expect(primera).not.toMatch(/disabled="">Siguiente/);
    expect(lista(3)).toMatch(/disabled="">Siguiente/);
    expect(lista(2, true).match(/disabled=""/g)).toHaveLength(3);
  });
});

describe("lo que se pide a la API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("los expedientes, solo con los filtros que se han puesto", async () => {
    const pedidas: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      pedidas.push(url.replace(/^.*\/api/, "/api"));
      return Response.json({ total: 0, page: 1, size: 50, paginas: 0, items: [] });
    });
    await fetchExpedientes({ q: "", calidad: "", page: 1 });
    await fetchExpedientes({ q: "uno & dos", calidad: "3", page: 2 });
    expect(pedidas).toEqual([
      "/api/expedientes?page=1",
      "/api/expedientes?q=uno+%26+dos&calidad=3&page=2",
    ]);
  });

  it.each([
    [undefined, null],
    ["ver", null],
    ["actuar", "1"],
  ] as const)("la escritura en modo %s lleva la confirmación %s", async (modo, confirmacion) => {
    const pedir = vi.fn(async (_url: string, _opciones: RequestInit) =>
      Response.json({ id: 901, codigo: "NC0901" }, { status: 201 }),
    );
    vi.stubGlobal("fetch", pedir);
    const { alta } = comprobarAlta(COMPLETA);
    if (!alta) throw new Error("Debe estar completa");
    const me: Me = modo
      ? { ...CALIDAD, suplantacion: { actor: "Persona Prueba05", modo } }
      : CALIDAD;
    expect(await crearNcProyecto(me, alta)).toEqual({ id: 901, codigo: "NC0901" });
    const [url, opciones] = pedir.mock.calls[0] ?? [];
    expect(url).toMatch(/\/api\/nc-proyecto$/);
    expect(opciones?.method).toBe("POST");
    const cabeceras = new Headers(opciones?.headers);
    expect(cabeceras.get("X-Confirmar-Actuar")).toBe(confirmacion);
    expect(cabeceras.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(opciones?.body))).toMatchObject({
      idExpediente: 1,
      detectadoPor: "Provedor",
    });
  });

  it("un 400 trae el mensaje de cada campo", async () => {
    const campos = { causa: "Escriba la causa raíz" };
    vi.stubGlobal("fetch", async () => Response.json({ error: "Faltan", campos }, { status: 400 }));
    const { alta } = comprobarAlta(COMPLETA);
    if (!alta) throw new Error("Debe estar completa");
    await expect(crearNcProyecto(CALIDAD, alta)).rejects.toMatchObject({ estado: 400, campos });
  });
});
