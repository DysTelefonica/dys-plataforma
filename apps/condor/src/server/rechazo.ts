import { z } from "zod";
import type { CambiosRechazo } from "../shared/rechazo.js";

/** `NormalizarNombreCampo` (`WorkflowServicio.cls:4450` at 26be0a2): the other fields have no label. */
const ETIQUETAS = new Map([
  ["descripcionPropuestaCambio", "Descripción del Cambio"],
  ["numPlanoEspecificacion", "Plano / Especificación"],
  ["descripcionMaterialAfectado", "Material Afectado"],
  ["afectaPrestaciones", "Afecta Prestaciones"],
  ["afectaSeguridad", "Afecta Seguridad"],
  ["afectaFiabilidad", "Afecta Fiabilidad"],
  ["afectaVidaUtil", "Afecta Vida Útil"],
  ["afectaMedioambiente", "Afecta Medioambiente"],
]);

const textoSchema = z
  .union([z.string(), z.number(), z.boolean()])
  .nullish()
  .transform((v) => (typeof v === "boolean" ? (v ? "Sí" : "No") : String(v ?? "")));
/** Blocks, and in each one its fields, as `JsonHelper.bas:11` stores them. */
const registroSchema = z.record(
  z.string(),
  z.record(
    z.string(),
    z.object({
      valor_inicial: textoSchema,
      valor_final: textoSchema,
      fecha_ult_mod: z.string().nullish(),
      usuario_mod: z.string().nullish(),
    }),
  ),
);

/** The Access writes a text of 16 or more digits without quotes (`JsonConverter.bas:240`). */
const NUMERO_LARGO = /("valor_(?:inicial|final)":)([\d.eE]{16,100})(?=[,}])/g;

function leerRegistro(json: string): z.infer<typeof registroSchema> | undefined {
  try {
    return registroSchema.parse(JSON.parse(json.replace(NUMERO_LARGO, '$1"$2"')));
  } catch {
    // Not logged: the message quotes the stored text.
    return undefined;
  }
}

const oVacio = (texto: string) => (/[^ ]/.test(texto) ? texto : null);

/**
 * Reads `tbrechazos.cambiostecnico` as `GenerarHTML_DeltasRechazo` (`WorkflowServicio.cls:3942`) does.
 * `hayCambios` also counts the fields that went back to their first value, which are not listed.
 */
export function leerCambios(json: string | null): { hayCambios: boolean; cambios: CambiosRechazo } {
  const registro = leerRegistro(json || "{}");
  const bloques = Object.entries(registro ?? {});
  const primero = bloques.flatMap(([, campos]) => Object.values(campos))[0];
  const deBloques = (dePropuesta: boolean) =>
    bloques
      .filter(([nombre]) => /propuesta/i.test(nombre) === dePropuesta)
      .flatMap(([, campos]) => Object.entries(campos))
      // The Access compares without upper and lower case.
      .filter(([, c]) => c.valor_inicial.toLowerCase() !== c.valor_final.toLowerCase())
      .map(([nombre, c]) => ({
        campo: ETIQUETAS.get(nombre) ?? nombre,
        antes: oVacio(c.valor_inicial),
        despues: oVacio(c.valor_final),
      }));
  return {
    hayCambios: bloques.length > 0,
    cambios: {
      modificadoPor: primero?.usuario_mod ?? null,
      fecha: primero?.fecha_ult_mod?.replace(" ", "T") ?? null,
      bloques: [
        { nombre: "DETALLE Y DESCRIPCIÓN", campos: deBloques(true) },
        { nombre: "MOTIVOS", campos: deBloques(false) },
      ],
      ilegible: registro === undefined,
    },
  };
}
