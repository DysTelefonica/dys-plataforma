import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { RespuestaEntidad } from "../shared/entidades";
import type { Ficha } from "../shared/ficha";
import { esTramitador } from "../shared/perfil";
import type { DatosEdicion } from "../shared/registrar";
import { ApiError, fetchEdicion, fetchMe, registrarCabecera } from "./api";
import {
  ALTA_GENERAL,
  alAltaGeneral,
  type ClaveAltaGeneral,
  cuerpoDe,
  type Formulario,
  formularioDe,
} from "./ficha-edicion";
import { Icon } from "./Icon";

/*
 * «Registrar» de la cabecera (General y Fechas) desde la ficha: Form_FormExpediente.cls:55-100. El
 * formulario se abre con «Editar», se guarda con «Registrar» (las dos pestañas a la vez) y se descarta
 * con «Cancelar». Solo lo ve quien tiene el permiso Tramitador y no está en «Ver como».
 */

type Sesion = { inicial: Formulario; form: Formulario; finGuardado: string };

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido registrar el expediente. Inténtelo de nuevo.";

export function useRegistrar(ficha: Ficha) {
  const cliente = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const modo = me.data?.suplantacion?.modo;
  const puedeEditar = !!me.data && esTramitador(me.data.perfil) && modo !== "ver";
  const actuando = modo === "actuar";

  const [sesion, setSesion] = useState<Sesion | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ avisos: string[] } | null>(null);
  const datos = useQuery({
    queryKey: ["edicion", ficha.id],
    queryFn: () => fetchEdicion(ficha.id),
    enabled: sesion !== null,
    staleTime: 0,
    retry: false,
  });

  // Otro expediente: lo escrito en este no se arrastra.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo importa el cambio de expediente
  useEffect(() => {
    setSesion(null);
    setError(null);
    setResultado(null);
  }, [ficha.id]);

  const empezar = () => {
    const form = formularioDe(ficha);
    const fin = ficha.fechas.find((c) => c.clave === "fechafingarantia")?.valor;
    setSesion({ inicial: form, form, finGuardado: fin == null ? "" : String(fin) });
    setError(null);
    setResultado(null);
  };

  const cancelar = () => {
    setSesion(null);
    setError(null);
  };

  // Quien corrige el formulario ya ha leído el motivo del rechazo anterior.
  const reemplazar = (form: Formulario) => {
    setError(null);
    setSesion((s) => (s ? { ...s, form } : s));
  };
  const cambiar = (cambios: Partial<Formulario>) => {
    setError(null);
    setSesion((s) => (s ? { ...s, form: { ...s.form, ...cambios } } : s));
  };

  // Tras el alta rápida de un combo de General: la lista recargada y la fila nueva elegida; no se guarda el
  // expediente (los `m_Form*_Alta` no llaman a `Registrar`). La lista que vuelve del servidor sustituye después
  // a la que se ha completado aquí.
  const altaGeneral = (clave: ClaveAltaGeneral, nueva: RespuestaEntidad) => {
    const actual = cliente.getQueryData<DatosEdicion>(["edicion", ficha.id]);
    if (!actual || !sesion) return;
    const tras = alAltaGeneral(actual, sesion.form, clave, { id: nueva.id, nombre: nueva.nombre });
    cliente.setQueryData(["edicion", ficha.id], tras.datos);
    setError(null);
    const campo = ALTA_GENERAL[clave].campo;
    setSesion((s) => (s ? { ...s, form: { ...s.form, [campo]: tras.form[campo] } } : s));
    void cliente.invalidateQueries({ queryKey: ["edicion", ficha.id] });
  };

  const registrar = async () => {
    if (!sesion) return;
    const convertido = cuerpoDe(sesion.form);
    if ("error" in convertido) {
      setError(convertido.error);
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      const respuesta = await registrarCabecera(ficha.id, convertido.cuerpo, actuando);
      await cliente.invalidateQueries({ queryKey: ["ficha"] });
      setSesion(null);
      setResultado({ avisos: respuesta.avisos });
    } catch (fallo) {
      setError(textoError(fallo));
    } finally {
      setOcupado(false);
    }
  };

  return {
    puedeEditar,
    actuando,
    sesion,
    datos,
    ocupado,
    error,
    resultado,
    empezar,
    cancelar,
    cambiar,
    reemplazar,
    altaGeneral,
    registrar,
  };
}

export type Registrar = ReturnType<typeof useRegistrar>;

/** «Editar» (o «Registrar» y «Cancelar» si se está editando) y los mensajes del servidor. */
export function BarraRegistrar({ reg, cabecera }: { reg: Registrar; cabecera: boolean }) {
  const { sesion, datos, ocupado, error, resultado } = reg;
  return (
    <div className="fi-edicion">
      {!sesion && reg.puedeEditar && cabecera && (
        <div className="fi-barra-edicion">
          <button type="button" className="btn pri" onClick={reg.empezar}>
            Editar
          </button>
        </div>
      )}
      {sesion && (
        <div className="fi-barra-edicion">
          <button
            type="button"
            className="btn pri"
            disabled={ocupado || !datos.data}
            onClick={() => void reg.registrar()}
          >
            Registrar
          </button>
          <button type="button" className="btn" disabled={ocupado} onClick={reg.cancelar}>
            Cancelar
          </button>
          <span className="hint">Las pestañas General y Fechas se registran juntas.</span>
        </div>
      )}
      {sesion && datos.isError && (
        <p className="err fi-error" role="alert">
          <Icon nombre="alert" tam="sm" /> No se han podido cargar los datos de edición. Cancele e
          inténtelo de nuevo.
        </p>
      )}
      {error && (
        <p className="err fi-error" role="alert">
          <Icon nombre="alert" tam="sm" /> {error}
        </p>
      )}
      {!sesion && resultado && (
        <div role="status">
          <p className="hint">Expediente registrado.</p>
          {resultado.avisos.map((aviso) => (
            <p key={aviso} className="fi-aviso">
              <Icon nombre="alert" tam="sm" /> {aviso}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
