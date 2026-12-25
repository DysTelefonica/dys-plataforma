import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    imagen: string;
    /** Red de Docker propia: solo en ellas funciona el DNS interno, 127.0.0.11. */
    red: string;
    /** Dirección del equipo que ejecuta las pruebas, vista desde un contenedor. */
    anfitrion: string;
  }
}

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();

export default function setup(project: TestProject): () => void {
  const marca = `puerta-pruebas-${process.pid}`;
  docker("build", "-q", "-t", marca, resolve(import.meta.dirname, ".."));
  docker("network", "create", marca);
  const hosts = docker(
    ...["run", "--rm", "--add-host", "anfitrion:host-gateway", "--entrypoint", "cat"],
    ...[marca, "/etc/hosts"],
  );
  const anfitrion = hosts.match(/^([0-9.]+)\s+anfitrion$/m)?.[1];
  if (!anfitrion) throw new Error("Docker no da la dirección del equipo.");
  project.provide("imagen", marca);
  project.provide("red", marca);
  project.provide("anfitrion", anfitrion);
  return () => {
    // Lo que haya dejado una prueba interrumpida, o una puerta que arrancó cuando debía negarse.
    const restos = docker("ps", "-aq", "--filter", `ancestor=${marca}`);
    if (restos) docker("rm", "-f", "-v", ...restos.split(/\s+/));
    docker("network", "rm", marca);
    docker("rmi", "-f", marca);
  };
}
