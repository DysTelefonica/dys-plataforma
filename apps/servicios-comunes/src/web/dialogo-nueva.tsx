import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import type { ResumenTarea } from "../shared/tablero";
import { ErrorCampo, ErrorFormulario, enfocar } from "./accion";
import { RETIRADAS, TODAS } from "./aplicacionElegida";
import { api } from "./cliente";
import { pantallazos } from "./columnas";
import { CANCELADA, useContexto } from "./contexto";
import { Dialogo } from "./dialogo";
import { EntradaPersonas } from "./entrada-personas";
import { mensajeDe } from "./errores";
import { validarNuevaTarea } from "./formularios";
import { avanzarAlta, faltan, unaALaVez } from "./subidas";
import { useColeccion, ZonaPantallazos } from "./zona-pantallazos";

type Props = {
  todas: readonly ResumenTarea[];
  elegida: string;
  onCerrar: () => void;
  onCreada: (aplicacion: string) => void;
};

type Creada = { tareaId: number; codigo: string; total: number; aplicacion: string };
type Errores = Partial<Record<"aplicacion" | "solicitantes" | "titulo" | "descripcion", string>>;

export function DialogoNueva({ todas, elegida, onCerrar, onCreada }: Props) {
  const {
    me,
    nombreApp,
    escribir,
    aplicarDetalle,
    anunciar,
    pendientes,
    registrarPendientes,
    reintentarSubida,
    reintentando,
  } = useContexto();
  const cliente = useQueryClient();
  const varias = me.aplicaciones.length > 1;
  const inicial = varias
    ? elegida !== TODAS && elegida !== RETIRADAS
      ? elegida
      : ""
    : (me.aplicaciones[0]?.clave ?? "");
  const [aplicacion, setAplicacion] = useState(inicial);
  const [solicitantes, setSolicitantes] = useState<string[]>([me.name]);
  const [titulo, setTitulo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [errores, setErrores] = useState<Errores>({});
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [creada, setCreada] = useState<Creada | null>(null);
  const coleccion = useColeccion();

  const enviar = async () => {
    const v = validarNuevaTarea({ aplicacion, solicitantes, titulo, descripcion });
    setErrores(v.ok ? {} : v.errores);
    setErrorEnvio(null);
    if (!v.ok) {
      enfocar(
        { aplicacion: "nt-app", solicitantes: "nt-sol-i", titulo: "nt-tit", descripcion: "nt-des" }[
          v.primero
        ],
      );
      return;
    }
    setEnviando(true);
    let codigo = "";
    try {
      const r = await escribir(`Crear una tarea en «${nombreApp(v.valor.aplicacion)}».`, (o) =>
        avanzarAlta(
          { tareaId: null, elementos: coleccion.elementos },
          async () => {
            const d = await api.crear(
              {
                aplicacion: v.valor.aplicacion,
                titulo: v.valor.titulo,
                descripcion: v.valor.descripcion,
                solicitantes: v.valor.solicitantes,
              },
              o,
            );
            aplicarDetalle(d);
            codigo = d.codigo;
            return d.id;
          },
          async (id, e) => {
            await api.subirPantallazo(id, "propuesta", e.archivo, e.tipo, o);
          },
          (e) => mensajeDe(e, true),
        ),
      );
      if (r === CANCELADA || r.tareaId === null) return;
      const total = r.elementos.length;
      registrarPendientes(r.tareaId, r.elementos);
      if (total > 0) {
        // La lista y el detalle se leyeron al crear la tarea, antes de subir los pantallazos.
        void cliente.invalidateQueries({ queryKey: ["detalle", r.tareaId] });
        void cliente.invalidateQueries({ queryKey: ["tareas"] });
      }
      if (faltan(r.elementos).length === 0) {
        anunciar(
          `${codigo} creada en «Propuestas» de ${nombreApp(v.valor.aplicacion)}${total ? ` con ${pantallazos(total)}` : ""}.`,
        );
        onCreada(v.valor.aplicacion);
        onCerrar();
      } else {
        setCreada({ tareaId: r.tareaId, codigo, total, aplicacion: v.valor.aplicacion });
        onCreada(v.valor.aplicacion);
        anunciar(
          `${codigo} creada, pero falta subir ${pantallazos(faltan(r.elementos).length)}.`,
          true,
        );
      }
    } catch (e) {
      // La tarea no se ha creado: el formulario y los pantallazos siguen como estaban.
      setErrorEnvio(mensajeDe(e, true));
    } finally {
      setEnviando(false);
    }
  };

  // Un doble clic en «Crear la tarea» no puede crear dos tareas.
  const ultimo = useRef(enviar);
  ultimo.current = enviar;
  const unaVez = useMemo(() => unaALaVez(() => ultimo.current()), []);

  if (creada) {
    const faltantes = faltan(pendientes[creada.tareaId] ?? []);
    return (
      <Dialogo idTitulo="rs-t" clase="dlg wide" onCerrar={onCerrar}>
        <div className="dlgp">
          <h2 id="rs-t" tabIndex={-1} style={{ fontSize: 18 }}>
            Tarea {creada.codigo} creada
          </h2>
          {faltantes.length > 0 ? (
            <>
              <div className="note amb" role="alert" style={{ margin: "12px 0" }}>
                <span>
                  <b>No se han podido subir todos los pantallazos.</b> Subidos:{" "}
                  {creada.total - faltantes.length} de {creada.total}. Falta:{" "}
                  {faltantes.map((e) => `«${e.nombre}»`).join(", ")}.{" "}
                  {faltantes[0]?.error ? `${faltantes[0].error} ` : ""}La tarea y los pantallazos ya
                  subidos se conservan; al reintentar solo se sube lo que falta y no se crea otra
                  tarea.
                </span>
              </div>
              <div className="acts">
                <button type="button" className="btn" onClick={onCerrar}>
                  Cerrar; lo subiré después desde el detalle
                </button>
                <button
                  type="button"
                  className="btn pri"
                  disabled={reintentando}
                  onClick={() => void reintentarSubida(creada.tareaId)}
                >
                  {reintentando ? "Subiendo…" : "Reintentar la subida"}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="note" role="status" style={{ margin: "12px 0" }}>
                <span>
                  Subida completada: {pantallazos(creada.total)}. La tarea está en «Propuestas».
                </span>
              </div>
              <div className="acts">
                <button type="button" className="btn pri" onClick={onCerrar}>
                  Cerrar
                </button>
              </div>
            </>
          )}
        </div>
      </Dialogo>
    );
  }

  return (
    // Mientras se crea no se cierra: al reabrirlo se podría crear otra igual.
    <Dialogo idTitulo="nt-t" clase="dlg wide" cerrable={!enviando} onCerrar={onCerrar}>
      <form
        noValidate
        className="nueva"
        style={{ padding: 20 }}
        onSubmit={(ev) => {
          ev.preventDefault();
          void unaVez();
        }}
      >
        <h2 id="nt-t" tabIndex={-1} style={{ fontSize: 18 }}>
          Nueva tarea
        </h2>
        <p className="sub" style={{ marginBottom: 12 }}>
          Se creará en «Propuestas». Quedará dada de alta a nombre de {me.name}.
        </p>
        {varias ? (
          <div className="fld">
            <label htmlFor="nt-app">Aplicación</label>
            <select
              id="nt-app"
              value={aplicacion}
              aria-describedby="nt-h-app nt-e-app"
              aria-invalid={errores.aplicacion ? true : undefined}
              onChange={(ev) => setAplicacion(ev.target.value)}
            >
              {!aplicacion && <option value="">Elija una aplicación</option>}
              {me.aplicaciones.map((a) => (
                <option key={a.clave} value={a.clave}>
                  {a.nombre}
                </option>
              ))}
            </select>
            <p className="hint" id="nt-h-app">
              {inicial
                ? "Se ha propuesto la aplicación que está viendo."
                : "Está viendo todas sus aplicaciones, por eso hay que elegir una."}
            </p>
            <ErrorCampo id="nt-e-app" mensaje={errores.aplicacion} />
          </div>
        ) : (
          <p className="note" style={{ marginBottom: 14 }}>
            <span>
              La tarea se creará en <b>{nombreApp(aplicacion)}</b>, la única aplicación que usted
              gestiona.
            </span>
          </p>
        )}
        <EntradaPersonas
          id="nt-sol"
          etiqueta="Quién lo solicita"
          ayuda="Por defecto, usted. Cámbielo o añada más si lo apunta en nombre de otras personas."
          valor={solicitantes}
          onCambio={setSolicitantes}
          tareas={todas}
          error={errores.solicitantes}
        />
        <ZonaPantallazos
          coleccion={coleccion}
          titulo="Pantallazos de lo que quiere cambiar"
          ayuda="Lo más rápido: haga la captura y pegue con Ctrl+V. Puede pegar varias seguidas."
          grande
          conNombres
        />
        <div className="fld">
          <label htmlFor="nt-tit">Título</label>
          <input
            id="nt-tit"
            type="text"
            maxLength={200}
            value={titulo}
            aria-describedby="nt-e-tit"
            aria-invalid={errores.titulo ? true : undefined}
            onChange={(ev) => setTitulo(ev.target.value)}
          />
          <ErrorCampo id="nt-e-tit" mensaje={errores.titulo} />
        </div>
        <div className="fld">
          <label htmlFor="nt-des">Descripción</label>
          <textarea
            id="nt-des"
            value={descripcion}
            aria-describedby="nt-h-des nt-e-des"
            aria-invalid={errores.descripcion ? true : undefined}
            onChange={(ev) => setDescripcion(ev.target.value)}
          />
          <p className="hint" id="nt-h-des">
            Explique qué necesita y para qué. No incluya datos personales reales.
          </p>
          <ErrorCampo id="nt-e-des" mensaje={errores.descripcion} />
        </div>
        <ErrorFormulario mensaje={errorEnvio} />
        <div className="acts">
          <button type="button" className="btn" disabled={enviando} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn pri" disabled={enviando}>
            {enviando ? "Creando…" : "Crear la tarea"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}
