import { TITULOS_TIPO } from "../shared/auditorias";
import type { FichaNcAuditoria as FichaAuditoria } from "../shared/ficha-auditoria";
import { fetchFichaNcAuditoria } from "./api";
import { Estado } from "./BuscarTabla";
import { ListaDocumentos } from "./Detalle";
import { fecha } from "./definir-busqueda";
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
import { Proximamente } from "./Proximamente";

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

function Contenido({ nc }: { nc: FichaAuditoria }) {
  const { boton, historial } = useHistorial("nc-auditoria", nc.id);
  const { acciones, eficacia, replanificaciones, notas, documentos } = nc;
  const sinAccion = nc.general.requiereAccion.toLowerCase() === "no";
  const pestanas: Pestana[] = [
    { id: "general", titulo: "General", contenido: <General nc={nc} /> },
    {
      id: "acciones",
      titulo: "Acciones y tareas",
      cuantas: acciones.length,
      contenido:
        sinAccion && acciones.length === 0 ? (
          <p>No requiere acción correctiva, así que no tiene acciones ni tareas.</p>
        ) : (
          <Acciones base="nc-auditoria" acciones={acciones} />
        ),
    },
    {
      id: "eficacia",
      titulo: "Control de eficacia",
      contenido: eficacia ? (
        <Eficacia eficacia={eficacia} />
      ) : (
        <p>
          No requiere control de eficacia
          {sinAccion && ", porque no requiere acción correctiva"}.
        </p>
      ),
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
      contenido: <p className="texto">{notas || "No tiene notas."}</p>,
    },
    {
      id: "documentos",
      titulo: "Documentos",
      cuantas: documentos.length,
      contenido: <ListaDocumentos base="nc-auditoria" documentos={documentos} />,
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
        <div className="acciones">
          {boton}
          <Proximamente texto="Informe Word" icono="file" />
          <Proximamente texto="Enviar por correo" />
          {nc.estado !== "BORRADA" && <Proximamente texto="Editar" />}
        </div>
      </div>
      <p className="entradilla">{nc.general.descripcion}</p>
      <Borrada motivo={nc.motivoBorrado} />
      {historial}
      <Pestanas
        pestanas={pestanas.map((p) => ({
          ...p,
          falta: (nc.porCompletar as string[]).includes(p.id),
        }))}
      />
    </>
  );
}

/** La ficha de una NC de auditoría, de solo lectura, en su propia dirección. */
export const FichaNcAuditoria = ({ caducada }: { caducada: boolean }) => (
  <MarcoFicha
    titulo="No conformidad de auditoría"
    lista="/nc-auditoria"
    clave="ficha-nc-auditoria"
    pedir={fetchFichaNcAuditoria}
    caducada={caducada}
  >
    {/* Otra NC empieza por su primera pestaña. */}
    {(nc) => <Contenido key={nc.id} nc={nc} />}
  </MarcoFicha>
);
