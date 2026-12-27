import { consultarMarco } from "@dys/ui/marco";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useState } from "react";
import { useMatch } from "react-router";
import type { Me } from "../shared/auth";
import { Banner } from "./Banner";
import { Cabecera } from "./Cabecera";
import { DialogoSalida, type Salida } from "./DialogoSalida";
import { Sidebar } from "./Sidebar";

/** Marco, banner y diálogo de salida mientras hay suplantación; cabecera de quien se ve. */
export function Layout({ me, children }: { me: Me; children: ReactNode }) {
  const [salida, setSalida] = useState<Salida | null>(null);
  // Una vez por persona vista, y solo detrás de la Lanzadera: sin ella no hay a quién preguntar. Al empezar o
  // terminar una suplantación se vuelve a pedir, sin guardar la anterior.
  const { data: marco } = useQuery({
    queryKey: ["marco", me.usuario.id],
    queryFn: () => consultarMarco(),
    enabled: me.porLanzadera,
    retry: false,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const enAdmin = useMatch("/admin/*") !== null;
  const suplantacion = me.suplantacion;
  const alCaducar = useCallback(
    (s: NonNullable<Me["suplantacion"]>) =>
      setSalida((previa) => previa ?? { tipo: "caducada", suplantacion: s }),
    [],
  );

  return (
    <>
      <a className="skip" href="#main">
        Saltar al contenido
      </a>
      {suplantacion && (
        <>
          <div
            className={suplantacion.modo === "actuar" ? "marco actuar" : "marco"}
            aria-hidden="true"
          />
          <Banner
            suplantacion={suplantacion}
            ahora={me.ahora}
            porLanzadera={me.porLanzadera}
            onSalida={(resumen) => setSalida({ tipo: "salida", resumen })}
            onCaducada={alCaducar}
          />
        </>
      )}
      {suplantacion && enAdmin ? (
        // La administración no es parte de lo que ve la persona vista: se muestra sin su cabecera.
        <main id="main" className="hist">
          <div className="hw">{children}</div>
        </main>
      ) : (
        <>
          <Cabecera me={me} marco={marco} />
          <div className="shell">
            <Sidebar me={me} />
            <main id="main">{children}</main>
          </div>
        </>
      )}
      {salida && <DialogoSalida salida={salida} onCerrar={() => setSalida(null)} />}
    </>
  );
}
