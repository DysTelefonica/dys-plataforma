import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { type RespuestaAlta, TIPOS_ALTA, type TipoAlta } from "../shared/alta";
import type { Me } from "../shared/auth";
import { esTramitador } from "../shared/perfil";
import { ApiError, crearExpediente, fetchPropuestaAlta } from "./api";
import { EdicionFechas, EdicionGeneral } from "./FichaEdicion";
import { cuerpoDe, type Formulario, formularioDeCuerpo } from "./ficha-edicion";
import { Icon } from "./Icon";
import { SinAcceso } from "./SinAcceso";

/*
 * Alta de un expediente. Calca el resultado de `FormExpedienteAltaTipo` + `FormExpediente` con
 * `Registrar`: primero se elige el tipo (sin padre: Acuerdo Marco, Lote o Expediente individual; con
 * padre, «Alta Deriv.»: Lote o Contrato basado) y después se rellenan General y Fechas, ya propuestas
 * por el servidor. Las demás pestañas se editan en la ficha, tras el alta. Solo para quien tramita y no
 * está en «Ver como».
 */

const ETIQUETA: Record<TipoAlta, string> = {
  am: "Acuerdo Marco",
  lote: "Lote",
  individual: "Expediente individual",
  basado: "Contrato basado",
};

/** Los tipos que ofrece la elección (`ColTiposExpedientesNoDerivados`, o Lote y Basado con padre). */
export const tiposOfrecidos = (conPadre: boolean): TipoAlta[] =>
  conPadre ? ["lote", "basado"] : ["am", "lote", "individual"];

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido dar de alta el expediente. Inténtelo de nuevo.";

export function AltaExpediente({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const tipo = TIPOS_ALTA.find((t) => t === params.get("tipo")) ?? null;
  const textoPadre = params.get("padre") ?? "";
  const padre = /^\d+$/.test(textoPadre) ? Number(textoPadre) : null;
  const modo = me.suplantacion?.modo;
  if (!esTramitador(me.perfil) || modo === "ver") {
    return <SinAcceso titulo="Solo para personas tramitadoras" />;
  }

  return (
    <>
      <header className="ph">
        <h1>Alta de expediente</h1>
        <p className="ph-sub">
          {tipo === null
            ? "Elija qué tipo de expediente quiere dar de alta."
            : `${ETIQUETA[tipo]}${padre === null ? "" : " derivado"}`}
        </p>
      </header>
      {tipo === null ? (
        <section className="card al-tipos" aria-label="Tipo de expediente">
          {tiposOfrecidos(padre !== null).map((t) => (
            <button
              key={t}
              type="button"
              className="btn"
              onClick={() =>
                setParams({ tipo: t, ...(padre !== null && { padre: String(padre) }) })
              }
            >
              {ETIQUETA[t]}
            </button>
          ))}
        </section>
      ) : (
        <FormularioAlta
          key={`${tipo}-${padre}`}
          tipo={tipo}
          padre={padre}
          actuando={modo === "actuar"}
        />
      )}
    </>
  );
}

function FormularioAlta({
  tipo,
  padre,
  actuando,
}: {
  tipo: TipoAlta;
  padre: number | null;
  actuando: boolean;
}) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const propuesta = useQuery({
    queryKey: ["alta-propuesta", tipo, padre],
    queryFn: () => fetchPropuestaAlta(tipo, padre),
    staleTime: 0,
    retry: false,
  });
  const [inicial, setInicial] = useState<Formulario | null>(null);
  const [form, setForm] = useState<Formulario | null>(null);
  const [pestana, setPestana] = useState<"general" | "fechas">("general");
  const [error, setError] = useState<string | null>(null);
  const [creado, setCreado] = useState<RespuestaAlta | null>(null);

  useEffect(() => {
    if (!propuesta.data) return;
    const f = formularioDeCuerpo(propuesta.data.cuerpo);
    setInicial(f);
    setForm(f);
  }, [propuesta.data]);

  const alta = useMutation({
    mutationFn: (cuerpo: Parameters<typeof crearExpediente>[0]) =>
      crearExpediente(cuerpo, actuando),
    onSuccess: async (respuesta) => {
      await cliente.invalidateQueries({ queryKey: ["busqueda"] });
      await cliente.invalidateQueries({ queryKey: ["busqueda-hijos"] });
      // Con avisos (ordinal ya usado), se muestran antes de ir a la ficha.
      if (respuesta.avisos.length === 0) navegar(`/expedientes/${respuesta.id}`);
      else setCreado(respuesta);
    },
    onError: (fallo) => setError(textoError(fallo)),
  });

  if (propuesta.isError) {
    return (
      <p className="err fi-error" role="alert">
        <Icon nombre="alert" tam="sm" /> {textoError(propuesta.error)}
      </p>
    );
  }
  if (!propuesta.data || !form || !inicial) return <p className="cargando">Cargando…</p>;

  if (creado) {
    return (
      <section className="card al-creado" role="status">
        <p>Expediente dado de alta.</p>
        {creado.avisos.map((aviso) => (
          <p key={aviso} className="fi-aviso">
            <Icon nombre="alert" tam="sm" /> {aviso}
          </p>
        ))}
        <Link className="btn pri" to={`/expedientes/${creado.id}`}>
          Abrir la ficha
        </Link>
      </section>
    );
  }

  const cambiar = (cambios: Partial<Formulario>) => {
    setError(null);
    setForm((f) => (f ? { ...f, ...cambios } : f));
  };
  const reemplazar = (nuevo: Formulario) => {
    setError(null);
    setForm(nuevo);
  };
  const registrar = () => {
    const convertido = cuerpoDe(form);
    if ("error" in convertido) {
      setError(convertido.error);
      return;
    }
    setError(null);
    alta.mutate({ ...convertido.cuerpo, tipoAlta: tipo, idexpedientepadre: padre });
  };

  const props = {
    form,
    inicial,
    finGuardado: "",
    datos: propuesta.data.edicion,
    cambiar,
    reemplazar,
    ocupado: alta.isPending,
  };
  const pestanas = [
    { clave: "general", etiqueta: "General" },
    { clave: "fechas", etiqueta: "Fechas" },
  ] as const;

  return (
    <section className="card fi">
      <div className="fi-tabs" role="tablist" aria-label="Datos del expediente nuevo">
        {pestanas.map((p) => (
          <button
            key={p.clave}
            type="button"
            role="tab"
            id={`alta-tab-${p.clave}`}
            aria-selected={p.clave === pestana}
            aria-controls="alta-panel"
            tabIndex={p.clave === pestana ? 0 : -1}
            className="fi-tab"
            onClick={() => setPestana(p.clave)}
            onKeyDown={(evento) => {
              if (evento.key === "ArrowLeft" || evento.key === "ArrowRight") {
                setPestana(pestana === "general" ? "fechas" : "general");
              }
            }}
          >
            {p.etiqueta}
          </button>
        ))}
      </div>
      <div
        className="fi-panel"
        role="tabpanel"
        id="alta-panel"
        aria-labelledby={`alta-tab-${pestana}`}
      >
        {propuesta.data.tituloPadre !== null && (
          <p className="hint al-padre">Deriva de: {propuesta.data.tituloPadre}</p>
        )}
        <div className="fi-edicion">
          <div className="fi-barra-edicion">
            <button type="button" className="btn pri" disabled={alta.isPending} onClick={registrar}>
              Registrar
            </button>
            <button
              type="button"
              className="btn"
              disabled={alta.isPending}
              onClick={() => navegar(-1)}
            >
              Cancelar
            </button>
            <span className="hint">Las pestañas General y Fechas se registran juntas.</span>
          </div>
          {error && (
            <p className="err fi-error" role="alert">
              <Icon nombre="alert" tam="sm" /> {error}
            </p>
          )}
        </div>
        {pestana === "general" ? <EdicionGeneral {...props} /> : <EdicionFechas {...props} />}
      </div>
    </section>
  );
}
