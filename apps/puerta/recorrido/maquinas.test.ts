import { afterAll, beforeAll, expect, it } from "vitest";
import { ADMIN, type Entorno, levantar, type Peticion } from "./entorno.js";

/** La entrada de máquinas, con las imágenes reales de la puerta, la Lanzadera y servicios comunes. */
const LECTOR = "lector-de-prueba";
const OTRA_DIRECCION = { "X-Forwarded-For": "198.51.100.20" };

let e: Entorno;
let secreto = "";
let token = "";
let admin = "";

beforeAll(async () => {
  e = await levantar("servicios-comunes");
  const alta = e.clientes("alta", LECTOR, "Lector de prueba", "--alcances", "leer");
  secreto = alta.match(/secreto [^\n]*: (\S+)$/m)?.[1] ?? "";
  expect(secreto).not.toBe("");
});
afterAll(() => e?.parar());

const pedirToken = (client_secret: string, cabeceras: Record<string, string> = {}) =>
  e.ir("/desarrollo/api/token", {
    metodo: "POST",
    cuerpo: { client_id: LECTOR, client_secret },
    cabeceras,
  });
const con = (valor: string, ruta: string, { cabeceras, ...resto }: Peticion = {}) =>
  e.ir(ruta, { ...resto, cabeceras: { Authorization: `Bearer ${valor}`, ...cabeceras } });
const YO = "/desarrollo/api/yo-maquina";

it("una máquina pide su token sin sesión de la Lanzadera y entra con él", async () => {
  const r = await pedirToken(secreto);
  expect(r.estado, r.texto).toBe(200);
  token = r.texto.match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/)?.[0] ?? "";
  expect(token).not.toBe("");
  const yo = await con(token, YO);
  expect(yo.estado).toBe(200);
  expect(JSON.parse(yo.texto)).toMatchObject({ clientId: LECTOR, alcances: ["leer"] });
});

it("solo llega a lo que permiten sus alcances", async () => {
  expect((await con(token, "/desarrollo/api/tareas?aplicacion=expedientes")).estado).toBe(200);
  const crear = await con(token, "/desarrollo/api/tareas", { metodo: "POST", cuerpo: {} });
  expect(crear.estado).toBe(403);
});

it("un token inventado no entra, y el bueno no abre nada fuera de la API de esa aplicación", async () => {
  expect((await con("eyJhbGciOiJIUzI1NiJ9.e30.inventado", YO)).estado).toBe(401);
  // Fuera de su API manda la Lanzadera, que no conoce tokens.
  expect((await con(token, "/desarrollo/")).estado).toBe(401);
  expect((await con(token, "/api/me")).estado).toBe(401);
});

it("junto al token, ni la cookie de una persona ni un pase inventado cambian quién entra", async () => {
  const entrada = await e.ir("/api/auth/login", {
    metodo: "POST",
    cuerpo: { email: ADMIN.correo, password: ADMIN.clave },
  });
  admin = (entrada.cabeceras["set-cookie"]?.[0] ?? "").split(";")[0] ?? "";
  const r = await con(token, YO, { cabeceras: { Cookie: admin, "x-lanzadera-pase": "a.b.c" } });
  expect(r.estado).toBe(200);
  expect(JSON.parse(r.texto)).toMatchObject({ clientId: LECTOR });
  // Y sin token, esa misma persona entra como persona.
  const persona = await e.ir("/desarrollo/api/me", { cabeceras: { Cookie: admin } });
  expect(persona.estado).toBe(200);
  expect(persona.texto).toContain("Administrador de pruebas");
});

it("los fallos cuentan por la dirección de quien llama, no por la de la puerta", async () => {
  const estados: number[] = [];
  for (let i = 0; i < 25; i += 1) {
    estados.push((await pedirToken("no-es-este", { "X-Forwarded-For": "192.0.2.77" })).estado);
  }
  expect(estados[0]).toBe(401);
  expect(estados.at(-1)).toBe(429);
  expect((await pedirToken(secreto, OTRA_DIRECCION)).estado).toBe(200);
});

it("sin la Lanzadera las máquinas siguen y las personas no", async () => {
  e.pararLanzadera();
  expect((await con(token, YO)).estado).toBe(200);
  expect((await e.ir("/desarrollo/api/me", { cabeceras: { Cookie: admin } })).estado).toBe(503);
});

it("al revocarla, su token deja de valer en la siguiente petición", async () => {
  e.clientes("revocar", LECTOR);
  expect((await con(token, YO)).estado).toBe(401);
  expect((await pedirToken(secreto, OTRA_DIRECCION)).estado).toBe(401);
});

it("ningún registro lleva tokens, secretos, pases ni cookies", () => {
  const texto = e.registros();
  expect(texto).toContain("/api/yo-maquina");
  expect(texto).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./);
  const sesion = decodeURIComponent(admin.split("=")[1] ?? "").split(".")[0];
  for (const dato of [...e.secretos, secreto, sesion, ADMIN.correo]) {
    expect(dato).toBeTruthy();
    expect(texto.includes(dato ?? "")).toBe(false);
  }
});
