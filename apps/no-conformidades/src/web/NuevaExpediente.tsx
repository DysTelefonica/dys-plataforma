import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type {
  ExpedienteElegible,
  PaginaExpedientes,
  PersonaElegible,
} from "../shared/alta-proyecto";
import { type ErroresAlta, nombreExpediente } from "./alta";
import { ErrorApi, fetchExpedientes } from "./api";
import { Celda } from "./BuscarTabla";
import { Dato } from "./FichaPartes";
import { type Ajeno, ErrorCampo, idDe, idError, LoAjeno, Obligatorio } from "./NuevaCampos";
import { SesionCaducada } from "./SesionCaducada";

const n = (x: number) => x.toLocaleString("es-ES");

function cuantos(total: number): string {
  if (total === 0) return "Ningún expediente coincide. Pruebe con otra palabra.";
  return total === 1 ? "1 expediente. Elíjalo." : `${n(total)} expedientes. Elija uno.`;
}

/** Los que se han encontrado, en páginas. */
export function ListaExpedientes({
  lista: { items, page, size, paginas, total },
  ocupada,
  alElegir,
  alPasar,
}: {
  lista: PaginaExpedientes;
  /** Se está buscando otra vez. */
  ocupada: boolean;
  alElegir: (expediente: ExpedienteElegible) => void;
  alPasar: (pagina: number) => void;
}) {
  const primera = (page - 1) * size;
  return (
    <div className={ocupada ? "accion anteriores" : "accion"} aria-busy={ocupada}>
      <table className="tabla">
        <thead>
          <tr>
            {["Id.", "Código", "Nemotécnico", "Título"].map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
            <th scope="col">
              <span className="sr">Elegir</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id}>
              <Celda rotulo="Id." valor={String(e.id)} />
              <Celda rotulo="Código" valor={e.codexp} />
              <Celda rotulo="Nemotécnico" valor={e.nemotecnico} />
              <Celda rotulo="Título" valor={e.titulo} />
              <td>
                <button
                  type="button"
                  className="btn"
                  disabled={ocupada}
                  aria-label={`Elegir ${nombreExpediente(e) || e.titulo}`}
                  onClick={() => alElegir(e)}
                >
                  Elegir
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <nav className="pie" aria-label="Páginas de expedientes">
        <span>
          {n(primera + 1)} a {n(primera + items.length)} de {n(total)}
        </span>
        <span className="acciones">
          <button
            type="button"
            className="btn"
            disabled={ocupada || page <= 1}
            onClick={() => alPasar(page - 1)}
          >
            Anterior
          </button>
          <button
            type="button"
            className="btn"
            disabled={ocupada || page >= paginas}
            onClick={() => alPasar(page + 1)}
          >
            Siguiente
          </button>
        </span>
      </nav>
    </div>
  );
}

/** Busca un expediente y enseña el elegido. */
export function NuevaExpediente({
  calidad,
  elegido,
  errores,
  alElegir,
  cambiar = false,
  filtro = false,
  personas = false,
  ajeno,
}: {
  calidad: Pick<PersonaElegible, "id" | "nombre">[];
  elegido: ExpedienteElegible | undefined;
  errores: ErroresAlta;
  alElegir: (expediente: ExpedienteElegible) => void;
  /** Ya tenía uno: se enseña primero y, debajo, se busca otro. */
  cambiar?: boolean;
  /** Se elige para filtrar una lista, no para guardarlo: no es obligatorio. */
  filtro?: boolean;
  /** Enseña también a sus personas. */
  personas?: boolean;
  ajeno?: Ajeno;
}) {
  const [q, setQ] = useState("");
  const [responsable, setResponsable] = useState("");
  const [lista, setLista] = useState<PaginaExpedientes>();
  const cuenta = useRef<HTMLParagraphElement>(null);
  const ficha = useRef<HTMLDListElement>(null);
  const conBoton = useRef(false);
  const { mutate, isPending, error, variables } = useMutation({
    mutationFn: fetchExpedientes,
    // Sin red, que falle y se diga, en vez de esperar a que vuelva.
    networkMode: "always",
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};

  const elegir = (expediente: ExpedienteElegible) => {
    setLista(undefined);
    alElegir(expediente);
  };
  const buscar = (consulta: Parameters<typeof fetchExpedientes>[0]) =>
    mutate(consulta, {
      onSuccess: (pagina) => {
        const [unico] = pagina.items;
        if (consulta.q && pagina.total === 1 && unico) elegir(unico);
        else setLista(pagina);
      },
    });
  const empezar = () => buscar({ q: q.trim(), calidad: responsable, page: 1 });

  // El botón que se ha pulsado desaparece: el foco pasa a lo elegido.
  useEffect(() => {
    if (!elegido || !conBoton.current) return;
    conBoton.current = false;
    ficha.current?.focus();
  }, [elegido]);

  const id = idDe("idExpediente");
  const mal = errores.idExpediente !== undefined;
  const datos = elegido && (
    <dl className="datos" ref={ficha} tabIndex={-1}>
      <Dato rotulo="Expediente elegido">{nombreExpediente(elegido)}</Dato>
      <Dato rotulo="Título">{elegido.titulo}</Dato>
      <Dato rotulo="Jurídica">{elegido.juridicas.split("|").join(", ")}</Dato>
      {personas && (
        <>
          <Dato rotulo="Responsable de Calidad">
            {elegido.responsableCalidad?.nombre ?? "Sin responsable de Calidad"}
          </Dato>
          <Dato rotulo="Jefe de proyecto">
            {elegido.jefeProyecto?.nombre ?? "Sin jefe de proyecto"}
          </Dato>
        </>
      )}
    </dl>
  );
  return (
    <section className="card panel" aria-labelledby="alta-expediente">
      <h2 id="alta-expediente">Expediente</h2>
      {cambiar && datos}
      <LoAjeno campo="idExpediente" ajeno={ajeno} />
      <div className="fld">
        <div className="buscador">
          <div className="fld">
            <label htmlFor={id}>
              {cambiar ? (
                "Cambiar el expediente"
              ) : (
                <>Buscar expediente {!filtro && <Obligatorio />}</>
              )}
            </label>
            <input
              id={id}
              type="text"
              maxLength={200}
              autoComplete="off"
              value={q}
              aria-required={!cambiar && !filtro}
              aria-invalid={mal ? true : undefined}
              aria-describedby={mal ? `${idError("idExpediente")} ${id}-ayuda` : `${id}-ayuda`}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                empezar();
              }}
            />
          </div>
          <div className="fld">
            <label htmlFor="alta-de-calidad">Responsable de Calidad del expediente</label>
            <select
              id="alta-de-calidad"
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
            >
              <option value="">De cualquier responsable de Calidad</option>
              {calidad.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn" onClick={empezar}>
            Buscar
          </button>
        </div>
        <span className="hint" id={`${id}-ayuda`}>
          Por identificador, nemotécnico o parte del título. Si lo deja vacío, salen todos.
        </span>
        <ErrorCampo campo="idExpediente" errores={errores} />
      </div>
      {estado === 401 ? (
        <SesionCaducada />
      ) : (
        error && (
          <p className="note red" role="alert">
            <b>{texto ?? "No se han podido buscar los expedientes. Vuelva a intentarlo."}</b>
          </p>
        )
      )}
      <p className={isPending || lista ? "sub" : "sr"} role="status" ref={cuenta} tabIndex={-1}>
        {isPending
          ? "Buscando…"
          : lista
            ? cuantos(lista.total)
            : elegido && `Expediente elegido: ${nombreExpediente(elegido)}`}
      </p>
      {lista && lista.items.length > 0 && (
        <ListaExpedientes
          lista={lista}
          ocupada={isPending}
          alElegir={(expediente) => {
            conBoton.current = true;
            elegir(expediente);
          }}
          alPasar={(page) => {
            if (variables) buscar({ ...variables, page });
            cuenta.current?.focus();
          }}
        />
      )}
      {!cambiar && datos}
    </section>
  );
}
