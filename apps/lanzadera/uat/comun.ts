import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Locator,
  type Page,
  request,
  test,
} from "@playwright/test";
import { CASOS } from "./casos.js";
import { DOMINIO_CORREO } from "./global-setup.js";

/*
 * Lo que comparten los casos de acceso, contraseñas, altas y permisos.
 *
 * Las personas de estos casos se registran al empezar cada fichero (`beforeAll`), no en `global-setup.ts`: los casos
 * UAT-12, UAT-13 y UAT-18 cuentan las personas de la lista y esperan las cinco del arranque. Playwright ejecuta los
 * ficheros por orden alfabético y estos van después de `menu.spec.ts`, así que las listas ya se han contado cuando
 * aparece cualquier persona nueva. Un fichero nuevo que cuente personas debe llamarse antes que ellos; uno que
 * registre personas, después.
 *
 * Los fallos de contraseña también cuentan contra la dirección (50 cada 15 minutos para todas las personas): cada
 * caso apunta los que provoca y el conjunto queda muy por debajo.
 */

export const caso = (id: string, prueba: (n: { browser: Browser }) => Promise<void>) => {
  const c = CASOS.find((x) => x.id === id);
  if (!c) throw new Error(`Falta ${id} en casos.ts`);
  test(`${c.id} ${c.titulo}`, prueba);
};

/** En WebP, porque solo se miran: pesan menos que en PNG. `ocultar` tapa lo que no debe quedar en una imagen, como la dirección de un enlace de acceso. */
export const captura = (p: Page, id: string, ocultar: Locator[] = []) =>
  p.screenshot({
    path: join(import.meta.dirname, ".resultados", "capturas", `${id}.webp`),
    type: "webp",
    quality: 80,
    mask: ocultar,
    maskColor: "#6e7894",
  });

export const azar = () => randomBytes(8).toString("hex");
/** Una contraseña válida y que el servidor no considera fácil de adivinar. */
export const claveNueva = () => `clave-${azar()}${azar()}`;

export const MENSAJE_INCORRECTO = "Correo o contraseña incorrectos.";
export const MENSAJE_ENLACE =
  "El enlace no es válido o ha caducado. Solicite uno nuevo a su administrador.";
export const MENSAJE_DEBIL =
  "La contraseña es demasiado fácil de adivinar. Evite palabras comunes, secuencias, repeticiones, su correo y el nombre de la aplicación.";
export const MENSAJE_SIN_MARCAR =
  "Marque al menos un permiso; para quitarlos todos, use «Quitar permisos».";

/** `idaplicacion` de las aplicaciones del catálogo que usan los casos. */
export const APLICACION = { expedientes: 19, noConformidades: 8, condor: 23 } as const;

export type Persona = { email: string; password: string; id: number; nombre: string };

const base = () => process.env.UAT_URL ?? "";
export const admin = (): { email: string; password: string; id: number } =>
  JSON.parse(process.env.UAT_ADMIN ?? "{}");

export const menu = (p: Page) => p.getByRole("navigation", { name: "Lanzadera" });
export const cabecera = (p: Page) => p.getByRole("banner");
export const paginaDeAcceso = (p: Page) =>
  p.getByRole("heading", { level: 1, name: "Iniciar sesión" });

/**
 * Un cliente de la API, sin navegador. Dice que escribe desde el mismo sitio, como hace el navegador con la página.
 */
export const clienteDeApi = (baseURL = base()) =>
  request.newContext({ baseURL, extraHTTPHeaders: { "sec-fetch-site": "same-origin" } });

/** Un cliente de la API con sesión abierta, como la de un navegador. Entra por el mismo punto que la página. */
export async function sesion(email: string, password: string): Promise<APIRequestContext> {
  const cliente = await clienteDeApi();
  const r = await cliente.post("/api/auth/login", { data: { email, password } });
  expect(r.status()).toBe(204);
  return cliente;
}
export const sesionAdmin = () => sesion(admin().email, admin().password);

/** Un cliente de la API sin sesión. */
export const anonimo = () => clienteDeApi();

type Marcados = Record<
  | "EsUsuarioAdministrador"
  | "EsUsuarioCalidad"
  | "EsUsuarioEconomia"
  | "EsUsuarioSecretaria"
  | "EsUsuarioTecnico"
  | "EsUsuarioCalidadAvisos",
  boolean
>;
export type Permiso = keyof Marcados;
/** Los seis permisos que se marcan en pantalla: solo los nombrados quedan marcados. */
export const marcar = (...cuales: Permiso[]): Marcados => ({
  EsUsuarioAdministrador: cuales.includes("EsUsuarioAdministrador"),
  EsUsuarioCalidad: cuales.includes("EsUsuarioCalidad"),
  EsUsuarioEconomia: cuales.includes("EsUsuarioEconomia"),
  EsUsuarioSecretaria: cuales.includes("EsUsuarioSecretaria"),
  EsUsuarioTecnico: cuales.includes("EsUsuarioTecnico"),
  EsUsuarioCalidadAvisos: cuales.includes("EsUsuarioCalidadAvisos"),
});
export type PermisosDeAlta = { idAplicacion: number; permisos: Marcados }[];

/** El correo de una persona nueva, con el dominio que exige el servidor de estas pruebas. */
export const correoNuevo = () => `p.${azar()}@${DOMINIO_CORREO}`;
/** Los datos obligatorios de una persona nueva, además del correo y el nombre: distintos en cada llamada. */
export const obligatorios = () => ({ matricula: `M-${azar()}`, usuarioRed: `u${azar()}` });

/** Registra a una persona como lo hace la administradora, sin darle todavía forma de entrar. */
export async function registrar(
  quien: APIRequestContext,
  nombre: string,
  permisos?: PermisosDeAlta,
): Promise<{ correo: string; id: number; nombre: string }> {
  const correo = correoNuevo();
  const r = await quien.post("/api/admin/personas", {
    data: { correo, nombre, ...obligatorios(), permisos },
  });
  expect(r.status(), `registrar a ${nombre}`).toBe(201);
  const { id } = await r.json();
  return { correo, id, nombre };
}

/** El token de un enlace nuevo de acceso. */
export async function crearEnlace(quien: APIRequestContext, id: number): Promise<string> {
  const r = await quien.post(`/api/admin/personas/${id}/enlace`, { data: {} });
  expect(r.status(), "crear el enlace").toBe(201);
  return (await r.json()).token;
}

/** Una persona que puede entrar: elige su contraseña con un enlace, como en la aplicación. */
export async function conAcceso(
  quien: APIRequestContext,
  nombre: string,
  permisos?: PermisosDeAlta,
): Promise<Persona> {
  const { correo, id } = await registrar(quien, nombre, permisos);
  const password = claveNueva();
  const sin = await anonimo();
  const r = await sin.post("/api/acceso", {
    data: { token: await crearEnlace(quien, id), password },
  });
  expect(r.status(), "elegir la contraseña").toBe(204);
  await sin.dispose();
  return { email: correo, password, id, nombre };
}

/** Escribe en la página de acceso y pulsa «Entrar»; devuelve lo que contestó el servidor. */
export async function iniciar(pagina: Page, email: string, password: string) {
  await pagina.getByLabel("Correo electrónico").fill(email);
  await pagina.getByLabel("Contraseña", { exact: true }).fill(password);
  const [respuesta] = await Promise.all([
    pagina.waitForResponse((r) => r.url().endsWith("/api/auth/login")),
    pagina.getByRole("button", { name: "Entrar" }).click(),
  ]);
  return respuesta;
}

/** Una página nueva, sin sesión, con la dirección de la Lanzadera por base. */
export async function paginaNueva(navegador: Browser, ruta = "/") {
  const contexto = await navegador.newContext({ baseURL: base() });
  const pagina = await contexto.newPage();
  await pagina.goto(ruta);
  return { contexto, pagina };
}

/** Entra por la página de acceso, como lo haría la persona. */
export async function entrarPorLaPagina(
  navegador: Browser,
  quien: { email: string; password: string },
  ruta = "/",
) {
  const { contexto, pagina } = await paginaNueva(navegador, ruta);
  const r = await iniciar(pagina, quien.email, quien.password);
  expect(r.status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  return { contexto, pagina };
}

/** Arranca otra instalación sobre la misma base y las mismas cuentas, solo con las variables dadas, y la para al acabar. */
export async function conOtraInstalacion(
  variables: Record<string, string>,
  prueba: (url: string) => Promise<void>,
): Promise<void> {
  const arranque = JSON.parse(process.env.UAT_ARRANQUE ?? "{}") as {
    raiz: string;
    baseDeDatos: string;
    secreto: string;
  };
  const libre = createServer();
  await new Promise<void>((r) => libre.listen(0, "127.0.0.1", r));
  const puerto = (libre.address() as AddressInfo).port;
  await new Promise((r) => libre.close(r));
  const url = `http://127.0.0.1:${puerto}`;
  const proceso = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: arranque.raiz,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      PORT: String(puerto),
      DATABASE_URL: arranque.baseDeDatos,
      SESSION_SECRET: arranque.secreto,
      ENTORNO_PRUEBAS: "1",
      ...variables,
    },
    stdio: "ignore",
  });
  try {
    const responde = () =>
      fetch(`${url}/api/healthz`).then(
        (r) => r.ok,
        () => false,
      );
    await expect.poll(responde, { timeout: 30_000 }).toBe(true);
    await prueba(url);
  } finally {
    proceso.kill();
  }
}

/** Una página con la sesión ya abierta (sin pasar por el formulario), en la ruta dada. */
export async function paginaConSesion(
  navegador: Browser,
  quien: { email: string; password: string },
  ruta = "/",
  baseURL = base(),
) {
  const contexto = await navegador.newContext({ baseURL });
  const r = await contexto.request.post("/api/auth/login", {
    data: { email: quien.email, password: quien.password },
    headers: { "sec-fetch-site": "same-origin" },
  });
  expect(r.status()).toBe(204);
  const pagina = await contexto.newPage();
  await pagina.goto(ruta);
  return { contexto, pagina };
}

/** La cookie de sesión del contexto. */
export const cookieDeSesion = async (contexto: Awaited<ReturnType<Browser["newContext"]>>) =>
  (await contexto.cookies()).find((c) => c.name === "lanzadera_sid");

/** Una consulta a la base de datos desechable. Solo para lo que ninguna ruta enseña o para adelantar el reloj. */
export const sql = (consulta: string): string =>
  execFileSync(
    "docker",
    ["exec", process.env.UAT_CONTENEDOR ?? "", "psql", "-U", "postgres", "-tAc", consulta],
    { encoding: "utf8" },
  ).trim();

/** Cambia columnas de la fila de una persona en el legacy y comprueba que solo se ha modificado esa fila. */
export function modificarFila(correo: string, cambios: string): void {
  const resultado = sql(
    `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET ${cambios} WHERE correousuario = '${correo}'`,
  );
  expect(resultado, `modificar la fila de ${correo}`).toBe("UPDATE 1");
}

/** Las personas que ve la administradora en su lista, por la API. */
export async function personas(quien: APIRequestContext) {
  const r = await quien.get("/api/personas");
  expect(r.status()).toBe(200);
  return (await r.json()).personas as { id: number; nombre: string; email: string }[];
}

/** Los permisos guardados de una persona en una aplicación (`null` si no tiene fila), tal como los da la API. */
export async function permisosDe(quien: APIRequestContext, id: number, idAplicacion: number) {
  const r = await quien.get(`/api/admin/personas/${id}/permisos`);
  expect(r.status()).toBe(200);
  const { aplicaciones } = await r.json();
  const a = aplicaciones.find((x: { idAplicacion: number }) => x.idAplicacion === idAplicacion);
  expect(a, `la aplicación ${idAplicacion} está en el catálogo`).toBeDefined();
  return a.valores as Record<string, string | null> | null;
}

/** Los siete valores del legacy tal como quedan guardados al marcar solo los dados. */
export const guardados = (...cuales: Permiso[]) => ({
  EsUsuarioAdministrador: cuales.includes("EsUsuarioAdministrador") ? "Sí" : "No",
  EsUsuarioCalidad: cuales.includes("EsUsuarioCalidad") ? "Sí" : "No",
  EsUsuarioEconomia: cuales.includes("EsUsuarioEconomia") ? "Sí" : "No",
  EsUsuarioSecretaria: cuales.includes("EsUsuarioSecretaria") ? "Sí" : "No",
  EsUsuarioTecnico: cuales.includes("EsUsuarioTecnico") ? "Sí" : "No",
  EsUsuarioSinAcceso: "No",
  EsUsuarioCalidadAvisos: cuales.includes("EsUsuarioCalidadAvisos") ? "Sí" : "No",
});

/** La lista «Sus aplicaciones» del menú lateral: la que sigue a su título. */
export const aplicacionesAbiertas = (p: Page) =>
  menu(p)
    .locator("p.eyebrow")
    .filter({ hasText: /^Sus aplicaciones$/ })
    .locator("xpath=following-sibling::ul[1]");
/** La lista «Otras aplicaciones»: las que la persona no puede abrir. */
export const aplicacionesCerradas = (p: Page) =>
  menu(p).getByRole("list", { name: "Otras aplicaciones" });
