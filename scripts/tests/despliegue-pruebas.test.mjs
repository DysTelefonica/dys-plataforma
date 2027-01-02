import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APLICACIONES } from "../aprobar-pruebas.mjs";
import {
  CONSTRUCCION,
  aplicacionesAfectadas,
  archivosConFreno,
  avisoPromocion,
  enVentanaCopias,
  parsearHabilitadas,
  planificar,
  promoverSiProcede,
  resumenPromocion,
} from "../despliegue-pruebas.mjs";

const [A, B] = ["a", "b"].map((x) => x.repeat(40));
const huella = (c) => `sha256:${c.slice(0, 7)}`;
const fallo = (status, stderr = "") => Object.assign(new Error("falla"), { status, stderr });

test("CONSTRUCCION cubre exactamente las mismas aplicaciones que aprobar-pruebas", () => {
  assert.deepEqual(Object.keys(CONSTRUCCION), Object.keys(APLICACIONES));
});

test("el flujo despliegue-pruebas ofrece auto, todas y cada aplicación conocida", () => {
  const flujo = readFileSync(new URL("../../.github/workflows/despliegue-pruebas.yml", import.meta.url), "utf8");
  const opciones = flujo.match(/options: \[(.*)\]/)[1].split(", ");
  assert.deepEqual(opciones, ["auto", "todas", ...Object.keys(APLICACIONES)]);
});

test("parsearHabilitadas interpreta desactivado, todas y listas válidas, y rechaza desconocidas", () => {
  assert.deepEqual([...parsearHabilitadas("")], []);
  assert.deepEqual([...parsearHabilitadas("0")], []);
  assert.deepEqual([...parsearHabilitadas("false")], []);
  assert.deepEqual([...parsearHabilitadas("todas")], Object.keys(APLICACIONES));
  assert.deepEqual([...parsearHabilitadas("*")], Object.keys(APLICACIONES));
  assert.deepEqual([...parsearHabilitadas("expedientes, puerta ")], ["expedientes", "puerta"]);
  assert.throws(() => parsearHabilitadas("expedientes,inventada"), /Aplicación desconocida/);
});

test("enVentanaCopias detecta 02:00–03:59 Europe/Madrid tanto en invierno (CET) como en verano (CEST)", () => {
  // Invierno (UTC+1): 01:00Z = 02:00 Madrid (dentro), 02:59Z = 03:59 Madrid (dentro), 03:00Z = 04:00 Madrid (fuera).
  assert.equal(enVentanaCopias(new Date("2026-12-29T00:59:00Z")), false);
  assert.equal(enVentanaCopias(new Date("2026-12-29T01:00:00Z")), true);
  assert.equal(enVentanaCopias(new Date("2026-12-29T02:59:00Z")), true);
  assert.equal(enVentanaCopias(new Date("2026-12-29T03:00:00Z")), false);
  // Verano (UTC+2): 00:00Z = 02:00 Madrid (dentro), 01:59Z = 03:59 Madrid (dentro), 02:00Z = 04:00 Madrid (fuera).
  assert.equal(enVentanaCopias(new Date("2026-07-15T00:00:00Z")), true);
  assert.equal(enVentanaCopias(new Date("2026-07-15T01:59:00Z")), true);
  assert.equal(enVentanaCopias(new Date("2026-07-15T02:00:00Z")), false);
});

test("aplicacionesAfectadas filtra por app y propaga cambios de paquetes solo a webs", () => {
  assert.deepEqual(aplicacionesAfectadas(["README.md", "scripts/check-limites.mjs"]), []);
  assert.deepEqual(aplicacionesAfectadas(["apps/expedientes/src/web/App.tsx", "apps/puerta/nginx/default.conf"]), [
    "puerta",
    "expedientes",
  ]);
  assert.deepEqual(aplicacionesAfectadas(["paquetes/ui/src/Marco.tsx"]), [
    "lanzadera",
    "expedientes",
    "servicios-comunes",
    "no-conformidades",
    "gestion-riesgos",
    "seguridad",
    "hps",
    "condor",
    "apgedys",
  ]);
});

test("archivosConFreno detecta compose, permisos SQL y migraciones replica", () => {
  const rutas = (app) => [
    `apps/${app}/src/web/App.tsx`,
    `apps/${app}/src/server/migrations/0010_web.ts`,
    `apps/${app}/compose.yml`,
    `apps/${app}/config/grants-web.sql`,
    `apps/${app}/src/server/migrations/replica/0022_resp.ts`,
    "apps/otra/config/permisos-rol.sql",
  ];
  assert.deepEqual(archivosConFreno("no-conformidades", rutas("no-conformidades")), [
    "apps/no-conformidades/compose.yml",
    "apps/no-conformidades/config/grants-web.sql",
    "apps/no-conformidades/src/server/migrations/replica/0022_resp.ts",
  ]);
  // Estas aplican su réplica al actualizarse, con copia previa: no hace falta que nadie intervenga.
  for (const app of ["expedientes", "lanzadera", "hps", "condor"]) {
    assert.deepEqual(archivosConFreno(app, rutas(app)), [`apps/${app}/compose.yml`, `apps/${app}/config/grants-web.sql`]);
  }
});

test("un freno se ve en rojo; lo que se espera, como la ventana de copias, solo avisa", () => {
  const estado = { promovida: false, aplicacion: "expedientes", version: "sha-abc1234", motivo: "Motivo." };
  assert.deepEqual(avisoPromocion({ ...estado, frenos: ["apps/expedientes/compose.yml"] }), {
    texto: "::error title=Despliegue continuo frenado (expedientes)::Motivo.",
    codigo: 1,
  });
  assert.deepEqual(avisoPromocion({ ...estado, frenos: [] }), {
    texto: "::warning title=Despliegue continuo sin promover (expedientes)::Motivo.",
    codigo: 0,
  });
  assert.equal(avisoPromocion({ promovida: true, frenos: [] }), null);
});

test("planificar devuelve matriz vacía si la variable está desactivada y selecciona solo habilitadas afectadas", () => {
  const apagado = planificar({ variableHabilitadas: "", antes: A, despues: B, ejecutar: () => "apps/expedientes/a.ts" });
  assert.deepEqual(apagado.aplicaciones, []);
  assert.match(apagado.motivoVacio, /desactivado/i);

  const parcial = planificar({
    variableHabilitadas: "expedientes,puerta",
    antes: A,
    despues: B,
    ejecutar: () => "paquetes/ui/src/Marco.tsx\n",
  });
  assert.deepEqual(parcial.aplicaciones, ["expedientes"]);
  assert.equal(parcial.matrix.include[0].dockerfile, "apps/expedientes/Dockerfile");
});

function crearMundo({ pruebas = A, diffApp = [], migraciones = [] } = {}) {
  const estado = { pruebas, creadas: 0 };
  const publicadas = { [`sha-${A.slice(0, 7)}`]: A, [`sha-${B.slice(0, 7)}`]: B };
  const ejecutar = (programa, args) => {
    if (programa === "git") {
      if (args[0] === "diff") {
        if (args[5]?.endsWith("/migrations")) return migraciones.join("\n");
        return diffApp.join("\n");
      }
      return "";
    }
    if (args[2] === "create") {
      estado.creadas += 1;
      estado.pruebas = B;
      return "";
    }
    const etiqueta = args[3].split(":")[1];
    const commit = etiqueta === "pruebas" ? estado.pruebas : publicadas[etiqueta];
    if (!commit) throw fallo(1, `ERROR: ${args[3]}: not found\n`);
    if (args[5].includes(".Manifest")) return JSON.stringify({ digest: huella(commit) });
    return JSON.stringify({ config: { Env: [`APP_COMMIT=${commit}`] } });
  };
  return { estado, ejecutar };
}

test("promoverSiProcede frena en ventana de copias, sin etiqueta previa y con archivos con freno", () => {
  const m1 = crearMundo({ pruebas: A });
  const ventana = promoverSiProcede("expedientes", `sha-${B.slice(0, 7)}`, {
    fecha: new Date("2026-12-29T01:30:00Z"),
    ejecutar: m1.ejecutar,
  });
  assert.equal(ventana.promovida, false);
  assert.equal(m1.estado.creadas, 0);
  assert.match(resumenPromocion(ventana), /02:00–04:00/);

  const m2 = crearMundo({ pruebas: null });
  const primera = promoverSiProcede("expedientes", `sha-${B.slice(0, 7)}`, {
    fecha: new Date("2026-12-29T12:00:00Z"),
    ejecutar: m2.ejecutar,
  });
  assert.equal(primera.promovida, false);
  assert.equal(m2.estado.creadas, 0);

  const m3 = crearMundo({
    pruebas: A,
    diffApp: ["apps/expedientes/config/grants-web.sql", "apps/expedientes/src/web/App.tsx"],
  });
  const frenada = promoverSiProcede("expedientes", `sha-${B.slice(0, 7)}`, {
    fecha: new Date("2026-12-29T12:00:00Z"),
    ejecutar: m3.ejecutar,
  });
  assert.equal(frenada.promovida, false);
  assert.equal(m3.estado.creadas, 0);
  assert.deepEqual(frenada.frenos, ["apps/expedientes/config/grants-web.sql"]);
  assert.match(resumenPromocion(frenada), /grants-web\.sql/);
});

test("promoverSiProcede mueve :pruebas cuando no hay frenos y está fuera de ventana de copias", () => {
  const { estado, ejecutar } = crearMundo({
    pruebas: A,
    diffApp: ["apps/expedientes/src/web/App.tsx"],
  });
  const ok = promoverSiProcede("expedientes", `sha-${B.slice(0, 7)}`, {
    fecha: new Date("2026-12-29T12:00:00Z"),
    ejecutar,
  });
  assert.equal(ok.promovida, true);
  assert.equal(estado.creadas, 1);
  assert.equal(estado.pruebas, B);
  assert.match(resumenPromocion(ok), /aprobada sha-bbbbbbb/);
});

test("apgedys se construye como publica su flujo a mano, y no guarda datos", () => {
  assert.equal(CONSTRUCCION.apgedys?.dockerfile, "apps/apgedys/Dockerfile");
  assert.equal(APLICACIONES.apgedys?.migraciones, null);
  const flujo = readFileSync(new URL("../../.github/workflows/apgedys-image.yml", import.meta.url), "utf8");
  assert.ok(flujo.includes(`ghcr.io/dystelefonica/${CONSTRUCCION.apgedys.imagen}:sha-`));
});
