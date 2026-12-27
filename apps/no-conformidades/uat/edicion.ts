import { expect, type Page, type Request } from "@playwright/test";
import pg from "pg";

/* Lo que comparten las pruebas que cambian la ficha de una no conformidad de proyecto. */

export const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
export const ADMINISTRADOR = {
  permisos: { EsUsuarioAdministrador: true },
  cambios: { sub: "5", nombre: "Persona Prueba05" },
};
export const TECNICO = {
  permisos: { EsUsuarioTecnico: true },
  cambios: { sub: "1", nombre: "Persona Prueba01" },
};
/** Calidad, vista por otra persona o con ella actuando en su nombre. */
export const como = (modo: "ver" | "actuar") => ({
  ...CALIDAD,
  cambios: {
    ...CALIDAD.cambios,
    suplantacion: { actor_id_lanzadera: "5", actor_nombre: "Persona Prueba05", modo },
  },
});

/** AAAA-MM-DD, en Madrid, a tantos días de hoy. */
export const dia = (dias = 0) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(
    new Date(Date.now() + dias * 86_400_000),
  );
export const escrita = (fecha: string) => fecha.split("-").reverse().join("/");

export const dialogo = (p: Page) => p.getByRole("dialog");
export const panel = (p: Page) => p.getByRole("tabpanel");
export const pestana = (p: Page, nombre: string) => p.getByRole("tab", { name: nombre });
export const boton = (p: Page, nombre: string) =>
  p.getByRole("button", { name: nombre, exact: true });
/** Por su etiqueta, con el asterisco o sin él. */
export const campo = (p: Page, etiqueta: string) =>
  p
    .locator("input, select, textarea")
    .and(p.getByLabel(new RegExp(`^\\s*${etiqueta}\\s*\\*?\\s*$`)));
export const estado = (p: Page) => p.locator("main .ph .badge").first();
/** El aviso de lo que se acaba de hacer. */
export const hecho = (p: Page) => p.locator(".hecho");
export const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);

export async function abrirFicha(p: Page, url: string, id: number, en?: string) {
  await p.goto(`${url}/nc/proyecto/${id}`);
  await expect(p.getByRole("tablist")).toBeVisible();
  if (en) await pestana(p, en).click();
}

/** Las peticiones que cambian algo, según salen. */
export function escrituras(p: Page): Request[] {
  const vistas: Request[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET" && r.url().includes("/api/")) vistas.push(r);
  });
  return vistas;
}

/** Lo que hace falta antes de la prueba, por la API y desde la propia página. */
export async function pedir<T = { id: number }>(
  p: Page,
  metodo: "POST" | "PUT" | "DELETE",
  ruta: string,
  cuerpo?: object,
): Promise<T> {
  const { estado, datos } = await p.evaluate(
    async ([method, url, body]) => {
      const respuesta = await fetch(url, {
        method,
        ...(body && { body, headers: { "Content-Type": "application/json" } }),
      });
      return { estado: respuesta.status, datos: await respuesta.json() };
    },
    [metodo, `/nc/api/nc-proyecto${ruta}`, cuerpo ? JSON.stringify(cuerpo) : ""] as const,
  );
  expect(estado, JSON.stringify(datos)).toBeLessThan(300);
  return datos as T;
}

/** Una no conformidad nueva y completa: cada prueba tiene la suya. Deja la página en la aplicación. */
export async function nuevaNc(p: Page, url: string, control: "Sí" | "No" = "Sí") {
  await p.goto(`${url}/nc/`);
  return pedir<{ id: number; codigo: string }>(p, "POST", "", {
    idExpediente: 1,
    descripcion: "De la UAT de la ficha.",
    causa: "Causa de la UAT.",
    idTipo: 2,
    fechaApertura: dia(),
    detectadoPor: "Cliente",
    entidadResponsable: "Cliente",
    responsableCalidad: "Persona Prueba03",
    jefeProyecto: "prueba01",
    requiereControlEficacia: control,
    ...(control === "Sí"
      ? { fechaPrevistaControlEficacia: dia(30), controlEficacia: "Revisar un lote." }
      : { motivoNoRequiereControlEficacia: "No se repite." }),
  });
}
export const nuevaAccion = (p: Page, nc: number, accion: string) =>
  pedir(p, "POST", `/${nc}/acciones`, { accion, responsable: "prueba01", notas: "" });
export const nuevaTarea = (p: Page, nc: number, accion: number, tarea: string, cambios = {}) =>
  pedir(p, "POST", `/${nc}/acciones/${accion}/tareas`, {
    ...{ tarea, inicio: dia(-10), finPrevisto: dia(10), finReal: "" },
    ...{ responsable: "prueba01", notas: "" },
    ...cambios,
  });

/** Lo que no se puede preparar por la API. */
export async function enLaBase(databaseUrl: string, consulta: string, valores: unknown[]) {
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  try {
    await cliente.query(consulta, valores);
  } finally {
    await cliente.end();
  }
}

export const fichero = (nombre: string, contenido = "Fichero inventado") => ({
  name: nombre,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(contenido),
});

/** Pulsa ese botón y espera a que se grabe. */
export async function grabar(p: Page, nombre = "Grabar") {
  const [respuesta] = await Promise.all([
    p.waitForResponse(
      (r) => r.request().method() !== "GET" && r.url().includes("/api/nc-proyecto/"),
    ),
    boton(p, nombre).click(),
  ]);
  expect(respuesta.status()).toBeLessThan(300);
  return respuesta;
}
