import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ExpedienteElegible } from "../shared/alta-proyecto";
import type { Me } from "../shared/me";
import { cambiarDatos, type Datos, type Errores } from "./alta";
import { ErrorApi } from "./api";
import { useGrabando, useSinGrabar } from "./SinGrabar";

/** Lo que cuenta o enseña las no conformidades y las auditorías: con una nueva o cambiada, hay que pedirlo otra vez. */
export const LISTAS = [
  "nc-proyecto",
  "opciones-nc",
  "seguimiento",
  "seguimiento-filtros",
  "inicio",
  "contador",
  "ficha-nc",
  "historial",
  "auditorias",
  "nc-auditoria",
  "opciones-nc-auditoria",
  "opciones-alta-auditoria",
  "ficha-nc-auditoria",
  "tipos",
  "indicadores",
];

/**
 * Lo común de los formularios de los datos generales de una no conformidad: los valores y sus errores, el aviso que
 * recibe el foco, no salir sin preguntar y no grabar dos veces.
 */
export function useFormulario<V extends Record<string, string>, E, R>({
  me,
  inicial,
  expedienteInicial,
  comprobar,
  enviar,
  alGrabar,
}: {
  me: Me;
  inicial: V;
  expedienteInicial?: ExpedienteElegible;
  comprobar: (valores: V) => { errores: Errores<V> };
  enviar: (envio: E) => Promise<R>;
  alGrabar: (respuesta: R) => void;
}) {
  const cliente = useQueryClient();
  /** Lo que tiene el formulario sin que nadie lo toque: con eso no hay nada que perder. */
  const [puesto, setPuesto] = useState(inicial);
  const [datos, setDatos] = useState<Datos<V>>({ valores: inicial, errores: {} });
  const [expediente, setExpediente] = useState(expedienteInicial);
  const [fallo, setFallo] = useState<unknown>();
  const [avisos, setAvisos] = useState(0);
  const aviso = useRef<HTMLDivElement>(null);
  /** Se sabe antes de volver a pintar: un doble clic no graba dos veces. Si se graba, se queda así. */
  const enviado = useRef(false);
  const { mutate, isPending, isSuccess } = useMutation({
    mutationFn: enviar,
    // Sin red, que falle y se diga, en vez de enviarlo solo cuando vuelva.
    networkMode: "always",
    onSuccess: () => {
      for (const clave of LISTAS) void cliente.invalidateQueries({ queryKey: [clave] });
    },
  });

  const grabado = useGrabando(isPending);
  const { valores } = datos;
  const viendo = me.suplantacion?.modo === "ver";
  const sinPreguntar = useSinGrabar(Object.keys(puesto).some((c) => valores[c] !== puesto[c]));

  useEffect(() => {
    if (avisos > 0) aviso.current?.focus();
  }, [avisos]);
  const rechazar = (errores: Errores<V>, error?: unknown) => {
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
    ocupado: isPending || isSuccess,
    grabando: isPending,
    /** Con lo escrito se puede intentar: ni es solo lectura ni se está grabando ya. */
    puede: () => !viendo && !enviado.current,
    poner: (cambios: Partial<V>) => setDatos((d) => cambiarDatos(d, cambios, comprobar)),
    rechazar,
    /** Empieza de nuevo con esos valores, sin perder que lo que no es `puestoAhora` está sin grabar. */
    reponer: (ahora: V, puestoAhora: V) => {
      setPuesto(puestoAhora);
      setDatos({ valores: ahora, errores: {} });
      setFallo(undefined);
      setAvisos((veces) => veces + 1);
    },
    grabar: (listo: E) => {
      if (enviado.current) return;
      enviado.current = true;
      mutate(listo, {
        onSuccess: (respuesta) => {
          grabado();
          sinPreguntar();
          alGrabar(respuesta);
        },
        onError: (error) => {
          enviado.current = false;
          const campos = (error instanceof ErrorApi && error.campos) || {};
          rechazar(campos as Errores<V>, Object.keys(campos).length > 0 ? undefined : error);
        },
      });
    },
  };
}
export type Formulario<V extends Record<string, string> = Record<string, string>> = ReturnType<
  typeof useFormulario<V, unknown, unknown>
>;
