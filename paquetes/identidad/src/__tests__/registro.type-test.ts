// Solo se comprueba con `pnpm typecheck`; no se ejecuta ni entra en la compilación.
import type { FastifyRequest } from "fastify";
import type { IdentidadBase, IdentidadRegistrada, ResolverIdentidad } from "../index.js";

type IdentidadApp = IdentidadBase & { perfil: "lector" | "editor"; esAdmin: boolean };

declare module "../index.js" {
  interface Registro {
    identidad: IdentidadApp;
  }
}

type Igual<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const afirmar = <_T extends true>() => {};

// El tipo registrado por la app llega a `IdentidadRegistrada`, a `request.identidad` y al resolver.
afirmar<Igual<IdentidadRegistrada, IdentidadApp>>();
afirmar<Igual<FastifyRequest["identidad"], IdentidadApp | null>>();
afirmar<Igual<ReturnType<ResolverIdentidad>, Promise<IdentidadApp | null>>>();

// Sin casts: los campos propios de la app son accesibles.
export const perfilDe = (request: FastifyRequest) => request.identidad?.perfil;
export const esAdminDe = (request: FastifyRequest) => request.identidad?.esAdmin === true;
