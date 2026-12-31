import { createContext, type ReactNode, useContext, useState } from "react";
import type { FichaNcAuditoria } from "../shared/ficha-auditoria";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import type { escribir } from "./api";
import { Dialogo } from "./Dialogo";
import { abrirNc, type NcAbierta } from "./edicion-ficha";
import { type Pestana, Pestanas } from "./FichaPartes";
import { Hecho, type LoHecho } from "./Hecho";
import { PreguntaAlSalir, SinGrabar, useHaySinGrabar, useSeGraba } from "./SinGrabar";

/* Lo que comparten las pantallas que graban desde una lista o una ficha: quién es, si puede y qué se ha hecho. */

type Pantalla = {
  me: Parameters<typeof escribir>[0];
  /** Por qué no puede grabar nada, si solo está viendo la aplicación como otra persona. */
  viendo: string | false;
  avisar: (aviso: LoHecho) => void;
  /** Quita el aviso de lo último que se ha hecho. */
  callar: () => void;
};
const ContextoPantalla = createContext<Pantalla | undefined>(undefined);

export function usePantalla(): Pantalla {
  const pantalla = useContext(ContextoPantalla);
  if (!pantalla) throw new Error("Falta PantallaEditable");
  return pantalla;
}

export function PantallaEditable({ me, children }: { me: Me; children?: ReactNode }) {
  const [aviso, setAviso] = useState<LoHecho & { vez: number }>();
  const { vez, ...hecho } = aviso ?? { vez: 0, hecho: "" };
  const [pregunta, setPregunta] = useState<{ que: string; responder: (si: boolean) => void }>();
  const responder = (si: boolean) => {
    setPregunta(undefined);
    pregunta?.responder(si);
  };
  /** Lo que pide confirmar el servidor (api.ts). */
  const preguntar = (que: string) =>
    new Promise<boolean>((listo) => setPregunta({ que, responder: listo }));
  return (
    <ContextoPantalla
      value={{
        me: { ...me, preguntar },
        viendo:
          me.suplantacion?.modo === "ver" &&
          "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar.",
        avisar: (nuevo) => setAviso((antes) => ({ ...nuevo, vez: (antes?.vez ?? 0) + 1 })),
        callar: () => setAviso(undefined),
      }}
    >
      {aviso && <Hecho key={vez} {...hecho} />}
      <PreguntaAlSalir>{children}</PreguntaAlSalir>
      {pregunta && (
        <Dialogo
          titulo="¿Seguir adelante?"
          texto={pregunta.que}
          si="Seguir"
          no="No seguir"
          peligro
          onSi={() => responder(true)}
          onNo={() => responder(false)}
        />
      )}
    </ContextoPantalla>
  );
}

/* Y lo que comparten, además, las pestañas de la ficha: cuál se ve. */

type Compartido = {
  nc: NcAbierta;
  pestana: string;
  irA: (pestana: string) => void;
  /** Hay que empezar «Acciones y tareas» añadiendo una acción. */
  planificando: boolean;
  planificar: () => void;
};
const ContextoFicha = createContext<Compartido | undefined>(undefined);

export function useFicha(): Compartido & Pantalla {
  const pantalla = usePantalla();
  const compartido = useContext(ContextoFicha);
  if (!compartido) throw new Error("Falta FichaEditable");
  return { ...pantalla, ...compartido };
}

function EnFicha({
  nc,
  alEmpezar,
  children,
}: {
  nc: NcAbierta;
  alEmpezar: string;
  children?: ReactNode;
}) {
  const { callar } = usePantalla();
  const [pestana, setPestana] = useState(alEmpezar);
  const [planificando, setPlanificando] = useState(false);
  return (
    <ContextoFicha
      value={{
        nc,
        pestana,
        irA: (id) => {
          setPestana(id);
          setPlanificando(false);
          callar();
        },
        planificando,
        planificar: () => {
          setPestana("acciones");
          setPlanificando(true);
        },
      }}
    >
      {children}
    </ContextoFicha>
  );
}

export const FichaEditable = ({
  nc,
  me,
  alEmpezar = "general",
  children,
}: {
  nc: FichaNc | FichaNcAuditoria;
  me: Me;
  /** La pestaña que se ve al llegar. */
  alEmpezar?: string | undefined;
  children?: ReactNode;
}) => (
  <PantallaEditable me={me}>
    <EnFicha nc={abrirNc(nc)} alEmpezar={alEmpezar}>
      {children}
    </EnFicha>
  </PantallaEditable>
);

/** Las pestañas de la ficha, que preguntan antes de perder lo escrito en una. */
export function PestanasFicha({
  pestanas,
  salir,
}: {
  pestanas: Pestana[];
  /** Elegir otra es salir de esta dirección: ya se pregunta al salir. */
  salir?: ((pestana: string) => void) | undefined;
}) {
  const { pestana, irA } = useFicha();
  const sucia = useHaySinGrabar();
  const grabando = useSeGraba();
  const [destino, setDestino] = useState<string>();
  // Por su identificador: al cambiar la ficha puede haber una más o una menos.
  const elegida = Math.max(
    0,
    pestanas.findIndex((p) => p.id === pestana),
  );
  const id = (i: number) => pestanas[i]?.id ?? pestana;
  return (
    <>
      <Pestanas
        pestanas={pestanas}
        elegida={elegida}
        alElegir={(i) => i !== elegida && (salir ?? irA)(id(i))}
        impedir={(i) => {
          if (salir || i === elegida) return false;
          if (grabando) return true;
          if (!sucia) return false;
          setDestino(id(i));
          return true;
        }}
      />
      {destino && (
        <SinGrabar
          onSi={() => {
            irA(destino);
            setDestino(undefined);
          }}
          onNo={() => setDestino(undefined)}
        />
      )}
    </>
  );
}
