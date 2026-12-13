import { useQuery } from "@tanstack/react-query";
import { type Health, healthSchema } from "../shared/health";

async function fetchHealth(): Promise<Health> {
  const res = await fetch("/api/healthz");
  if (!res.ok) throw new Error(`healthz ${res.status}`);
  return healthSchema.parse(await res.json());
}

export function Home() {
  const { data, error } = useQuery({ queryKey: ["healthz"], queryFn: fetchHealth });

  return (
    <main>
      <h1>Expedientes — MVP en construcción</h1>
      {error ? <p>Servidor no disponible</p> : <p>Versión: {data ? data.commit : "…"}</p>}
    </main>
  );
}
