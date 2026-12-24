import { useEffect, useState } from "react";
import type { Me } from "../shared/me";
import { urlApi } from "./api";

type Estado = { fase: "cargando" } | { fase: "error"; mensaje: string } | { fase: "listo"; me: Me };

export function App() {
  const [estado, setEstado] = useState<Estado>({ fase: "cargando" });

  useEffect(() => {
    const control = new AbortController();
    fetch(urlApi("/api/me"), { signal: control.signal })
      .then(async (res) => {
        if (!res.ok)
          throw new Error(res.status === 401 ? "Sesión no iniciada." : "No se pudo cargar.");
        setEstado({ fase: "listo", me: (await res.json()) as Me });
      })
      .catch((e: unknown) => {
        if (control.signal.aborted) return;
        setEstado({
          fase: "error",
          mensaje: e instanceof Error ? e.message : "No se pudo cargar.",
        });
      });
    return () => control.abort();
  }, []);

  if (estado.fase === "cargando") return <p className="aviso">Cargando…</p>;
  if (estado.fase === "error") return <p className="aviso error">{estado.mensaje}</p>;
  const { me } = estado;
  return (
    <main className="pagina">
      <p className="persona">
        Sesión de <strong>{me.name}</strong>
        {me.adminGeneral ? " · administración general" : ""}
      </p>
      {me.impersonation && (
        <p className="aviso suplantacion">
          {me.impersonation.actor} está {me.impersonation.mode === "ver" ? "viendo" : "actuando"}{" "}
          como {me.name}.
        </p>
      )}
    </main>
  );
}
