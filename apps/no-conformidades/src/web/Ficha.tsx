import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { textoDetectadoPor } from "../shared/alta-proyecto";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import { fetchFichaNc } from "./api";
import { Estado } from "./BuscarTabla";
import { ListaDocumentos } from "./Detalle";
import { fecha } from "./definir-busqueda";
import { Edicion, NoSeEdita } from "./Edicion";
import {
  Acciones,
  Borrada,
  Dato,
  Eficacia,
  MarcoFicha,
  type Pestana,
  Pestanas,
  Replanificaciones,
  useHistorial,
} from "./FichaPartes";
import { Hecho } from "./Hecho";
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

/** Con `editando`, la pestaña General es el formulario; elegir otra es salir de él. */
function Contenido({ nc, me, editando }: { nc: FichaNc; me: Me; editando: boolean }) {
  const tecnico = me.rol === "tecnico";
  const { boton, historial } = useHistorial("nc-proyecto", nc.id);
  const { state } = useLocation();
  const navegar = useNavigate();
  // Quien sale del formulario por otra pestaña llega a ella.
  const [elegida, setElegida] = useState<number>(state?.pestana ?? 0);
  const ruta = `/proyecto/${nc.id}`;
  const cambiable = !tecnico && nc.estado !== "BORRADA";
  const { original, eficacia, notas, acciones, replanificaciones, documentos } = nc;
  const pestanas: Pestana[] = [
    {
      id: "general",
      titulo: "General",
      contenido: editando ? <Edicion me={me} nc={nc} /> : <General general={nc.general} />,
    },
    {
      id: "acciones",
      titulo: "Acciones y tareas",
      cuantas: acciones.length,
      contenido: <Acciones base="nc-proyecto" acciones={acciones} />,
    },
    ...(eficacia
      ? [
          {
            id: "eficacia",
            titulo: "Control de eficacia",
            contenido: <Eficacia eficacia={eficacia} />,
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
      contenido: <p className="texto">{notas || "No tiene notas."}</p>,
    },
    {
      id: "documentos",
      titulo: "Documentos",
      cuantas: documentos.length,
      contenido: <ListaDocumentos base="nc-proyecto" documentos={documentos} />,
    },
  ];
  return (
    <>
      <div className="ph">
        <div className="titulo">
          <h1>{nc.codigo}</h1>
          <Estado estado={nc.estado} />
        </div>
        {!editando && (
          <div className="acciones">
            {!tecnico && boton}
            <Proximamente texto="Informe Word" icono="file" />
            {!tecnico && <Proximamente texto="Enviar por correo" />}
            {cambiable && (
              <>
                <Link className="btn" to={`${ruta}/vinculada`} state={state}>
                  Alta NC vinculada
                </Link>
                <Link
                  className="btn"
                  to={`${ruta}/editar`}
                  state={{ ...state, pestana: undefined }}
                >
                  Editar
                </Link>
              </>
            )}
          </div>
        )}
      </div>
      {!editando && <p className="entradilla">{nc.general.descripcion}</p>}
      {original && !editando && (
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
      {!tecnico && nc.estado === "BORRADA" && !editando && <NoSeEdita />}
      {historial}
      <Pestanas
        pestanas={pestanas.map((p) => ({
          ...p,
          falta: (nc.porCompletar as string[]).includes(p.id),
        }))}
        elegida={editando ? 0 : elegida}
        alElegir={
          editando
            ? (i) => i > 0 && void navegar(ruta, { replace: true, state: { ...state, pestana: i } })
            : setElegida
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
  return (
    <>
      {!editando && <Hecho key={id} />}
      <MarcoFicha
        titulo="No conformidad de proyecto"
        lista="/proyecto"
        clave="ficha-nc"
        pedir={fetchFichaNc}
        caducada={caducada}
      >
        {/* Otra NC empieza por su primera pestaña. */}
        {(nc) => <Contenido key={`${nc.id} ${editando}`} nc={nc} me={me} editando={editando} />}
      </MarcoFicha>
    </>
  );
}
