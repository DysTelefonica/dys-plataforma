import { type ReactNode, useId } from "react";
import { AGEDYS, AGEDYS_TEXTO, type DatosEdicion, type OpcionCombo } from "../shared/registrar";
import { ETIQUETA_ALTA } from "./AltaRapida";
import { fechaNumericaLarga } from "./fechas";
import {
  alElegirAmbito,
  CAMPOS_HOY,
  type CampoHoy,
  type ClaveAltaGeneral,
  estadoVista,
  type Formulario,
  finGarantiaVista,
  hoyLocal,
  nemotecnicoDe,
  ORDINALES,
  opcionesAmbito,
  opcionesSeguridad,
  ponerHoy,
  reglasOrdinal,
  tipoVista,
} from "./ficha-edicion";

/*
 * Los controles de General y Fechas en modo de edición (Form_FormExpedienteGeneral y
 * Form_FormExpedienteFechas). El estado del formulario y «Registrar» viven en `FichaPestana`.
 */

type Cambiar = (cambios: Partial<Formulario>) => void;

export type EdicionProps = {
  form: Formulario;
  /** El formulario como estaba al abrir: de él depende el Fin de garantía que se muestra. */
  inicial: Formulario;
  /** El Fin de garantía guardado (`YYYY-MM-DD` o vacío). */
  finGuardado: string;
  datos: DatosEdicion;
  cambiar: Cambiar;
  /** Sustituye todo el formulario (los manejadores del legacy que cambian varios campos). */
  reemplazar: (nuevo: Formulario) => void;
  ocupado: boolean;
  /** Abre el alta rápida del catálogo del combo («+»); sin ella (quien no puede editar) no hay botones. */
  onAlta?: (clave: ClaveAltaGeneral) => void;
};

const SI_NO = ["Sí", "No"] as const;

function Campo({
  etiqueta,
  clase,
  id,
  children,
}: {
  etiqueta: string;
  clase?: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div className={`fld${clase ? ` ${clase}` : ""}`}>
      <label htmlFor={id}>{etiqueta}</label>
      {children}
    </div>
  );
}

function Seleccion({
  id,
  valor,
  onChange,
  opciones,
  vacio = "—",
  deshabilitado,
}: {
  id: string;
  valor: string;
  onChange: (valor: string) => void;
  opciones: { valor: string; texto: string }[];
  vacio?: string | null;
  deshabilitado: boolean;
}) {
  // El valor guardado que ya no figura en la lista sigue visible, como en el combo del legacy.
  const sinOpcion = valor !== "" && !opciones.some((o) => o.valor === valor);
  return (
    <select
      id={id}
      value={valor}
      disabled={deshabilitado}
      onChange={(e) => onChange(e.target.value)}
    >
      {vacio !== null && <option value="">{vacio}</option>}
      {sinOpcion && <option value={valor}>{valor}</option>}
      {opciones.map((o) => (
        <option key={o.valor} value={o.valor}>
          {o.texto}
        </option>
      ))}
    </select>
  );
}

const deCombo = (lista: OpcionCombo[]) =>
  lista.map((o) => ({ valor: String(o.id), texto: o.nombre }));
const siNo = SI_NO.map((v) => ({ valor: v, texto: v }));

export function EdicionGeneral({
  form,
  datos,
  cambiar,
  reemplazar,
  ocupado,
  onAlta,
}: EdicionProps) {
  const p = useId();
  const id = (n: string) => `${p}-${n}`;
  const texto = (n: keyof Formulario, etiqueta: string, clase?: string, maximo = 255) => (
    <Campo etiqueta={etiqueta} id={id(n)} clase={clase}>
      <input
        id={id(n)}
        type="text"
        maxLength={maximo}
        value={form[n]}
        disabled={ocupado}
        onChange={(e) => cambiar({ [n]: e.target.value })}
      />
    </Campo>
  );
  const lista = (
    n: keyof Formulario,
    etiqueta: string,
    opciones: { valor: string; texto: string }[],
    vacio: string | null = "—",
    alta?: ClaveAltaGeneral,
  ) => {
    const combo = (
      <Seleccion
        id={id(n)}
        valor={form[n]}
        opciones={opciones}
        vacio={vacio}
        deshabilitado={ocupado}
        onChange={(valor) => cambiar({ [n]: valor })}
      />
    );
    return (
      <Campo etiqueta={etiqueta} id={id(n)}>
        {alta && onAlta ? (
          <div className="fi-hoy">
            {combo}
            <button
              type="button"
              className="btn mini"
              disabled={ocupado}
              aria-label={ETIQUETA_ALTA[alta]}
              title={ETIQUETA_ALTA[alta]}
              onClick={() => onAlta(alta)}
            >
              +
            </button>
          </div>
        ) : (
          combo
        )}
      </Campo>
    );
  };
  const ordinal = reglasOrdinal(datos);
  const ambitos = opcionesAmbito(form.ambito).map((a) => ({ valor: a, texto: a }));

  return (
    <div className="fi-form">
      <Campo etiqueta="Ámbito" id={id("ambito")}>
        <Seleccion
          id={id("ambito")}
          valor={form.ambito}
          opciones={ambitos}
          deshabilitado={ocupado}
          onChange={(valor) => reemplazar(alElegirAmbito(form, valor))}
        />
      </Campo>
      {lista("aplicaestado", "Aplica estado", siNo)}
      {lista(
        "agedys",
        "AGEDYS",
        AGEDYS.map((a) => ({ valor: a, texto: AGEDYS_TEXTO[a] })),
      )}
      {lista("hpsaplica", "Aplica HPS", siNo)}
      {texto("codexp", "Código")}
      {texto("codexplargo", "Código largo")}
      {texto("importelicitacion", "Importe de licitación (€)")}
      {texto("importecontratacion", "Importe de contratación (€)")}
      {texto("titulo", "Título", "ancho", 10_000)}
      {lista("idgradoclasificacion", "Clasificación", deCombo(datos.grados), "—", "grados")}
      {ordinal.visible && (
        <Campo etiqueta={ordinal.etiqueta} id={id("ordinal")}>
          <Seleccion
            id={id("ordinal")}
            valor={form.ordinal}
            opciones={ORDINALES.map((o) => ({ valor: o, texto: o }))}
            deshabilitado={ocupado}
            onChange={(valor) => cambiar({ ordinal: valor })}
          />
        </Campo>
      )}
      {datos.enlazadoE2E && (
        <Campo etiqueta="N.º de orden E2E" id={id("ordinale2e")}>
          <input id={id("ordinale2e")} type="text" readOnly value={datos.ordinalE2E ?? ""} />
        </Campo>
      )}
      {lista("aplicatareas4h", "Tarea S4H", siNo)}
      <Campo etiqueta="Nemotécnico" id={id("nemotecnico")}>
        <div className="fi-hoy">
          <input
            id={id("nemotecnico")}
            type="text"
            maxLength={255}
            value={form.nemotecnico}
            disabled={ocupado}
            onChange={(e) => cambiar({ nemotecnico: e.target.value })}
          />
          {ordinal.botonNemotecnico && (
            <button
              type="button"
              className="btn mini"
              disabled={ocupado}
              aria-label="Rellenar el nemotécnico"
              onClick={() => cambiar({ nemotecnico: nemotecnicoDe(form, datos, datos.ejercitos) })}
            >
              Rellenar
            </button>
          )}
        </div>
      </Campo>
      {lista(
        "idorganocontratacion",
        "Órgano de contratación",
        deCombo(datos.organos),
        "—",
        "organos",
      )}
      {lista("idejercito", "Ejército", deCombo(datos.ejercitos), "—", "ejercitos")}
      {lista("idoficinaprograma", "Oficina de programa", deCombo(datos.oficinas), "—", "oficinas")}
      {lista("idresponsablecalidad", "Responsable de calidad", deCombo(datos.calidad))}
      {texto("cods4h", "Código S4H")}
      {texto("npedido", "N.º de pedido")}
      {lista(
        "idresponsableseguridad",
        "Responsable de seguridad",
        deCombo(opcionesSeguridad(datos)),
      )}
      {texto("codproyecto", "Código de proyecto")}
      <Campo etiqueta="Tipo" id={id("tipo")}>
        <input id={id("tipo")} type="text" readOnly value={tipoVista(datos)} />
      </Campo>
      {texto("codigoactividad", "Código de actividad")}
      {lista("postagedo", "Post-AGEDO", siNo, null)}
      {texto("accesosharepoint", "Acceso a SharePoint", "ancho", 10_000)}
      <Campo etiqueta="Objeto del contrato" id={id("objetocontrato")} clase="ancho">
        <textarea
          id={id("objetocontrato")}
          value={form.objetocontrato}
          disabled={ocupado}
          onChange={(e) => cambiar({ objetocontrato: e.target.value })}
        />
      </Campo>
      <Campo etiqueta="Observaciones" id={id("observaciones")} clase="ancho">
        <textarea
          id={id("observaciones")}
          value={form.observaciones}
          disabled={ocupado}
          onChange={(e) => cambiar({ observaciones: e.target.value })}
        />
      </Campo>
    </div>
  );
}

const ETIQUETA_FECHA: Record<CampoHoy, string> = {
  fechainiciolicitacion: "Inicio de licitación",
  fechapreoferta: "Preoferta",
  fechaoferta: "Oferta",
  fechadesestimada: "Desestimación",
  fechaperdida: "Pérdida",
  fechaadjudicacion: "Adjudicación",
  fechafirmacontrato: "Firma del contrato",
  fechacertificacion: "Recepción",
};

export function EdicionFechas({
  form,
  inicial,
  finGuardado,
  datos,
  cambiar,
  reemplazar,
  ocupado,
}: EdicionProps) {
  const p = useId();
  const id = (n: string) => `${p}-${n}`;
  const hoy = hoyLocal();
  const fecha = (n: CampoHoy | "fechainiciocontrato" | "fechafincontrato", etiqueta: string) => (
    <Campo etiqueta={etiqueta} id={id(n)}>
      <div className="fi-hoy">
        <input
          id={id(n)}
          type="date"
          value={form[n]}
          disabled={ocupado}
          onChange={(e) => cambiar({ [n]: e.target.value })}
        />
        {(CAMPOS_HOY as readonly string[]).includes(n) && (
          <button
            type="button"
            className="btn mini"
            disabled={ocupado}
            aria-label={`Hoy: ${etiqueta}`}
            onClick={() => reemplazar(ponerHoy(form, n as CampoHoy, hoy))}
          >
            Hoy
          </button>
        )}
      </div>
    </Campo>
  );
  const fin = finGarantiaVista(inicial, form, datos, finGuardado);
  const estado = estadoVista(inicial, form, datos, hoy, finGuardado);

  return (
    <>
      <p className="fi-estado" role="status">
        {"texto" in estado ? (
          <>Estado: {estado.texto}</>
        ) : (
          <span className="err">No se puede calcular el estado: {estado.error}</span>
        )}
      </p>
      <div className="fi-form">
        {fecha("fechainiciolicitacion", ETIQUETA_FECHA.fechainiciolicitacion)}
        {fecha("fechapreoferta", ETIQUETA_FECHA.fechapreoferta)}
        {fecha("fechaperdida", ETIQUETA_FECHA.fechaperdida)}
        {fecha("fechaoferta", ETIQUETA_FECHA.fechaoferta)}
        {fecha("fechadesestimada", ETIQUETA_FECHA.fechadesestimada)}
        <Campo etiqueta="Meses de garantía" id={id("garantiameses")}>
          <input
            id={id("garantiameses")}
            type="text"
            maxLength={255}
            value={form.garantiameses}
            disabled={ocupado}
            onChange={(e) => cambiar({ garantiameses: e.target.value })}
          />
        </Campo>
        {fecha("fechainiciocontrato", "Inicio de contrato")}
        {fecha("fechafincontrato", "Fin de contrato")}
        <Campo etiqueta="Fin de garantía" id={id("fingarantia")}>
          <input
            id={id("fingarantia")}
            type="text"
            readOnly
            value={fin === "" ? "" : fechaNumericaLarga(fin)}
          />
        </Campo>
        {fecha("fechaadjudicacion", ETIQUETA_FECHA.fechaadjudicacion)}
        {fecha("fechafirmacontrato", ETIQUETA_FECHA.fechafirmacontrato)}
        {fecha("fechacertificacion", ETIQUETA_FECHA.fechacertificacion)}
      </div>
    </>
  );
}
