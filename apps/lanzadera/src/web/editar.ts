import {
  type AltaPersona,
  type BajaVista,
  type DatosEditables,
  normalizarDatos,
  type PermisosMarcados,
} from "../shared/personas";
import { fechaLegible } from "./ficha";

/** Lo que se escribe en el formulario de datos: los textos tal cual, sin `null`. */
export type Formulario = {
  nombre: string;
  matricula: string;
  usuarioRed: string;
  telefono: string;
  movil: string;
  responsable: string;
  administrador: boolean;
  activado: boolean;
};

export const formularioDe = (d: DatosEditables): Formulario => ({
  nombre: d.nombre ?? "",
  matricula: d.matricula ?? "",
  usuarioRed: d.usuarioRed ?? "",
  telefono: d.telefono ?? "",
  movil: d.movil ?? "",
  responsable: d.responsable ?? "",
  administrador: d.administrador,
  activado: d.activado,
});

/** Lo que se enviaría: recortado y con los textos vacíos como «sin valor», igual que lo guarda el servidor. */
export const datosDe = (f: Formulario): DatosEditables => normalizarDatos(f);

export const hayCambios = (anterior: DatosEditables, f: Formulario): boolean => {
  const nuevo = datosDe(f);
  return (Object.keys(anterior) as (keyof DatosEditables)[]).some(
    (campo) =>
      nuevo[campo] !== anterior[campo] &&
      // Solo cambian las mayúsculas del responsable: es la misma persona.
      !(campo === "responsable" && nuevo[campo]?.toLowerCase() === anterior[campo]?.toLowerCase()),
  );
};

export const preguntaReactivar = (nombre: string) =>
  `¿Reactivar a ${nombre}? Podrá volver a entrar en la Lanzadera y usar las aplicaciones en las que tenga permisos.`;

/**
 * Lo que se avisa antes de guardar: que otras aplicaciones no cambian el nombre ya guardado y lo que la persona
 * podrá hacer o dejará de poder hacer por los cambios de administración y de activación. Vacío si no cambia
 * ninguna de las tres cosas.
 */
export function confirmaciones(nombre: string, anterior: DatosEditables, f: Formulario): string[] {
  const frases: string[] = [];
  if (datosDe(f).nombre !== anterior.nombre) {
    frases.push(
      "Va a cambiar el nombre. Lo que otras aplicaciones ya hayan guardado con el nombre anterior no cambia.",
    );
  }
  if (f.administrador !== anterior.administrador) {
    frases.push(
      f.administrador
        ? `¿Dar a ${nombre} la administración global? Podrá ver todas las aplicaciones, gestionar personas y permisos y ver la Lanzadera como otra persona.`
        : `¿Quitar a ${nombre} la administración global? Dejará de poder gestionar personas y permisos y de ver todas las aplicaciones: solo verá aquellas en las que tenga permisos.`,
    );
  }
  if (f.activado !== anterior.activado) {
    frases.push(
      f.activado
        ? preguntaReactivar(nombre)
        : `¿Desactivar a ${nombre}? Se cerrarán sus sesiones abiertas y no podrá entrar en la Lanzadera hasta que se la reactive. Mientras se siga usando la Lanzadera de Access, esta persona podría seguir entrando en ella desde algunos equipos.`,
    );
  }
  return frases;
}

/** Lo que se avisa, además, al reactivar a quien tiene fecha de baja; la fecha se enseña aparte. */
export const avisosDeBaja = ({ fechaBloqueo }: BajaVista): string[] => [
  ...(fechaBloqueo
    ? [
        `También está bloqueada desde el ${fechaLegible(fechaBloqueo)}: el bloqueo se quita a la vez.`,
      ]
    : []),
  "Al reactivarla, la fecha de baja se quita: volverá a recibir los correos automáticos y a salir en las listas de responsables de las demás aplicaciones.",
];

/** El formulario de datos vacío: el punto de partida de un alta, sin nada guardado con lo que compararlo. */
export const formularioVacio: Formulario = {
  nombre: "",
  matricula: "",
  usuarioRed: "",
  telefono: "",
  movil: "",
  responsable: "",
  administrador: false,
  activado: true,
};

/**
 * Lo que se envía al registrar: el correo y el nombre, los datos opcionales que se hayan escrito (recortados) y los
 * permisos de las aplicaciones que tengan alguno marcado. Lo que no se ha dado no se envía.
 */
export function cuerpoDeAlta(
  correo: string,
  f: Formulario,
  permisos: Record<number, PermisosMarcados>,
): AltaPersona {
  const d = datosDe(f);
  const dados = {
    ...(d.matricula !== null && { matricula: d.matricula }),
    ...(d.usuarioRed !== null && { usuarioRed: d.usuarioRed }),
    ...(d.telefono !== null && { telefono: d.telefono }),
    ...(d.movil !== null && { movil: d.movil }),
    ...(d.responsable !== null && { responsable: d.responsable }),
  };
  const lista = Object.entries(permisos)
    .filter(([, marcados]) => Object.values(marcados).some(Boolean))
    .map(([idAplicacion, marcados]) => ({
      idAplicacion: Number(idAplicacion),
      permisos: marcados,
    }));
  return { correo, nombre: f.nombre, ...dados, ...(lista.length > 0 && { permisos: lista }) };
}
