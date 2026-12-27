import { Cabecera } from "@dys/ui/Cabecera";
import { FranjaSuplantacion } from "@dys/ui/FranjaSuplantacion";
import { TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";
import { Lateral } from "@dys/ui/Lateral";
import { consultarMarco, type Marco as DatosMarco } from "@dys/ui/marco";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { SelectorAplicaciones } from "@dys/ui/SelectorAplicaciones";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Me } from "../shared/me";
import { catalogosPropios } from "./catalogos";
import { Sesion } from "./sesion";

const NOMBRE = "Desarrollo";
const TABLERO = import.meta.env.BASE_URL;
const CATALOGO = `${import.meta.env.BASE_URL}catalogo`;

/** Esta aplicación no tiene avisos: la campana de la cabecera común se queda vacía. */
const SIN_AVISOS = {
  datos: { noLeidos: 0, avisos: [] },
  leyendo: false,
  falla: false,
  onLeer: () => {},
};

/**
 * Lo que cuenta la Lanzadera de la persona vista, para el botón de aplicaciones. Una vez por persona vista, y de
 * nuevo al empezar o terminar una suplantación, sin guardar la anterior.
 */
export const claveMarco = (me: Me) => ["marco", me.name, me.impersonation?.actor ?? null] as const;

/** `undefined` mientras llega; `null` si no contesta, falla o contesta algo inválido. La página no la espera. */
function useMarco(me: Me): DatosMarco | null | undefined {
  return useQuery({
    queryKey: claveMarco(me),
    queryFn: () => consultarMarco(),
    retry: false,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
  }).data;
}

const papel = (me: Me) =>
  me.adminGeneral
    ? "Administración general"
    : me.aplicaciones.length > 0
      ? "Tramitación"
      : "Sin papel en el tablero";

/** Con las aplicaciones de la Lanzadera, el botón ocupa el sitio de la marca; sin ellas, la marca y «Volver a la Lanzadera». */
function CabeceraComun({ me, marco }: { me: Me; marco: DatosMarco | null | undefined }) {
  return (
    <Cabecera
      inicio={TABLERO}
      etiquetaInicio={`${NOMBRE}, inicio`}
      logo={<Trazo d={TRAZOS_COMUNES.bulb} />}
      titulo={NOMBRE}
      selector={
        marco ? (
          <SelectorAplicaciones
            nombre={NOMBRE}
            clave="servicios-comunes"
            aplicaciones={marco.aplicaciones}
          />
        ) : undefined
      }
      centro={
        marco ? undefined : (
          <nav aria-label="Lanzadera">
            <a href="/">Volver a la Lanzadera</a>
          </nav>
        )
      }
      avisos={SIN_AVISOS}
      persona={{ nombre: me.name, detalle: papel(me) }}
    />
  );
}

/**
 * Las secciones de esta aplicación que la persona puede abrir. Mostrarlas no autoriza nada: el servidor sigue
 * decidiendo cada petición. Los resultados del catálogo no son una sección: están tras su botón.
 */
function secciones(me: Me, hayCatalogos: boolean) {
  return [
    ...(me.adminGeneral || me.aplicaciones.length > 0
      ? [{ id: "tareas", texto: "Tareas", destino: TABLERO, trazo: TRAZOS_COMUNES.batch }]
      : []),
    ...(hayCatalogos
      ? [
          {
            id: "catalogo",
            texto: "Catálogo de funciones",
            destino: CATALOGO,
            trazo: TRAZOS_COMUNES.catalog,
          },
        ]
      : []),
  ];
}

/** El marco de una persona con sesión: franja de suplantación, cabecera, menú lateral y la página. */
function ConSesion({ me, catalogo, children }: { me: Me; catalogo: boolean; children: ReactNode }) {
  const marco = useMarco(me);
  const { data: catalogos } = useQuery(catalogosPropios());
  const lista = secciones(me, (catalogos?.length ?? 0) > 0);
  const suplantacion = me.impersonation;
  return (
    <>
      {suplantacion && (
        <FranjaSuplantacion
          modo={suplantacion.mode}
          sujeto={me.name}
          segundos={null}
          aviso=""
          enlaceSalida={{
            destino: "/",
            texto:
              suplantacion.mode === "ver"
                ? "Salir o actuar desde la Lanzadera"
                : "Salir desde la Lanzadera",
          }}
        />
      )}
      <CabeceraComun me={me} marco={marco} />
      <div className={lista.length > 0 ? "shell" : "shell sin-menu"}>
        {lista.length > 0 && (
          <Lateral etiqueta={`Menú principal de ${NOMBRE}`}>
            <SeccionLateral etiqueta="Secciones">
              {lista.map(({ id, texto, destino, trazo }) => {
                const abierta = (id === "catalogo") === catalogo;
                return (
                  <li key={id}>
                    <a className="sl" href={destino} aria-current={abierta ? "page" : undefined}>
                      <Trazo d={trazo} />
                      <span>{texto}</span>
                    </a>
                  </li>
                );
              })}
            </SeccionLateral>
          </Lateral>
        )}
        <main id="main" tabIndex={-1}>
          <Sesion me={me} catalogo={catalogo} />
          {children}
        </main>
      </div>
    </>
  );
}

/**
 * El marco común de las aplicaciones. Sin sesión (cargando, o sin poder entrar) no hay a quién enseñar: solo la
 * página y el enlace a la Lanzadera.
 */
export function Marco({
  me,
  catalogo,
  children,
}: {
  me: Me | undefined;
  catalogo: boolean;
  children: ReactNode;
}) {
  if (!me) {
    return (
      <main id="main" tabIndex={-1}>
        <Sesion me={undefined} catalogo={catalogo} />
        {children}
      </main>
    );
  }
  return (
    <ConSesion me={me} catalogo={catalogo}>
      {children}
    </ConSesion>
  );
}
