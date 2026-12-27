import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { textoDetectadoPor } from "../shared/alta-proyecto";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import { fetchFichaNc } from "./api";
import { BorrarNc } from "./BorrarNc";
import { Estado } from "./BuscarTabla";
import { fecha } from "./definir-busqueda";
import { EdicionAcciones } from "./EdicionAcciones";
import { EdicionDocumentos } from "./EdicionDocumentos";
import { EdicionEficacia } from "./EdicionEficacia";
import { EdicionNotas } from "./EdicionNotas";
import { FichaEditable, PestanasFicha } from "./FichaEditable";
import {
  Borrada,
  Dato,
  MarcoFicha,
  type Pestana,
  Replanificaciones,
  useHistorial,
} from "./FichaPartes";
import { Proximamente } from "./Proximamente";

function General({ general: g }: { general: FichaNc["general"] }) {
  return (
    <dl className="datos">
      <Dato rotulo="Expediente">{g.expediente}</Dato>
      <Dato rotulo="Jurídica">{g.juridica.split("|").join(", ")}</Dato>
      <Dato rotulo="Tipo">{g.tipo}</Dato>
      <Dato rotulo="Entidad responsable">{g.entidadResponsable}</Dato>
      <Dato rotulo="Detectado por">{textoDetectadoPor(g.detectadoPor)}</Dato>
      <Dato rotulo="Responsable de Calidad">{g.responsableCalidad}</Dato>
      <Dato rotulo="Jefe de proyecto">{g.jefeProyecto}</Dato>
      <Dato rotulo="Vehículo">{g.vehiculo}</Dato>
      <Dato rotulo="Concesión asociada">{g.concesion}</Dato>
      <Dato rotulo="¿Requiere control de eficacia?">{g.requiereControl}</Dato>
      <Dato rotulo="Apertura">{fecha(g.apertura)}</Dato>
      <Dato rotulo="Cierre previsto">{fecha(g.cierrePrevisto)}</Dato>
      <Dato rotulo="Cierre">{fecha(g.cierre) || "Sin cerrar"}</Dato>
      {g.motivoNoRequiere && (
        <Dato rotulo="Motivo de que no requiera control de eficacia" ancho>
          {g.motivoNoRequiere}
        </Dato>
      )}
      <Dato rotulo="Causa raíz y análisis" ancho>
        {g.causa}
      </Dato>
      <Dato rotulo="Riesgos asociados" ancho>
        {g.riesgos.map((r) => `${r.codigo} ${r.descripcion}`.trim()).join(", ") || "Ninguno"}
      </Dato>
    </dl>
  );
}

function Contenido({ nc, tecnico }: { nc: FichaNc; tecnico: boolean }) {
  const { boton, historial } = useHistorial("nc-proyecto", nc.id);
  const { original, eficacia, acciones, replanificaciones, documentos } = nc;
  const pestanas: Pestana[] = [
    { id: "general", titulo: "General", contenido: <General general={nc.general} /> },
    {
      id: "acciones",
      titulo: "Acciones y tareas",
      cuantas: acciones.length,
      contenido: <EdicionAcciones />,
    },
    ...(eficacia
      ? [
          {
            id: "eficacia",
            titulo: "Control de eficacia",
            contenido: <EdicionEficacia eficacia={eficacia} />,
          },
        ]
      : []),
    {
      id: "replanificaciones",
      titulo: "Replanificaciones",
      cuantas: replanificaciones.length,
      contenido: <Replanificaciones filas={replanificaciones} />,
    },
    {
      id: "notas",
      titulo: "Notas",
      contenido: <EdicionNotas />,
    },
    {
      id: "documentos",
      titulo: "Documentos",
      cuantas: documentos.length,
      contenido: <EdicionDocumentos />,
    },
  ];
  return (
    <>
      <div className="ph">
        <div className="titulo">
          <h1>{nc.codigo}</h1>
          <Estado estado={nc.estado} />
        </div>
        <div className="acciones">
          {!tecnico && boton}
          <Proximamente texto="Informe Word" icono="file" />
          {!tecnico && <Proximamente texto="Enviar por correo" />}
          {!tecnico && nc.estado !== "BORRADA" && !original && <Proximamente texto="Editar" />}
          <BorrarNc />
        </div>
      </div>
      <p className="entradilla">{nc.general.descripcion}</p>
      {original && (
        <div className="note amb">
          <p>
            <b>
              Vinculada a <Link to={`/proyecto/${original.id}`}>{original.codigo}</Link>,
            </b>{" "}
            cuyo estado es: <Estado estado={original.estado} />
          </p>
          <p>
            Son de esa no conformidad la causa, el tipo, la entidad responsable, el vehículo, el
            cierre, el control de eficacia, las replanificaciones, las notas y los documentos.
          </p>
        </div>
      )}
      <Borrada motivo={nc.motivoBorrado} />
      {historial}
      <PestanasFicha
        pestanas={pestanas.map((p) => ({
          ...p,
          falta: (nc.porCompletar as string[]).includes(p.id),
        }))}
      />
    </>
  );
}

/** Lo que acaba de hacer la pantalla de la que se viene. Una sola vez: al recargar ya no sale. */
function Hecho() {
  const { pathname, state } = useLocation();
  const navegar = useNavigate();
  const [texto] = useState<string | undefined>(state?.hecho);
  const aviso = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!texto) return;
    aviso.current?.focus();
    void navegar(pathname, { replace: true, state: null });
  }, [texto, pathname, navegar]);
  return (
    texto && (
      <p className="note grn" role="status" tabIndex={-1} ref={aviso}>
        <b>{texto}</b>
      </p>
    )
  );
}

/** La ficha de una NC de proyecto, en su propia dirección. */
export function Ficha({ me, caducada }: { me: Me; caducada: boolean }) {
  const { id } = useParams();
  return (
    <>
      <Hecho key={id} />
      <MarcoFicha
        titulo="No conformidad de proyecto"
        lista="/proyecto"
        clave="ficha-nc"
        pedir={fetchFichaNc}
        caducada={caducada}
      >
        {/* Otra NC empieza por su primera pestaña. */}
        {(nc) => (
          <FichaEditable key={nc.id} nc={nc} me={me}>
            <Contenido nc={nc} tecnico={me.rol === "tecnico"} />
          </FichaEditable>
        )}
      </MarcoFicha>
    </>
  );
}
