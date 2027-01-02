import { expect, type Page } from "@playwright/test";
import {
  CALIDAD,
  captura,
  ejecutar,
  sinDesplazamiento,
  TECNICO,
  testConBase as test,
  titulo,
} from "./ayudas.js";

const ficha = (p: Page) => p.getByRole("region", { name: /^Solicitud( |$)/ });
const parte = (p: Page) =>
  ficha(p)
    .locator("details")
    .filter({ has: p.locator('> summary h3:text-is("Datos específicos")') });
const pestana = (p: Page, nombre: string) => parte(p).getByRole("tab", { name: nombre });
const panel = (p: Page) => parte(p).getByRole("tabpanel");
/** Value of a field, or the whole group. */
const valor = (p: Page, etiqueta: string) =>
  panel(p)
    .locator("dt")
    .getByText(etiqueta, { exact: true })
    .locator("xpath=following-sibling::dd");

const PESTANAS = [
  ["general", "General"],
  ["detalle", "Detalle y descripción"],
  ["motivos", "Motivos"],
  ["aprobacion", "Aprobación del suministrador"],
  ["rac", "RAC"],
  ["autoridad", "Autoridad competente"],
] as const;

type Fila = Record<string, string | number | null>;
/** Solicitudes of these tests, one for each type, which leave the ones of the seed as they are. */
const TIPOS = {
  PC: { id: 9101, tabla: "condor_legacy.tbdatospc" },
  PC_SUB: { id: 9102, tabla: "condor_legacy.tbdatospcsub" },
  CD_CA: { id: 9103, tabla: "condor_legacy.tbdatoscdca" },
  CD_CA_SUB: { id: 9104, tabla: "condor_legacy.tbdatoscdcasub" },
};
type Tipo = keyof typeof TIPOS;
const codigo = (tipo: string) => `${tipo.replaceAll("_", "")}-PRUEBA-9100`;

const insertar = (tabla: string, fila: Fila) => {
  const columnas = Object.keys(fila).join(", ");
  const json = JSON.stringify(fila).replaceAll("'", "''");
  return `INSERT INTO ${tabla} (${columnas})
    SELECT ${columnas} FROM json_populate_record(NULL::${tabla}, '${json}')`;
};
const solicitud = (tipo: string, id: number, cambios: Fila = {}) =>
  insertar("condor_legacy.tbsolicitudes", {
    idsolicitud: id,
    idexpediente: 412,
    tiposolicitud: tipo,
    codigosolicitud: codigo(tipo),
    idestadointerno: 1,
    fechacreacion: "2026-12-01 09:00:00",
    usuariocreacion: "Persona Prueba02",
    revisioncalidadestado: "PENDIENTE",
    ...cambios,
  });
/** Its own text in every text column that the row does not have, so that no two values are the same. */
const rellenar = (tabla: string, id: number) => `DO $$
  DECLARE c record;
  BEGIN
    FOR c IN SELECT column_name AS nombre FROM information_schema.columns
      WHERE format('%I.%I', table_schema, table_name) = '${tabla}'
        AND data_type IN ('text', 'character varying')
    LOOP
      EXECUTE format('UPDATE ${tabla} SET %1$I = %2$L WHERE idsolicitud = ${id} AND %1$I IS NULL',
        c.nombre, 'Prueba de ' || c.nombre);
    END LOOP;
  END $$`;
const FAMILIA_PC: Fila = {
  refcontratoinspeccionoficial: "CIO-PRUEBA-9",
  descripcionmaterialafectado: "Conector de prueba\r\nSegunda línea",
  motivomejorarfiabilidad: -1,
  motivootros: -1,
  motivootrosdetalle: "Unificar los repuestos (datos inventados)",
  incidenciacoste: "Aumentará",
  incidenciaplazo: "no variará",
  incidenciamantenibilidad: -1,
  impactoclasificacion: "MAYOR",
  cambioafectaamaterial: "Material por entregar",
  nombreautoridaddiseno: "Persona Prueba07",
  decisionfinal: "NO APROBADO",
  nombrefirmantefinal: "Persona Prueba06",
};
/** One of the optional signatures has no name: there, «Aplica» is «No». */
const FAMILIA_CDCA: Fila = {
  requieremodificacioncontrato: -1,
  causanc: "Cambio de proveedor\nSegunda línea",
  afectaseguridad: -1,
  afectaapariencia: -1,
  impactocoste: "DISMINUIRÁ",
  clasificacionnc: "MENOR",
  firmaaprobacionrespingenierianombre: "Persona Prueba03",
  firmaaprobacionrespproduccionnombre: "",
  firmaaprobacionrespdisenionombre: "Persona Prueba04",
  decisionfinal: "APROBADO",
};
const completa = (tipo: Tipo, cambios: Fila = {}) => {
  const { id, tabla } = TIPOS[tipo];
  const familia = tipo.startsWith("PC") ? FAMILIA_PC : FAMILIA_CDCA;
  // The only other column that cannot be null, and only there.
  const referencia: Fila = tipo === "PC" ? { refsuministrador: "REF-PRUEBA-9" } : {};
  return [
    insertar(tabla, { idsolicitud: id, ...familia, ...referencia, ...cambios }),
    rellenar(tabla, id),
  ];
};
const borrar = (databaseUrl: string) =>
  ejecutar(
    databaseUrl,
    ...Object.values(TIPOS).map(({ tabla }) => `DELETE FROM ${tabla} WHERE idsolicitud > 9100`),
    "DELETE FROM condor_legacy.tbsolicitudes WHERE idsolicitud > 9100",
  );

const abrirFicha = async (p: Page, url: string, tipo: string, id: number) => {
  await p.goto(`${url}/condor/solicitudes/${id}`);
  await expect(ficha(p).getByRole("heading", { level: 2 })).toHaveText(`Solicitud ${codigo(tipo)}`);
};

for (const [id, tipo, pase, etiquetas, comprobar] of [
  [
    "DE01",
    "PC",
    TECNICO,
    "[CON-009/abrir-datos-especificos] [CON-024/consulta-en-lectura] [CON-025/consulta-en-lectura] [CON-026/consulta-en-lectura] [CON-027/consulta-en-lectura] [CON-028/consulta-en-lectura] [CON-029/consulta-en-lectura]",
    async (p: Page) => {
      await pestana(p, "Motivos").click();
      await expect(valor(p, "(b) Plazo")).toHaveText("No Variará");
      await expect(valor(p, "Mejorar la fiabilidad del Sistema")).toHaveText("Sí");
      await expect(valor(p, "Mejorar la seguridad del personal")).toHaveText("No");
      await expect(valor(p, "Detalle de «Otros»")).toHaveText(/^Unificar los repuestos/);
    },
  ],
  [
    "DE02",
    "PC_SUB",
    CALIDAD,
    "[CON-009/abrir-datos-especificos] [CON-032/consulta-en-lectura] [CON-033/consulta-en-lectura] [CON-034/consulta-en-lectura] [CON-035/consulta-en-lectura] [CON-036/consulta-en-lectura] [CON-037/consulta-en-lectura]",
    async (p: Page) => {
      await pestana(p, "RAC").click();
      await expect(valor(p, "Observaciones del RAC delegador")).toHaveText(
        "Prueba de observacionesracdelegador",
      );
      await expect(valor(p, "Observaciones importadas de Word")).toHaveText(
        "Prueba de observacionesrac",
      );
    },
  ],
  [
    "DE03",
    "CD_CA",
    CALIDAD,
    "[CON-009/abrir-datos-especificos] [CON-039/consulta-en-lectura] [CON-040/consulta-en-lectura] [CON-041/consulta-en-lectura] [CON-042/consulta-en-lectura] [CON-043/consulta-en-lectura] [CON-044/consulta-en-lectura]",
    async (p: Page) => {
      await pestana(p, "Motivos").click();
      await expect(valor(p, "El suministrador es la Autoridad de Diseño")).toHaveText("No");
      await pestana(p, "Aprobación del suministrador").click();
      await expect(valor(p, "Aprobación del responsable de producción")).toHaveText(
        "AplicaNoNombreN/A",
      );
      await expect(valor(p, "Aprobación del responsable del diseño")).toHaveText(
        "AplicaSíNombrePersona Prueba04",
      );
    },
  ],
  [
    "DE04",
    "CD_CA_SUB",
    TECNICO,
    "[CON-009/abrir-datos-especificos] [CON-046/consulta-en-lectura] [CON-047/consulta-en-lectura] [CON-048/consulta-en-lectura] [CON-049/consulta-en-lectura] [CON-050/consulta-en-lectura] [CON-051/consulta-en-lectura]",
    async (p: Page) => {
      await pestana(p, "Motivos").click();
      await expect(valor(p, "El sub-suministrador es la Autoridad de Diseño")).toHaveText("No");
      await pestana(p, "RAC").click();
      await expect(valor(p, "Parte 2 - A cumplimentar por el RAC delegado")).toContainText(
        "Prueba de observacionesrac",
      );
      await expect(valor(p, "Parte 4 - A cumplimentar por el RAC delegador")).toHaveText(
        "ObservacionesPrueba de observacionesracdelegadorNombrePrueba de racnombredelegador",
      );
      await pestana(p, "Aprobación del suministrador").click();
      await expect(valor(p, "Aprobación del responsable de producción")).toHaveText(
        "AplicaNoNombreN/A",
      );
      await expect(valor(p, "Aprobación del responsable del diseño")).toHaveText(
        "AplicaSíNombrePersona Prueba04",
      );
    },
  ],
] as const) {
  test(`${titulo(id)} ${etiquetas}`, async ({
    page: p,
    abrir,
    servidorConBase: { databaseUrl },
  }) => {
    const { url } = await abrir(pase);
    const numero = TIPOS[tipo].id;
    await ejecutar(databaseUrl, solicitud(tipo, numero), ...completa(tipo));
    try {
      const [respuesta] = await Promise.all([
        p.waitForResponse((r) => r.url().endsWith(`/api/solicitudes/${numero}/datos`)),
        abrirFicha(p, url, tipo, numero),
      ]);
      const datos = await respuesta.json();
      await expect(parte(p).getByRole("tab")).toHaveText(PESTANAS.map(([, nombre]) => nombre));
      for (const [clave, nombre] of PESTANAS) {
        await pestana(p, nombre).click();
        await expect(pestana(p, nombre)).toHaveAttribute("aria-selected", "true");
        await expect(panel(p)).toHaveAccessibleName(nombre);
        const valores = Object.values(datos[clave]);
        const textos = valores.filter((v): v is string => typeof v === "string");
        expect(textos.length).toBeGreaterThan(0);
        const visto = (await panel(p).textContent())?.toUpperCase();
        for (const texto of textos) expect(visto).toContain(texto.toUpperCase());
        // Each answer in its own words, besides the texts.
        const respuestas = await panel(p).locator("dd:not(:has(dl))").allTextContents();
        expect(respuestas.filter((r) => r === "Sí")).toHaveLength(
          valores.filter((v) => v === true).length,
        );
        expect(respuestas.filter((r) => r === "No")).toHaveLength(
          valores.filter((v) => v === false).length,
        );
        expect(respuestas).toHaveLength(valores.length);
        await expect(panel(p).locator("input, select, textarea, button")).toHaveCount(0);
        await parte(p).evaluate((e) => e.scrollIntoView());
        await captura(p, id, `-${clave}`);
      }
      await comprobar(p);
    } finally {
      await borrar(databaseUrl);
    }
  });
}

test(`${titulo("DE05")} [CON-009/abrir-datos-especificos]`, async ({
  page: p,
  abrir,
  servidorConBase: { databaseUrl },
}) => {
  const { url } = await abrir(CALIDAD);
  const { id } = TIPOS.PC;
  await ejecutar(databaseUrl, solicitud("PC", id), ...completa("PC"));
  const INICIALES = [
    "General",
    "General",
    "Detalle y descripción",
    "Detalle y descripción",
    "Aprobación del suministrador",
    "RAC",
    "Autoridad competente",
    "Autoridad competente",
    "General",
  ];
  try {
    for (const [i, nombre] of INICIALES.entries()) {
      await ejecutar(
        databaseUrl,
        `UPDATE condor_legacy.tbsolicitudes SET idestadointerno = ${i + 1} WHERE idsolicitud = ${id}`,
      );
      await abrirFicha(p, url, "PC", id);
      await expect(parte(p).getByRole("tab", { selected: true })).toHaveText([nombre]);
      if (i === 5) await captura(p, "DE05");
    }
  } finally {
    await borrar(databaseUrl);
  }
});

test(titulo("DE06"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  await ejecutar(
    databaseUrl,
    ...Object.entries(TIPOS).map(([tipo, { id }]) => solicitud(tipo, id)),
  );
  const PROPUESTAS: [Tipo, string, string][] = [
    ["PC", "Referencia del Suministrador", codigo("PC")],
    ["PC_SUB", "Sub-Suministrador (Nombre y Dirección)", "SUBCONTRATISTA PRUEBA C"],
    ["CD_CA", "Suministrador (Nombre y Dirección)", "SUBCONTRATISTA PRUEBA C"],
    ["CD_CA_SUB", "Suministrador (Nombre y Dirección)", "SUMINISTRADOR PRUEBA A"],
  ];
  try {
    for (const [tipo, etiqueta, propuesta] of PROPUESTAS) {
      await abrirFicha(p, url, tipo, TIPOS[tipo].id);
      await expect(parte(p).locator("summary")).toHaveText("Datos específicos (sin guardar)");
      await expect(parte(p).locator(".note")).toHaveText(
        "Todavía no hay datos guardados. Los valores de «General» son una propuesta que calcula la aplicación. Las demás pestañas están vacías.",
      );
      await expect(valor(p, etiqueta)).toHaveText(propuesta);
      await parte(p).evaluate((e) => e.scrollIntoView());
      await captura(p, "DE06", `-${tipo}`);
      for (const [, nombre] of PESTANAS.slice(1)) {
        await pestana(p, nombre).click();
        const valores = await panel(p).locator("dd:not(:has(dl))").allTextContents();
        expect(valores.filter((v) => !["N/A", "No", "Sin contestar"].includes(v))).toEqual([]);
      }
    }
  } finally {
    await borrar(databaseUrl);
  }
});

test(titulo("DE07"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  const { id } = TIPOS.PC_SUB;
  const LARGO = "ReferenciaDePruebaSinEspacios".repeat(20);
  const PARRAFOS = `<b>Uno</b>\n\n${"Texto largo de prueba. ".repeat(40)}\nFin`;
  const guardado = {
    numplanoespecificacion: LARGO,
    descripcionpropuestacambio: PARRAFOS,
    descripcionmaterialafectado: "",
    incidenciacoste: "Depende del lote",
    impactoclasificacion: null,
  };
  await ejecutar(
    databaseUrl,
    solicitud("PC_SUB", id, { idestadointerno: 3 }),
    ...completa("PC_SUB", guardado),
    `UPDATE ${TIPOS.PC_SUB.tabla} SET impactoclasificacion = NULL WHERE idsolicitud = ${id}`,
  );
  try {
    await abrirFicha(p, url, "PC_SUB", id);
    await expect(valor(p, "Nº de la especificación, del Plano, etc.")).toHaveText(LARGO);
    const descripcion = valor(p, "Descripción de la Propuesta de Cambio");
    expect(await descripcion.textContent()).toBe(PARRAFOS);
    await expect(descripcion).toHaveCSS("white-space", "pre-wrap");
    await expect(valor(p, "Descripción del Material, Elemento o Componente afectado")).toHaveText(
      "N/A",
    );
    expect(await ficha(p).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
    await parte(p).evaluate((e) => e.scrollIntoView());
    await captura(p, "DE07", "-a-largos");
    await pestana(p, "Motivos").click();
    await expect(valor(p, "(a) Coste")).toHaveText(
      "Ninguna opción marcada. Texto guardado: «Depende del lote»",
    );
    await expect(valor(p, "8. Clasificación")).toHaveText("N/A");
    await captura(p, "DE07", "-b-opcion-desconocida");
  } finally {
    await borrar(databaseUrl);
  }
});

test(titulo("DE08"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  const { id } = TIPOS.PC_SUB;
  const rechazada = {
    revisioncalidadestado: "RECHAZADO",
    revisioncalidadcomentarios: "Falta el plano.\nFalta el ensayo.",
  };
  await ejecutar(
    databaseUrl,
    solicitud("PC_SUB", id, { idestadointerno: 3, ...rechazada }),
    ...completa("PC_SUB"),
  );
  const aviso = ficha(p).locator(".note.red");
  try {
    // Each state has its own notice, and never both.
    for (const [estado, texto] of [
      [3, "Falta el plano.\nFalta el ensayo."],
      [4, "Rechazado por Calidad: Falta el plano.\nFalta el ensayo."],
    ] as const) {
      await ejecutar(
        databaseUrl,
        `UPDATE condor_legacy.tbsolicitudes SET idestadointerno = ${estado} WHERE idsolicitud = ${id}`,
      );
      await abrirFicha(p, url, "PC_SUB", id);
      await expect(panel(p)).toBeVisible();
      // In technical development the reason is behind its button, as in the Access.
      const motivo = estado === 3 ? ficha(p).locator(".sol-ventana-cuerpo .sol-texto") : aviso;
      if (estado === 3) await ficha(p).getByText("Ver Motivos Rechazo", { exact: true }).click();
      await expect(aviso).toHaveCount(1);
      if (estado === 3) await expect(aviso).toHaveText("Estado: Esperando cambios del técnico");
      expect(await motivo.textContent()).toBe(texto);
      await expect(parte(p).locator(".note.red")).toHaveCount(estado === 4 ? 1 : 0);
      await motivo.scrollIntoViewIfNeeded();
      await captura(p, "DE08", `-estado-${estado}`);
    }
  } finally {
    await borrar(databaseUrl);
  }
});

test(titulo("DE09"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const puerta = await abrir(CALIDAD);
  await ejecutar(
    databaseUrl,
    solicitud("PC", TIPOS.PC.id),
    ...completa("PC"),
    solicitud("OTRO", 9105),
  );
  const aviso = ficha(p).getByRole("alert");
  const elResto = async () => {
    await expect(ficha(p)).toContainText("NEMO-PRUEBA-412");
    await expect(ficha(p)).toContainText("Completar pestaña 'Datos Generales'");
    await expect(ficha(p)).toContainText("Tiempos por Fase (Acumulado)");
  };
  try {
    puerta.rutaCaida = "/datos";
    await abrirFicha(p, puerta.url, "PC", TIPOS.PC.id);
    await expect(aviso).toHaveText(
      "No se ha podido cargar la parte «Datos específicos». Reintentar",
    );
    await elResto();
    await aviso.scrollIntoViewIfNeeded();
    await captura(p, "DE09", "-a-fallo");
    puerta.rutaCaida = undefined;
    await aviso.getByRole("button", { name: "Reintentar" }).click();
    await expect(aviso).toHaveCount(0);
    await expect(valor(p, "Referencia del Contrato/Inspección Oficial")).toHaveText("CIO-PRUEBA-9");

    await abrirFicha(p, puerta.url, "OTRO", 9105);
    await expect(aviso).toHaveText("No hay datos específicos para este tipo de solicitud.");
    await elResto();
    await aviso.scrollIntoViewIfNeeded();
    await captura(p, "DE09", "-b-tipo-desconocido");
  } finally {
    await borrar(databaseUrl);
  }
});

test(titulo("DE10"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  const { url } = await abrir(CALIDAD);
  await ejecutar(
    databaseUrl,
    solicitud("PC", TIPOS.PC.id, { idestadointerno: 6 }),
    solicitud("PC_SUB", TIPOS.PC_SUB.id),
    ...completa("PC"),
    ...completa("PC_SUB"),
  );
  const activa = async (nombre: string) => {
    await expect(pestana(p, nombre)).toBeFocused();
    await expect(parte(p).getByRole("tab", { selected: true })).toHaveText([nombre]);
    await expect(panel(p)).toHaveAccessibleName(nombre);
  };
  try {
    await abrirFicha(p, url, "PC", TIPOS.PC.id);
    await expect(panel(p)).toBeVisible();
    await parte(p).locator("summary").focus();
    // Only the chosen tab is in the way of Tab; the arrows go through the others.
    await p.keyboard.press("Tab");
    await activa("RAC");
    for (const [tecla, nombre] of [
      ["ArrowRight", "Autoridad competente"],
      ["ArrowRight", "General"],
      ["ArrowLeft", "Autoridad competente"],
      ["Home", "General"],
      ["End", "Autoridad competente"],
      ["ArrowLeft", "RAC"],
    ] as const) {
      await p.keyboard.press(tecla);
      await activa(nombre);
    }
    const contorno = await pestana(p, "RAC").evaluate((e) => getComputedStyle(e).outlineStyle);
    expect(contorno).toBe("solid");
    await captura(p, "DE10", "-a-teclado");
    await p.keyboard.press("Tab");
    await expect(panel(p)).toBeFocused();

    // Another solicitud opens its own tab, and coming back does not keep the one that was chosen.
    await p.keyboard.press("Shift+Tab");
    await p.keyboard.press("Home");
    await activa("General");
    await p
      .getByRole("region", { name: "Resultados" })
      .getByRole("link", { name: codigo("PC_SUB") })
      .click();
    await expect(panel(p)).toContainText("Referencia del Sub-Suministrador");
    await p.goBack();
    await expect(parte(p).getByRole("tab", { selected: true })).toHaveText(["RAC"]);

    // Narrow: folded, until somebody opens it.
    await p.setViewportSize({ width: 360, height: 768 });
    await p.reload();
    await expect(parte(p).locator("summary")).toBeVisible();
    await expect(panel(p)).toBeHidden();
    await parte(p).locator("summary").focus();
    await p.keyboard.press("Enter");
    await expect(panel(p)).toBeVisible();
    await captura(p, "DE10", "-b-estrecho");
  } finally {
    await borrar(databaseUrl);
  }
});

test(titulo("DE11"), async ({ page: p, abrir, servidorConBase: { databaseUrl } }) => {
  test.slow();
  const { url } = await abrir(CALIDAD);
  const tipos = Object.keys(TIPOS) as Tipo[];
  await ejecutar(
    databaseUrl,
    ...tipos.flatMap((tipo) => [solicitud(tipo, TIPOS[tipo].id), ...completa(tipo)]),
  );
  try {
    await p.goto(`${url}/condor/solicitudes`);
    for (const tema of ["Claro", "Oscuro"]) {
      await p.setViewportSize({ width: 1366, height: 768 });
      await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
      await p.getByRole("menuitemradio", { name: tema }).click();
      for (const tipo of tipos) {
        for (const width of [1920, 1366, 1280, 390, 360]) {
          await p.setViewportSize({ width, height: 768 });
          await abrirFicha(p, url, tipo, TIPOS[tipo].id);
          await expect(parte(p)).toBeVisible();
          if (width < 900) await parte(p).locator("summary").click();
          for (const [clave, nombre] of PESTANAS) {
            await pestana(p, nombre).click();
            await sinDesplazamiento(p, width);
            expect(await ficha(p).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
            // All of them in sight, without moving sideways.
            for (const caja of await parte(p).getByRole("tab").all()) {
              const { x = -1, width: ancho = 0 } = (await caja.boundingBox()) ?? {};
              expect(x).toBeGreaterThanOrEqual(0);
              expect(x + ancho).toBeLessThanOrEqual(width);
            }
            if (clave !== "motivos" && clave !== "rac") continue;
            await parte(p).evaluate((e) => e.scrollIntoView());
            await captura(p, "DE11", `-${tema.toLowerCase()}-${width}-${tipo}-${clave}`);
          }
        }
      }
    }
  } finally {
    await borrar(databaseUrl);
  }
});
