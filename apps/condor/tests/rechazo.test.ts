import { expect, it } from "vitest";
import { leerCambios } from "../src/server/rechazo.js";

const campo = (valor_inicial: unknown, valor_final: unknown, cambios = {}) => ({
  valor_inicial,
  valor_final,
  fecha_ult_mod: "2026-12-20 10:30:05",
  usuario_mod: "Persona Prueba09",
  ...cambios,
});
/** Who changed a field, and when, unless the test says otherwise. */
const AUTOR = { modificadoPor: "Persona Prueba09", fecha: "2026-12-20T10:30:05" };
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
      impactoCoste: campo("", "Aumentará"),
    },
    CDCASUB_Propuesta: { numPlanoEspecificacion: campo("P-1", " "), constructor: campo("a", "b") },
  });
  expect(hayCambios).toBe(true);
  expect(cambios).toEqual({
    ...AUTOR,
    bloques: bloques(
      [
        { ...AUTOR, campo: "Plano / Especificación", antes: "P-1", despues: null },
        { ...AUTOR, campo: "constructor", antes: "a", despues: "b" },
      ],
      [
        { ...AUTOR, campo: "Afecta Vida Útil", antes: "Falso", despues: "Verdadero" },
        { ...AUTOR, campo: "impactoCoste", antes: null, despues: "Aumentará" },
      ],
    ),
    ilegible: false,
  });
});

it("[CON-009/cambios-tras-el-rechazo] no enseña lo que volvió a su valor ni lo que solo cambia en mayúsculas, pero cuenta como cambio", () => {
  const PC_Propuesta = { numPlanoEspecificacion: campo("a", "a"), causaNC: campo("ñu", "ÑU") };
  const { hayCambios, cambios } = leer({ PC_Propuesta });
  expect(hayCambios).toBe(true);
  // Without changes to show there is nobody to name.
  expect(cambios).toEqual(SIN_CAMBIOS);
});

it("[CON-009/cambios-tras-el-rechazo] cada campo lleva su persona y su fecha, y la cabecera, las del cambio más reciente de los que se enseñan", () => {
  const de = (usuario_mod: string, fecha_ult_mod: string | null) => ({
    usuario_mod,
    fecha_ult_mod,
  });
  const { cambios } = leer({
    PC_Propuesta: {
      a: campo("1", "2", de("Persona Prueba07", "2026-12-20 10:00:00")),
      b: campo("1", "2", de("Persona Prueba08", "2026-12-22 09:00:00")),
      // Later, but it went back to its first value and is not shown.
      c: campo("1", "1", de("Persona Prueba06", "2026-12-30 09:00:00")),
    },
    PC_Impacto: { d: campo("1", "2", de("Persona Prueba05", null)) },
  });
  const valores = { antes: "1", despues: "2" };
  const ultimo = { modificadoPor: "Persona Prueba08", fecha: "2026-12-22T09:00:00" };
  expect(cambios).toEqual({
    ...ultimo,
    bloques: bloques(
      [
        { ...valores, campo: "a", modificadoPor: "Persona Prueba07", fecha: "2026-12-20T10:00:00" },
        { ...valores, ...ultimo, campo: "b" },
      ],
      [{ ...valores, campo: "d", modificadoPor: "Persona Prueba05", fecha: null }],
    ),
    ilegible: false,
  });
});

it("[CON-009/cambios-tras-el-rechazo] da los textos sin tocar y los valores que no son texto como el Access", () => {
  const texto = ' <b>Falta</b> & "plano"\r\nHoja 2\n';
  const { cambios } = leer({
    PC_Impacto: { a: campo(null, texto), b: campo(false, true), c: { usuario_mod: null } },
  });
  expect(cambios.bloques[1]?.campos).toEqual([
    { ...AUTOR, campo: "a", antes: null, despues: texto },
    { ...AUTOR, campo: "b", antes: "No", despues: "Sí" },
  ]);
});

it("[CON-009/cambios-tras-el-rechazo] no pierde cifras de los números largos, que el Access guarda sin comillas", () => {
  const { cambios } = leerCambios(
    '{"CDCA_Propuesta":{"numSerieLote":{"valor_inicial":0012345678901234567,"valor_final":12345678901234567890}}}',
  );
  expect(cambios.bloques[0]?.campos).toEqual([
    {
      modificadoPor: null,
      fecha: null,
      campo: "numSerieLote",
      antes: "0012345678901234567",
      despues: "12345678901234567890",
    },
  ]);
});

it("[CON-009/cambios-tras-el-rechazo] conserva un número de 16 cifras que empieza por 0, aunque quepa en un número", () => {
  const { cambios } = leerCambios(
    '{"CDCA_Propuesta":{"numSerieLote":{"valor_inicial":"","valor_final":0012345678901234}}}',
  );
  expect(cambios.ilegible).toBe(false);
  expect(cambios.bloques[0]?.campos[0]?.despues).toBe("0012345678901234");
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
