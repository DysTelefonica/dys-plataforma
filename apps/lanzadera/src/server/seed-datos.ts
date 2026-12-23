import { hash } from "@node-rs/argon2";
import type { Kysely } from "kysely";
import type { Perfil } from "../shared/perfil.js";
import type { Database } from "./db.js";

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

/** Cuentas sintéticas. El correo de cada una sale de `SEED_CORREO_BASE` (`correoDeCuenta`), nunca del código. */
export type Cuenta = "tramitadora" | "admin1" | "admin2" | "tramitador" | "calidad";

type Usuario = {
  cuenta: Cuenta;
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
    cuenta: "tramitadora",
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
    cuenta: "admin1",
    nombre: "Persona Prueba01",
    cargo: "Administración de la plataforma",
    esAdmin: true,
    accesos: TODAS,
  },
  {
    cuenta: "admin2",
    nombre: "Persona Prueba02",
    cargo: "Administración de la plataforma",
    esAdmin: true,
    accesos: TODAS,
  },
  {
    cuenta: "tramitador",
    nombre: "Persona Prueba26",
    cargo: "Tramitador · Contratación",
    esAdmin: false,
    accesos: { expedientes: "Tramitación", condor: "Consulta", registros: "Consulta" },
  },
  {
    cuenta: "calidad",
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

/** `persona@dominio` y `admin1` dan `persona+admin1@dominio`. */
export function correoDeCuenta(correoBase: string, cuenta: Cuenta): string {
  const arroba = correoBase.lastIndexOf("@");
  return `${correoBase.slice(0, arroba)}+${cuenta}${correoBase.slice(arroba)}`;
}

export type CredencialesSiembra = {
  correoBase: string;
  personas: string;
  administradores: string;
};

/** Deja registrado el catálogo de aplicaciones y devuelve el id de cada clave. */
export async function registrarAplicaciones(db: Kysely<Database>): Promise<Map<string, number>> {
  for (const [clave, nombre, descripcion] of APLICACIONES) {
    await db
      .insertInto("aplicaciones")
      .values({ clave, nombre, descripcion })
      .onConflict((oc) => oc.column("clave").doUpdateSet({ nombre, descripcion }))
      .execute();
  }
  const apps = await db.selectFrom("aplicaciones").select(["id", "clave"]).execute();
  return new Map(apps.map((a) => [a.clave, a.id]));
}

/** Deja las aplicaciones y los usuarios sintéticos en su estado inicial; se puede repetir. */
export async function sembrar(
  db: Kysely<Database>,
  credenciales: CredencialesSiembra,
): Promise<void> {
  const hashPersonas = await hash(credenciales.personas);
  const hashAdministradores = await hash(credenciales.administradores);
  await db.transaction().execute(async (trx) => {
    const idDe = await registrarAplicaciones(trx);

    for (const u of USUARIOS) {
      const fila = {
        nombre: u.nombre,
        cargo: u.cargo,
        es_admin: u.esAdmin,
        password_hash: u.esAdmin ? hashAdministradores : hashPersonas,
        fallos_login: 0,
        bloqueado_hasta: null,
      };
      const { id } = await trx
        .insertInto("usuarios")
        .values({ email: correoDeCuenta(credenciales.correoBase, u.cuenta), ...fila })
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
