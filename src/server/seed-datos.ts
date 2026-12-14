import { hash } from "@node-rs/argon2";
import type { Kysely } from "kysely";
import type { Perfil } from "../shared/perfil.js";
import type { Database } from "./db.js";

/** Contraseña de desarrollo de todos los usuarios sintéticos. Solo local y pruebas. */
export const PASSWORD_DEV = "CONTRASENA-DE-PRUEBA";

const APLICACIONES = [
  ["expedientes", "Expedientes", "Contratación y seguimiento de expedientes"],
  ["hps", "HPS", "Gestión de accesos y habilitaciones"],
  ["nc", "No Conformidades", "Incidencias y acciones correctoras"],
  ["solicitudes-hps", "Solicitudes HPS", "Altas, cambios y bajas de habilitación"],
  ["condor", "Condor", "Seguimiento de empresas y certificados"],
  ["apgedys", "APGEDYS", "Programas y gestión documental"],
  ["registros", "Registros", "Registro de entrada y salida"],
  ["riesgos", "Gestión de Riesgos", "Análisis y seguimiento de riesgos"],
  ["seguridad", "Seguridad", "Incidentes, auditorías y medidas de seguridad de la información"],
  ["brass", "BRASS", "Custodia y consulta de documentación clasificada"],
] as const;

type Usuario = {
  email: string;
  nombre: string;
  cargo: string;
  esAdmin: boolean;
  accesos: Record<string, Perfil>;
};

const TODAS: Record<string, Perfil> = Object.fromEntries(
  APLICACIONES.map(([clave]) => [clave, "Responsable" as const]),
);

export const USUARIOS: Usuario[] = [
  {
    email: "persona.prueba25@ejemplo.invalid",
    nombre: "Persona Prueba25",
    cargo: "Tramitadora · Contratación",
    esAdmin: false,
    // Sin acceso a Seguridad ni a BRASS.
    accesos: {
      expedientes: "Tramitación",
      hps: "Consulta",
      nc: "Tramitación",
      "solicitudes-hps": "Tramitación",
      condor: "Consulta",
      apgedys: "Consulta",
      registros: "Tramitación",
      riesgos: "Consulta",
    },
  },
  {
    email: "persona.prueba01@ejemplo.invalid",
    nombre: "Persona Prueba01",
    cargo: "Administración de la plataforma",
    esAdmin: true,
    accesos: TODAS,
  },
  {
    email: "persona.prueba02@ejemplo.invalid",
    nombre: "Persona Prueba02",
    cargo: "Administración de la plataforma",
    esAdmin: true,
    accesos: TODAS,
  },
  {
    email: "persona.prueba26@ejemplo.invalid",
    nombre: "Persona Prueba26",
    cargo: "Tramitador · Contratación",
    esAdmin: false,
    accesos: { expedientes: "Tramitación", condor: "Consulta", registros: "Consulta" },
  },
  {
    email: "persona.prueba27@ejemplo.invalid",
    nombre: "Persona Prueba27",
    cargo: "Técnica · Calidad",
    esAdmin: false,
    accesos: {
      expedientes: "Consulta",
      nc: "Responsable",
      registros: "Consulta",
      riesgos: "Tramitación",
    },
  },
];

/** Deja las aplicaciones y los usuarios sintéticos en su estado inicial; se puede repetir. */
export async function sembrar(db: Kysely<Database>): Promise<void> {
  const passwordHash = await hash(PASSWORD_DEV);
  await db.transaction().execute(async (trx) => {
    for (const [clave, nombre, descripcion] of APLICACIONES) {
      await trx
        .insertInto("aplicaciones")
        .values({ clave, nombre, descripcion })
        .onConflict((oc) => oc.column("clave").doUpdateSet({ nombre, descripcion }))
        .execute();
    }
    const apps = await trx.selectFrom("aplicaciones").select(["id", "clave"]).execute();
    const idDe = new Map(apps.map((a) => [a.clave, a.id]));

    for (const u of USUARIOS) {
      const fila = {
        nombre: u.nombre,
        cargo: u.cargo,
        es_admin: u.esAdmin,
        password_hash: passwordHash,
        fallos_login: 0,
        bloqueado_hasta: null,
      };
      const { id } = await trx
        .insertInto("usuarios")
        .values({ email: u.email, ...fila })
        .onConflict((oc) => oc.column("email").doUpdateSet(fila))
        .returning("id")
        .executeTakeFirstOrThrow();

      await trx.deleteFrom("accesos").where("usuario_id", "=", id).execute();
      for (const [clave, perfil] of Object.entries(u.accesos)) {
        const aplicacionId = idDe.get(clave);
        if (aplicacionId === undefined) throw new Error(`Aplicación desconocida: ${clave}`);
        await trx
          .insertInto("accesos")
          .values({ usuario_id: id, aplicacion_id: aplicacionId, perfil })
          .execute();
      }
    }
  });
}
