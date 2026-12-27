import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import type { ExpedienteElegible } from "../shared/alta-proyecto";
import type { Me } from "../shared/me";
import {
  CAMPOS_ALTA,
  cambiarAlta,
  type DatosAlta,
  type ErroresAlta,
  type ValoresAlta,
} from "./alta";
import { ErrorApi } from "./api";

/** Lo que cuenta o enseña las no conformidades de proyecto: con una nueva o cambiada, hay que pedirlo otra vez. */
const LISTAS = [
  "nc-proyecto",
  "opciones-nc",
  "seguimiento",
  "seguimiento-filtros",
  "inicio",
  "contador",
  "ficha-nc",
  "historial",
];

/**
 * Lo común de los formularios de una no conformidad de proyecto: los valores y sus errores, el aviso que recibe el foco,
 * no salir sin preguntar y no grabar dos veces.
 */
export function useFormulario<E, R>({
  me,
  inicial,
  expedienteInicial,
  comprobar,
  enviar,
  alGrabar,
}: {
  me: Me;
  inicial: ValoresAlta;
  expedienteInicial?: ExpedienteElegible;
  comprobar: (valores: ValoresAlta) => { errores: ErroresAlta };
  enviar: (envio: E) => Promise<R>;
  alGrabar: (respuesta: R) => void;
}) {
  const cliente = useQueryClient();
  /** Lo que tiene el formulario sin que nadie lo toque: con eso no hay nada que perder. */
  const [puesto, setPuesto] = useState(inicial);
  const [datos, setDatos] = useState<DatosAlta>({ valores: inicial, errores: {} });
  const [expediente, setExpediente] = useState(expedienteInicial);
  const [fallo, setFallo] = useState<unknown>();
  const [avisos, setAvisos] = useState(0);
  const aviso = useRef<HTMLDivElement>(null);
  /** Se sabe antes de volver a pintar: un doble clic no graba dos veces, y al terminar se sale sin preguntar. */
  const envio = useRef<"enviando" | "grabado">(undefined);
  const { mutate, isPending, isSuccess } = useMutation({
    mutationFn: enviar,
    // Sin red, que falle y se diga, en vez de enviarlo solo cuando vuelva.
    networkMode: "always",
    onSuccess: () => {
      for (const clave of LISTAS) void cliente.invalidateQueries({ queryKey: [clave] });
    },
  });

  const { valores } = datos;
  const viendo = me.suplantacion?.modo === "ver";
  const sucio = CAMPOS_ALTA.some((c) => valores[c] !== puesto[c]);

  const salida = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (envio.current === "enviando" || (sucio && envio.current !== "grabado")) &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  // Mientras graba no se sale, aunque se grabe tal como llegó: se guardaría igual y nadie lo diría. Con la respuesta se
  // abre la ficha o se dice qué pasa.
  const retenida = salida.state === "blocked" && isPending;
  useEffect(() => {
    if (retenida) salida.reset?.();
  }, [retenida, salida]);
  useEffect(() => {
    if (!sucio && !isPending) return;
    // Al cerrar o recargar pregunta el navegador, con su propio texto.
    const preguntar = (e: BeforeUnloadEvent) => {
      if (envio.current !== "grabado") e.preventDefault();
    };
    window.addEventListener("beforeunload", preguntar);
    return () => window.removeEventListener("beforeunload", preguntar);
  }, [sucio, isPending]);

  useEffect(() => {
    if (avisos > 0) aviso.current?.focus();
  }, [avisos]);
  const rechazar = (errores: ErroresAlta, error?: unknown) => {
    setDatos((d) => ({ ...d, errores }));
    setFallo(error);
    setAvisos((veces) => veces + 1);
  };

  return {
    datos,
    fallo,
    aviso,
    expediente,
    setExpediente,
    viendo,
    salida,
    ocupado: isPending || isSuccess,
    grabando: isPending,
    /** Con lo escrito se puede intentar: ni es solo lectura ni se está grabando ya. */
    puede: () => !viendo && !envio.current,
    poner: (cambios: Partial<ValoresAlta>) => setDatos((d) => cambiarAlta(d, cambios, comprobar)),
    rechazar,
    /** Empieza de nuevo con esos valores, sin perder que lo que no es `puestoAhora` está sin grabar. */
    reponer: (ahora: ValoresAlta, puestoAhora: ValoresAlta) => {
      setPuesto(puestoAhora);
      setDatos({ valores: ahora, errores: {} });
      setFallo(undefined);
      setAvisos((veces) => veces + 1);
    },
    grabar: (listo: E) => {
      if (envio.current) return;
      envio.current = "enviando";
      mutate(listo, {
        onSuccess: (respuesta) => {
          envio.current = "grabado";
          alGrabar(respuesta);
        },
        onError: (error) => {
          envio.current = undefined;
          const campos = (error instanceof ErrorApi && error.campos) || {};
          rechazar(campos, Object.keys(campos).length > 0 ? undefined : error);
        },
      });
    },
  };
}
export type Formulario = ReturnType<typeof useFormulario>;
