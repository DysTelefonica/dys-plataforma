import { randomUUID } from "node:crypto";
import { createServer, request as pedir, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const INVENTARIO = [{ idAplicacion: 2, clave: "inventario", permisos: ["EsUsuarioTecnico"] }];

/** Personas inventadas; cada una entra por su propio puerto, como si la puerta ya la hubiera identificado. */
export const PERSONAS = {
  admin: { sub: "1", nombre: "Persona Prueba01", admin: true, permisos: [] },
  tramitadora: {
    sub: "2",
    nombre: "Persona Prueba02",
    admin: false,
    permisos: [{ idAplicacion: 1, clave: "licencias", permisos: ["EsUsuarioAdministrador"] }],
  },
  // Otra tramitadora de la misma aplicación: no propuso las tareas de la anterior.
  tramitadoraDos: {
    sub: "6",
    nombre: "Persona Prueba06",
    admin: false,
    permisos: [{ idAplicacion: 1, clave: "licencias", permisos: ["EsUsuarioAdministrador"] }],
  },
  sinPermiso: { sub: "3", nombre: "Persona Prueba03", admin: false, permisos: [] },
  suplantada: {
    sub: "2",
    nombre: "Persona Prueba02",
    admin: false,
    permisos: [{ idAplicacion: 1, clave: "licencias", permisos: ["EsUsuarioAdministrador"] }],
    suplantacion: { actor_id_lanzadera: "1", actor_nombre: "Persona Prueba01", modo: "ver" },
  },
  // Entra en Inventario, pero no tramita ninguna aplicación del tablero.
  lectora: { sub: "4", nombre: "Persona Prueba04", admin: false, permisos: INVENTARIO },
  lectoraVista: {
    sub: "4",
    nombre: "Persona Prueba04",
    admin: false,
    permisos: INVENTARIO,
    suplantacion: { actor_id_lanzadera: "1", actor_nombre: "Persona Prueba01", modo: "ver" },
  },
  tramitadoraActuada: {
    sub: "2",
    nombre: "Persona Prueba02",
    admin: false,
    permisos: [{ idAplicacion: 1, clave: "licencias", permisos: ["EsUsuarioAdministrador"] }],
    suplantacion: { actor_id_lanzadera: "1", actor_nombre: "Persona Prueba01", modo: "actuar" },
  },
  lectoraActuada: {
    sub: "5",
    nombre: "Persona Prueba05",
    admin: false,
    permisos: INVENTARIO,
    suplantacion: { actor_id_lanzadera: "1", actor_nombre: "Persona Prueba01", modo: "actuar" },
  },
} as const;
export type Quien = keyof typeof PERSONAS;

/** Las aplicaciones de la persona que ha entrado, y las de la persona a la que se ve en una suplantación. */
const APLICACIONES = [
  { clave: "licencias", nombre: "Licencias", url: "/licencias/", estado: "web" },
  { clave: "inventario", nombre: "Inventario", url: "/inventario/", estado: "web" },
  { clave: "almacen", nombre: "Almacén", url: null, estado: "access" },
];
const APLICACIONES_VISTA = [
  { clave: "licencias", nombre: "Licencias", url: "/licencias/", estado: "web" },
  { clave: "reservas", nombre: "Reservas", url: null, estado: "access" },
];

export async function crearClaves() {
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: "uat", alg: "ES256", use: "sig" };
  return { privateKey, jwks: JSON.stringify({ keys: [jwk] }) };
}

/**
 * Una puerta de pruebas con el contrato de la real: quita el prefijo, no pasa cookies en ningún sentido,
 * descarta el pase que traiga el navegador, pone el suyo y deja pasar un `Bearer` sin añadirle pase. Como la
 * Lanzadera, contesta `/api/marco` con las aplicaciones de la persona (las de la persona vista, si hay
 * suplantación) y cualquier otra dirección que no sea de la aplicación, con una página suya.
 */
export async function abrirPuerta(quien: Quien, puertoApp: number, clave: CryptoKey) {
  const persona = PERSONAS[quien];
  const servidor: Server = createServer(async (req, res) => {
    if (req.url?.split("?")[0] === "/api/marco") {
      const suplantacion = "suplantacion" in persona ? persona.suplantacion : undefined;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          persona: { nombre: persona.nombre, cargo: "Cargo de prueba" },
          aplicaciones: suplantacion ? APLICACIONES_VISTA : APLICACIONES,
          suplantacion: suplantacion
            ? {
                modo: suplantacion.modo,
                nombre: persona.nombre,
                finPrevisto: "2099-01-01T00:00:00.000Z",
              }
            : null,
        }),
      );
      return;
    }
    if (!req.url?.startsWith("/desarrollo/")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<title>Lanzadera</title><h1>Lanzadera de prueba</h1>");
      return;
    }
    const { cookie: _c, "x-lanzadera-pase": _p, ...cabeceras } = req.headers;
    if (!cabeceras.authorization) {
      const iat = Math.floor(Date.now() / 1000);
      cabeceras["x-lanzadera-pase"] = await new SignJWT({
        v: 1,
        iss: "lanzadera",
        aud: "servicios-comunes",
        iat,
        exp: iat + 60,
        jti: randomUUID(),
        sub: persona.sub,
        correo: "persona@example.invalid",
        usuario_red: null,
        nombre: persona.nombre,
        admin_general: persona.admin,
        permisos_por_aplicacion: persona.permisos,
        ...("suplantacion" in persona && { suplantacion: persona.suplantacion }),
      })
        .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: "uat" })
        .sign(clave);
    }
    const destino = pedir(
      {
        host: "127.0.0.1",
        port: puertoApp,
        method: req.method,
        path: req.url.slice("/desarrollo".length),
        headers: cabeceras,
      },
      (r) => {
        const { "set-cookie": _s, ...salida } = r.headers;
        res.writeHead(r.statusCode ?? 502, salida);
        r.pipe(res);
      },
    );
    destino.on("error", () => res.writeHead(502).end());
    req.pipe(destino);
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  return { puerto: (servidor.address() as AddressInfo).port, cerrar: () => servidor.close() };
}
