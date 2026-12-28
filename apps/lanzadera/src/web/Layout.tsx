import { consultarServicios, SIN_SERVICIOS } from "@dys/ui/servicios-comunes";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useState } from "react";
import { useMatch } from "react-router";
import type { Me } from "../shared/auth";
import { fetchResumen } from "./api";
import { Banner } from "./Banner";
import { Cabecera } from "./Cabecera";
import { DialogoSalida, type Salida } from "./DialogoSalida";
import { Lateral } from "./Lateral";
import { useLecturasReales } from "./lecturas";

/** Marco, banner y diálogo de salida mientras hay suplantación; cabecera y lateral de quien se ve. */
export function Layout({ me, children }: { me: Me; children: ReactNode }) {
  const [salida, setSalida] = useState<Salida | null>(null);
  const { data: resumen } = useQuery({
    queryKey: ["resumen", me.usuario.id],
    queryFn: fetchResumen,
  });
  const { lecturas } = useLecturasReales(me);
  // Una vez por persona vista: al empezar o terminar una suplantación se vuelve a pedir, sin guardar la anterior.
  const { data: servicios = SIN_SERVICIOS } = useQuery({
    queryKey: ["servicios-comunes", me.usuario.id],
    queryFn: () => consultarServicios(),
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
      {me.entornoPruebas && (
        <p className="pruebas" role="note">
          <b>Entorno de pruebas.</b> Los datos de las tarjetas marcadas «Ejemplo» son de
          demostración.
        </p>
      )}
      {suplantacion && (
        <>
          <div
            className={suplantacion.modo === "actuar" ? "marco actuar" : "marco"}
            aria-hidden="true"
          />
          <Banner
            suplantacion={suplantacion}
            ahora={me.ahora}
            onSalida={(resumen) => setSalida({ tipo: "salida", resumen })}
            onCaducada={alCaducar}
          />
        </>
      )}
      {suplantacion && enAdmin ? (
        // La administración no es parte de lo que ve la persona vista: se muestra sin su cabecera ni su lateral.
        <main id="main" className="hist">
          <div className="hw">{children}</div>
        </main>
      ) : (
        <>
          <Cabecera me={me} servicios={servicios} />
          <div className="shell">
            <Lateral me={me} resumen={resumen} lecturas={lecturas} servicios={servicios} />
            <main id="main">{children}</main>
          </div>
        </>
      )}
      {salida && <DialogoSalida salida={salida} onCerrar={() => setSalida(null)} />}
    </>
  );
}
