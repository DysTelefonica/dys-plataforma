import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, openSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..");
const RESULTADOS = join(import.meta.dirname, ".resultados");
/** Ficticio: el que se exige al correo de las personas nuevas en esta instalación. */
export const DOMINIO_CORREO = "ejemplo.test";
const azar = () => randomBytes(8).toString("hex");
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();

async function esperar(que: string, prueba: () => Promise<boolean>, segundos = 60): Promise<void> {
  const fin = Date.now() + segundos * 1000;
  while (Date.now() < fin) {
    if (await prueba().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${que} no respondió en ${segundos} s`);
}

/** Un PostgreSQL desechable, la Lanzadera compilada y dos personas inventadas: una administra y la otra no. */
export default async function preparar(): Promise<() => Promise<void>> {
  rmSync(RESULTADOS, { recursive: true, force: true });
  mkdirSync(join(RESULTADOS, "capturas"), { recursive: true });
  const contenedor = `lanzadera-uat-${randomBytes(4).toString("hex")}`;
  let app: ChildProcess | undefined;
  const retirar = async () => {
    app?.kill();
    try {
      docker("rm", "-f", "-v", contenedor);
    } catch {
      // ya retirado
    }
  };
  try {
    docker(
      ...["run", "-d", "--rm", "--name", contenedor, "-p", "127.0.0.1::5432"],
      ...["-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:16"],
    );
    const puertoBd = docker("port", contenedor, "5432/tcp").split("\n")[0]?.split(":").pop();
    const consulta = ["psql", "-h", "127.0.0.1", "-U", "postgres", "-tAc", "select 1"];
    await esperar("PostgreSQL", async () => docker("exec", contenedor, ...consulta) === "1");

    const libre = createServer();
    await new Promise<void>((r) => libre.listen(0, "127.0.0.1", r));
    const puerto = (libre.address() as AddressInfo).port;
    await new Promise((r) => libre.close(r));
    const admin: { email: string; password: string; id?: number } = {
      email: `a${azar()}@ejemplo.invalid`,
      password: `clave-${azar()}`,
    };
    const entorno = {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(puerto),
      DATABASE_URL: `postgres://postgres@127.0.0.1:${puertoBd}/postgres`,
      SESSION_SECRET: `${azar()}${azar()}`,
      ENTORNO_PRUEBAS: "1",
      // Los correos van a sus destinatarios (a la cola, que aquí nadie envía) y con copia oculta: así se lee la fila.
      CORREO_DESTINATARIOS: "reales",
      CORREO_COPIA_OCULTA: "copia@ejemplo.invalid",
      // El enlace de acceso por correo, encendido; la dirección con la que se componen es la de esta instalación.
      ENLACE_POR_CORREO: "si",
      DIRECCION_PUBLICA: `http://127.0.0.1:${puerto}`,
      // El aviso de errores inesperados, a una dirección inventada (UAT-89).
      CORREO_ERRORES: "errores@ejemplo.invalid",
      DOMINIO_CORREO,
      // Dos aplicaciones con web: el botón de aplicaciones enseña las demás en Access.
      APLICACIONES_WEB: "expedientes=/expedientes/,nc=/no-conformidades/",
      MIGRAR_REPLICA: "1",
      LANZADERA_ADMIN_EMAIL: admin.email,
      LANZADERA_ADMIN_NOMBRE: "Persona Prueba01",
      LANZADERA_ADMIN_PASSWORD: admin.password,
    };
    const node = (orden: string) =>
      execFileSync(process.execPath, [orden], { cwd: RAIZ, env: entorno, stdio: "pipe" });
    node("dist/server/migrate.js");
    node("dist/server/alta-admin.js");
    const registro = openSync(join(RESULTADOS, "app.log"), "w");
    const arrancar = (extra: Record<string, string> = {}) =>
      spawn(process.execPath, ["dist/server/index.js"], {
        cwd: RAIZ,
        env: { ...entorno, ...extra },
        stdio: ["ignore", registro, registro],
      });
    app = arrancar();
    const url = `http://127.0.0.1:${puerto}`;
    const lista = () => esperar("La Lanzadera", async () => (await fetch(`${url}/api/healthz`)).ok);
    await lista();

    let cookie = "";
    const enviar = async (ruta: string, cuerpo: unknown, method = "POST") => {
      const r = await fetch(`${url}${ruta}`, {
        method,
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", cookie },
        body: JSON.stringify(cuerpo),
      });
      if (!r.ok) throw new Error(`${ruta}: ${r.status} ${await r.text()}`);
      return r;
    };
    const entrada = await enviar("/api/auth/login", admin);
    cookie = entrada.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    const registrar = async (nombre: string) => {
      const correo = `prueba.${azar()}@${DOMINIO_CORREO}`;
      const { id } = await (
        await enviar("/api/admin/personas", {
          correo,
          nombre,
          matricula: `M-${azar()}`,
          usuarioRed: `u${azar()}`,
        })
      ).json();
      return { correo, id: id as number, nombre };
    };
    /** Una persona que puede entrar: elige su contraseña con un enlace, como en la aplicación. */
    const conAcceso = async (nombre: string) => {
      const { correo, id } = await registrar(nombre);
      const password = `clave-${azar()}`;
      const { token } = await (await enviar(`/api/admin/personas/${id}/enlace`, {})).json();
      await enviar("/api/acceso", { token, password });
      return { email: correo, password, id, nombre };
    };
    const sql = (consulta: string) =>
      docker("exec", contenedor, "psql", "-U", "postgres", "-tAc", consulta);
    const modificar = (correo: string, cambios: string) => {
      const resultado = sql(
        `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET ${cambios} WHERE correousuario = '${correo}'`,
      );
      if (resultado !== "UPDATE 1")
        throw new Error(`Se esperaba UPDATE 1 para ${correo}: ${resultado}`);
    };

    const persona = await conAcceso("Persona Prueba02");
    // Administra una aplicación pero no es administradora general: no puede gestionar personas.
    const deAplicacion = await conAcceso("Persona Prueba05");
    const marcados = {
      EsUsuarioAdministrador: true,
      EsUsuarioCalidad: false,
      EsUsuarioEconomia: false,
      EsUsuarioSecretaria: false,
      EsUsuarioTecnico: false,
      EsUsuarioCalidadAvisos: false,
    };
    await enviar(
      `/api/admin/personas/${deAplicacion.id}/permisos/19`,
      { anterior: null, nuevo: marcados },
      "PUT",
    );
    const desactivada = await registrar("Persona Prueba03");
    const acentuada = await registrar("Persona Acentuación Prueba04");
    const yo = await (await fetch(`${url}/api/me`, { headers: { cookie } })).json();
    admin.id = yo.usuario.id;

    // Los tokens personales son para quien nombra `TOKENS_PERSONAS`, con los identificadores de Access, que solo se
    // conocen ahora: la Lanzadera arranca otra vez con ellos. Las sesiones están en la base y siguen valiendo.
    const idLegacy = (correo: string) =>
      Number(
        sql(
          `SELECT id FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${correo}'`,
        ),
      );
    const anterior = app;
    anterior.kill();
    await new Promise((r) => anterior.once("exit", r));
    app = arrancar({ TOKENS_PERSONAS: [admin.email, deAplicacion.email].map(idLegacy).join(",") });
    await lista();

    modificar(admin.email, "usuariored = 'uprueba01', matricula = 'M-0001'");
    // Como una fila antigua de Access: sin matrícula ni usuario de red, que la ficha muestra como «Sin datos».
    modificar(deAplicacion.email, "matricula = NULL, usuariored = NULL");
    // El móvil queda sin valor a propósito: la ficha lo muestra como «Sin datos».
    modificar(
      persona.email,
      "matricula = 'M-0002', telefono = '900 000 002', usuariored = 'uprueba02', fechaalta = '2029-02-01 09:00:00', jefedelusuario = 'uprueba01'",
    );
    modificar(
      desactivada.correo,
      "activado = 0, fechabaja = '2029-03-15 00:00:00', matricula = NULL, usuariored = NULL",
    );

    process.env.UAT_URL = url;
    process.env.UAT_CONTENEDOR = contenedor;
    // Para arrancar otra instalación con la función apagada sobre la misma base (UAT-69).
    process.env.UAT_ARRANQUE = JSON.stringify({
      raiz: RAIZ,
      baseDeDatos: entorno.DATABASE_URL,
      secreto: entorno.SESSION_SECRET,
    });
    process.env.UAT_ADMIN = JSON.stringify(admin);
    process.env.UAT_PERSONA = JSON.stringify(persona);
    process.env.UAT_APLICACION = JSON.stringify(deAplicacion);
    process.env.UAT_OTRAS = JSON.stringify({ desactivada, acentuada });
  } catch (e) {
    await retirar();
    throw e;
  }
  return retirar;
}
