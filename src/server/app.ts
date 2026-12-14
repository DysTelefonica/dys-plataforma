import { existsSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import type { Health } from "../shared/health.js";

export type AppOptions = {
  commit: string;
  /** Directorio con la SPA compilada. Si se omite, no se sirve. */
  webRoot?: string;
};

export async function buildApp({ commit, webRoot }: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  app.get("/api/healthz", async (): Promise<Health> => ({ status: "ok", commit }));

  if (webRoot && existsSync(join(webRoot, "index.html"))) {
    await app.register(fastifyStatic, { root: webRoot });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === "GET" && !request.url.startsWith("/api/")) {
        return reply.sendFile("index.html");
      }
      return reply.code(404).send({ error: "Not Found" });
    });
  }

  return app;
}
