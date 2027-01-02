import type { ZodObject } from "zod";
import {
  consultaCambiosSchema,
  consultaErroresSchema,
  type FilaCambio,
  type FilaError,
  opcionesCambiosSchema,
  opcionesErroresSchema,
  type Pagina,
  respuestaCambiosSchema,
  respuestaErroresSchema,
} from "../../shared/registros";

/** What every line has, whatever its log. */
export type Linea = { id: number; fecha: string };

export type Campo<Fila> = {
  etiqueta: string;
  clave: keyof Fila & string;
  /** As in the Access, the list leaves it out. */
  soloDetalle?: boolean;
  /** Free text that can be very long: the detail gives it its own box. */
  largo?: boolean;
};

type Lector<T> = { parse: (dato: unknown) => T };

/** What makes one log different from the other. The rest of the screen is the same. */
export type Registro<Fila extends Linea> = {
  /** Address of the screen, and of the API under `/api`. */
  ruta: string;
  /** Place of its pending actions. */
  pendientes: "registro-cambios" | "registro-errores";
  titulo: string;
  singular: string;
  plural: string;
  consulta: ZodObject;
  respuesta: Lector<Pagina<Fila>>;
  opciones: Lector<Record<string, string[]>>;
  /** Filters with a list; `valores` is its name in the options. */
  listas: { campo: string; etiqueta: string; valores: string }[];
  /** Filter to type. With `aviso`, a value that is not valid is kept and explained with it. */
  texto: { campo: string; etiqueta: string; aviso?: string };
  /** In the order of the Access, after the date. */
  campos: Campo<Fila>[];
};

const USUARIO = { campo: "usuario", etiqueta: "Usuario", valores: "usuarios" };

/** `frmVerLogCambios` and `frmDetalleLogCambio` at 26be0a2. */
export const CAMBIOS: Registro<FilaCambio> = {
  ruta: "/registros/cambios",
  pendientes: "registro-cambios",
  titulo: "Registro de cambios",
  singular: "cambio",
  plural: "cambios",
  consulta: consultaCambiosSchema,
  respuesta: respuestaCambiosSchema,
  opciones: opcionesCambiosSchema,
  listas: [USUARIO, { campo: "tabla", etiqueta: "Tabla", valores: "tablas" }],
  texto: {
    campo: "registro",
    etiqueta: "ID Registro",
    aviso: "Escriba un número entero entre 1 y 2147483647, solo con cifras.",
  },
  campos: [
    { etiqueta: "Usuario", clave: "usuario" },
    // The Access has the box but never fills it in (D-CON-40).
    { etiqueta: "Suplantado por", clave: "suplantadoPor", soloDetalle: true },
    { etiqueta: "Tabla", clave: "tabla" },
    { etiqueta: "ID Registro", clave: "registro" },
    { etiqueta: "Campo", clave: "campo" },
    { etiqueta: "Valor anterior", clave: "valorAnterior", largo: true },
    { etiqueta: "Valor nuevo", clave: "valorNuevo", largo: true },
    { etiqueta: "Operación", clave: "operacion" },
  ],
};

/** `frmVerLogErrores` and `frmDetalleLogError` at 26be0a2. */
export const ERRORES: Registro<FilaError> = {
  ruta: "/registros/errores",
  pendientes: "registro-errores",
  titulo: "Registro de errores",
  singular: "error",
  plural: "errores",
  consulta: consultaErroresSchema,
  respuesta: respuestaErroresSchema,
  opciones: opcionesErroresSchema,
  listas: [USUARIO, { campo: "modulo", etiqueta: "Módulo", valores: "modulos" }],
  texto: { campo: "procedimiento", etiqueta: "Procedimiento" },
  campos: [
    { etiqueta: "Usuario", clave: "usuario" },
    { etiqueta: "Suplantado por", clave: "suplantadoPor", soloDetalle: true },
    { etiqueta: "Módulo", clave: "modulo" },
    { etiqueta: "Procedimiento", clave: "procedimiento", soloDetalle: true },
    { etiqueta: "N.º de error", clave: "numeroError" },
    { etiqueta: "Descripción", clave: "descripcionError", largo: true },
    { etiqueta: "Contexto", clave: "contexto", soloDetalle: true, largo: true },
  ],
};
