import { expect, type Page, type Request } from "@playwright/test";
import { boton } from "./formulario.js";

export { boton, campo, dialogo, sinDesplazamiento } from "./formulario.js";

/* Lo que comparten las pruebas que cambian la ficha de una no conformidad. */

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

export const panel = (p: Page) => p.getByRole("tabpanel");
export const pestana = (p: Page, nombre: string) => p.getByRole("tab", { name: nombre });
export const estado = (p: Page) => p.locator("main .ph .badge").first();
/** El aviso de lo que se acaba de hacer. */
export const hecho = (p: Page) => p.locator('main .hecho, main .note.grn[role="status"]');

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

/** Lo que hace falta antes de la prueba, por la API y desde la propia página. `raiz`, de dónde cuelga la ruta. */
export async function pedir<T = { id: number }>(
  p: Page,
  metodo: "POST" | "PUT" | "DELETE",
  ruta: string,
  cuerpo?: object,
  raiz = "nc-proyecto",
): Promise<T> {
  const { estado, datos } = await p.evaluate(
    async ([method, url, body]) => {
      const respuesta = await fetch(url, {
        method,
        ...(body && { body, headers: { "Content-Type": "application/json" } }),
      });
      return { estado: respuesta.status, datos: await respuesta.json() };
    },
    [metodo, `/nc/api/${raiz}${ruta}`, cuerpo ? JSON.stringify(cuerpo) : ""] as const,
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

export const fichero = (nombre: string, contenido = "Fichero inventado") => ({
  name: nombre,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(contenido),
});

/** Pulsa ese botón y espera a que se grabe. */
export async function grabar(p: Page, nombre = "Grabar") {
  const [respuesta] = await Promise.all([
    p.waitForResponse(
      (r) =>
        r.request().method() !== "GET" &&
        /\/api\/(nc-proyecto|nc-auditoria|auditorias)/.test(r.url()),
    ),
    boton(p, nombre).click(),
  ]);
  expect(respuesta.status()).toBeLessThan(300);
  return respuesta;
}

/** Las escrituras de esa ruta esperan sin respuesta. Devuelve cómo dejarlas seguir. */
export async function retener(p: Page, ruta: string): Promise<() => void> {
  let seguir = () => {};
  const espera = new Promise<void>((listo) => {
    seguir = listo;
  });
  await p.route(ruta, async (r) => {
    if (r.request().method() !== "GET") await espera;
    await r.continue();
  });
  return seguir;
}
