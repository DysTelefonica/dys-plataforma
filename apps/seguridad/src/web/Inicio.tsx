import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import type { Me } from "../shared/me";
import { CLAVE_RECUENTO_INALCANZABLES, fetchRecuentoInalcanzables } from "./api";
import { ModalRegistro } from "./ficha/ModalRegistro";
import { Icon } from "./Icon";
import { CONSULTA_SEGURIDAD, type Entrada, RUTA_INALCANZABLES } from "./secciones";

const DIEZ_MINUTOS = 10 * 60_000;

/** `recuento`: how many there are; `null` if it cannot be known, and nothing while it is not known yet. */
function Tarjeta({ entrada, recuento }: { entrada: Entrada; recuento?: number | null }) {
  return (
    <Link className="tarjeta" to={entrada.ruta}>
      <span className="recuadro">
        <Icon nombre={entrada.icono} />
      </span>
      <span className="tx">
        <b>
          {entrada.nombre}
          {typeof recuento === "number" && ` (${recuento.toLocaleString("es-ES")})`}
        </b>
        <span className="sub">{entrada.descripcion}</span>
        {recuento === null && <span className="sub">No se ha podido comprobar cuántos hay.</span>}
      </span>
    </Link>
  );
}

/** Home screen: orientation banner and live cards for all four Seguridad consultation sections. */
export function Inicio({ me }: { me: Me }) {
  const [altaAbierta, setAltaAbierta] = useState(false);
  // Checking the whole storage is slow: it goes apart from the page, and is kept also while in another one.
  const recuento = useQuery({
    queryKey: CLAVE_RECUENTO_INALCANZABLES,
    queryFn: fetchRecuentoInalcanzables,
    staleTime: DIEZ_MINUTOS,
    gcTime: DIEZ_MINUTOS,
  });
  const inalcanzables = recuento.isFetching ? undefined : recuento.data;

  return (
    <>
      <header className="buscador-cabecera">
        <div>
          <h1>Inicio</h1>
          <p className="intro">
            Bienvenido a Seguridad, {me.nombre}. Desde aquí puede consultar los registros en los 21
            tipos de Seguridad, revisar registros con relaciones, comprobar anexos inalcanzables y
            exportar listados a Excel.
          </p>
        </div>
        {me.suplantacion?.modo !== "ver" && (
          <div className="buscador-cabecera-acciones">
            <button
              type="button"
              className="btn pri btn-compacto"
              onClick={() => setAltaAbierta(true)}
            >
              <Icon nombre="plus" tam="sm" />
              <span>Nuevo registro</span>
            </button>
            <ModalRegistro
              abierto={altaAbierta}
              modo="crear"
              me={me}
              onCerrar={() => setAltaAbierta(false)}
            />
          </div>
        )}
      </header>
      <section className="area" aria-labelledby="area-consulta">
        <h2 id="area-consulta">Consulta de Seguridad</h2>
        <ul className="tarjetas">
          {CONSULTA_SEGURIDAD.map((entrada) => (
            <li key={entrada.nombre}>
              <Tarjeta
                entrada={entrada}
                recuento={entrada.ruta === RUTA_INALCANZABLES ? inalcanzables : undefined}
              />
            </li>
          ))}
        </ul>
      </section>
      <section className="area" aria-labelledby="area-orientacion">
        <h2 id="area-orientacion">Orientación rápida</h2>
        <p className="note blu">
          Pulse la interrogación de la cabecera o la tecla <b>«?»</b> para abrir la ayuda de esta
          pantalla, o entre en <Link to="/ayuda">«Ayuda»</Link> para consultar el Centro de Ayuda
          completo.
        </p>
      </section>
    </>
  );
}
