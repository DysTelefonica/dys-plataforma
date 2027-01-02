import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { comprobarPantallas, comprobarRepositorio } from "../check-pantallas.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const funcion = (formulario, estado) => ({
  comportamientos: { uno: { legacy: `00_DEMO/src/forms/Form_${formulario}.cls:1 @ 1`, ...estado } },
});

/** Una aplicación correcta: una lista pintada que abre su ficha, y el inicio ya hecho. */
const demo = () => ({
  rutas: new Set(["/", "/lista"]),
  funciones: {
    "ABC-001": funcion("Lista", { pendiente: 1 }),
    "ABC-002": funcion("Ficha", { pendiente: 1 }),
    "ABC-003": funcion("Inicio", { pruebas: ["servidor"] }),
  },
  formularios: {
    "00_DEMO/Lista": { estado: "pintado", pantalla: "lista" },
    "00_DEMO/Ficha": { estado: "pintado", pantalla: "ficha" },
    "00_DEMO/FichaVieja": { estado: "equivalente", pantalla: "ficha", motivo: "La misma ficha." },
    "00_DEMO/Inicio": { estado: "construido", ruta: "/", motivo: "El inicio." },
    "00_DEMO/Carga": { estado: "fuera", motivo: "Solo enseña el logotipo al abrir." },
  },
  pantallas: {
    lista: {
      titulo: "Lista",
      secciones: [
        {
          elementos: [
            { tabla: "Fichas", columnas: ["ID", "Nombre"], caps: ["ABC-001"] },
            { boton: "Ver/Editar", abre: "ficha", caps: ["ABC-001"] },
          ],
        },
      ],
    },
    ficha: {
      titulo: "Ficha",
      de: "lista",
      pestanas: [
        {
          titulo: "Datos",
          secciones: [{ elementos: [{ campo: "Nombre", tipo: "texto", caps: ["ABC-002"] }] }],
        },
      ],
    },
  },
});
const texto = (valor) => (d) => {
  d.pantallas.lista.secciones[0].elementos[0].tabla = valor;
};

test("una aplicación correcta no tiene fallos", () => {
  assert.deepEqual(comprobarPantallas(demo()), []);
});

test("una dirección de la web con varios tramos no es una ruta de la instalación", () => {
  const datos = demo();
  datos.rutas.add("/lista/nueva");
  datos.formularios["00_DEMO/Inicio"].ruta = "/lista/nueva";
  assert.deepEqual(comprobarPantallas(datos), []);
});

for (const [nombre, regla, estropear] of [
  ["un formulario sin decidir", "P1", (d) => (d.formularios["00_DEMO/Otro"] = {})],
  ["un formulario que falta en el registro", "P1", (d) => delete d.formularios["00_DEMO/Ficha"]],
  ["una pantalla que no está descrita", "P1", (d) => delete d.pantallas.ficha],
  ["una equivalencia sin motivo", "P1", (d) => delete d.formularios["00_DEMO/FichaVieja"].motivo],
  ["una dirección que la web no tiene", "P1", (d) => (d.formularios["00_DEMO/Inicio"].ruta = "/x")],
  [
    "una función pendiente fuera de su pantalla",
    "P2",
    (d) => delete d.pantallas.ficha.pestanas[0].secciones[0].elementos[0].caps,
  ],
  [
    "una pantalla anunciada con todo hecho",
    "P3",
    (d) => (d.funciones["ABC-002"] = funcion("Ficha", { pruebas: ["navegador"] })),
  ],
  [
    "un formulario hecho que se sigue pintando",
    "P3",
    (d) => Object.assign(d.formularios["00_DEMO/Lista"], { estado: "construido", ruta: "/lista", motivo: "Hecho." }),
  ],
  ["un botón a ninguna parte", "P4", (d) => (d.pantallas.lista.secciones[0].elementos[1].abre = "otra")],
  ["una columna repetida", "P4", (d) => d.pantallas.lista.secciones[0].elementos[0].columnas.push("ID")],
  ["un correo", "P5", texto(["buzon", "ejemplo.invalid"].join("@"))],
  ["un documento de identidad", "P5", texto(`Ficha ${"0".repeat(8)}T`)],
  ["una ruta de Windows", "P5", texto(["C:", "datos", "fichero"].join("\\"))],
  ["una ruta de Unix", "P5", texto(["", "datos", "fichero"].join("/"))],
  ["una ruta de red", "P5", texto(`\\\\${["equipo", "carpeta"].join("\\")}`)],
]) {
  test(`encuentra ${nombre}`, () => {
    const datos = demo();
    estropear(datos);
    const fallos = comprobarPantallas(datos);
    assert.ok(
      fallos.some((f) => f.startsWith(`[${regla}]`)),
      `esperaba ${regla}: ${JSON.stringify(fallos)}`,
    );
  });
}

test("una dirección de la propia web no es una ruta del equipo", () => {
  const datos = demo();
  datos.rutas.add("/lista/nueva");
  datos.formularios["00_DEMO/Inicio"].ruta = "/lista/nueva";
  assert.deepEqual(comprobarPantallas(datos), []);
});

test("una referencia sin repositorio se busca por el nombre del formulario", () => {
  const sinRepositorio = (d) => {
    for (const { comportamientos } of Object.values(d.funciones)) {
      comportamientos.uno.legacy = comportamientos.uno.legacy.replace("00_DEMO/", "");
    }
    return d;
  };
  assert.deepEqual(comprobarPantallas(sinRepositorio(demo())), []);

  const sinPintar = sinRepositorio(demo());
  delete sinPintar.pantallas.ficha.pestanas[0].secciones[0].elementos[0].caps;
  assert.ok(comprobarPantallas(sinPintar).some((f) => f.startsWith("[P2] ABC-002")));

  const sinDecidir = sinRepositorio(demo());
  delete sinDecidir.formularios["00_DEMO/Ficha"];
  assert.ok(comprobarPantallas(sinDecidir).some((f) => f.startsWith("[P1] Ficha")));
});

test("el fallo de un dato personal no repite el dato", () => {
  const datos = demo();
  texto(["buzon", "ejemplo.invalid"].join("@"))(datos);
  assert.ok(!comprobarPantallas(datos).join().includes("buzon"));
});

test("las aplicaciones del repositorio cumplen", () => {
  const resultado = comprobarRepositorio(RAIZ);
  assert.ok(resultado.has("hps"));
  for (const [app, fallos] of resultado) assert.deepEqual(fallos, [], app);
});
