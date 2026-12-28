import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  comprobarAyuda,
  extraerRutasYPermisos,
  huellaArchivo,
  renovarHuellas,
} from "../check-ayuda.mjs";

const SCRIPT_CHECK_AYUDA = resolve(dirname(fileURLToPath(import.meta.url)), "../check-ayuda.mjs");

function hashDe(texto) {
  return createHash("sha256").update(texto.replace(/\r\n/g, "\n"), "utf8").digest("hex").slice(0, 12);
}

function montar(ficheros) {
  const raiz = mkdtempSync(join(tmpdir(), "check-ayuda-"));
  for (const [ruta, contenido] of Object.entries(ficheros)) {
    const destino = join(raiz, ruta);
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, contenido, "utf8");
  }
  return raiz;
}

const APP_TSX_BASE = `
import { Route, Routes } from "react-router";
export function App({ me }: { me: { rol: string } }) {
  const tecnico = me.rol === "tecnico";
  return (
    <Routes>
      <Route path="/lista" element={<Lista />} />
      <Route path="/admin" element={tecnico ? SOLO_CALIDAD : <Admin />} />
      <Route path="/ayuda" element={<PaginaAyuda />} />
      <Route path="*" element={<Inicio />} />
    </Routes>
  );
}
`;

const ME_TS_BASE = `
import { z } from "zod";
export const meSchema = z.object({
  rol: z.enum(["administrador", "calidad", "tecnico"]),
});
`;

const INICIO_TSX = "export function Inicio() { return <main>Inicio</main>; }\n";
const LISTA_TSX = "export function Lista() { return <main>Lista</main>; }\n";
const ADMIN_TSX = "export function Admin() { return <main>Admin</main>; }\n";
const PAGINA_AYUDA_TSX = "export function PaginaAyuda() { return <main>Ayuda</main>; }\n";
const UAT_CAPTURAS_BASE = `
test("capturas", async () => {
  await guardar("inicio.webp");
  await guardar("lista.webp");
});
`;

function catalogoBase(overrides = {}) {
  const hashInicio = overrides.hashInicio ?? hashDe(INICIO_TSX);
  const hashLista = overrides.hashLista ?? hashDe(LISTA_TSX);
  const hashAdmin = overrides.hashAdmin ?? hashDe(ADMIN_TSX);
  const rolesAdmin = overrides.rolesAdmin ?? '["administrador", "calidad"]';
  const rolesLista = overrides.rolesLista ? `roles: ${overrides.rolesLista},` : "";
  const rutasExtra = overrides.rutasExtra ?? "";
  const textoExtra = overrides.textoExtra ?? "Guía de uso de la aplicación web.";
  const capturasInicio =
    overrides.capturasInicio ??
    `capturas: [captura("inicio.webp", "Inicio", "Pantalla de inicio.")],`;
  const excepcionesRutas = overrides.excepcionesRutas ?? "{}";
  const excepcionesArchivos =
    overrides.excepcionesArchivos ??
    `{
  "src/web/App.tsx": "Enrutador principal de la aplicación.",
  "src/web/PaginaAyuda.tsx": "Centro de Ayuda; no necesita guía propia.",
}`;
  const fuenteRutas =
    overrides.fuenteRutas === null
      ? ""
      : `export const FUENTE_RUTAS = ${
          overrides.fuenteRutas ??
          '{ tipo: "react-router", archivo: "src/web/App.tsx", sinPermiso: ["SOLO_CALIDAD"] }'
        } as const;\n`;
  const excepcionPerfiles = overrides.excepcionPerfiles
    ? `export const EXCEPCION_PERFILES = ${overrides.excepcionPerfiles} as const;\n`
    : "";

  return `
${fuenteRutas}${excepcionPerfiles}const SOLO_CALIDAD = ${rolesAdmin};
const captura = (archivo: string, alt: string, pie: string) => ({
  src: \`\${import.meta.env.BASE_URL}ayuda-capturas/\${archivo}\`,
  alt,
  pie,
});

export const ARTICULOS_DEMO = [
  {
    id: "inicio",
    titulo: "Primeros pasos",
    resumen: "Cómo empezar.",
    categoria: "primeros-pasos",
    rutas: ["/", "/ayuda"${rutasExtra}],
    ${capturasInicio}
    contenido: ["${textoExtra}"],
    revisado: {
      "src/web/Inicio.tsx": "${hashInicio}",
    },
  },
  {
    id: "lista",
    titulo: "Consultar lista",
    resumen: "Cómo buscar elementos.",
    categoria: "como-hacer",
    rutas: ["/lista"],
    ${rolesLista}
    capturas: [captura("lista.webp", "Lista", "Listado principal.")],
    contenido: ["Use los filtros para localizar elementos."],
    revisado: {
      "src/web/Lista.tsx": "${hashLista}",
    },
  },
  {
    id: "admin",
    titulo: "Administración",
    resumen: "Opciones de gestión.",
    categoria: "referencia",
    rutas: ["/admin"],
    roles: SOLO_CALIDAD,
    contenido: ["Solo Calidad y administradores."],
    revisado: {
      "src/web/Admin.tsx": "${hashAdmin}",
    },
  },
];

export const EXCEPCIONES_RUTAS: Readonly<Record<string, string>> = ${excepcionesRutas};

export const EXCEPCIONES_ARCHIVOS: Readonly<Record<string, string>> = ${excepcionesArchivos};
`;
}

function proyectoValido(extra = {}) {
  return {
    "apps/demo/src/shared/me.ts": ME_TS_BASE,
    "apps/demo/src/web/App.tsx": APP_TSX_BASE,
    "apps/demo/src/web/Inicio.tsx": INICIO_TSX,
    "apps/demo/src/web/Lista.tsx": LISTA_TSX,
    "apps/demo/src/web/Admin.tsx": ADMIN_TSX,
    "apps/demo/src/web/PaginaAyuda.tsx": PAGINA_AYUDA_TSX,
    "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase(),
    "apps/demo/uat/capturas-ayuda.spec.ts": UAT_CAPTURAS_BASE,
    "paquetes/ui/src/AyudaDrawer.tsx": "export const v = 1;\n",
    ...extra,
  };
}

test("caso válido: pasa sin infracciones y modificar paquetes/ui no invalida huellas", () => {
  const raiz = montar(proyectoValido());
  try {
    assert.deepEqual(comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] }), []);
    // Modificar paquetes/ui nunca invalida ninguna huella del catálogo.
    writeFileSync(join(raiz, "paquetes/ui/src/AyudaDrawer.tsx"), "export const v = 2;\n", "utf8");
    assert.deepEqual(comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] }), []);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("huellaArchivo normaliza CRLF a LF", () => {
  const raiz = montar({
    "a.tsx": "linea1\nlinea2\n",
    "b.tsx": "linea1\r\nlinea2\r\n",
  });
  try {
    assert.equal(huellaArchivo(join(raiz, "a.tsx")), huellaArchivo(join(raiz, "b.tsx")));
    assert.equal(huellaArchivo(join(raiz, "a.tsx")).length, 12);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("extraerRutasYPermisos extrae rutas, excluye * y /ayuda, incluye / por <Inicio> y detecta exclusiones por rol", () => {
  const rutas = extraerRutasYPermisos(APP_TSX_BASE, { sinPermiso: ["SOLO_CALIDAD"] });
  assert.deepEqual(rutas, [
    { ruta: "/lista", excluidos: [] },
    { ruta: "/admin", excluidos: ["tecnico"] },
    { ruta: "/", excluidos: [] },
  ]);
});

test("regla 1: falla si una app web fuera de PENDIENTES no tiene catalogo.ts", () => {
  const raiz = montar({
    "apps/sin-ayuda/src/web/App.tsx": APP_TSX_BASE,
  });
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.equal(inf.length, 1);
    assert.match(inf[0].motivo, /catalogo\.ts/);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 1 (shrink-only): falla solo si una app en PENDIENTES ya declara FUENTE_RUTAS en catalogo.ts", () => {
  const conFuente = montar(proyectoValido());
  const sinFuente = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({ fuenteRutas: null }),
    }),
  );
  try {
    assert.deepEqual(comprobarAyuda(sinFuente, { pendientes: ["demo"], capturasPendientes: [] }), []);
    const inf = comprobarAyuda(conFuente, { pendientes: ["demo"], capturasPendientes: [] });
    assert.equal(inf.length, 1);
    assert.match(inf[0].motivo, /PENDIENTES/);
  } finally {
    rmSync(conFuente, { recursive: true, force: true });
    rmSync(sinFuente, { recursive: true, force: true });
  }
});

test("regla 2: falla si una ruta de App.tsx no tiene artículo ni EXCEPCIONES_RUTAS", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/lista" element={<Lista />} />',
        '<Route path="/lista" element={<Lista />} />\n      <Route path="/nueva-ruta" element={<Lista />} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("/nueva-ruta")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 2: permite una ruta sin artículo si está en EXCEPCIONES_RUTAS con motivo no vacío", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/lista" element={<Lista />} />',
        '<Route path="/lista" element={<Lista />} />\n      <Route path="/redireccion" element={<Lista />} />',
      ),
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        excepcionesRutas: '{ "/redireccion": "Redirección automática sin interfaz propia." }',
      }),
    }),
  );
  try {
    assert.deepEqual(comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] }), []);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 3: falla si catalogo.ts declara una ruta huérfana que no existe en App.tsx", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({ rutasExtra: ', "/fantasma"' }),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("/fantasma")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 4: falla si la huella revisado de un archivo no coincide o el archivo no existe", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({ hashLista: "000000000000" }),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("src/web/Lista.tsx")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 5: falla si un .tsx de src/web no está en revisado ni en EXCEPCIONES_ARCHIVOS", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/Huerfano.tsx": "export const Huerfano = () => null;\n",
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("src/web/Huerfano.tsx")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 5: falla si EXCEPCIONES_ARCHIVOS referencia un archivo inexistente", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        excepcionesArchivos: `{
  "src/web/App.tsx": "Enrutador principal.",
  "src/web/PaginaAyuda.tsx": "Centro de Ayuda.",
  "src/web/NoExiste.tsx": "Archivo borrado.",
}`,
      }),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("src/web/NoExiste.tsx")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 6a: falla si un perfil puede abrir una ruta pero no ve ningún artículo para ella", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        rolesLista: '["administrador", "calidad"]',
      }),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("tecnico") && i.motivo.includes("/lista")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 6b: falla si un perfil NO puede abrir una ruta pero ve un artículo para ella", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        rolesAdmin: '["administrador", "calidad", "tecnico"]',
      }),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("tecnico") && i.motivo.includes("/admin")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 7: falla si una captura declarada en catalogo.ts falta en uat/capturas-ayuda.spec.ts", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/uat/capturas-ayuda.spec.ts": 'test("capturas", async () => { await guardar("inicio.webp"); });\n',
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("lista.webp")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 7 (shrink-only): falla si una app en CAPTURAS_PENDIENTES ya tiene uat/capturas-ayuda.spec.ts", () => {
  const raiz = montar(proyectoValido());
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: ["demo"] });
    assert.ok(inf.some((i) => i.motivo.includes("CAPTURAS_PENDIENTES")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("regla 8: falla si cualquier campo de texto del catálogo menciona Access", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        textoExtra: "Equivalente a la pantalla antigua de Access.",
      }),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => /access/i.test(i.motivo)));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("--renovar falla bajo CI=true y localmente renueva solo las huellas del artículo indicado", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        hashInicio: "aaaaaaaaaaaa",
        hashLista: "bbbbbbbbbbbb",
      }),
    }),
  );
  try {
    // Bajo CI=true debe negarse.
    assert.throws(
      () =>
        execFileSync(process.execPath, [SCRIPT_CHECK_AYUDA, "--renovar", "demo", "inicio"], {
          cwd: raiz,
          env: { ...process.env, CI: "true" },
          encoding: "utf8",
          stdio: "pipe",
        }),
      /CI/,
    );

    // Localmente renueva solo "inicio", dejando "lista" sin tocar.
    const envPrevio = process.env.CI;
    delete process.env.CI;
    try {
      const res = renovarHuellas(raiz, "demo", "inicio");
      assert.equal(res.actualizados.length, 1);
      assert.equal(res.actualizados[0].fichero, "src/web/Inicio.tsx");
    } finally {
      if (envPrevio !== undefined) process.env.CI = envPrevio;
    }

    const contenido = readFileSync(join(raiz, "apps/demo/src/web/ayuda/catalogo.ts"), "utf8");
    assert.ok(contenido.includes(`"src/web/Inicio.tsx": "${hashDe(INICIO_TSX)}"`));
    assert.ok(contenido.includes(`"src/web/Lista.tsx": "bbbbbbbbbbbb"`));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("fail-loud: falla si falta FUENTE_RUTAS o su tipo no se reconoce", () => {
  const sinFuente = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({ fuenteRutas: null }),
    }),
  );
  const tipoDesconocido = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        fuenteRutas: '{ tipo: "otro", archivo: "src/web/App.tsx" }',
      }),
    }),
  );
  try {
    assert.ok(
      comprobarAyuda(sinFuente, { pendientes: [], capturasPendientes: [] }).some((i) =>
        i.motivo.includes("FUENTE_RUTAS"),
      ),
    );
    assert.ok(
      comprobarAyuda(tipoDesconocido, { pendientes: [], capturasPendientes: [] }).some((i) =>
        i.motivo.includes("FUENTE_RUTAS"),
      ),
    );
  } finally {
    rmSync(sinFuente, { recursive: true, force: true });
    rmSync(tipoDesconocido, { recursive: true, force: true });
  }
});

test("fail-loud react-router: falla con alias no reconocido en ternario (calidad ? <A/> : <N/>)", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/admin" element={tecnico ? SOLO_CALIDAD : <Admin />} />',
        '<Route path="/admin" element={calidad ? <Admin /> : <Lista />} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("/admin") && i.motivo.includes("calidad")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("fail-loud react-router: falla con ternario negado (me.rol !== 'tecnico' ? <A/> : <N/>)", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/admin" element={tecnico ? SOLO_CALIDAD : <Admin />} />',
        '<Route path="/admin" element={me.rol !== "tecnico" ? <Admin /> : SOLO_CALIDAD} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("/admin") && i.motivo.includes("!==")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("fail-loud react-router: falla con operador lógico (!tecnico && <A/>)", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/admin" element={tecnico ? SOLO_CALIDAD : <Admin />} />',
        '<Route path="/admin" element={!tecnico && <Admin />} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("/admin") && i.motivo.includes("&&")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("fail-loud react-router: falla si <Route path={RUTA_A}> no usa literal de cadena", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/lista" element={<Lista />} />',
        '<Route path={RUTA_A} element={<Lista />} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes("RUTA_A")));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("fail-loud react-router: path='*' reconoce <Home /> como '/' y falla con elemento desconocido", () => {
  const conHome = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="*" element={<Inicio />} />',
        '<Route path="*" element={<Home />} />',
      ),
    }),
  );
  const conDesconocido = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="*" element={<Inicio />} />',
        '<Route path="*" element={<Desconocido />} />',
      ),
    }),
  );
  try {
    assert.deepEqual(comprobarAyuda(conHome, { pendientes: [], capturasPendientes: [] }), []);
    const inf = comprobarAyuda(conDesconocido, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.motivo.includes('path="*"') || i.motivo.includes("Desconocido")));
  } finally {
    rmSync(conHome, { recursive: true, force: true });
    rmSync(conDesconocido, { recursive: true, force: true });
  }
});

test("fail-loud regla 6: falla si falta src/shared/me.ts o no hay roles sin EXCEPCION_PERFILES", () => {
  const ficherosSinMe = proyectoValido();
  delete ficherosSinMe["apps/demo/src/shared/me.ts"];
  const sinMe = montar(ficherosSinMe);
  const sinRoles = montar(
    proyectoValido({
      "apps/demo/src/shared/me.ts": "export type Me = { nombre: string };\n",
    }),
  );
  const conExcepcion = montar({
    ...ficherosSinMe,
    "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
      excepcionPerfiles: '{ motivo: "Aplicación sin separación por perfiles." }',
    }),
  });
  try {
    assert.ok(
      comprobarAyuda(sinMe, { pendientes: [], capturasPendientes: [] }).some(
        (i) => i.regla === 6 && i.motivo.includes("EXCEPCION_PERFILES"),
      ),
    );
    assert.ok(
      comprobarAyuda(sinRoles, { pendientes: [], capturasPendientes: [] }).some(
        (i) => i.regla === 6 && i.motivo.includes("EXCEPCION_PERFILES"),
      ),
    );
    assert.deepEqual(comprobarAyuda(conExcepcion, { pendientes: [], capturasPendientes: [] }), []);
  } finally {
    rmSync(sinMe, { recursive: true, force: true });
    rmSync(sinRoles, { recursive: true, force: true });
    rmSync(conExcepcion, { recursive: true, force: true });
  }
});

test("fail-loud tipo lista: valida RUTAS, literales, lista vacía y exige EXCEPCION_PERFILES", () => {
  const fuenteLista = '{ tipo: "lista", archivo: "src/web/rutas.ts", nombre: "RUTAS" }';
  const baseLista = (rutasTs, excepcionPerfiles = '{ motivo: "App sin React Router ni perfiles por ruta." }') =>
    proyectoValido({
      "apps/demo/src/web/rutas.ts": rutasTs,
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        fuenteRutas: fuenteLista,
        excepcionPerfiles,
      }),
    });

  const valida = montar(baseLista('export const RUTAS = ["/", "/lista", "/admin"] as const;\n'));
  const sinArray = montar(baseLista('export const OTRAS = ["/lista"];\n'));
  const vacia = montar(baseLista("export const RUTAS = [] as const;\n"));
  const noLiteral = montar(baseLista('const X = "/lista";\nexport const RUTAS = ["/", X, "/admin"];\n'));
  const sinExcepcionPerfiles = montar(
    baseLista('export const RUTAS = ["/", "/lista", "/admin"] as const;\n', ""),
  );

  try {
    assert.deepEqual(comprobarAyuda(valida, { pendientes: [], capturasPendientes: [] }), []);
    assert.ok(
      comprobarAyuda(sinArray, { pendientes: [], capturasPendientes: [] }).some((i) =>
        i.motivo.includes("RUTAS"),
      ),
    );
    assert.ok(
      comprobarAyuda(vacia, { pendientes: [], capturasPendientes: [] }).some((i) =>
        i.motivo.includes("RUTAS"),
      ),
    );
    assert.ok(
      comprobarAyuda(noLiteral, { pendientes: [], capturasPendientes: [] }).some((i) =>
        i.motivo.includes("RUTAS"),
      ),
    );
    assert.ok(
      comprobarAyuda(sinExcepcionPerfiles, { pendientes: [], capturasPendientes: [] }).some(
        (i) => i.regla === 6 && i.motivo.includes("EXCEPCION_PERFILES"),
      ),
    );
  } finally {
    rmSync(valida, { recursive: true, force: true });
    rmSync(sinArray, { recursive: true, force: true });
    rmSync(vacia, { recursive: true, force: true });
    rmSync(noLiteral, { recursive: true, force: true });
    rmSync(sinExcepcionPerfiles, { recursive: true, force: true });
  }
});

test("edge-case 1: falla ante <Route index element={<B/>} /> sin atributo path literal", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/lista" element={<Lista />} />',
        '<Route path="/lista" element={<Lista />} />\n      <Route index element={<Inicio />} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.regla === 2 && /path/i.test(i.motivo)));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("edge-case 2: falla ante <Route path='/a' Component={A} /> sin atributo element", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/lista" element={<Lista />} />',
        '<Route path="/lista" Component={Lista} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.regla === 2 && i.motivo.includes("/lista") && /element/i.test(i.motivo)));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("edge-case 3: falla ante <Route path='/a' {...p} /> con spread en <Route>", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/lista" element={<Lista />} />',
        '<Route path="/lista" {...p} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.regla === 2 && /spread|\{\.\.\./i.test(i.motivo)));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("edge-case 4: falla ante <Route path='/a' element={<SoloCalidad><A/></SoloCalidad>} /> con hijos", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/lista" element={<Lista />} />',
        '<Route path="/lista" element={<SoloCalidad><Lista /></SoloCalidad>} />',
      ),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(
      inf.some((i) => i.regla === 2 && i.motivo.includes("/lista") && /autocerrado|hijos/i.test(i.motivo)),
    );
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("edge-case 5: falla ante condicional cuya primera rama no está en sinPermiso o cuya segunda rama no es <Comp />", () => {
  const ramaSiNoReconocida = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/admin" element={tecnico ? SOLO_CALIDAD : <Admin />} />',
        '<Route path="/admin" element={tecnico ? <Lista /> : <Admin />} />',
      ),
    }),
  );
  const ramaNoConHijos = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": APP_TSX_BASE.replace(
        '<Route path="/admin" element={tecnico ? SOLO_CALIDAD : <Admin />} />',
        '<Route path="/admin" element={tecnico ? SOLO_CALIDAD : <SoloCalidad><Admin /></SoloCalidad>} />',
      ),
    }),
  );
  const sinListaSinPermiso = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        fuenteRutas: '{ tipo: "react-router", archivo: "src/web/App.tsx" }',
      }),
    }),
  );
  try {
    assert.ok(
      comprobarAyuda(ramaSiNoReconocida, { pendientes: [], capturasPendientes: [] }).some(
        (i) => i.regla === 2 && i.motivo.includes("/admin") && i.motivo.includes("sinPermiso"),
      ),
    );
    assert.ok(
      comprobarAyuda(ramaNoConHijos, { pendientes: [], capturasPendientes: [] }).some(
        (i) => i.regla === 2 && i.motivo.includes("/admin") && /autocerrado|hijos/i.test(i.motivo),
      ),
    );
    assert.ok(
      comprobarAyuda(sinListaSinPermiso, { pendientes: [], capturasPendientes: [] }).some(
        (i) => i.regla === 2 && i.motivo.includes("/admin") && i.motivo.includes("sinPermiso"),
      ),
    );
  } finally {
    rmSync(ramaSiNoReconocida, { recursive: true, force: true });
    rmSync(ramaNoConHijos, { recursive: true, force: true });
    rmSync(sinListaSinPermiso, { recursive: true, force: true });
  }
});

test("edge-case 6: falla si no se extrae ninguna ruta (p. ej. createBrowserRouter sin <Route>)", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/App.tsx": `
import { createBrowserRouter, RouterProvider } from "react-router";
const router = createBrowserRouter([{ path: "/b", element: <Lista /> }]);
export function App() { return <RouterProvider router={router} />; }
`,
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(inf.some((i) => i.regla === 2 && /Cero rutas encontradas/i.test(i.motivo)));
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("edge-case 7: falla si EXCEPCIONES_RUTAS declara una ruta huérfana inexistente en la app", () => {
  const raiz = montar(
    proyectoValido({
      "apps/demo/src/web/ayuda/catalogo.ts": catalogoBase({
        excepcionesRutas: '{ "/fantasma": "Ruta obsoleta eliminada del enrutador." }',
      }),
    }),
  );
  try {
    const inf = comprobarAyuda(raiz, { pendientes: [], capturasPendientes: [] });
    assert.ok(
      inf.some(
        (i) => i.regla === 3 && i.motivo.includes("/fantasma") && i.motivo.includes("EXCEPCIONES_RUTAS"),
      ),
    );
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});
