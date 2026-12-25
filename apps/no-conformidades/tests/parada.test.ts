import { spawn } from "node:child_process";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { join } from "node:path";
import { expect, it } from "vitest";

async function puertoLibre(): Promise<number> {
  const s = createServer().listen(0, "127.0.0.1");
  await once(s, "listening");
  const { port } = s.address() as AddressInfo;
  s.close();
  await once(s, "close");
  return port;
}

// Windows no tiene señales: allí `kill` corta el proceso sin avisarle.
it.skipIf(process.platform === "win32").each(["SIGTERM", "SIGINT"] as const)(
  "con %s el servidor para una sola vez y sale con 0",
  async (senal) => {
    const puerto = await puertoLibre();
    const servidor = spawn(
      process.execPath,
      ["--conditions=development", "--import", "tsx", join("src", "server", "index.ts")],
      {
        cwd: join(import.meta.dirname, ".."),
        env: { ...process.env, NODE_ENV: "test", LANZADERA_JWKS: "", PORT: String(puerto) },
      },
    );
    try {
      const fin = once(servidor, "exit");
      let salida = "";
      servidor.stdout.on("data", (d) => {
        salida += d;
      });
      await expect.poll(() => salida, { timeout: 25_000 }).toContain('"service.start"');
      servidor.kill(senal);
      servidor.kill(senal);
      expect(await fin).toEqual([0, null]);
      expect(salida.match(/"service\.stop"/g)).toHaveLength(1);
    } finally {
      servidor.kill("SIGKILL");
    }
  },
  40_000,
);
