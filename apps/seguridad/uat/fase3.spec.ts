import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { captura, testConBase, titulo } from "./ayudas.js";

const panelContexto = (p: Page) =>
  p.getByRole("complementary", { name: "Documentos adjuntos, relaciones y ayuda" });
const columnaDatos = (p: Page) => p.locator(".ficha-principal");
const filtrosRelaciones = (p: Page) =>
  p.getByRole("form", { name: "Filtros de registros con relaciones" });
const listadoRelaciones = (p: Page) =>
  p.getByRole("region", { name: "Listado de registros con relaciones" });
const panelDetalleRelaciones = (p: Page) =>
  p.getByRole("complementary", { name: "Detalle de relaciones" });
const avisoEstado = (p: Page) => p.locator(".aviso-estado");

const dialogoSubirAdjunto = (p: Page) => p.getByRole("dialog", { name: "Subir documento adjunto" });
const dialogoEliminarAdjunto = (p: Page) =>
  p.getByRole("dialog", { name: "Quitar documento adjunto" });
const dialogoAnadirRelacion = (p: Page) => p.getByRole("dialog", { name: "Añadir relación" });
const dialogoEliminarRelacion = (p: Page) => p.getByRole("dialog", { name: "Quitar relación" });
const dialogoEliminarRegistro = (p: Page) => p.getByRole("dialog", { name: /Eliminar registro/ });

function cabecerasBase(confirmarActuar = false): Record<string, string> {
  return {
    "sec-fetch-site": "same-origin",
    ...(confirmarActuar ? { "x-confirmar-actuar": "1" } : {}),
  };
}

async function crearRegistroApi(
  p: Page,
  baseUrl: string,
  idTipo: number,
  cuerpo: Record<string, unknown>,
  confirmarActuar = false,
): Promise<number> {
  const respuesta = await p.request.post(`${baseUrl}/seguridad/api/registros/${idTipo}`, {
    headers: {
      "content-type": "application/json",
      ...cabecerasBase(confirmarActuar),
    },
    data: cuerpo,
  });
  expect(respuesta.status()).toBe(201);
  const ficha = (await respuesta.json()) as { id: number };
  return ficha.id;
}

async function subirAdjuntoApi(
  p: Page,
  baseUrl: string,
  idTipo: number,
  id: number,
  nombreArchivo: string,
  contenido: Buffer,
  confirmarActuar = false,
): Promise<{ id: number; nombreAlmacen: string | null }> {
  const respuesta = await p.request.post(
    `${baseUrl}/seguridad/api/registros/${idTipo}/${id}/adjuntos`,
    {
      headers: {
        "content-type": "application/octet-stream",
        "x-nombre-archivo": encodeURIComponent(nombreArchivo),
        ...cabecerasBase(confirmarActuar),
      },
      data: contenido,
    },
  );
  expect(respuesta.status()).toBe(201);
  return (await respuesta.json()) as { id: number; nombreAlmacen: string | null };
}

async function crearRelacionApi(
  p: Page,
  baseUrl: string,
  idTipoOrigen: number,
  idOrigen: number,
  idTipoDestino: number,
  idRegistroDestino: number,
  confirmarActuar = false,
): Promise<{ idRelacion: number }> {
  const respuesta = await p.request.post(
    `${baseUrl}/seguridad/api/registros/${idTipoOrigen}/${idOrigen}/relaciones`,
    {
      headers: {
        "content-type": "application/json",
        ...cabecerasBase(confirmarActuar),
      },
      data: { idTipoDestino, idRegistroDestino },
    },
  );
  expect(respuesta.status()).toBe(201);
  return (await respuesta.json()) as { idRelacion: number };
}

/** Removes any remaining attachments, relations, and the temporary test record itself. */
async function limpiarDependenciasYRegistroApi(
  p: Page,
  baseUrl: string,
  idTipo: number,
  id: number | undefined,
  confirmarActuar = false,
): Promise<void> {
  if (id === undefined) return;
  const cabeceras = cabecerasBase(confirmarActuar);

  const fichaRes = await p.request.get(`${baseUrl}/seguridad/api/registros/${idTipo}/${id}`);
  if (fichaRes.status() === 200) {
    const ficha = (await fichaRes.json()) as {
      adjuntos?: Array<{ id: number }>;
      relaciones?: Array<{ idRelacion: number }>;
    };
    for (const adj of ficha.adjuntos ?? []) {
      const delAdj = await p.request.delete(
        `${baseUrl}/seguridad/api/registros/${idTipo}/${id}/adjuntos/${adj.id}`,
        { headers: cabeceras },
      );
      expect([204, 404]).toContain(delAdj.status());
    }
    for (const rel of ficha.relaciones ?? []) {
      const delRel = await p.request.delete(
        `${baseUrl}/seguridad/api/registros/${idTipo}/${id}/relaciones/${rel.idRelacion}`,
        { headers: cabeceras },
      );
      expect([204, 404]).toContain(delRel.status());
    }
  }

  const delReg = await p.request.delete(`${baseUrl}/seguridad/api/registros/${idTipo}/${id}`, {
    headers: cabeceras,
  });
  expect([204, 404]).toContain(delReg.status());
}

async function activarModoOscuro(p: Page): Promise<void> {
  await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
  await p.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
}

const activarTema = (p: Page, tema: "claro" | "oscuro") =>
  p.evaluate((valor) => {
    document.documentElement.dataset.tema = valor;
  }, tema);

testConBase(titulo("FA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  let nuevoId: number | undefined;
  const contenidoPdf = Buffer.from("%PDF-1.4\nPrueba UAT Fase 3\n%%EOF\n", "utf8");
  const nombreArchivo = "prueba-fase3-adjunto.pdf";

  try {
    nuevoId = await crearRegistroApi(p, url, 18, {
      asunto: "Prueba UAT subida adjunto 2026",
      fecha: "2026-04-21",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
      notas: "Registro sintético para probar subida y descarga de adjunto.",
      camposEspecificos: { referenciacertificado: "CRT-UAT-FA01" },
    });

    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/seguridad/registros/18/${nuevoId}`);
    await expect(
      p.getByRole("heading", { name: `#${nuevoId} · Prueba UAT subida adjunto 2026`, level: 1 }),
    ).toBeVisible();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (0)");

    // Open upload modal from left context panel and select synthetic PDF buffer.
    await panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }).click();
    const modal = dialogoSubirAdjunto(p);
    await expect(modal).toBeVisible();
    await modal.locator('input[type="file"]').setInputFiles({
      name: nombreArchivo,
      mimeType: "application/pdf",
      buffer: contenidoPdf,
    });
    await expect(modal.locator(".archivo-seleccionado-nombre")).toHaveText(nombreArchivo);
    await captura(p, "FA01", "-modal-claro");

    // Submit upload and verify HTTP 201 and canonical storage code `<IDTipo>_<IDAdjunto>.pdf`.
    const [respuestaSubida] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === `/seguridad/api/registros/18/${nuevoId}/adjuntos`,
      ),
      modal.getByRole("button", { name: "Subir adjunto", exact: true }).click(),
    ]);
    expect(respuestaSubida.status()).toBe(201);
    const adjuntoCreado = (await respuestaSubida.json()) as {
      id: number;
      nombreAlmacen: string | null;
    };
    const codigoEsperado = `18_${String(adjuntoCreado.id).padStart(5, "0")}.pdf`;
    expect(adjuntoCreado.nombreAlmacen).toBe(codigoEsperado);

    await expect(modal).toHaveCount(0);
    await expect(avisoEstado(p)).toContainText("Documento adjunto subido correctamente.");
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");

    const itemAdjunto = panelContexto(p).locator(".ficha-adjunto-item", {
      hasText: nombreArchivo,
    });
    await expect(itemAdjunto).toBeVisible();
    await expect(itemAdjunto.locator(".ficha-codigo-archivo")).toHaveText(codigoEsperado);
    await captura(p, "FA01");

    // Download the uploaded attachment and verify downloaded bytes match uploaded bytes exactly.
    const [descarga] = await Promise.all([
      p.waitForEvent("download"),
      itemAdjunto.getByRole("link", { name: "Descargar" }).click(),
    ]);
    expect(descarga.suggestedFilename()).toBe(nombreArchivo);
    const rutaDescarga = await descarga.path();
    expect(rutaDescarga).toBeTruthy();
    const bytesDescargados = readFileSync(rutaDescarga as string);
    expect(bytesDescargados.equals(contenidoPdf)).toBe(true);

    // Re-open upload modal with the same filename: it says so and cannot be uploaded; the server rejects it too.
    await panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }).click();
    await expect(modal).toBeVisible();
    await modal.locator('input[type="file"]').setInputFiles({
      name: nombreArchivo,
      mimeType: "application/pdf",
      buffer: contenidoPdf,
    });
    await expect(modal.getByRole("listitem")).toContainText(
      "Ya existe un archivo adjunto con el mismo nombre en este registro.",
    );
    await expect(modal.getByRole("button", { name: "Subir adjunto", exact: true })).toBeDisabled();
    const respuestaDuplicado = await p.request.post(
      `${url}/seguridad/api/registros/18/${nuevoId}/adjuntos`,
      {
        headers: {
          "content-type": "application/octet-stream",
          "x-nombre-archivo": encodeURIComponent(nombreArchivo),
          ...cabecerasBase(),
        },
        data: contenidoPdf,
      },
    );
    expect(respuestaDuplicado.status()).toBe(409);
    expect(await respuestaDuplicado.json()).toEqual({
      error: "Ya existe un archivo adjunto con el mismo nombre en este registro.",
      codigo: "adjunto_duplicado",
    });
    await p.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);

    // Verify upload modal renders cleanly in dark mode without horizontal overflow.
    await activarModoOscuro(p);
    await panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }).click();
    await expect(modal).toBeVisible();
    await modal.locator('input[type="file"]').setInputFiles({
      name: "prueba-fase3-oscuro.pdf",
      mimeType: "application/pdf",
      buffer: contenidoPdf,
    });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
    await captura(p, "FA01", "-modal-oscuro");
    await p.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
  } finally {
    await limpiarDependenciasYRegistroApi(p, url, 18, nuevoId);
  }
});

testConBase(titulo("FA02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  let nuevoId: number | undefined;
  const nombreArchivo = "prueba-fase3-quitar.pdf";
  const contenidoPdf = Buffer.from("%PDF-1.4\nAdjunto temporal para quitar\n%%EOF\n", "utf8");

  try {
    nuevoId = await crearRegistroApi(p, url, 18, {
      asunto: "Prueba UAT quitar adjunto y baja 2026",
      fecha: "2026-04-22",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
      notas: "Registro temporal con un adjunto.",
      camposEspecificos: { referenciacertificado: "CRT-UAT-FA02" },
    });
    const adjunto = await subirAdjuntoApi(p, url, 18, nuevoId, nombreArchivo, contenidoPdf);

    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/seguridad/registros/18/${nuevoId}`);
    await expect(
      p.getByRole("heading", {
        name: `#${nuevoId} · Prueba UAT quitar adjunto y baja 2026`,
        level: 1,
      }),
    ).toBeVisible();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");

    // Remove the attachment from the left panel via the confirmation modal.
    const itemAdjunto = panelContexto(p).locator(".ficha-adjunto-item", {
      hasText: nombreArchivo,
    });
    await itemAdjunto.getByRole("button", { name: `Quitar adjunto ${nombreArchivo}` }).click();
    const modalQuitar = dialogoEliminarAdjunto(p);
    await expect(modalQuitar).toBeVisible();
    await expect(modalQuitar).toContainText(nombreArchivo);
    await expect(modalQuitar.getByRole("alert")).toContainText("Esta acción es irreversible.");
    await captura(p, "FA02", "-modal");

    const [respuestaEliminarAdjunto] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "DELETE" &&
          new URL(r.url()).pathname ===
            `/seguridad/api/registros/18/${nuevoId}/adjuntos/${adjunto.id}`,
      ),
      modalQuitar.getByRole("button", { name: "Eliminar adjunto", exact: true }).click(),
    ]);
    expect(respuestaEliminarAdjunto.status()).toBe(204);

    await expect(modalQuitar).toHaveCount(0);
    await expect(avisoEstado(p)).toContainText("Documento adjunto eliminado correctamente.");
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (0)");
    await expect(panelContexto(p)).toContainText("Este registro no tiene documentos adjuntos.");
    await captura(p, "FA02");

    // Without attachments or relations, the confirmation only speaks of the record.
    await p.getByRole("button", { name: "Eliminar", exact: true }).click();
    const modalConfirmar = dialogoEliminarRegistro(p);
    await expect(modalConfirmar).toBeVisible();
    await expect(modalConfirmar.getByRole("alert")).not.toContainText("también");
    const botonDefinitivo = modalConfirmar.getByRole("button", {
      name: "Eliminar definitivamente",
      exact: true,
    });
    await expect(botonDefinitivo).toBeEnabled();

    const [respuestaBaja] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "DELETE" &&
          new URL(r.url()).pathname === `/seguridad/api/registros/18/${nuevoId}`,
      ),
      botonDefinitivo.click(),
    ]);
    expect(respuestaBaja.status()).toBe(204);
    await expect(p).toHaveURL(/\/seguridad\/buscador\?tipo=18$/);
    await expect(avisoEstado(p)).toContainText("Registro eliminado correctamente.");
    nuevoId = undefined;
  } finally {
    await limpiarDependenciasYRegistroApi(p, url, 18, nuevoId);
  }
});

testConBase(titulo("FA03"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  let nuevoId: number | undefined;

  try {
    nuevoId = await crearRegistroApi(p, url, 18, {
      asunto: "Prueba UAT relacion ficha 2026",
      fecha: "2026-04-23",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
      notas: "Registro temporal para añadir relación desde el panel izquierdo.",
      camposEspecificos: { referenciacertificado: "CRT-UAT-FA03" },
    });

    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/seguridad/registros/18/${nuevoId}`);
    await expect(
      p.getByRole("heading", { name: `#${nuevoId} · Prueba UAT relacion ficha 2026`, level: 1 }),
    ).toBeVisible();
    await expect(panelContexto(p)).toContainText("Registros relacionados (0)");

    // Open relation search modal from left context panel and search for seeded 13/1.
    await panelContexto(p).getByRole("button", { name: "Añadir relación", exact: true }).click();
    const modal = dialogoAnadirRelacion(p);
    await expect(modal).toBeVisible();

    await modal.getByLabel(/^Tipo de registro/).selectOption("13");
    await modal.getByLabel(/^Buscar registro/).fill("Oficio de entrada prueba 01");
    await modal.getByRole("button", { name: "Buscar", exact: true }).click();

    const candidato = modal.locator(".relacion-candidato-item", {
      hasText: "#1 · Oficio de entrada prueba 01",
    });
    await expect(candidato).toBeVisible();
    await captura(p, "FA03", "-modal");

    // Link candidate (POST -> 201) and verify it appears in the left panel.
    const [respuestaVincular] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === `/seguridad/api/registros/18/${nuevoId}/relaciones`,
      ),
      candidato.getByRole("button", { name: "Vincular", exact: true }).click(),
    ]);
    expect(respuestaVincular.status()).toBe(201);

    await expect(modal).toHaveCount(0);
    await expect(avisoEstado(p)).toContainText("Relación añadida correctamente.");
    await expect(panelContexto(p)).toContainText("Registros relacionados (1)");
    const enlaceRelacion = panelContexto(p).locator('a[href="/seguridad/registros/13/1"]');
    await expect(enlaceRelacion).toBeVisible();
    await expect(enlaceRelacion).toContainText("Correspondencia");
    await expect(enlaceRelacion).toContainText("#1 · Oficio de entrada prueba 01");
    await captura(p, "FA03");

    // Reload and verify the relation persisted in PostgreSQL.
    await p.reload();
    await expect(panelContexto(p)).toContainText("Registros relacionados (1)");
    await expect(panelContexto(p).locator('a[href="/seguridad/registros/13/1"]')).toBeVisible();

    // Re-open modal and verify 13/1 is marked "Ya relacionado" (duplicate blocked in UI & API).
    await panelContexto(p).getByRole("button", { name: "Añadir relación", exact: true }).click();
    await expect(modal).toBeVisible();
    await modal.getByLabel(/^Tipo de registro/).selectOption("13");
    await modal.getByLabel(/^Buscar registro/).fill("Oficio de entrada prueba 01");
    await modal.getByRole("button", { name: "Buscar", exact: true }).click();

    const candidatoVinculado = modal.locator(".relacion-candidato-item", {
      hasText: "#1 · Oficio de entrada prueba 01",
    });
    await expect(candidatoVinculado).toBeVisible();
    await expect(candidatoVinculado.locator(".pill-lectura")).toHaveText("Ya relacionado");
    await expect(
      candidatoVinculado.getByRole("button", { name: "Vincular", exact: true }),
    ).toHaveCount(0);

    const respuestaDuplicada = await p.request.post(
      `${url}/seguridad/api/registros/18/${nuevoId}/relaciones`,
      {
        headers: {
          "content-type": "application/json",
          ...cabecerasBase(),
        },
        data: { idTipoDestino: 13, idRegistroDestino: 1 },
      },
    );
    expect(respuestaDuplicada.status()).toBe(409);
    const cuerpoDuplicada = (await respuestaDuplicada.json()) as { codigo?: string };
    expect(cuerpoDuplicada.codigo).toBe("relacion_duplicada");

    await p.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
  } finally {
    await limpiarDependenciasYRegistroApi(p, url, 18, nuevoId);
  }
});

testConBase(titulo("FA04"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  let nuevoId: number | undefined;

  try {
    nuevoId = await crearRegistroApi(p, url, 18, {
      asunto: "Prueba UAT vista relaciones 2026",
      fecha: "2026-04-24",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
      notas: "Registro temporal para probar añadir y quitar relación en /relaciones.",
      camposEspecificos: { referenciacertificado: "CRT-UAT-FA04" },
    });
    const relInicial = await crearRelacionApi(p, url, 18, nuevoId, 13, 1);

    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/seguridad/relaciones`);
    await expect(
      p.getByRole("heading", { name: "Registros con relaciones", level: 1 }),
    ).toBeVisible();

    // Filter split view to our temporary record and select it.
    await p.locator("#relaciones-q").fill("Prueba UAT vista relaciones 2026");
    await filtrosRelaciones(p).getByRole("button", { name: "Filtrar", exact: true }).click();
    await expect(listadoRelaciones(p).locator("tbody tr")).toHaveCount(1);
    await listadoRelaciones(p)
      .getByRole("button", { name: new RegExp(`Ver relaciones del registro ${nuevoId} de`) })
      .click();

    const detalle = panelDetalleRelaciones(p);
    await expect(detalle.getByRole("heading", { level: 2 })).toContainText(
      `#${nuevoId} · Prueba UAT vista relaciones 2026`,
    );
    await expect(detalle).toContainText("Registros relacionados (1)");
    const botonAnadir = detalle.getByRole("button", { name: "Añadir relación", exact: true });
    await expect(botonAnadir).toBeVisible();
    const botonQuitarCorrespondencia = detalle.getByRole("button", {
      name: "Quitar relación con Correspondencia #1",
    });
    await expect(botonQuitarCorrespondencia).toBeVisible();

    // The seeded Certificados #1 has the number of the related Correspondencia #1: rejected, as in the legacy.
    // Then add Certificados #2 directly from PanelDetalleRelaciones.
    await botonAnadir.click();
    const modalAnadir = dialogoAnadirRelacion(p);
    await expect(modalAnadir).toBeVisible();
    await modalAnadir.getByLabel(/^Tipo de registro/).selectOption("18");
    await modalAnadir
      .getByLabel(/^Buscar registro/)
      .fill("Certificado seguridad sistema prueba 01");
    await modalAnadir.getByRole("button", { name: "Buscar", exact: true }).click();

    const candidato = modalAnadir.locator(".relacion-candidato-item", {
      hasText: "#1 · Certificado seguridad sistema prueba 01",
    });
    await expect(candidato).toBeVisible();
    await candidato.getByRole("button", { name: "Vincular", exact: true }).click();
    await expect(modalAnadir.getByRole("alert")).toContainText("también es el n.º 1");
    await captura(p, "FA04", "-mismo-numero");

    await modalAnadir.getByLabel(/^Buscar registro/).fill("Certificado conformidad prueba 02");
    await modalAnadir.getByRole("button", { name: "Buscar", exact: true }).click();
    const segundo = modalAnadir.locator(".relacion-candidato-item", {
      hasText: "#2 · Certificado conformidad prueba 02",
    });
    await expect(segundo).toBeVisible();

    const [respuestaAnadir] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === `/seguridad/api/registros/18/${nuevoId}/relaciones`,
      ),
      segundo.getByRole("button", { name: "Vincular", exact: true }).click(),
    ]);
    expect(respuestaAnadir.status()).toBe(201);
    const relAnadida = (await respuestaAnadir.json()) as { idRelacion: number };

    await expect(modalAnadir).toHaveCount(0);
    await expect(avisoEstado(p)).toContainText("Relación añadida correctamente.");
    await expect(detalle).toContainText("Registros relacionados (2)");
    await expect(detalle.locator('a[href="/seguridad/registros/18/2"]')).toBeVisible();
    await captura(p, "FA04", "-relaciones");

    // Remove the newly added relation via UI (DELETE -> 204).
    await detalle.getByRole("button", { name: "Quitar relación con Certificados #2" }).click();
    const modalQuitar = dialogoEliminarRelacion(p);
    await expect(modalQuitar).toBeVisible();
    const [respuestaQuitarSegunda] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "DELETE" &&
          new URL(r.url()).pathname ===
            `/seguridad/api/registros/18/${nuevoId}/relaciones/${relAnadida.idRelacion}`,
      ),
      modalQuitar.getByRole("button", { name: "Quitar relación", exact: true }).click(),
    ]);
    expect(respuestaQuitarSegunda.status()).toBe(204);
    await expect(modalQuitar).toHaveCount(0);
    await expect(avisoEstado(p)).toContainText("Relación eliminada correctamente.");
    await expect(detalle).toContainText("Registros relacionados (1)");

    // Remove the initial relation to 13/1 via UI as well (DELETE -> 204).
    await botonQuitarCorrespondencia.click();
    await expect(modalQuitar).toBeVisible();
    const [respuestaQuitarInicial] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "DELETE" &&
          new URL(r.url()).pathname ===
            `/seguridad/api/registros/18/${nuevoId}/relaciones/${relInicial.idRelacion}`,
      ),
      modalQuitar.getByRole("button", { name: "Quitar relación", exact: true }).click(),
    ]);
    expect(respuestaQuitarInicial.status()).toBe(204);
    await expect(modalQuitar).toHaveCount(0);
    await expect(avisoEstado(p)).toContainText("Relación eliminada correctamente.");
    await expect(detalle).toContainText("Registros relacionados (0)");
    await expect(detalle).toContainText(
      "No hay registros relacionados visibles para este registro.",
    );
    await captura(p, "FA04");
  } finally {
    await limpiarDependenciasYRegistroApi(p, url, 18, nuevoId);
  }
});

testConBase(titulo("FA05"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });

  // Seeded record 5/1 has both an attachment (consulta-buzon-01.pdf) and a relation (13/1).
  await p.goto(`${url}/seguridad/registros/5/1`);
  await expect(
    p.getByRole("heading", {
      name: "#1 · Consulta buzón seguridad industrial prueba 01",
      level: 1,
    }),
  ).toBeVisible();

  await expect(panelContexto(p)).toBeVisible();
  await expect(columnaDatos(p)).toBeVisible();
  await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");
  await expect(panelContexto(p)).toContainText("Registros relacionados (1)");
  await expect(
    panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }),
  ).toBeVisible();
  await expect(
    panelContexto(p).getByRole("button", { name: "Añadir relación", exact: true }),
  ).toBeVisible();
  await expect(
    panelContexto(p).getByRole("button", { name: "Quitar adjunto consulta-buzon-01.pdf" }),
  ).toBeVisible();
  await expect(
    panelContexto(p).getByRole("button", { name: "Quitar relación con Correspondencia #1" }),
  ).toBeVisible();

  // Verify Option A desktop geometry: PanelContextoFicha stays strictly left of DatosFicha.
  const boxContexto = await panelContexto(p).boundingBox();
  const boxDerecha = await columnaDatos(p).boundingBox();
  expect(boxContexto).not.toBeNull();
  expect(boxDerecha).not.toBeNull();
  expect((boxContexto as { x: number }).x).toBeLessThan((boxDerecha as { x: number }).x);
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
  await captura(p, "FA05");

  // Switch to dark mode on desktop and verify zero horizontal overflow.
  await activarModoOscuro(p);
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
  await captura(p, "FA05", "-oscuro");

  // Switch to 390 px mobile viewport in dark mode and verify zero horizontal overflow.
  await p.setViewportSize({ width: 390, height: 844 });
  await expect(
    panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }),
  ).toBeVisible();
  await expect(
    panelContexto(p).getByRole("button", { name: "Añadir relación", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await captura(p, "FA05", "-movil");
});

testConBase(titulo("FA06"), async ({ page: p, abrir }) => {
  await p.setViewportSize({ width: 1366, height: 768 });

  // Part A: Impersonation "ver" mode hides all Phase-3 write controls and rejects writes with 403.
  const puertaVer = await abrir({
    cambios: {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo: "ver" },
    },
  });

  await p.goto(`${puertaVer.url}/seguridad/registros/5/1`);
  await expect(
    p.getByRole("heading", {
      name: "#1 · Consulta buzón seguridad industrial prueba 01",
      level: 1,
    }),
  ).toBeVisible();
  await expect(p.locator(".pill-lectura")).toHaveText("Solo lectura (viendo como otra persona)");
  await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");
  await expect(panelContexto(p)).toContainText("Registros relacionados (1)");
  await expect(
    panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }),
  ).toHaveCount(0);
  await expect(
    panelContexto(p).getByRole("button", { name: "Añadir relación", exact: true }),
  ).toHaveCount(0);
  await expect(panelContexto(p).getByRole("button", { name: /^Quitar/ })).toHaveCount(0);
  await captura(p, "FA06", "-ver");

  // Also verify /relaciones detail panel hides Phase-3 write controls in "ver" mode.
  await p.goto(`${puertaVer.url}/seguridad/relaciones`);
  await expect(listadoRelaciones(p).locator("tbody tr")).toHaveCount(8);
  await listadoRelaciones(p)
    .getByRole("button", { name: /Ver relaciones del registro 1 de Correspondencia/ })
    .click();
  await expect(panelDetalleRelaciones(p)).toContainText("Registros relacionados (1)");
  await expect(
    panelDetalleRelaciones(p).getByRole("button", { name: "Añadir relación", exact: true }),
  ).toHaveCount(0);
  await expect(panelDetalleRelaciones(p).getByRole("button", { name: /^Quitar/ })).toHaveCount(0);

  // Verify API POST and DELETE endpoints return 403 in "ver" mode.
  const pdfVer = Buffer.from("%PDF-1.4\nIntento modo ver\n%%EOF\n", "utf8");
  const verPostRel = await p.request.post(
    `${puertaVer.url}/seguridad/api/registros/5/1/relaciones`,
    {
      headers: { "content-type": "application/json", ...cabecerasBase() },
      data: { idTipoDestino: 18, idRegistroDestino: 1 },
    },
  );
  expect(verPostRel.status()).toBe(403);

  const verDelRel = await p.request.delete(
    `${puertaVer.url}/seguridad/api/registros/5/1/relaciones/2`,
    { headers: cabecerasBase() },
  );
  expect(verDelRel.status()).toBe(403);

  const verPostAdj = await p.request.post(`${puertaVer.url}/seguridad/api/registros/5/1/adjuntos`, {
    headers: {
      "content-type": "application/octet-stream",
      "x-nombre-archivo": encodeURIComponent("intento-ver.pdf"),
      ...cabecerasBase(),
    },
    data: pdfVer,
  });
  expect(verPostAdj.status()).toBe(403);

  const verDelAdj = await p.request.delete(
    `${puertaVer.url}/seguridad/api/registros/5/1/adjuntos/2`,
    { headers: cabecerasBase() },
  );
  expect(verDelAdj.status()).toBe(403);

  // Part B: Impersonation "actuar" mode requires explicit confirmation and X-Confirmar-Actuar: 1.
  const puertaActuar = await abrir({
    cambios: {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo: "actuar" },
    },
  });

  let nuevoId: number | undefined;
  const nombreActuar = "prueba-fase3-actuar.pdf";
  const pdfActuar = Buffer.from("%PDF-1.4\nPrueba UAT Fase 3 modo actuar\n%%EOF\n", "utf8");

  try {
    nuevoId = await crearRegistroApi(
      p,
      puertaActuar.url,
      18,
      {
        asunto: "Prueba UAT fase 3 actuar 2026",
        fecha: "2026-04-25",
        juridicas: { tde: true, tme: false, tsol: false, tis: false },
        notas: "Registro temporal para suplantación en modo actuar.",
        camposEspecificos: { referenciacertificado: "CRT-UAT-FA06" },
      },
      true,
    );

    // Unconfirmed API writes in actuar mode must be rejected with 428.
    const sinConfirmarRel = await p.request.post(
      `${puertaActuar.url}/seguridad/api/registros/18/${nuevoId}/relaciones`,
      {
        headers: { "content-type": "application/json", ...cabecerasBase() },
        data: { idTipoDestino: 13, idRegistroDestino: 1 },
      },
    );
    expect(sinConfirmarRel.status()).toBe(428);

    const sinConfirmarAdj = await p.request.post(
      `${puertaActuar.url}/seguridad/api/registros/18/${nuevoId}/adjuntos`,
      {
        headers: {
          "content-type": "application/octet-stream",
          "x-nombre-archivo": encodeURIComponent(nombreActuar),
          ...cabecerasBase(),
        },
        data: pdfActuar,
      },
    );
    expect(sinConfirmarAdj.status()).toBe(428);

    await p.goto(`${puertaActuar.url}/seguridad/registros/18/${nuevoId}`);
    await expect(
      p.getByRole("heading", { name: `#${nuevoId} · Prueba UAT fase 3 actuar 2026`, level: 1 }),
    ).toBeVisible();

    // Upload attachment in actuar mode: requires confirmation checkbox and X-Confirmar-Actuar: 1.
    await panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }).click();
    const modalAdj = dialogoSubirAdjunto(p);
    await expect(modalAdj).toBeVisible();
    await modalAdj.locator('input[type="file"]').setInputFiles({
      name: nombreActuar,
      mimeType: "application/pdf",
      buffer: pdfActuar,
    });

    const botonSubir = modalAdj.getByRole("button", { name: "Subir adjunto", exact: true });
    await expect(botonSubir).toBeDisabled();
    await modalAdj
      .getByRole("checkbox", {
        name: /Confirmo que deseo adjuntar este archivo actuando en nombre de/,
      })
      .check();
    await expect(botonSubir).toBeEnabled();
    await captura(p, "FA06", "-actuar");

    const [respuestaAdj] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === `/seguridad/api/registros/18/${nuevoId}/adjuntos`,
      ),
      botonSubir.click(),
    ]);
    expect(respuestaAdj.request().headers()["x-confirmar-actuar"]).toBe("1");
    expect(respuestaAdj.status()).toBe(201);
    await expect(modalAdj).toHaveCount(0);
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");

    // Add relation in actuar mode: requires confirmation checkbox and X-Confirmar-Actuar: 1.
    await panelContexto(p).getByRole("button", { name: "Añadir relación", exact: true }).click();
    const modalRel = dialogoAnadirRelacion(p);
    await expect(modalRel).toBeVisible();
    await modalRel.getByLabel(/^Tipo de registro/).selectOption("13");
    await modalRel.getByLabel(/^Buscar registro/).fill("Oficio de entrada prueba 01");
    await modalRel.getByRole("button", { name: "Buscar", exact: true }).click();

    const candidato = modalRel.locator(".relacion-candidato-item", {
      hasText: "#1 · Oficio de entrada prueba 01",
    });
    await expect(candidato).toBeVisible();
    const botonVincular = candidato.getByRole("button", { name: "Vincular", exact: true });
    await expect(botonVincular).toBeDisabled();

    await modalRel
      .getByRole("checkbox", {
        name: /Confirmo que deseo añadir esta relación actuando en nombre de/,
      })
      .check();
    await expect(botonVincular).toBeEnabled();

    const [respuestaRel] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === `/seguridad/api/registros/18/${nuevoId}/relaciones`,
      ),
      botonVincular.click(),
    ]);
    expect(respuestaRel.request().headers()["x-confirmar-actuar"]).toBe("1");
    expect(respuestaRel.status()).toBe(201);
    await expect(modalRel).toHaveCount(0);
    await expect(panelContexto(p)).toContainText("Registros relacionados (1)");
    await captura(p, "FA06");

    // Clean up both attachment and relation through the actuar UI confirmation flows.
    await panelContexto(p)
      .getByRole("button", { name: `Quitar adjunto ${nombreActuar}` })
      .click();
    const modalDelAdj = dialogoEliminarAdjunto(p);
    await expect(modalDelAdj).toBeVisible();
    const botonDelAdj = modalDelAdj.getByRole("button", { name: "Eliminar adjunto", exact: true });
    await expect(botonDelAdj).toBeDisabled();
    await modalDelAdj
      .getByRole("checkbox", {
        name: /Confirmo que deseo eliminar este documento adjunto actuando en nombre de/,
      })
      .check();
    await expect(botonDelAdj).toBeEnabled();

    const [resDelAdj] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "DELETE" &&
          new URL(r.url()).pathname.startsWith(`/seguridad/api/registros/18/${nuevoId}/adjuntos/`),
      ),
      botonDelAdj.click(),
    ]);
    expect(resDelAdj.request().headers()["x-confirmar-actuar"]).toBe("1");
    expect(resDelAdj.status()).toBe(204);
    await expect(modalDelAdj).toHaveCount(0);

    await panelContexto(p)
      .getByRole("button", { name: "Quitar relación con Correspondencia #1" })
      .click();
    const modalDelRel = dialogoEliminarRelacion(p);
    await expect(modalDelRel).toBeVisible();
    const botonDelRel = modalDelRel.getByRole("button", { name: "Quitar relación", exact: true });
    await expect(botonDelRel).toBeDisabled();
    await modalDelRel
      .getByRole("checkbox", {
        name: /Confirmo que deseo quitar esta relación actuando en nombre de/,
      })
      .check();
    await expect(botonDelRel).toBeEnabled();

    const [resDelRel] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "DELETE" &&
          new URL(r.url()).pathname.startsWith(
            `/seguridad/api/registros/18/${nuevoId}/relaciones/`,
          ),
      ),
      botonDelRel.click(),
    ]);
    expect(resDelRel.request().headers()["x-confirmar-actuar"]).toBe("1");
    expect(resDelRel.status()).toBe(204);
    await expect(modalDelRel).toHaveCount(0);
  } finally {
    await limpiarDependenciasYRegistroApi(p, puertaActuar.url, 18, nuevoId, true);
  }
});

testConBase(titulo("FA07"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  const pdf = (name: string, texto = "%PDF-1.4\nPrueba\n%%EOF\n") => ({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(texto),
  });
  let id: number | undefined;
  try {
    id = await crearRegistroApi(p, url, 18, {
      asunto: "Prueba UAT varios adjuntos",
      fecha: "2026-04-26",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
    });
    // The server fails once with one of the files, and does not answer the first one until it is released.
    const enviados: string[] = [];
    let soltar = () => {};
    const retenido = new Promise<void>((sigue) => {
      soltar = sigue;
    });
    await p.route(`**/api/registros/18/${id}/adjuntos`, async (ruta) => {
      const nombre = ruta.request().headers()["x-nombre-archivo"] ?? "";
      enviados.push(nombre);
      if (nombre === "uno.pdf") await retenido;
      if (nombre === "dos.pdf" && enviados.filter((n) => n === nombre).length === 1)
        return ruta.fulfill({ status: 502, json: { error: "Fallo de prueba del almacén." } });
      return ruta.continue();
    });

    await p.goto(`${url}/seguridad/registros/18/${id}`);
    await p.getByRole("link", { name: "Inicio", exact: true }).click();
    await p.evaluate(() => window.history.back());
    await panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }).click();
    const modal = dialogoSubirAdjunto(p);
    const entrada = modal.getByLabel(/Seleccionar archivos/);
    // A regular expression tells apart capital letters; a text does not.
    const fila = (nombre: string) =>
      modal.getByRole("listitem").filter({ hasText: new RegExp(`^${nombre}`) });

    // Chosen in several goes, and dropped: each one with its own reason if it cannot be uploaded.
    await entrada.setInputFiles([pdf("uno.pdf"), pdf("vacio.pdf", ""), pdf("dos.pdf")]);
    await entrada.setInputFiles([pdf("DOS.pdf")]);
    const soltados = await p.evaluateHandle(() => {
      const datos = new DataTransfer();
      datos.items.add(new File([new Uint8Array(50 * 1024 * 1024 + 1)], "grande.pdf"));
      datos.items.add(new File(["Prueba"], "tres.pdf"));
      return datos;
    });
    await modal.locator(".zona-soltar").dispatchEvent("drop", { dataTransfer: soltados });
    await expect(modal.getByRole("listitem")).toHaveCount(6);
    await expect(fila("uno.pdf")).toContainText("En espera");
    await expect(fila("vacio.pdf")).toContainText("El archivo está vacío.");
    await expect(fila("DOS.pdf")).toContainText("Ya ha elegido otro archivo con el mismo nombre.");
    await expect(fila("grande.pdf")).toContainText("tamaño máximo permitido de 50 MB");
    await captura(p, "FA07", "-claro");

    // Removing with the keyboard leaves the focus in the next one.
    const quitar = (nombre: string) =>
      modal.getByRole("button", { name: `Quitar ${nombre}`, exact: true });
    await expect(quitar("vacio.pdf")).toHaveAccessibleDescription("El archivo está vacío.");
    await quitar("DOS.pdf").press("Enter");
    await expect(quitar("grande.pdf")).toBeFocused();
    await p.keyboard.press("Enter");
    await expect(quitar("tres.pdf")).toBeFocused();

    // One fails: the rest go on, and it stays open with what has happened to each one.
    await modal.getByRole("button", { name: "Subir 3 adjuntos", exact: true }).click();
    // Meanwhile nobody leaves: the files still waiting would be lost without a word.
    await expect(fila("uno.pdf")).toContainText("Subiendo…");
    await expect(modal.getByRole("button", { name: "Cancelar", exact: true })).toBeDisabled();
    // Nor with the keyboard, although nothing can be used inside.
    for (const tecla of ["Tab", "Tab", "Shift+Tab", "Shift+Tab"]) {
      await p.keyboard.press(tecla);
      expect(await modal.evaluate((e) => e.contains(document.activeElement))).toBe(true);
    }
    // It holds from the paint after that one on: sooner than any person, but not than this test.
    await p.evaluate(
      () => new Promise((sigue) => requestAnimationFrame(() => requestAnimationFrame(sigue))),
    );
    const direccion = p.url();
    await p.evaluate(
      () =>
        new Promise((sigue) => {
          // Forward, and back again by itself.
          let cambios = 0;
          window.addEventListener("popstate", () => {
            cambios += 1;
            if (cambios === 2) setTimeout(sigue);
          });
          setTimeout(sigue, 2_000);
          window.history.forward();
        }),
    );
    await expect(p).toHaveURL(direccion);
    const [aviso] = await Promise.all([
      p.waitForEvent("dialog"),
      p.evaluate(() => setTimeout(() => window.location.reload())),
    ]);
    expect(aviso.type()).toBe("beforeunload");
    await aviso.dismiss();
    await expect(p).toHaveURL(direccion);
    await expect(modal).toBeVisible();
    soltar();
    await expect(fila("tres.pdf")).toContainText("Subido");
    await expect(fila("uno.pdf")).toContainText("Subido");
    await expect(fila("dos.pdf")).toContainText("Fallo de prueba del almacén.");
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (2)");
    expect(enviados).toEqual(["uno.pdf", "dos.pdf", "tres.pdf"]);
    await p.evaluate(() => {
      document.documentElement.dataset.tema = "oscuro";
    });
    await p.setViewportSize({ width: 390, height: 844 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await captura(p, "FA07", "-oscuro-movil");
    await p.setViewportSize({ width: 1366, height: 768 });

    // Trying again only uploads the one that failed.
    await quitar("vacio.pdf").click();
    await modal.getByRole("button", { name: "Reintentar", exact: true }).click();
    await expect(modal).toHaveCount(0);
    await expect(avisoEstado(p)).toContainText("Se han subido 3 documentos adjuntos.");
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (3)");
    expect(enviados).toEqual(["uno.pdf", "dos.pdf", "tres.pdf", "dos.pdf"]);
    await captura(p, "FA07");
  } finally {
    await limpiarDependenciasYRegistroApi(p, url, 18, id);
  }
});

testConBase(titulo("FA08"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  const creados: Array<[number, number]> = [];
  const crear = async (idTipo: number, asunto: string, tde: boolean) => {
    const id = await crearRegistroApi(p, url, idTipo, {
      asunto,
      fecha: "2026-04-27",
      juridicas: { tde, tme: !tde, tsol: false, tis: false },
    });
    creados.push([idTipo, id]);
    return id;
  };

  try {
    const origen = await crear(18, "Prueba UAT origen de la relación", true);
    const candidatos: number[] = [];
    for (let i = 0; i < 26; i++) candidatos.push(await crear(18, "Prueba UAT candidato", true));
    await crear(18, "Prueba UAT candidato", false);
    await crear(13, "Prueba UAT candidato", true);
    const ultimo = candidatos.at(-1) as number;

    await p.goto(`${url}/seguridad/registros/18/${origen}`);
    await panelContexto(p).getByRole("button", { name: "Añadir relación", exact: true }).click();
    const modal = dialogoAnadirRelacion(p);
    const conteo = modal.getByRole("status");
    const entidades = modal.getByRole("group", { name: "Entidad jurídica" });
    const entidad = (name: string) => entidades.getByRole("radio", { name, exact: true });
    const filas = modal.locator(".relacion-candidato-item");
    const exportar = modal.getByRole("button", { name: "Exportar Excel" });
    await expect(entidad("Todas")).toBeChecked();
    await expect(exportar).toHaveCount(0);

    // One criterion is enough, and they narrow each other: the entity leaves out the records with "No" in it.
    await entidad("TME").check();
    await expect(conteo).toContainText("Mostrando");
    await entidad("Todas").check();
    await expect(filas).toHaveCount(0);
    await modal.getByLabel(/^Buscar registro/).fill("Prueba UAT candidato");
    await modal.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(conteo).toHaveText("Mostrando 1 a 25 de 28 registros");
    await entidad("TdE").check();
    await expect(conteo).toHaveText("Mostrando 1 a 25 de 27 registros");
    await modal.getByLabel(/^Tipo de registro/).selectOption("18");
    await expect(conteo).toHaveText("Mostrando 1 a 25 de 26 registros");
    await captura(p, "FA08", "-claro");

    // With the keyboard: the page stays until the next one arrives, which starts at the top and keeps the focus.
    let soltar = () => {};
    const retenida = new Promise<void>((sigue) => {
      soltar = sigue;
    });
    await p.route("**/api/registros?*pagina=2*", async (ruta) => {
      await retenida;
      await ruta.continue();
    });
    const lista = modal.locator(".relacion-candidatos-contenedor");
    await filas.last().scrollIntoViewIfNeeded();
    expect(await lista.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
    const siguiente = modal.getByRole("button", { name: "Siguiente", exact: true });
    await siguiente.press("Enter");
    await expect(conteo).toHaveText("Buscando registros…");
    await expect(filas).toHaveCount(25);
    soltar();
    await expect(conteo).toHaveText("Mostrando 26 a 26 de 26 registros");
    await expect(filas).toHaveCount(1);
    await expect(filas).toContainText(`#${ultimo} ·`);
    await expect(siguiente).toBeFocused();
    await expect(siguiente).toBeDisabled();
    expect(await lista.evaluate((e) => e.scrollTop)).toBe(0);

    // Another filter starts again at the first page.
    await entidad("Todas").check();
    await expect(conteo).toHaveText("Mostrando 1 a 25 de 27 registros");
    await entidad("TdE").check();
    await expect(conteo).toHaveText("Mostrando 1 a 25 de 26 registros");
    await siguiente.click();
    await expect(filas).toHaveCount(1);

    // The record opens in another tab, and the dialog stays as it was.
    const [pestana] = await Promise.all([
      p.context().waitForEvent("page"),
      filas
        .getByRole("link", { name: `Abrir Certificados #${ultimo} en otra pestaña`, exact: true })
        .click(),
    ]);
    await expect(pestana.getByRole("heading", { level: 1 })).toContainText(`#${ultimo} ·`);
    expect(await pestana.evaluate(() => window.opener)).toBeNull();
    await pestana.close();
    await expect(conteo).toHaveText("Mostrando 26 a 26 de 26 registros");

    // Excel: every result, not only this page; and the reason, if the server does not give it.
    const rutaExcel = "**/api/registros/exportar.xlsx?*";
    await p.route(rutaExcel, (ruta) =>
      ruta.fulfill({ status: 400, json: { error: "Límite de prueba superado." } }),
    );
    await exportar.click();
    await expect(modal.getByRole("alert")).toHaveText("Límite de prueba superado.");
    await p.unroute(rutaExcel);
    const [descarga] = await Promise.all([p.waitForEvent("download"), exportar.click()]);
    await expect(modal.getByRole("alert")).toHaveCount(0);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.readFile(await descarga.path());
    const ids = libro.getWorksheet("Registros")?.getColumn(1).values.slice(2);
    expect(ids).toEqual(candidatos);

    await activarTema(p, "oscuro");
    await p.setViewportSize({ width: 390, height: 844 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await modal.getByRole("button", { name: "Anterior", exact: true }).click();
    await expect(filas).toHaveCount(25);
    await captura(p, "FA08", "-oscuro-movil");
    await siguiente.click();
    await expect(filas).toHaveCount(1);
    await p.setViewportSize({ width: 1366, height: 768 });
    await activarTema(p, "claro");

    // Relate the one of the second page: both records tell which one is the origin.
    await filas.getByRole("button", { name: "Vincular", exact: true }).click();
    await expect(modal).toHaveCount(0);
    const relacionado = panelContexto(p).locator(`a[href="/seguridad/registros/18/${ultimo}"]`);
    await expect(relacionado).toContainText("Vinculado desde este registro, que es el origen");
    await captura(p, "FA08", "-origen");
    await panelContexto(p)
      .getByRole("button", { name: `Quitar relación con Certificados #${ultimo}` })
      .click();
    const quitar = dialogoEliminarRelacion(p);
    await expect(quitar).toContainText("Vinculado desde este registro, que es el origen");
    await p.keyboard.press("Escape");

    await relacionado.click();
    const elOrigenEs = `Vinculado hacia este registro. El origen es Certificados #${origen}`;
    await expect(panelContexto(p)).toContainText(elOrigenEs);
    await panelContexto(p)
      .getByRole("button", { name: `Quitar relación con Certificados #${origen}` })
      .click();
    await expect(quitar).toContainText(elOrigenEs);
    await captura(p, "FA08", "-quitar");
    await quitar.getByRole("button", { name: "Quitar relación", exact: true }).click();
    await expect(panelContexto(p)).toContainText("Registros relacionados (0)");
  } finally {
    for (const [idTipo, id] of creados) await limpiarDependenciasYRegistroApi(p, url, idTipo, id);
  }
});

testConBase(titulo("FA09"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  const contenido = Buffer.from("%PDF-1.4\nPrueba\n%%EOF\n");
  const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: contenido });
  // With the accent apart from its letter: the server stores them together.
  const LLEGA = "lleg\u00f3.pdf".normalize("NFD");
  let id: number | undefined;
  try {
    id = await crearRegistroApi(p, url, 18, {
      asunto: "Prueba UAT adjunto sin respuesta",
      fecha: "2026-04-28",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
    });
    await subirAdjuntoApi(p, url, 18, id, "previo.pdf", contenido);
    // The answer is lost once with each one: with the first, and with the one that the gateway answers, once stored.
    const enviados: string[] = [];
    await p.route(`**/api/registros/18/${id}/adjuntos`, async (ruta) => {
      const nombre = decodeURIComponent(ruta.request().headers()["x-nombre-archivo"] ?? "");
      enviados.push(nombre);
      if (nombre === LLEGA) await ruta.fetch();
      else if (nombre === "puerta.pdf") {
        await ruta.fetch();
        return ruta.fulfill({ status: 502, contentType: "text/html", body: "Bad Gateway" });
      } else if (enviados.filter((n) => n === nombre).length > 1) return ruta.continue();
      return ruta.abort();
    });
    await p.goto(`${url}/seguridad/registros/18/${id}`);
    await panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }).click();
    const modal = dialogoSubirAdjunto(p);
    await modal
      .getByLabel(/Seleccionar archivos/)
      .setInputFiles([pdf(LLEGA), pdf("perdido.pdf"), pdf("previo.pdf"), pdf("puerta.pdf")]);
    await modal.getByRole("button", { name: "Subir 3 adjuntos", exact: true }).click();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (3)");
    const filas = modal.getByRole("listitem");
    for (const llegado of [filas.nth(0), filas.nth(3)]) {
      await expect(llegado).toContainText("· Subido");
      await expect(llegado.locator(".campo-error")).toHaveCount(0);
      await expect(llegado.getByRole("button")).toHaveCount(0);
    }
    await expect(filas.nth(1)).toContainText("Se ha perdido la conexión");
    await expect(filas.nth(2)).toContainText("No se ha subido");
    await expect(filas.nth(2)).toContainText("Ya existe un archivo adjunto con el mismo nombre");
    await captura(p, "FA09");

    await modal.getByRole("button", { name: "Quitar previo.pdf", exact: true }).click();
    await modal.getByRole("button", { name: "Reintentar", exact: true }).click();
    await expect(modal).toHaveCount(0);
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (4)");
    expect(enviados).toEqual([LLEGA, "perdido.pdf", "puerta.pdf", "perdido.pdf"]);
  } finally {
    await limpiarDependenciasYRegistroApi(p, url, 18, id);
  }
});
