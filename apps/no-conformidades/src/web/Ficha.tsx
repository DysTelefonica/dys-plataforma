import { Fragment } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { textoDetectadoPor } from "../shared/alta-proyecto";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import { fetchFichaNc, fetchInforme } from "./api";
import { BorrarNc } from "./BorrarNc";
import { Estado } from "./BuscarTabla";
import { fecha } from "./definir-busqueda";
import { Edicion, NoSeEdita } from "./Edicion";
import { EdicionAcciones } from "./EdicionAcciones";
import { EdicionDocumentos } from "./EdicionDocumentos";
import { EdicionEficacia } from "./EdicionEficacia";
import { EdicionNotas } from "./EdicionNotas";
import { EnviarCorreo } from "./EnviarCorreo";
import { useInformeWord } from "./ExportarExcel";
import { FichaEditable, PestanasFicha } from "./FichaEditable";
import {
  Borrada,
  Dato,
  MarcoFicha,
  type Pestana,
  Replanificaciones,
  useHistorial,
} from "./FichaPartes";
import { HechoAlLlegar } from "./Hecho";
import { Riesgo, RiesgosExpediente } from "./RiesgosExpediente";
import { VerPagina } from "./VerPagina";

function General({ nc: { id, general: g }, tecnico }: { nc: FichaNc; tecnico: boolean }) {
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
        <div>
          {g.riesgos.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: el código se puede repetir y la lista no se reordena.
            <Fragment key={i}>
              {i > 0 && ", "}
              <Riesgo {...r} />
            </Fragment>
          ))}
          {g.riesgos.length === 0 && "Ninguno"}
        </div>
        {!tecnico && <RiesgosExpediente nc={id} />}
      </Dato>
    </dl>
  );
}

/** Con `editando`, la pestaña General es el formulario; elegir otra es salir de él. */
function Contenido({ nc, me, editando }: { nc: FichaNc; me: Me; editando: boolean }) {
  const tecnico = me.rol === "tecnico";
  const { boton, historial } = useHistorial("nc-proyecto", nc.id);
  const informe = useInformeWord(() => fetchInforme(`nc-proyecto/${nc.id}`));
  const { state } = useLocation();
  const navegar = useNavigate();
  const ruta = `/proyecto/${nc.id}`;
  const borrada = nc.estado === "BORRADA";
  const { original, eficacia, acciones, replanificaciones, documentos } = nc;
  const pestanas: Pestana[] = [
    {
      id: "general",
      titulo: "General",
      contenido: editando ? (
        <Edicion me={me} nc={nc} />
      ) : (
        <>
          {!tecnico && borrada && <NoSeEdita />}
          <General nc={nc} tecnico={tecnico} />
        </>
      ),
    },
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
          <Estado estado={original && !borrada ? original.estado : nc.estado} />
        </div>
        {!editando && (
          <div className="acciones">
            {!tecnico && boton}
            {informe.boton()}
            <VerPagina />
            {!tecnico && <EnviarCorreo />}
            {!tecnico && (
              <Link className="btn" to={`${ruta}/vinculada`} state={state}>
                Alta NC vinculada
              </Link>
            )}
            {!tecnico && !borrada && (
              <Link className="btn" to={`${ruta}/editar`} state={{ ...state, pestana: undefined }}>
                Editar
              </Link>
            )}
            <BorrarNc />
          </div>
        )}
      </div>
      {!editando && informe.aviso}
      {!editando && <p className="entradilla">{nc.general.descripcion}</p>}
      {original && !editando && (
        <div className="note amb">
          <p>
            <b>
              Vinculada a <Link to={`/proyecto/${original.id}`}>{original.codigo}</Link>
              {original.borrada ? ", que está borrada." : borrada ? "." : ","}
            </b>
            {!borrada && !original.borrada && (
              <>
                {" "}
                cuyo estado es: <Estado estado={original.estado} />
              </>
            )}
          </p>
          <p>
            Son de esa no conformidad, tal como están ahora, la causa, el tipo, la entidad
            responsable, el vehículo, las fechas de cierre, las acciones y tareas, el control de
            eficacia, las replanificaciones, las notas y los documentos.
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
        salir={
          // Quien sale del formulario por otra pestaña llega a ella.
          editando
            ? (pestana) => void navegar(ruta, { replace: true, state: { ...state, pestana } })
            : undefined
        }
      />
    </>
  );
}

/** La ficha de una NC de proyecto, en su propia dirección; con `editando`, en la de su formulario. */
export function Ficha({
  me,
  caducada,
  editando = false,
}: {
  me: Me;
  caducada: boolean;
  editando?: boolean;
}) {
  const { id } = useParams();
  const { state } = useLocation();
  return (
    <>
      {!editando && <HechoAlLlegar key={id} />}
      <MarcoFicha
        titulo="No conformidad de proyecto"
        lista="/proyecto"
        clave="ficha-nc"
        pedir={fetchFichaNc}
        caducada={caducada}
      >
        {/* Otra NC empieza por su primera pestaña. */}
        {(nc) => (
          <FichaEditable
            key={`${nc.id} ${editando}`}
            nc={nc}
            me={me}
            alEmpezar={editando ? undefined : state?.pestana}
          >
            <Contenido nc={nc} me={me} editando={editando} />
          </FichaEditable>
        )}
      </MarcoFicha>
    </>
  );
}
