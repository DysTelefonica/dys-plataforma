import { useMutation } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { quienCambiaSchema } from "../shared/edicion-proyecto";
import { ErrorApi } from "./api";
import type { Ajeno } from "./NuevaCampos";
import type { Fusion } from "./reglas-edicion";
import type { Formulario } from "./useFormulario";

export type Traido<C extends string> = {
  quien: string;
  /** Lo que ha cambiado y quien edita no había tocado, con su valor de ahora. */
  traidos: { campo: C; texto: string }[];
  choques: C[];
};

/** Lo que hay ahora en la no conformidad. */
type Ahora<C extends string, P> = {
  partida: P;
  /** Cómo se lee cada campo. */
  texto: (campo: C) => string;
  /** Lo que hay que hacer además cuando un campo toma el valor de ahora. */
  alPoner?: (campo: C) => void;
};

/**
 * Trae lo que ha guardado otra persona a un formulario de datos generales, sin perder lo escrito. `partida` es lo que
 * había al abrirlo o al traerlo la última vez.
 */
export function useTraerCambios<C extends string, P extends { puesto: Record<C, string> }>({
  partida,
  setPartida,
  formulario,
  pedir,
  guardado,
  fusionar,
  suyos,
}: {
  partida: P;
  setPartida: (partida: P) => void;
  formulario: Pick<Formulario<Record<C, string>>, "datos" | "fallo" | "poner" | "reponer">;
  pedir: () => Promise<Ahora<C, P>>;
  /** Lo guardado, como está en los controles. */
  guardado: (partida: P) => Record<C, string>;
  fusionar: (antes: P, mio: Record<C, string>, ahora: P) => Fusion<C>;
  /** Los campos que se cambian en ella. */
  suyos: C[];
}) {
  const { datos, fallo } = formulario;
  const [traido, setTraido] = useState<Traido<C>>();
  const [ajenos, setAjenos] = useState<Partial<Record<C, Ajeno>>>({});
  // Se puede seguir escribiendo mientras llegan los cambios de la otra persona.
  const escrito = useRef(datos.valores);
  useLayoutEffect(() => {
    escrito.current = datos.valores;
  });
  const traer = useMutation({
    mutationFn: pedir,
    networkMode: "always",
    onSuccess: ({ partida: nueva, texto, alPoner }) => {
      const mio = escrito.current;
      const fusion = fusionar(partida, mio, nueva);
      const { data } = quienCambiaSchema.safeParse(fallo instanceof ErrorApi && fallo.cuerpo);
      const quien = data?.quien ?? "otra persona";
      const [antes, ahora] = [guardado(partida), guardado(nueva)];
      const choques = fusion.choques.filter((c) => suyos.includes(c));
      const nuevos = choques.map((c): [C, Ajeno] => [
        c,
        {
          quien,
          texto: texto(c),
          usar: () => {
            formulario.poner({ [c]: ahora[c] } as Partial<Record<C, string>>);
            alPoner?.(c);
            setAjenos((previos) => {
              const quedan = { ...previos };
              delete quedan[c];
              return quedan;
            });
          },
        },
      ]);
      // Lo de un conflicto anterior sin resolver sigue, si nadie lo ha vuelto a cambiar.
      setAjenos(
        (previos) =>
          ({
            ...Object.fromEntries(
              (Object.keys(previos) as C[]).flatMap((c) =>
                ahora[c] === antes[c] ? [[c, previos[c]]] : [],
              ),
            ),
            ...Object.fromEntries(nuevos),
          }) as Partial<Record<C, Ajeno>>,
      );
      setTraido({
        quien,
        traidos: fusion.traidos
          .filter((c) => suyos.includes(c))
          .map((campo) => ({ campo, texto: texto(campo) })),
        choques,
      });
      setPartida(nueva);
      for (const c of Object.keys(mio) as C[]) if (fusion.valores[c] !== mio[c]) alPoner?.(c);
      formulario.reponer(fusion.valores, nueva.puesto);
    },
  });
  return { traer, traido, ajenos };
}
