import { AyudaDrawer } from "@dys/ui/AyudaDrawer";
import { Cabecera } from "@dys/ui/Cabecera";
import { FranjaSuplantacion } from "@dys/ui/FranjaSuplantacion";
import { iconoDe, TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";
import { Lateral } from "@dys/ui/Lateral";
import { consultarMarco, type Marco as DatosMarco } from "@dys/ui/marco";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import { SelectorAplicaciones } from "@dys/ui/SelectorAplicaciones";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Me } from "../shared/me";
import { ARTICULOS_DESARROLLO, etiquetaPantallaDesarrollo } from "./ayuda/catalogo";
import { catalogosPropios } from "./catalogos";
import { capacidades } from "./permisos";
import { Sesion } from "./sesion";

export const NOMBRE = "Desarrollo";
export const CLAVE = "servicios-comunes";
const TABLERO = import.meta.env.BASE_URL;
const CATALOGO = `${import.meta.env.BASE_URL}catalogo`;
const AYUDA = `${import.meta.env.BASE_URL}ayuda`;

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

export const papel = (me: Me) =>
  me.adminGeneral
    ? "Administración general"
    : me.aplicaciones.length > 0
      ? "Tramitación"
      : "Sin papel en el tablero";

/** Con las aplicaciones de la Lanzadera, el botón ocupa el sitio de la marca; sin ellas, la marca y «Volver a la Lanzadera». */
function CabeceraComun({
  me,
  marco,
  ruta,
}: {
  me: Me;
  marco: DatosMarco | null | undefined;
  ruta: string;
}) {
  return (
    <Cabecera
      inicio={TABLERO}
      etiquetaInicio={`${NOMBRE}, inicio`}
      logo={<Trazo d={TRAZOS_COMUNES[iconoDe(CLAVE)]} />}
      titulo={NOMBRE}
      selector={
        marco ? (
          <SelectorAplicaciones nombre={NOMBRE} clave={CLAVE} aplicaciones={marco.aplicaciones} />
        ) : undefined
      }
      centro={
        marco ? undefined : (
          <nav aria-label="Lanzadera">
            <a href="/">Volver a la Lanzadera</a>
          </nav>
        )
      }
      acciones={
        <AyudaDrawer
          articulos={ARTICULOS_DESARROLLO}
          rutaActual={ruta}
          rol={capacidades(me).papel}
          etiquetaPantalla={etiquetaPantallaDesarrollo(ruta)}
          etiquetaRol={papel(me)}
          rutaCentroAyuda={AYUDA}
          enlace={({ destino, className, ariaLabel, children }) => (
            <a
              className={className}
              href={`${destino}?desde=${encodeURIComponent(ruta)}`}
              aria-label={ariaLabel}
            >
              {children}
            </a>
          )}
        />
      }
      avisos={SIN_AVISOS}
      modoOscuro
      persona={{ nombre: me.name, detalle: papel(me) }}
    />
  );
}

/**
 * Las secciones de esta aplicación que la persona puede abrir. Mostrarlas no autoriza nada: el servidor sigue
 * decidiendo cada petición. Los resultados del catálogo no son una sección: están tras su botón. La ayuda la ve
 * cualquiera que entre.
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
    { id: "ayuda", texto: "Ayuda", destino: AYUDA, trazo: TRAZOS_COMUNES.help },
  ];
}

/** El marco de una persona con sesión: franja de suplantación, cabecera, menú lateral y la página. */
function ConSesion({
  me,
  catalogo,
  ruta,
  children,
}: {
  me: Me;
  catalogo: boolean;
  ruta: string;
  children: ReactNode;
}) {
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
      <CabeceraComun me={me} marco={marco} ruta={ruta} />
      <div className="shell">
        <Lateral etiqueta={`Menú principal de ${NOMBRE}`}>
          <SeccionLateral etiqueta="Secciones">
            {lista.map(({ id, texto, destino, trazo }) => {
              const abierta =
                id === (ruta === "/ayuda" ? "ayuda" : catalogo ? "catalogo" : "tareas");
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
  ruta,
  children,
}: {
  me: Me | undefined;
  catalogo: boolean;
  /** La pantalla abierta, como la escriben las rutas de la ayuda (`rutaDePantalla`). */
  ruta: string;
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
    <ConSesion me={me} catalogo={catalogo} ruta={ruta}>
      {children}
    </ConSesion>
  );
}
