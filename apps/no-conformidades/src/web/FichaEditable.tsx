import { createContext, type ReactNode, useContext, useState } from "react";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import { type Pestana, Pestanas } from "./FichaPartes";
import { Hecho, type LoHecho } from "./Hecho";
import { PreguntaAlSalir, SinGrabar, useHaySinGrabar, useSeGraba } from "./SinGrabar";

/* Lo que comparten las pestañas de la ficha que se pueden cambiar: qué se ha hecho y cuál se ve. */

type Compartido = {
  nc: FichaNc;
  me: Me;
  /** Por qué no puede grabar nada, si solo está viendo la aplicación como otra persona. */
  viendo: string | false;
  avisar: (aviso: LoHecho) => void;
  pestana: string;
  irA: (pestana: string) => void;
  /** Hay que empezar «Acciones y tareas» añadiendo una acción. */
  planificando: boolean;
  planificar: () => void;
};
const Contexto = createContext<Compartido | undefined>(undefined);

export function useFicha(): Compartido {
  const compartido = useContext(Contexto);
  if (!compartido) throw new Error("Falta FichaEditable");
  return compartido;
}

const Viendo = createContext<string | false | undefined>(undefined);
const porViendo = ({ suplantacion }: Me) =>
  suplantacion?.modo === "ver" &&
  "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar.";

/** Por qué no puede grabar nada, si solo está viendo la aplicación como otra persona. */
export function useViendo(): string | false {
  const viendo = useContext(Viendo);
  if (viendo === undefined) throw new Error("Falta Grabable");
  return viendo;
}

/** Alrededor de lo que se graba en una pantalla: uno por pantalla. */
export const Grabable = ({ me, children }: { me: Me; children?: ReactNode }) => (
  <Viendo value={porViendo(me)}>
    <PreguntaAlSalir>{children}</PreguntaAlSalir>
  </Viendo>
);

export function FichaEditable({
  nc,
  me,
  alEmpezar = "general",
  children,
}: {
  nc: FichaNc;
  me: Me;
  /** La pestaña que se ve al llegar. */
  alEmpezar?: string | undefined;
  children?: ReactNode;
}) {
  const [aviso, setAviso] = useState<LoHecho & { vez: number }>();
  const [pestana, setPestana] = useState(alEmpezar);
  const [planificando, setPlanificando] = useState(false);
  const { vez, ...hecho } = aviso ?? { vez: 0, hecho: "" };
  return (
    <Contexto
      value={{
        nc,
        me,
        viendo: porViendo(me),
        avisar: (nuevo) => setAviso((antes) => ({ ...nuevo, vez: (antes?.vez ?? 0) + 1 })),
        pestana,
        irA: (id) => {
          setPestana(id);
          setPlanificando(false);
          setAviso(undefined);
        },
        planificando,
        planificar: () => {
          setPestana("acciones");
          setPlanificando(true);
        },
      }}
    >
      {aviso && <Hecho key={vez} {...hecho} />}
      <Grabable me={me}>{children}</Grabable>
    </Contexto>
  );
}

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
