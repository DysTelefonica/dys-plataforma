import { Link, useLocation, useNavigate, useParams } from "react-router";
import { TITULOS_TIPO } from "../shared/auditorias";
import type { FichaNcAuditoria as FichaAuditoria } from "../shared/ficha-auditoria";
import type { Me } from "../shared/me";
import { fetchFichaNcAuditoria, fetchInforme } from "./api";
import { BorrarNc } from "./BorrarNc";
import { Estado } from "./BuscarTabla";
import { fecha } from "./definir-busqueda";
import { NoSeEdita } from "./Edicion";
import { EdicionAcciones } from "./EdicionAcciones";
import { EdicionDocumentos } from "./EdicionDocumentos";
import { EdicionEficacia } from "./EdicionEficacia";
import { EdicionNcAuditoria } from "./EdicionNcAuditoria";
import { EdicionNotas } from "./EdicionNotas";
import { EnviarCorreo } from "./EnviarCorreo";
import { useInformeWord } from "./ExportarExcel";
import { impedimento, sinControl } from "./edicion-ficha";
import { FichaEditable, PestanasFicha, useFicha } from "./FichaEditable";
import {
  Borrada,
  Dato,
  MarcoFicha,
  type Pestana,
  Replanificaciones,
  useHistorial,
} from "./FichaPartes";
import { HechoAlLlegar } from "./Hecho";
import { VerPagina } from "./VerPagina";

function General({ nc: { auditoria, numero, general: g } }: { nc: FichaAuditoria }) {
  return (
    <dl className="datos">
      <Dato rotulo="Auditoría">{auditoria}</Dato>
      <Dato rotulo="Número">{numero}</Dato>
      <Dato rotulo="Tipo">{(TITULOS_TIPO as Record<string, string>)[g.tipo] ?? g.tipo}</Dato>
      <Dato rotulo="Punto de la norma">{g.puntoNorma}</Dato>
      <Dato rotulo="Responsable de implantación">{g.responsable}</Dato>
      <Dato rotulo="Apertura">{fecha(g.apertura)}</Dato>
      <Dato rotulo="Cierre previsto">{fecha(g.cierrePrevisto)}</Dato>
      <Dato rotulo="Cierre">{fecha(g.cierre) || "Sin cerrar"}</Dato>
      <Dato rotulo="¿Requiere acción correctiva?">{g.requiereAccion}</Dato>
      <Dato rotulo="¿Requiere control de eficacia?">{g.requiereControl}</Dato>
      {g.motivoNoAccion && (
        <Dato rotulo="Motivo de que no requiera acción correctiva" ancho>
          {g.motivoNoAccion}
        </Dato>
      )}
      {g.motivoNoRequiere && (
        <Dato rotulo="Motivo de que no requiera control de eficacia" ancho>
          {g.motivoNoRequiere}
        </Dato>
      )}
      <Dato rotulo="Causa raíz" ancho>
        {g.causa}
      </Dato>
    </dl>
  );
}

/** «Control de eficacia» está siempre: si no lo tiene, dice por qué. */
function Control({ eficacia }: { eficacia: FichaAuditoria["eficacia"] }) {
  const { nc, me } = useFicha();
  if (eficacia) return <EdicionEficacia eficacia={eficacia} />;
  return (
    <p className="note">
      {(!nc.sinAccion && impedimento(nc, me.rol, "eficacia")) || sinControl(nc)}
    </p>
  );
}

/** Con `editando`, la pestaña General es el formulario; elegir otra es salir de él. */
function Contenido({ nc, me, editando }: { nc: FichaAuditoria; me: Me; editando: boolean }) {
  const { boton, historial } = useHistorial("nc-auditoria", nc.id);
  const informe = useInformeWord(() => fetchInforme(`nc-auditoria/${nc.id}`));
  const { state } = useLocation();
  const navegar = useNavigate();
  const ruta = `/nc-auditoria/${nc.id}`;
  const borrada = nc.estado === "BORRADA";
  const { acciones, eficacia, replanificaciones, documentos } = nc;
  const pestanas: Pestana[] = [
    {
      id: "general",
      titulo: "General",
      contenido: editando ? (
        <EdicionNcAuditoria me={me} nc={nc} />
      ) : (
        <>
          {borrada && <NoSeEdita />}
          <General nc={nc} />
        </>
      ),
    },
    {
      id: "acciones",
      titulo: "Acciones y tareas",
      cuantas: acciones.length,
      contenido: <EdicionAcciones />,
    },
    {
      id: "eficacia",
      titulo: "Control de eficacia",
      contenido: <Control eficacia={eficacia} />,
    },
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
          <h1>
            {nc.auditoria} · {nc.numero}
          </h1>
          <Estado estado={nc.estado} />
        </div>
        {!editando && (
          <div className="acciones">
            {boton}
            {informe.boton()}
            <VerPagina />
            <EnviarCorreo />
            {!borrada && (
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

/** La ficha de una NC de auditoría, en su propia dirección; con `editando`, en la de su formulario. */
export function FichaNcAuditoria({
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
        titulo="No conformidad de auditoría"
        lista="/nc-auditoria"
        clave="ficha-nc-auditoria"
        pedir={fetchFichaNcAuditoria}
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
