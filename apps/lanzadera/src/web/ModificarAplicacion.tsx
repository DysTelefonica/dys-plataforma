import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useState } from "react";
import {
  type CampoAplicacion,
  type DatosAplicacion,
  mensajeNombreProtegido,
  nombreProtegido,
  normalizarAplicacion,
  validarAplicacion,
} from "../shared/aplicaciones";
import { TEXTO_MAX } from "../shared/personas";
import {
  ApiError,
  CamposRechazados,
  ConflictoAplicacion,
  fetchAplicacion,
  guardarAplicacion,
} from "./api";
import { ListaDeDatos } from "./DatosFicha";
import { Dialogo } from "./Dialogo";
import {
  CAMPOS_EDITABLES,
  type CambioDeAplicacion,
  cambiosDeAplicacion,
  pideConfirmacion,
} from "./filas-aplicacion";
import { Icon } from "./Icon";
import { CampoDeTexto, DialogoConfirmar, SiNo } from "./Personas";

type Aplicacion = { id: number; nombre: string };
type Errores = Partial<Record<string, string>>;

/** El mensaje del servidor; si no ha llegado ninguno (sin red o sin respuesta de la Lanzadera), el de respaldo. */
const mensajeDe = (error: unknown, respaldo: string) =>
  error instanceof ApiError && error.cuerpo !== null ? error.message : respaldo;

/** El formulario es largo y el aviso sale al final: al aparecer, se desplaza hasta él. */
const aLaVista = (aviso: HTMLElement | null) => aviso?.scrollIntoView({ block: "nearest" });

/** Lo que va a cambiar, dato a dato; los que pueden romper algo llevan otra marca, otro icono y otro color. */
function CambiosPorConfirmar({ cambios }: { cambios: CambioDeAplicacion[] }) {
  return (
    <div className="db">
      {cambios.map(({ campo, etiqueta, anterior, nuevo, efecto }) => (
        <section key={campo} aria-label={etiqueta} style={{ marginBottom: 18 }}>
          <h3 className="ficha-titulo">
            {etiqueta}{" "}
            {efecto?.tipo === "rompe" && (
              <span className="badge b-red">
                <Icon nombre="alert" />
                Puede dejar de funcionar
              </span>
            )}
            {efecto?.tipo === "cambia" && <span className="badge b-amb">Funcionará distinto</span>}
          </h3>
          <ListaDeDatos
            filas={[
              { etiqueta: "Valor anterior", valor: anterior },
              { etiqueta: "Valor nuevo", valor: nuevo },
              { etiqueta: "Efecto", valor: efecto?.efecto ?? "Ninguno en Access." },
            ]}
          />
        </section>
      ))}
    </div>
  );
}

function FormularioAplicacion({
  aplicacion,
  anterior,
  onCerrar,
  onGuardada,
}: {
  aplicacion: Aplicacion;
  anterior: DatosAplicacion;
  onCerrar: () => void;
  onGuardada: (datos: DatosAplicacion) => void;
}) {
  const queryClient = useQueryClient();
  const id = useId();
  const [valores, setValores] = useState(anterior);
  const [errores, setErrores] = useState<Errores>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  // Si los datos guardados cambian (por otra persona), el formulario muestra los nuevos.
  useEffect(() => setValores(anterior), [anterior]);
  useEffect(() => document.getElementById(`${id}-nombre`)?.focus(), [id]);

  const cambios = cambiosDeAplicacion(anterior, valores);
  const protegido = nombreProtegido(aplicacion.id, anterior.nombre);

  /** La lista y la ficha: nada más en la sesión enseña estos datos (el menú usa el catálogo propio de la web). */
  const refrescar = () =>
    Promise.all(
      [["aplicaciones"], ["aplicacion", aplicacion.id]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );

  /** Cada mensaje, junto a su campo, y el foco en el primero. */
  function rechazar(campos: Errores) {
    setErrores(campos);
    const primero = CAMPOS_EDITABLES.find((c) => campos[c.campo]);
    if (primero) document.getElementById(`${id}-${primero.campo}`)?.focus();
  }

  const guardar = useMutation({
    mutationFn: () => guardarAplicacion(aplicacion.id, anterior, normalizarAplicacion(valores)),
    // Sin red falla al momento: en pausa, se enviaría solo al volver la conexión, sin que la persona lo supiera.
    networkMode: "always",
    onSuccess: async (datos) => {
      await refrescar();
      onGuardada(datos);
    },
    onError: (error) => {
      if (error instanceof ConflictoAplicacion) {
        setErrores({});
        setAviso(error.message);
        queryClient.setQueryData(["aplicacion-edicion", aplicacion.id], error.actual);
        void refrescar();
      } else if (error instanceof CamposRechazados) {
        rechazar(error.campos);
      }
    },
  });

  function cambiar(campo: CampoAplicacion, valor: string | boolean) {
    setAviso(null);
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
    setValores((v) => ({ ...v, [campo]: valor }));
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    const invalidos = validarAplicacion(normalizarAplicacion(valores), anterior);
    rechazar(invalidos);
    if (Object.keys(invalidos).length > 0) return;
    if (pideConfirmacion(cambios)) setConfirmando(true);
    else guardar.mutate();
  }

  return (
    <form onSubmit={enviar} noValidate>
      <div className="db">
        <div className="note" role="note" style={{ marginBottom: 14 }}>
          <Icon nombre="alert" />
          <div>
            Si alguien tiene abierta esta ficha en Access, al guardarla allí repondrá los datos
            anteriores. El cambio de un botón se ve en Access al volver a abrir la Lanzadera.
          </div>
        </div>
        {CAMPOS_EDITABLES.map(({ campo, etiqueta }) => {
          const valor = valores[campo];
          const fijo = campo === "nombre" && protegido !== undefined;
          return campo === "enPruebas" ||
            campo === "enOficina" ||
            campo === "conIconoEnLanzadera" ? (
            <SiNo
              key={campo}
              nombre={`${id}-${campo}`}
              etiqueta={etiqueta}
              valor={valores[campo]}
              deshabilitado={false}
              error={errores[campo]}
              onCambio={(v) => cambiar(campo, v)}
            />
          ) : (
            <CampoDeTexto
              key={campo}
              id={`${id}-${campo}`}
              etiqueta={etiqueta}
              obligatorio={campo !== "carpetaDocumentacion"}
              maximo={TEXTO_MAX}
              valor={typeof valor === "string" ? valor : ""}
              error={errores[campo]}
              soloLectura={fijo}
              ayuda={fijo ? mensajeNombreProtegido(protegido) : undefined}
              onCambio={(v) => cambiar(campo, v)}
            />
          );
        })}
        {aviso && (
          <p className="err" role="alert" ref={aLaVista}>
            {aviso}
          </p>
        )}
        {guardar.isError &&
          !(
            guardar.error instanceof ConflictoAplicacion ||
            guardar.error instanceof CamposRechazados
          ) && (
            <p className="err" role="alert" ref={aLaVista}>
              {mensajeDe(
                guardar.error,
                "No se han podido guardar los cambios. Inténtelo de nuevo.",
              )}
            </p>
          )}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          Cancelar
        </button>
        <button
          className="btn pri"
          type="submit"
          disabled={cambios.length === 0 || guardar.isPending}
          aria-busy={guardar.isPending}
        >
          Guardar
        </button>
      </div>
      {confirmando && (
        <DialogoConfirmar
          titulo="Confirmar el cambio"
          descripcion="Estos cambios afectan a la Lanzadera de Access. ¿Guardarlos?"
          etiquetaSi="Sí, guardar"
          enviando={guardar.isPending}
          onConfirmar={() => {
            setConfirmando(false);
            guardar.mutate();
          }}
          onCerrar={() => setConfirmando(false)}
        >
          <CambiosPorConfirmar cambios={cambios} />
        </DialogoConfirmar>
      )}
    </form>
  );
}

export function DialogoModificarAplicacion({
  aplicacion,
  onCerrar,
  onGuardada,
}: {
  aplicacion: Aplicacion;
  onCerrar: () => void;
  onGuardada: (datos: DatosAplicacion) => void;
}) {
  const edicion = useQuery({
    queryKey: ["aplicacion-edicion", aplicacion.id],
    queryFn: async () => normalizarAplicacion(await fetchAplicacion(aplicacion.id)),
    // Lo que se muestra es lo que se compara al guardar: no se refresca por debajo de quien edita.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  return (
    <Dialogo
      icono="file"
      titulo={`Modificar ${aplicacion.nombre}`}
      descripcion="Los cambios se guardan juntos y quedan registrados con su usuario."
      onCerrar={onCerrar}
    >
      {edicion.data ? (
        <FormularioAplicacion
          aplicacion={aplicacion}
          anterior={edicion.data}
          onCerrar={onCerrar}
          onGuardada={onGuardada}
        />
      ) : (
        <>
          <div className="db">
            {edicion.isPending && <p className="hint">Cargando…</p>}
            {edicion.isError && (
              <p className="err" role="alert">
                {mensajeDe(edicion.error, "No se han podido cargar los datos.")}
              </p>
            )}
          </div>
          <div className="dfoot">
            <button className="btn" type="button" onClick={onCerrar}>
              Cerrar
            </button>
          </div>
        </>
      )}
    </Dialogo>
  );
}
