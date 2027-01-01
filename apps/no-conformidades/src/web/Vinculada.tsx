import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import type { AltaCreada, OpcionesAlta } from "../shared/alta-proyecto";
import type { Me } from "../shared/me";
import {
  type AltaVinculada,
  avisoOriginalBorrada,
  type InicioVinculada,
} from "../shared/vinculada-proyecto";
import { type DatosAlta, ETIQUETAS, listas } from "./alta";
import { crearVinculada, fetchInicioVinculada } from "./api";
import { fecha } from "./definir-busqueda";
import { PantallaEditable, usePantalla } from "./FichaEditable";
import { Dato } from "./FichaPartes";
import type { EstadoHecho } from "./Hecho";
import { useOpcionesAlta } from "./Nueva";
import { Campo, Resumen } from "./NuevaCampos";
import { NuevaExpediente } from "./NuevaExpediente";
import { Barra, Fallo, Preparando } from "./NuevaMarco";
import { comprobarVinculada, textosCopiados, valoresVinculada } from "./reglas-vinculada";
import { useFormulario } from "./useFormulario";

function Copiado({ codigo, copiado: c }: { codigo: string; copiado: InicioVinculada["copiado"] }) {
  const { control, acciones } = textosCopiados(c);
  return (
    <section className="card panel" aria-labelledby="alta-copiado">
      <h2 id="alta-copiado">Lo que se copia de {codigo}</h2>
      <dl className="datos">
        <Dato rotulo={ETIQUETAS.causa} ancho>
          {c.causa}
        </Dato>
        <Dato rotulo={ETIQUETAS.idTipo}>{c.tipo}</Dato>
        <Dato rotulo={ETIQUETAS.entidadResponsable}>{c.entidadResponsable}</Dato>
        <Dato rotulo={ETIQUETAS.requiereControlEficacia}>{control}</Dato>
        <Dato rotulo={ETIQUETAS.vehiculo}>{c.vehiculo || "Sin vehículo"}</Dato>
        <Dato rotulo="Acciones y tareas">{acciones}</Dato>
        <Dato rotulo="Notas">{c.conNota ? "Sí" : "No"}</Dato>
      </dl>
      <p className="sub">Los riesgos y los documentos no se copian.</p>
    </section>
  );
}

function Formulario({ inicio, opciones }: { inicio: InicioVinculada; opciones: OpcionesAlta }) {
  const { me } = usePantalla();
  const navegar = useNavigate();
  const { state } = useLocation();
  const { original, copiado } = inicio;
  const [inicial] = useState(() => valoresVinculada(inicio));
  const comprobar = (valores: DatosAlta["valores"]) => comprobarVinculada(valores, inicio);
  const formulario = useFormulario({
    me,
    inicial,
    expedienteInicial: inicio.expediente ?? undefined,
    comprobar,
    enviar: (alta: AltaVinculada) => crearVinculada(me, original, alta),
    alGrabar: (nueva: AltaCreada) => {
      const hecho: EstadoHecho = {
        hecho: `Registro correcto de la NC de Proyecto ${nueva.codigo} asociada con la NC ${original.codigo}`,
        nueva,
      };
      // Como el Access: a la lista, con la búsqueda de la que se venía.
      void navegar(
        { pathname: "/proyecto", search: state?.busqueda },
        { replace: true, state: hecho },
      );
    },
  });
  const { datos, poner, fallo, aviso, expediente, setExpediente } = formulario;

  const grabar = () => {
    if (!formulario.puede()) return;
    const { alta, errores } = comprobar(datos.valores);
    if (alta) formulario.grabar(alta);
    else formulario.rechazar(errores);
  };

  const campo = { ...datos, poner, obligatorio: true as const };
  return (
    <form className="alta" noValidate onSubmit={(e) => e.preventDefault()}>
      {original.borrada && (
        <p className="note amb">
          <b>{avisoOriginalBorrada(original.codigo)}</b>
        </p>
      )}
      {(fallo !== undefined || Object.keys(datos.errores).length > 0) && (
        <div ref={aviso} tabIndex={-1}>
          {fallo !== undefined ? <Fallo error={fallo} /> : <Resumen {...datos} />}
        </div>
      )}
      <NuevaExpediente
        calidad={opciones.calidad}
        elegido={expediente}
        errores={datos.errores}
        cambiar={inicio.expediente !== null}
        personas
        alElegir={(elegido) => {
          setExpediente(elegido);
          poner({ idExpediente: String(elegido.id) });
        }}
      />
      <section className="card panel" aria-labelledby="alta-que">
        <h2 id="alta-que">Datos de la nueva</h2>
        <Campo
          {...campo}
          campo="descripcion"
          etiqueta={ETIQUETAS.descripcion}
          ayuda="Viene la de la original. Se puede cambiar."
          tipo="lineas"
        />
        <div className="columnas">
          <Campo
            {...campo}
            campo="fechaApertura"
            etiqueta={ETIQUETAS.fechaApertura}
            ayuda={
              original.fechaApertura
                ? `No puede ser anterior a la de la original, ${fecha(original.fechaApertura)}.`
                : undefined
            }
            tipo="date"
          />
          <Campo
            {...campo}
            campo="detectadoPor"
            etiqueta={ETIQUETAS.detectadoPor}
            opciones={listas(opciones, inicial).detectadoPor}
          />
        </div>
      </section>
      <Copiado codigo={original.codigo} copiado={copiado} />
      <Barra
        formulario={formulario}
        texto="No cambia nada en la original."
        alCancelar={() => void navegar(`/proyecto/${original.id}`, { replace: true, state })}
        alGrabar={grabar}
      />
    </form>
  );
}

/** El alta de una no conformidad de proyecto vinculada a la de la dirección. */
export function Vinculada({ me, caducada }: { me: Me; caducada: boolean }) {
  const { id = "" } = useParams();
  const { state } = useLocation();
  const opciones = useOpcionesAlta();
  // Se pide cada vez que se abre y no se refresca sola: lo escrito parte de lo que se leyó.
  const inicio = useQuery({
    queryKey: ["vinculada-nc", id],
    queryFn: ({ signal }) => fetchInicioVinculada(id, signal),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  return (
    <>
      <p>
        <Link to={`/proyecto/${id}`} state={state}>
          Volver a la no conformidad
        </Link>
      </p>
      <div className="ph">
        <div>
          <p className="sub">No conformidades de proyecto</p>
          <h1>
            Alta de no conformidad vinculada
            {inicio.data && ` a ${inicio.data.original.codigo}`}
          </h1>
          <p className="sub">
            Los datos con <span className="req-m">*</span> son obligatorios. El código se pone solo
            al grabar.
          </p>
        </div>
      </div>
      <Preparando
        consultas={[inicio, opciones]}
        caducada={caducada}
        fallo="No se ha podido preparar el alta."
      />
      {inicio.data && opciones.data && (
        <PantallaEditable key={id} me={me}>
          <Formulario inicio={inicio.data} opciones={opciones.data} />
        </PantallaEditable>
      )}
    </>
  );
}
