import { Link } from "react-router";
import {
  type ElementoInalcanzable,
  ETIQUETA_MOTIVO_INALCANZABLE,
} from "../../shared/inalcanzables";
import { esIdTipoValido } from "../../shared/tipos";
import { formatearFecha } from "../buscador/formato";

type Props = {
  elementos: readonly ElementoInalcanzable[];
};

/** Table of unreachable attachments returned by the on-demand check (`SEG-003`). */
export function TablaInalcanzables({ elementos }: Props) {
  return (
    <div className="tabla-envoltura">
      <table className="tabla-registros tabla-inalcanzables">
        <thead>
          <tr>
            <th scope="col">Adjunto</th>
            <th scope="col">Registro</th>
            <th scope="col">Tabla</th>
            <th scope="col" className="col-fecha">
              Fecha
            </th>
            <th scope="col">Motivo</th>
            <th scope="col" className="col-accion">
              Acción
            </th>
          </tr>
        </thead>
        <tbody>
          {elementos.map((el) => {
            const nombreVisible = el.nombreLocal ?? el.nombreAlmacen ?? `Adjunto #${el.idAdjunto}`;
            const puedeAbrirFicha = el.asunto !== null && esIdTipoValido(el.idTipo);

            return (
              <tr key={el.idAdjunto}>
                <td>
                  <div className="inalcanzable-celda-principal">
                    <span className="inalcanzable-nombre">
                      #{el.idAdjunto} · {nombreVisible}
                    </span>
                    {el.encriptado && <span className="pill-aviso">Cifrado</span>}
                  </div>
                  {el.nombreAlmacen && (
                    <code className="ficha-codigo-archivo" title="Código en almacén">
                      {el.nombreAlmacen}
                    </code>
                  )}
                </td>
                <td>
                  <div className="inalcanzable-registro">
                    <span className="insignia-tipo">{el.tipoAlias}</span>
                    <span className="inalcanzable-asunto">
                      {el.asunto !== null ? (
                        <>
                          #{el.idRegistro} · {el.asunto || "(Sin asunto)"}
                        </>
                      ) : (
                        <>#{el.idRegistro} · Registro no encontrado</>
                      )}
                    </span>
                  </div>
                </td>
                <td>
                  <code className="ficha-codigo-archivo">{el.tabla}</code>
                </td>
                <td className="col-fecha">{formatearFecha(el.fechaAdjunto)}</td>
                <td>
                  <span className="pill-motivo">{ETIQUETA_MOTIVO_INALCANZABLE[el.motivo]}</span>
                </td>
                <td className="col-accion">
                  {puedeAbrirFicha ? (
                    <Link
                      to={`/registros/${el.idTipo}/${el.idRegistro}`}
                      className="btn btn-compacto"
                    >
                      Abrir ficha
                    </Link>
                  ) : (
                    <span className="texto-apagado">Registro no encontrado</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
