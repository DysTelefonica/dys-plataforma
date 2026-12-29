import type { FichaRegistro } from "../../shared/ficha";
import { formatearFecha } from "../buscador/formato";

type Props = {
  ficha: FichaRegistro;
};

/** Right main column: typed specific fields and read-only notes. */
export function DatosFicha({ ficha }: Props) {
  return (
    <div className="ficha-principal">
      <section className="ficha-bloque">
        <h2>Datos del registro</h2>
        {ficha.camposEspecificos.length === 0 ? (
          <p className="intro">
            Este tipo de registro no dispone de campos específicos adicionales.
          </p>
        ) : (
          <dl className="ficha-campos-rejilla">
            {ficha.camposEspecificos.map((campo) => (
              <div key={campo.columna} className="ficha-campo">
                <dt>{campo.etiqueta}</dt>
                <dd>
                  {campo.tipo === "fecha" ? formatearFecha(campo.valor) : (campo.valor ?? "—")}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="ficha-bloque">
        <h2>Notas</h2>
        {ficha.notas ? (
          <p className="notas-texto">{ficha.notas}</p>
        ) : (
          <p className="intro">Sin notas registradas.</p>
        )}
      </section>
    </div>
  );
}
