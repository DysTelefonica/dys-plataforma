import { Link } from "react-router";
import type { FichaPeticion } from "../../shared/peticiones";
import { rutaDocumentoPeticion } from "../api";
import { Campos } from "../Campos";
import { Descargar } from "../Descargar";
import { o } from "../solicitudes/formato";
import { Resultado } from "./TablaPeticiones";

/** Texts of `RowSourceTiposPeticion` (`PeticionSubFormHelper.bas:434` at 26be0a2). */
const TIPOS: Record<string, string> = { CDCASUB: "CD/CA-SUB", PCSUB: "PC-SUB" };

/** What `AvisoVinculo` (`PeticionSubFormHelper.bas:498` at 26be0a2) says, without what only an edition can do. */
const AVISOS: Record<string, string> = {
  APROBADA: "Aprobada y todavía sin solicitud de Condor.",
  RECHAZADA: "Rechazada por Telefónica. Avise al sub-suministrador fuera de Condor.",
};

const clave = (guardado: string) => guardado.trim().toUpperCase();

function Cadena({ rutas }: { rutas: string[][] }) {
  const textos = rutas.map((ruta) => ruta.join(" → "));
  if (textos.length < 2) return textos[0] ?? "N/A";
  return (
    <ol>
      {textos.map((texto) => (
        <li key={texto}>{texto}</li>
      ))}
    </ol>
  );
}

function Vinculada({ id }: { id: number }) {
  return (
    <Link to={`/solicitudes/${id}`} aria-label={`Abrir la solicitud ${id}`}>
      {id}
    </Link>
  );
}

/** Fields of `frmPeticionSub` (`frmPeticionSub.cls:183` at 26be0a2), in its order. */
export function DatosPeticion({ peticion: p }: { peticion: FichaPeticion }) {
  const aviso = p.idSolicitud ? undefined : AVISOS[clave(p.resultado)];
  return (
    <>
      <Campos
        campos={[
          ["Expediente", o(p.codigoExpediente)],
          ["Nemotécnico", o(p.nemotecnico)],
          ["ID Expediente", p.idExpediente],
          ["Cadena de contratación", <Cadena key="cadena" rutas={p.cadenaContratacion} />],
          ["Sub-suministrador", o(p.subsuministrador, `Sub-suministrador ${p.idSubsuministrador}`)],
          ["Tipo de petición", TIPOS[clave(p.tipo)] ?? o(p.tipo)],
          [
            "Resultado de la evaluación interna",
            <Resultado key="resultado" guardado={p.resultado} />,
          ],
          [
            "Documento original",
            p.documento?.nombre.trim() ? (
              <Descargar key={`documento-${p.id}`} ruta={rutaDocumentoPeticion(p.id)}>
                <span className="sr">Descargar </span>
                {p.documento.nombre}
              </Descargar>
            ) : (
              "N/A"
            ),
          ],
          [
            "ID Solicitud",
            p.idSolicitud ? <Vinculada key="solicitud" id={p.idSolicitud} /> : "Pendiente",
          ],
        ]}
      />
      {aviso && <p className="note blu">{aviso}</p>}
    </>
  );
}
