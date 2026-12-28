import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import type { Fetch } from "../src/cli/cliente.js";
import { ejecutar } from "../src/cli/ejecutar.js";
import type { Entorno } from "../src/cli/entorno.js";
import type { Database } from "../src/server/db.js";
import type { Alcance } from "../src/shared/maquinas.js";
import { type Abierto, abrirBanco, type OpcionesBancoMaquinas } from "./maquinas-ayudas.js";
import { atajos, JPEG, PNG } from "./tablero-ayudas.js";

/** Donde estaba el proceso al empezar: a donde se vuelve siempre tras cada orden. */
const CARPETA_INICIAL = process.cwd();

export type Salida = { codigo: number; out: string; err: string };

export const VARIABLES_UI = readFileSync(
  new URL("../../../paquetes/ui/src/variables.css", import.meta.url),
  "utf8",
);

export type BancoCli = Abierto & {
  url: string;
  /** Una carpeta de trabajo con `pantalla1.png`, `pantalla2.png` y `foto.jpg`. */
  carpeta: string;
  /** Un cliente de la entrada de máquinas; devuelve su id y su secreto. */
  cliente(id: string, alcances: Alcance[]): Promise<{ id: string; secreto: string }>;
  /** Ejecuta el CLI en este proceso, contra la aplicación que escucha en un puerto real. */
  cli(
    args: string[],
    quien: { id: string; secreto: string },
    extra?: { env?: Record<string, string | undefined>; fetch?: Fetch },
  ): Promise<Salida>;
  cerrarCli(): Promise<void>;
};

/** La aplicación entera escuchando en el puerto 0, y un `cli()` que la usa por HTTP real. */
export async function abrirBancoCli(
  bd: BdTemporal<Kysely<Database>>,
  opciones: OpcionesBancoMaquinas = {},
): Promise<BancoCli> {
  const a = await abrirBanco(bd, opciones);
  await a.banco.app.listen({ port: 0, host: "127.0.0.1" });
  const direccion = a.banco.app.server.address();
  if (!direccion || typeof direccion === "string") throw new Error("sin puerto");
  const url = `http://127.0.0.1:${direccion.port}`;
  const carpeta = await mkdtemp(join(tmpdir(), "cli-"));
  await writeFile(join(carpeta, "pantalla1.png"), PNG);
  await writeFile(join(carpeta, "pantalla2.png"), PNG);
  await writeFile(join(carpeta, "foto.jpg"), JPEG);
  await writeFile(join(carpeta, "texto.gif"), Buffer.from("GIF89a-no-es-una-imagen-valida"));

  return {
    ...a,
    url,
    carpeta,
    async cliente(id, alcances) {
      const c = await a.darDeAlta(id, alcances);
      return { id: c.id, secreto: c.secreto };
    },
    async cli(args, quien, extra = {}) {
      let out = "";
      let err = "";
      process.chdir(carpeta);
      try {
        const entorno: Entorno = {
          env: {
            DESARROLLO_URL: url,
            DESARROLLO_CLIENT_ID: quien.id,
            DESARROLLO_CLIENT_SECRET: quien.secreto,
            ...extra.env,
          },
          fetch: extra.fetch ?? ((u, init) => fetch(u, init)),
          out: (t) => {
            out += t;
          },
          err: (t) => {
            err += t;
          },
          ahora: () => a.ahora(),
          variablesCss: VARIABLES_UI,
        };
        const codigo = await ejecutar(args, entorno);
        return { codigo, out, err };
      } finally {
        process.chdir(CARPETA_INICIAL);
      }
    },
    async cerrarCli() {
      await rm(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      await a.cerrar();
    },
  };
}

/**
 * El mundo de los ejemplos de la guía: doce tareas en alfa y una en beta, en las columnas que los ejemplos
 * necesitan. Los números de issue y PR son los de la guía. Todo pasa por las rutas reales.
 */
export async function sembrarMundo(a: Abierto): Promise<void> {
  const b = a.banco;
  const ay = atajos(b);
  a.reloj.actual = new Date("2026-12-14T09:00:00.000Z");
  // Quien da de alta es quien después envía la ficha (solo quien propuso la tarea o la administración la envían).
  const alta = (titulo: string, extra: object = {}, quien: "admin" | "alfa" = "admin") =>
    ay.alta(quien, {
      titulo,
      descripcion: `Descripción de «${titulo}».`,
      solicitantes: ["Persona Prueba01"],
      ...extra,
    });
  const fechas = (id: number, prevista: string) =>
    b.pedir("admin", "PUT", `/api/tareas/${id}/fechas`, {
      fechaPrevista: prevista,
      motivo: "Ajuste.",
    });

  await alta("Filtro por estado"); // 1
  await alta("Exportar la lista a Excel"); // 2
  await alta("Cambiar el color del botón"); // 3
  await alta("Mostrar el nombre de la persona"); // 4
  const t5 = await alta("Aviso al caducar la sesión"); // 5
  await ay.planificar(t5);
  const t6 = await alta("Ordenar la bandeja por fecha"); // 6
  await ay.planificar(t6);
  await ay.issue(t6, 20);
  await ay.pr(t6, 21);
  await ay.pr(t6, 99);
  const t7 = await alta("Imprimir la ficha"); // 7
  await ay.planificar(t7);
  await ay.issue(t7, 30);
  await ay.pr(t7, 33);
  await ay.aPrueba(t7);
  const t8 = await alta("Botón de ayuda en el formulario", {}, "alfa"); // 8
  await ay.planificar(t8);
  await ay.issue(t8, 50);
  await ay.pr(t8, 51);
  await ay.aPrueba(t8);
  a.reloj.actual = new Date("2026-12-14T11:00:00.000Z");
  await ay.ficha(t8, { resultado: "aprobada", probado: "Probado el botón." });
  const t9 = await alta("Recordar el orden de columnas", {}, "alfa"); // 9
  await ay.planificar(t9);
  await ay.issue(t9, 60);
  await ay.pr(t9, 61);
  await ay.aPrueba(t9);
  await ay.ficha(t9, { resultado: "rechazada", probado: "Probado.", mal: "No recuerda el orden." });
  await b.pedir("admin", "POST", "/api/tareas", {
    aplicacion: "beta",
    titulo: "Ayuda en el formulario de alta",
    descripcion: "Una ayuda en el alta.",
    solicitantes: ["Persona Prueba03"],
  }); // 10
  const t11 = await alta("Avisar de los cambios sin guardar"); // 11
  await ay.planificar(t11);
  await ay.issue(t11, 40);
  await fechas(t11, "2026-12-05");
  const t12 = await alta("Recordar el último filtro usado"); // 12
  await ay.planificar(t12);
  await b.pedir("admin", "PUT", `/api/tareas/${t12}/personas`, {
    resolutores: ["Persona Prueba02"],
  });
  a.reloj.actual = new Date("2026-12-15T10:00:00.000Z");
}
