import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import type {
  CampoNcAuditoria,
  EdicionNcAuditoria as Editable,
  NcAuditoriaGuardada,
  OpcionesAltaNcAuditoria,
  ValoresNcAuditoria,
} from "../shared/escritura-nc-auditoria";
import type { FichaNcAuditoria } from "../shared/ficha-auditoria";
import type { Me } from "../shared/me";
import { ErrorApi } from "./api";
import { fetchEdicionNcAuditoria, guardarNcAuditoria } from "./api-auditorias";
import { Dialogo } from "./Dialogo";
import { fecha } from "./definir-busqueda";
import { AvisosEdicion, LoQueFaltaba, NoSeEdita, PerderControl } from "./Edicion";
import { conResultado, valoresControl } from "./edicion-ficha";
import { Dato } from "./FichaPartes";
import type { EstadoHecho } from "./Hecho";
import { SeccionesNc, useOpcionesAltaNc } from "./NcAuditoriaSecciones";
import { Barra, Preparando } from "./NuevaMarco";
import { pierdeControl } from "./reglas-edicion";
import {
  avisoCierre,
  CAMPOS_NC,
  type CambioNc,
  comprobarEdicionNc,
  ETIQUETAS_NC,
  esPuntoNuevo,
  fusionarNc,
  hayCambiosNc,
  listasNc,
  loGrabado,
  type PartidaNc,
  partirNc,
} from "./reglas-nc-auditoria";
import { useFormulario } from "./useFormulario";
import { useTraerCambios } from "./useTraerCambios";

function FormularioEdicion({
  me,
  nc,
  edicion,
  opciones,
}: {
  me: Me;
  nc: FichaNcAuditoria;
  edicion: Editable;
  opciones: OpcionesAltaNcAuditoria;
}) {
  const navegar = useNavigate();
  const { state } = useLocation();
  const [partida, setPartida] = useState(() => partirNc(edicion.valores));
  const { base, puesto } = partida;
  const comprobar = (valores: ValoresNcAuditoria) => comprobarEdicionNc(valores, base);
  const formulario = useFormulario<ValoresNcAuditoria, CambioNc, NcAuditoriaGuardada>({
    me,
    inicial: puesto,
    comprobar,
    enviar: (cambio) => guardarNcAuditoria(me, nc.id, cambio),
    alGrabar: (guardada) => {
      const nuevo = esPuntoNuevo(valores.puntoNorma, opciones.puntosNorma);
      const hecho: EstadoHecho = loGrabado(guardada, edicion.auditoria, valores, nuevo);
      void navegar(`/nc-auditoria/${nc.id}`, { replace: true, state: { ...state, ...hecho } });
    },
  });
  const { datos, poner, fallo } = formulario;
  const { valores } = datos;
  const repetido =
    fallo instanceof ErrorApi && fallo.codigo === "numero-repetido" ? fallo : undefined;
  /** El que se ofrece porque el suyo ya lo tiene otra. */
  const ofrecido = String(repetido?.cuerpo.numero);
  const [pregunta, setPregunta] = useState<CambioNc>();

  const form = useRef<HTMLFormElement>(null);
  // El botón «Editar» desaparece: el foco pasa al formulario.
  useEffect(() => form.current?.focus({ preventScroll: true }), []);

  const cambios = useTraerCambios<CampoNcAuditoria, PartidaNc>({
    partida,
    setPartida,
    formulario,
    pedir: async () => {
      const ahora = await fetchEdicionNcAuditoria(nc.id);
      const { tipo } = listasNc(opciones, ahora.valores);
      return {
        partida: partirNc(ahora.valores),
        texto: (c) => {
          const valor = ahora.valores[c];
          if (c.startsWith("fecha")) return fecha(valor);
          return (c === "tipo" && tipo.find((t) => t.valor === valor)?.texto) || valor;
        },
      };
    },
    guardado: (p) => p.base,
    fusionar: fusionarNc,
    suyos: CAMPOS_NC,
  });

  const grabar = (numero?: string) => {
    if (!formulario.puede() || cambios.traer.isPending) return;
    if (!hayCambiosNc(valores, base)) {
      // Lo mismo que diría el servidor, sin preguntárselo.
      formulario.rechazar({}, new ErrorApi(409, undefined, "No hay cambios que guardar."));
      return;
    }
    const { cambio, errores } = comprobar(valores);
    if (!cambio) formulario.rechazar(errores);
    else if (numero !== undefined) formulario.grabar({ ...cambio, numero });
    else if (pierdeControl(valores, base, nc.eficacia)) setPregunta(cambio);
    else formulario.grabar(cambio);
  };

  return (
    <form
      className="alta"
      noValidate
      ref={form}
      tabIndex={-1}
      aria-label={`Datos generales de ${edicion.auditoria} · ${edicion.numero}`}
      onSubmit={(e) => e.preventDefault()}
    >
      <AvisosEdicion
        formulario={formulario}
        cambios={cambios}
        campos={CAMPOS_NC}
        etiquetas={ETIQUETAS_NC}
      />
      <LoQueFaltaba formulario={formulario} comprobar={comprobar} campos={CAMPOS_NC} />
      <SeccionesNc
        datos={datos}
        poner={poner}
        listas={listasNc(opciones, base)}
        auditoria={
          <dl className="datos">
            <Dato rotulo="Auditoría">{edicion.auditoria}</Dato>
          </dl>
        }
        ayudaTipo="Si lo cambia, conserva su número."
        avisoCierre={avisoCierre(base.requiereAccion, valores.requiereAccion, nc.acciones.length)}
        ajenos={cambios.ajenos}
      />
      <Barra
        formulario={formulario}
        texto="El estado y las fechas de cierre se calculan solos."
        alCancelar={() => void navegar(`/nc-auditoria/${nc.id}`, { replace: true, state })}
        alGrabar={() => grabar()}
      />
      {pregunta && (
        <PerderControl
          ademas={
            conResultado(valoresControl(nc.eficacia)) ? " Se pierde también su resultado." : ""
          }
          onSi={() => {
            setPregunta(undefined);
            formulario.grabar(pregunta);
          }}
          onNo={() => setPregunta(undefined)}
        />
      )}
      {repetido && (
        <Dialogo
          // Otro número es otra pregunta: el foco vuelve a la respuesta que no graba.
          key={ofrecido}
          titulo={`¿Cambiar el tipo con el número ${ofrecido}?`}
          texto={`${repetido.texto} Puede cambiar el tipo con el siguiente número libre, el ${ofrecido}, y se grabará también lo demás que haya cambiado.`}
          si={`Grabar con el número ${ofrecido}`}
          no="No grabar"
          ocupado={formulario.ocupado}
          onSi={() => grabar(ofrecido)}
          // Se queda el aviso, sin la pregunta.
          onNo={() => formulario.rechazar({}, new ErrorApi(409, undefined, repetido.texto))}
        />
      )}
    </form>
  );
}

/** El formulario de los datos generales, en la ficha. */
export function EdicionNcAuditoria({ me, nc }: { me: Me; nc: FichaNcAuditoria }) {
  const borrada = nc.estado === "BORRADA";
  const opciones = useOpcionesAltaNc();
  // Se pide cada vez que se abre y no se refresca sola: lo escrito parte de lo que se leyó.
  const edicion = useQuery({
    queryKey: ["edicion-nc-auditoria", nc.id],
    queryFn: ({ signal }) => fetchEdicionNcAuditoria(nc.id, signal),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    enabled: !borrada,
  });
  // Si la borran con el formulario abierto, lo escrito sigue ahí: al grabar lo dirá el servidor.
  if (borrada && !edicion.data) return <NoSeEdita />;
  return (
    <>
      <Preparando
        consultas={[edicion, opciones]}
        caducada={false}
        fallo="No se ha podido preparar la edición."
      />
      {edicion.data && opciones.data && (
        <FormularioEdicion me={me} nc={nc} edicion={edicion.data} opciones={opciones.data} />
      )}
    </>
  );
}
