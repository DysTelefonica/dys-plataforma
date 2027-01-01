import { expect, it } from "vitest";
import { leerCambios } from "../src/server/rechazo.js";

const campo = (valor_inicial: unknown, valor_final: unknown, cambios = {}) => ({
  valor_inicial,
  valor_final,
  fecha_ult_mod: "2026-12-20 10:30:05",
  usuario_mod: "Persona Prueba09",
  ...cambios,
});
const leer = (registro: unknown) => leerCambios(JSON.stringify(registro));
const bloques = (propuesta: unknown[], motivos: unknown[]) => [
  { nombre: "DETALLE Y DESCRIPCIÓN", campos: propuesta },
  { nombre: "MOTIVOS", campos: motivos },
];
const SIN_CAMBIOS = {
  modificadoPor: null,
  fecha: null,
  bloques: bloques([], []),
  ilegible: false,
};

it("[CON-009/cambios-tras-el-rechazo] reparte los campos en los dos bloques, con la etiqueta del Access o su nombre", () => {
  const { hayCambios, cambios } = leer({
    CDCASUB_Impacto: {
      afectaVidaUtil: campo("Falso", "Verdadero"),
      impactoCoste: campo("", "Aumentará", { usuario_mod: "Persona Prueba08" }),
    },
    CDCASUB_Propuesta: { numPlanoEspecificacion: campo("P-1", " "), constructor: campo("a", "b") },
  });
  expect(hayCambios).toBe(true);
  expect(cambios).toEqual({
    // The first field recorded, not the last one changed.
    modificadoPor: "Persona Prueba09",
    fecha: "2026-12-20T10:30:05",
    bloques: bloques(
      [
        { campo: "Plano / Especificación", antes: "P-1", despues: null },
        { campo: "constructor", antes: "a", despues: "b" },
      ],
      [
        { campo: "Afecta Vida Útil", antes: "Falso", despues: "Verdadero" },
        { campo: "impactoCoste", antes: null, despues: "Aumentará" },
      ],
    ),
    ilegible: false,
  });
});

it("[CON-009/cambios-tras-el-rechazo] no enseña lo que volvió a su valor ni lo que solo cambia en mayúsculas, pero cuenta como cambio", () => {
  const PC_Propuesta = { numPlanoEspecificacion: campo("a", "a"), causaNC: campo("ñu", "ÑU") };
  const { hayCambios, cambios } = leer({ PC_Propuesta });
  expect(hayCambios).toBe(true);
  expect(cambios).toMatchObject({ modificadoPor: "Persona Prueba09", bloques: bloques([], []) });
});

it("[CON-009/cambios-tras-el-rechazo] da los textos sin tocar y los valores que no son texto como el Access", () => {
  const texto = ' <b>Falta</b> & "plano"\r\nHoja 2\n';
  const { cambios } = leer({
    PC_Impacto: { a: campo(null, texto), b: campo(false, true), c: { usuario_mod: null } },
  });
  expect(cambios.bloques[1]?.campos).toEqual([
    { campo: "a", antes: null, despues: texto },
    { campo: "b", antes: "No", despues: "Sí" },
  ]);
});

it("[CON-009/cambios-tras-el-rechazo] no pierde cifras de los números largos, que el Access guarda sin comillas", () => {
  const { cambios } = leerCambios(
    '{"CDCA_Propuesta":{"numSerieLote":{"valor_inicial":0012345678901234567,"valor_final":12345678901234567890}}}',
  );
  expect(cambios.bloques[0]?.campos).toEqual([
    { campo: "numSerieLote", antes: "0012345678901234567", despues: "12345678901234567890" },
  ]);
});

it.each([null, "", "{}"])("[CON-009/cambios-tras-el-rechazo] con «%s» no hay cambios", (json) => {
  expect(leerCambios(json)).toEqual({ hayCambios: false, cambios: SIN_CAMBIOS });
});

it.each(["{", "texto", "[1]", "null", '{"PC_Propuesta":1}', '{"PC_Propuesta":{"a":1}}'])(
  "[CON-009/cambios-tras-el-rechazo] si no se puede leer, como «%s», lo dice sin fallar",
  (json) => {
    const ilegible = { hayCambios: false, cambios: { ...SIN_CAMBIOS, ilegible: true } };
    expect(leerCambios(json)).toEqual(ilegible);
  },
);
