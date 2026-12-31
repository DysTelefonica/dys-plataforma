import { expect, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { captura, testConBase, titulo } from "./ayudas.js";

const panelContexto = (p: Page) =>
  p.getByRole("complementary", { name: "Documentos adjuntos, relaciones y ayuda" });
const columnaDatos = (p: Page) => p.locator(".ficha-principal");
const dialogoRegistro = (p: Page) =>
  p.getByRole("dialog", { name: /Nuevo registro de Seguridad|Copiar registro/ });
const dialogoEliminar = (p: Page) => p.getByRole("dialog", { name: /Eliminar registro/ });
const preguntaSalir = (p: Page) =>
  p.getByRole("dialog", { name: "¿Desea guardar los cambios antes de salir?" });
const responder = async (
  p: Page,
  respuesta: "Guardar" | "Salir sin guardar" | "Seguir editando",
) => {
  await preguntaSalir(p).getByRole("button", { name: respuesta, exact: true }).click();
  await expect(preguntaSalir(p)).toHaveCount(0);
};
const avisoEstado = (p: Page) => p.locator(".aviso-estado");

function juridicaCheckbox(contenedor: Locator, etiqueta: "TdE" | "TME" | "TSOL" | "TIS"): Locator {
  return contenedor
    .locator("fieldset.campo-juridicas-grupo")
    .getByRole("checkbox", { name: etiqueta, exact: true });
}

function extraerIdDeUrl(url: string, idTipo: number): number {
  const match = new RegExp(`/seguridad/registros/${idTipo}/(\\d+)$`).exec(new URL(url).pathname);
  expect(match).not.toBeNull();
  return Number(match?.[1]);
}

async function crearRegistroApi(
  p: Page,
  baseUrl: string,
  idTipo: number,
  cuerpo: Record<string, unknown>,
): Promise<number> {
  const respuesta = await p.request.post(`${baseUrl}/seguridad/api/registros/${idTipo}`, {
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
    },
    data: cuerpo,
  });
  expect(respuesta.status()).toBe(201);
  const ficha = (await respuesta.json()) as { id: number };
  return ficha.id;
}

async function borrarRegistroApi(
  p: Page,
  baseUrl: string,
  idTipo: number,
  id: number | undefined,
  confirmarActuar = false,
): Promise<void> {
  if (id === undefined) return;
  const borrar = (recuentos = "") =>
    p.request.delete(`${baseUrl}/seguridad/api/registros/${idTipo}/${id}${recuentos}`, {
      headers: {
        "sec-fetch-site": "same-origin",
        ...(confirmarActuar ? { "x-confirmar-actuar": "1" } : {}),
      },
    });
  let respuesta = await borrar();
  if (respuesta.status() === 409) {
    const { adjuntos, relaciones } = await respuesta.json();
    respuesta = await borrar(`?adjuntos=${adjuntos}&relaciones=${relaciones}`);
  }
  expect([204, 404]).toContain(respuesta.status());
}

async function activarModoOscuro(p: Page): Promise<void> {
  await p.locator("header.top").getByRole("button", { name: /Tema/i }).click();
  await p.getByRole("menuitemradio", { name: "Oscuro" }).click();
  await expect.poll(() => p.evaluate(() => document.documentElement.dataset.tema)).toBe("oscuro");
}

testConBase(titulo("ES01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  let nuevoId: number | undefined;
  try {
    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/seguridad/buscador`);
    await expect(p.getByRole("heading", { name: "Buscador unificado", level: 1 })).toBeVisible();

    // Open create modal from unified search header.
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    const modal = dialogoRegistro(p);
    await expect(modal).toBeVisible();
    await expect(modal.getByRole("heading", { name: "Nuevo registro de Seguridad" })).toBeVisible();

    // Choose type 18 (Certificados) and fill mandatory + specific fields + notes.
    await modal.getByLabel("Tipo de registro").selectOption("18");
    await modal.getByLabel("Asunto").fill("Prueba UAT certificado 2026");
    await modal.getByLabel(/^Fecha\b/).fill("2026-04-15");
    await juridicaCheckbox(modal, "TdE").check();
    await modal.getByLabel("Referencia", { exact: true }).fill("CRT-UAT-2026");
    await modal.getByLabel("Emisor / Autor", { exact: true }).fill("Entidad Prueba UAT");
    await modal.getByLabel("Destinatario", { exact: true }).fill("Seguridad Prueba");
    await modal.getByLabel("Soporte", { exact: true }).fill("Digital");
    await modal.getByLabel("Notas", { exact: true }).fill("Nota sintética de prueba UAT 2026.");

    await captura(p, "ES01", "-modal-claro");

    // Submit and verify HTTP 201, redirect to /registros/18/:nuevoId, and success banner.
    const [respuesta] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/seguridad/api/registros/18",
      ),
      modal.getByRole("button", { name: "Crear registro", exact: true }).click(),
    ]);
    expect(respuesta.status()).toBe(201);

    await expect(p).toHaveURL(/\/seguridad\/registros\/18\/\d+$/);
    nuevoId = extraerIdDeUrl(p.url(), 18);
    await expect(avisoEstado(p)).toContainText("Registro creado correctamente.");
    await expect(
      p.getByRole("heading", { name: `#${nuevoId} · Prueba UAT certificado 2026`, level: 1 }),
    ).toBeVisible();

    await captura(p, "ES01");

    // Reload and verify every created field persisted in PostgreSQL.
    await p.reload();
    await expect(
      p.getByRole("heading", { name: `#${nuevoId} · Prueba UAT certificado 2026`, level: 1 }),
    ).toBeVisible();
    await expect(p.locator(".ficha-cabecera")).toContainText("18 · Certificados");
    await expect(p.locator(".ficha-cabecera")).toContainText("15/04/2026");
    await expect(p.locator(".ficha-cabecera")).toContainText("TdE: Sí");
    await expect(columnaDatos(p)).toContainText("CRT-UAT-2026");
    await expect(columnaDatos(p)).toContainText("Entidad Prueba UAT");
    await expect(columnaDatos(p)).toContainText("Seguridad Prueba");
    await expect(columnaDatos(p)).toContainText("Digital");
    await expect(columnaDatos(p)).toContainText("Nota sintética de prueba UAT 2026.");

    // Verify create modal also renders cleanly in dark mode.
    await p.goto(`${url}/seguridad/buscador`);
    await activarModoOscuro(p);
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    await expect(modal).toBeVisible();
    await modal.getByLabel("Tipo de registro").selectOption("18");
    await expect(modal.getByLabel("Referencia", { exact: true })).toBeVisible();
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
    await captura(p, "ES01", "-modal-oscuro");
    await p.keyboard.press("Escape");
    await responder(p, "Salir sin guardar");
    await expect(modal).toHaveCount(0);
  } finally {
    await borrarRegistroApi(p, url, 18, nuevoId);
  }
});

testConBase(titulo("ES02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  let nuevoId: number | undefined;
  try {
    nuevoId = await crearRegistroApi(p, url, 18, {
      asunto: "Prueba UAT edicion inicial",
      fecha: "2026-04-16",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
      notas: "Notas iniciales antes de editar.",
      camposEspecificos: {
        referenciacertificado: "CRT-UAT-EDIT-01",
        emisorautorcertificado: "Entidad Prueba Inicial",
        soportecertificado: "Papel",
      },
    });

    await p.setViewportSize({ width: 1366, height: 768 });
    await p.goto(`${url}/seguridad/registros/18/${nuevoId}`);
    await expect(
      p.getByRole("heading", { name: `#${nuevoId} · Prueba UAT edicion inicial`, level: 1 }),
    ).toBeVisible();

    // Enter Option A inline edit mode.
    await p.getByRole("button", { name: "Editar", exact: true }).click();
    const bloqueEdicion = p.locator(".ficha-bloque-edicion");
    await expect(bloqueEdicion).toBeVisible();
    await expect(p.locator(".pill-edicion")).toHaveText("Editando registro");
    await expect(p.getByRole("button", { name: "Editar", exact: true })).toBeDisabled();
    await expect(p.getByRole("button", { name: "Copiar registro", exact: true })).toBeDisabled();
    await expect(p.getByRole("button", { name: "Eliminar", exact: true })).toBeDisabled();

    // Verify Option A geometry: left context panel stays strictly to the left of the inline form.
    await expect(panelContexto(p)).toBeVisible();
    const cajaContexto = await panelContexto(p).boundingBox();
    const cajaFormulario = await bloqueEdicion.boundingBox();
    expect(cajaContexto).not.toBeNull();
    expect(cajaFormulario).not.toBeNull();
    expect((cajaContexto as { x: number }).x).toBeLessThan((cajaFormulario as { x: number }).x);
    await captura(p, "ES02", "-claro");

    // Verify inline edit in dark mode without horizontal overflow.
    await activarModoOscuro(p);
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1366);
    await captura(p, "ES02", "-oscuro");

    // Verify inline edit on 390 px mobile viewport without horizontal overflow.
    await p.setViewportSize({ width: 390, height: 844 });
    await expect(bloqueEdicion).toBeVisible();
    await expect
      .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);
    await captura(p, "ES02", "-movil");

    // Restore desktop viewport, modify asunto + specific field + jurídica + notes, and save.
    await p.setViewportSize({ width: 1366, height: 768 });
    await bloqueEdicion.getByLabel("Asunto").fill("Prueba UAT edicion actualizada");
    await juridicaCheckbox(bloqueEdicion, "TME").check();
    await bloqueEdicion.getByLabel("Referencia", { exact: true }).fill("CRT-UAT-EDIT-02");
    await bloqueEdicion.getByLabel("Soporte", { exact: true }).fill("Digital");
    await bloqueEdicion
      .getByLabel("Notas", { exact: true })
      .fill("Notas actualizadas en edición en sitio UAT.");

    const [respuesta] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "PUT" &&
          new URL(r.url()).pathname === `/seguridad/api/registros/18/${nuevoId}`,
      ),
      bloqueEdicion.getByRole("button", { name: "Guardar cambios", exact: true }).click(),
    ]);
    expect(respuesta.status()).toBe(200);

    await expect(bloqueEdicion).toHaveCount(0);
    await expect(avisoEstado(p)).toContainText("Cambios guardados correctamente.");
    await expect(
      p.getByRole("heading", { name: `#${nuevoId} · Prueba UAT edicion actualizada`, level: 1 }),
    ).toBeVisible();

    // Reload and verify updated values persisted cleanly.
    await p.reload();
    await expect(
      p.getByRole("heading", { name: `#${nuevoId} · Prueba UAT edicion actualizada`, level: 1 }),
    ).toBeVisible();
    await expect(p.locator(".ficha-cabecera")).toContainText("TdE: Sí");
    await expect(p.locator(".ficha-cabecera")).toContainText("TME: Sí");
    await expect(columnaDatos(p)).toContainText("CRT-UAT-EDIT-02");
    await expect(columnaDatos(p)).toContainText("Digital");
    await expect(columnaDatos(p)).toContainText("Notas actualizadas en edición en sitio UAT.");
    await captura(p, "ES02");
  } finally {
    await borrarRegistroApi(p, url, 18, nuevoId);
  }
});

testConBase(titulo("ES03"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  let copiaId: number | undefined;
  try {
    await p.setViewportSize({ width: 1366, height: 768 });
    // Seeded record 13/1 has 1 attachment (oficio-entrada-01.pdf) and 1 relation (Buzón TE #1).
    await p.goto(`${url}/seguridad/registros/13/1`);
    await expect(
      p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
    ).toBeVisible();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");
    await expect(panelContexto(p)).toContainText("Registros relacionados (1)");

    await p.getByRole("button", { name: "Copiar registro", exact: true }).click();
    const modal = dialogoRegistro(p);
    await expect(modal).toBeVisible();
    await expect(modal.getByRole("heading", { name: "Copiar registro #1" })).toBeVisible();

    // Verify informative copy notice and exact verbatim subject with NO prefix.
    await expect(
      modal.getByRole("status").filter({ hasText: "Se copian exactamente" }),
    ).toContainText("sin documentos adjuntos ni relaciones");
    await expect(
      modal.getByRole("status").filter({ hasText: "Se copian exactamente" }),
    ).toContainText("identificador distinto");
    await expect(modal.getByLabel("Asunto")).toHaveValue("Oficio de entrada prueba 01");
    await expect(modal.getByLabel("Referencia", { exact: true })).toHaveValue("COR-PRUEBA-001");
    await expect(modal.getByLabel("Remitente", { exact: true })).toHaveValue("Organismo Prueba A");
    await expect(modal.getByLabel("Notas", { exact: true })).toHaveValue(
      "Correspondencia sintética 01.",
    );

    await captura(p, "ES03", "-modal");

    const [respuesta] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/seguridad/api/registros/13",
      ),
      modal.getByRole("button", { name: "Crear copia", exact: true }).click(),
    ]);
    expect(respuesta.status()).toBe(201);

    await expect(p).toHaveURL(/\/seguridad\/registros\/13\/\d+$/);
    copiaId = extraerIdDeUrl(p.url(), 13);
    expect(copiaId).not.toBe(1);

    await expect(avisoEstado(p)).toContainText("Registro copiado correctamente.");
    await expect(
      p.getByRole("heading", { name: `#${copiaId} · Oficio de entrada prueba 01`, level: 1 }),
    ).toBeVisible();
    await expect(columnaDatos(p)).toContainText("COR-PRUEBA-001");
    await expect(columnaDatos(p)).toContainText("Organismo Prueba A");
    await expect(columnaDatos(p)).toContainText("Correo certificado");
    await expect(columnaDatos(p)).toContainText("Correspondencia sintética 01.");

    // Copied record must start with 0 attachments and 0 relations.
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (0)");
    await expect(panelContexto(p)).toContainText("Registros relacionados (0)");
    await captura(p, "ES03");

    await p.reload();
    await expect(
      p.getByRole("heading", { name: `#${copiaId} · Oficio de entrada prueba 01`, level: 1 }),
    ).toBeVisible();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (0)");
    await expect(panelContexto(p)).toContainText("Registros relacionados (0)");
  } finally {
    await borrarRegistroApi(p, url, 13, copiaId);
  }
});

testConBase(titulo("ES04"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  const api = `${url}/seguridad/api/registros`;
  const mismoOrigen = { "sec-fetch-site": "same-origin" };
  const crear = (idTipo: number, asunto: string) =>
    crearRegistroApi(p, url, idTipo, {
      asunto,
      fecha: "2026-04-18",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
    });
  const relacionar = async (origen: string, idTipoDestino: number, idRegistroDestino: number) => {
    const respuesta = await p.request.post(`${api}/${origen}/relaciones`, {
      headers: mismoOrigen,
      data: { idTipoDestino, idRegistroDestino },
    });
    expect(respuesta.status()).toBe(201);
  };
  let temporalId: number | undefined;
  let relacionadoId: number | undefined;
  let otroId: number | undefined;
  try {
    await p.setViewportSize({ width: 1366, height: 768 });

    temporalId = await crear(18, "Prueba UAT baja completa 2026");
    relacionadoId = await crear(5, "Prueba UAT registro relacionado");
    otroId = await crear(13, "Prueba UAT otro relacionado");
    const subida = await p.request.post(`${api}/18/${temporalId}/adjuntos`, {
      headers: {
        ...mismoOrigen,
        "content-type": "application/octet-stream",
        "x-nombre-archivo": "prueba-baja-completa.pdf",
      },
      data: Buffer.from("%PDF-1.4\nPrueba UAT baja completa\n%%EOF\n", "utf8"),
    });
    expect(subida.status()).toBe(201);
    await relacionar(`18/${temporalId}`, 5, relacionadoId);

    // Reach the record from the related one, whose page stays in memory.
    await p.goto(`${url}/seguridad/registros/5/${relacionadoId}`);
    await expect(panelContexto(p)).toContainText("Registros relacionados (1)");
    await panelContexto(p).locator(`a[href="/seguridad/registros/18/${temporalId}"]`).click();
    await expect(
      p.getByRole("heading", { name: `#${temporalId} · Prueba UAT baja completa 2026`, level: 1 }),
    ).toBeVisible();

    await p.getByRole("button", { name: "Eliminar", exact: true }).click();
    const modal = dialogoEliminar(p);
    const alerta = modal.getByRole("alert");
    await expect(alerta).toContainText("Esta acción es irreversible.");
    await expect(alerta).toContainText(
      "Se eliminarán también 1 documento adjunto y 1 relación. Los registros relacionados se conservan.",
    );
    await captura(p, "ES04", "-confirmacion");

    // Meanwhile somebody else relates another record to it: nothing is deleted until the new counts are confirmed.
    await relacionar(`13/${otroId}`, 18, temporalId);
    const botonDefinitivo = modal.getByRole("button", {
      name: "Eliminar definitivamente",
      exact: true,
    });
    const eliminar = async () => {
      const [respuesta] = await Promise.all([
        p.waitForResponse(
          (r) =>
            r.request().method() === "DELETE" &&
            new URL(r.url()).pathname === `/seguridad/api/registros/18/${temporalId}`,
        ),
        botonDefinitivo.click(),
      ]);
      return { estado: respuesta.status(), consulta: new URL(respuesta.url()).search };
    };
    expect(await eliminar()).toEqual({ estado: 409, consulta: "?adjuntos=1&relaciones=1" });
    await expect(alerta).toContainText("No se ha eliminado nada");
    await expect(alerta).toContainText("Se eliminarán también 1 documento adjunto y 2 relaciones.");
    await captura(p, "ES04", "-recuentos-nuevos");
    // The panel behind shows them too, and a second click of a double click does nothing.
    await expect(panelContexto(p)).toContainText("Registros relacionados (2)");
    await expect(botonDefinitivo).toBeDisabled();
    await modal.getByLabel("He revisado los recuentos nuevos").check();
    expect(await eliminar()).toEqual({ estado: 204, consulta: "?adjuntos=1&relaciones=2" });

    // Verify redirect to /buscador?tipo=18 with success banner.
    await expect(p).toHaveURL(/\/seguridad\/buscador\?tipo=18$/);
    await expect(avisoEstado(p)).toContainText("Registro eliminado correctamente.");
    await captura(p, "ES04");

    // Back in the related record, without reloading: it is still there, and the relation is not.
    await p.evaluate(() => window.history.go(-2));
    await expect(
      p.getByRole("heading", { name: `#${relacionadoId} · Prueba UAT registro relacionado` }),
    ).toBeVisible();
    await expect(panelContexto(p)).toContainText("Registros relacionados (0)");
    await captura(p, "ES04", "-relacionado");
    await p.goto(`${url}/seguridad/registros/13/${otroId}`);
    await expect(panelContexto(p)).toContainText("Registros relacionados (0)");

    // Verify opening the deleted record returns not-found error.
    await p.goto(`${url}/seguridad/registros/18/${temporalId}`);
    await expect(p.locator(".ficha-pagina").getByRole("alert")).toContainText(
      "No se ha encontrado el registro.",
    );
  } finally {
    await borrarRegistroApi(p, url, 18, temporalId);
    await borrarRegistroApi(p, url, 5, relacionadoId);
    await borrarRegistroApi(p, url, 13, otroId);
  }
});

testConBase(titulo("ES05"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.goto(`${url}/seguridad/buscador`);
  await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();

  const modal = dialogoRegistro(p);
  await expect(modal).toBeVisible();
  let enviosPost = 0;
  p.on("request", (req) => {
    if (
      req.method() === "POST" &&
      new URL(req.url()).pathname.startsWith("/seguridad/api/registros/")
    ) {
      enviosPost += 1;
    }
  });

  // No type is chosen for the person: until then there are no specific fields and nothing is saved.
  const tipo = modal.getByLabel("Tipo de registro");
  const especificos = modal.getByRole("heading", { name: /^Campos específicos/ });
  await expect(tipo.locator("option:checked")).toHaveText("Seleccione un tipo");
  await expect(especificos).toHaveCount(0);
  await modal.getByRole("button", { name: "Crear registro", exact: true }).click();
  await expect(
    modal.locator(".campo-error", { hasText: "Seleccione un tipo de registro." }),
  ).toBeVisible();
  expect(enviosPost).toBe(0);
  await captura(p, "ES05", "-sin-tipo");
  await tipo.selectOption("5");
  await expect(modal.locator(".campo-error")).toHaveCount(0);
  await expect(especificos).toBeVisible();

  // The date starts empty, as in the legacy form: keep it, keep asunto empty and zero jurídicas selected, then submit.

  await expect(modal.getByLabel(/^Fecha\b/)).toHaveValue("");
  await modal.getByRole("button", { name: "Crear registro", exact: true }).click();

  // Verify mandatory field errors are displayed client-side without sending a POST.
  await expect(
    modal.locator(".campo-error", { hasText: "El asunto es obligatorio." }),
  ).toBeVisible();
  await expect(
    modal.locator(".campo-error", { hasText: "La fecha principal es obligatoria." }),
  ).toBeVisible();
  await expect(
    modal.locator(".campo-error", {
      hasText: "Debe seleccionar al menos una entidad jurídica.",
    }),
  ).toBeVisible();
  expect(enviosPost).toBe(0);
  await captura(p, "ES05", "-validacion");

  // Verify legacy varchar(255) counter and maxLength enforcement on notasbuzonte.
  const contador = modal.locator(".campo-contador");
  await expect(contador).toHaveText("0 / 255 caracteres");

  const campoNotas = modal.getByLabel("Notas", { exact: true });
  await expect(campoNotas).toHaveAttribute("maxlength", "255");
  await campoNotas.fill("a".repeat(255));
  await expect(contador).toHaveText("255 / 255 caracteres");
  await campoNotas.press("x");
  await expect(campoNotas).toHaveValue("a".repeat(255));
  await expect(contador).toHaveText("255 / 255 caracteres");
  await captura(p, "ES05");

  // Verify server-side rejection when notas exceeds 255 characters on type 5.
  const respuestaLarga = await p.request.post(`${url}/seguridad/api/registros/5`, {
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
    },
    data: {
      asunto: "Prueba UAT tope notas 255",
      fecha: "2026-04-19",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
      notas: "a".repeat(256),
      camposEspecificos: {},
    },
  });
  expect(respuestaLarga.status()).toBe(400);
  const cuerpoLarga = (await respuestaLarga.json()) as {
    erroresCampo?: Record<string, string>;
  };
  expect(cuerpoLarga.erroresCampo?.notas).toContain("255 caracteres");

  await modal.getByRole("button", { name: "Cancelar", exact: true }).click();
  await responder(p, "Salir sin guardar");
  await expect(modal).toHaveCount(0);

  // With a row selected, its type comes chosen, and that alone is not a change to lose.
  await p.locator("#buscador-q").fill("Oficio de entrada");
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  await p
    .getByRole("button", { name: /Abrir vista rápida del registro 1 de Correspondencia/ })
    .click();
  await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
  await expect(tipo).toHaveValue("13");
  await modal.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(modal).toHaveCount(0);
});

testConBase(titulo("ES06"), async ({ page: p, abrir }) => {
  await p.setViewportSize({ width: 1366, height: 768 });

  // Part A: Impersonation "ver" mode is strictly read-only.
  const puertaVer = await abrir({
    cambios: {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo: "ver" },
    },
  });

  await p.goto(`${puertaVer.url}/seguridad/buscador`);
  await expect(p.getByRole("heading", { name: "Buscador unificado", level: 1 })).toBeVisible();
  await expect(p.locator(".quien-mira")).toContainText("Persona Prueba09");
  await expect(p.getByRole("button", { name: "Nuevo registro", exact: true })).toHaveCount(0);
  await captura(p, "ES06", "-ver-buscador");
  await p.getByRole("button", { name: "Catálogo de tipos", exact: true }).click();
  await expect(p.getByRole("button", { name: "Buscar", exact: true })).toHaveCount(22);
  await expect(p.getByRole("button", { name: /^Nuevo registro/ })).toHaveCount(0);

  await p.goto(`${puertaVer.url}/seguridad/registros/13/1`);
  await expect(
    p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
  ).toBeVisible();
  await expect(p.locator(".pill-lectura")).toHaveText("Solo lectura (viendo como otra persona)");
  await expect(p.getByRole("button", { name: "Editar", exact: true })).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Copiar registro", exact: true })).toHaveCount(0);
  await expect(p.getByRole("button", { name: "Eliminar", exact: true })).toHaveCount(0);
  await captura(p, "ES06", "-ver-ficha");

  const rechazoVer = await p.request.post(`${puertaVer.url}/seguridad/api/registros/18`, {
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
    },
    data: {
      asunto: "Intento en modo ver",
      fecha: "2026-04-20",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
      notas: null,
      camposEspecificos: {},
    },
  });
  expect(rechazoVer.status()).toBe(403);

  // Part B: Impersonation "actuar" mode requires explicit confirmation and X-Confirmar-Actuar: 1.
  const puertaActuar = await abrir({
    cambios: {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo: "actuar" },
    },
  });

  let creadoActuarId: number | undefined;
  try {
    // Unconfirmed API write in actuar mode must be rejected with 428.
    const rechazoSinConfirmar = await p.request.post(
      `${puertaActuar.url}/seguridad/api/registros/18`,
      {
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "same-origin",
        },
        data: {
          asunto: "Intento sin confirmar",
          fecha: "2026-04-20",
          juridicas: { tde: true, tme: false, tsol: false, tis: false },
          notas: null,
          camposEspecificos: {},
        },
      },
    );
    expect(rechazoSinConfirmar.status()).toBe(428);

    await p.goto(`${puertaActuar.url}/seguridad/buscador`);
    await expect(p.locator(".quien-mira")).toContainText("Persona Prueba09");
    await expect(p.locator(".quien-mira")).toContainText("Persona Prueba01");

    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    const modal = dialogoRegistro(p);
    await expect(modal).toBeVisible();
    await modal.getByLabel("Tipo de registro").selectOption("18");
    await modal.getByLabel("Asunto").fill("Prueba UAT actuar como 2026");
    await modal.getByLabel(/^Fecha\b/).fill("2026-04-20");
    await juridicaCheckbox(modal, "TdE").check();
    await modal.getByLabel("Notas", { exact: true }).fill("Alta confirmada en modo actuar.");

    const botonCrear = modal.getByRole("button", { name: "Crear registro", exact: true });
    await expect(botonCrear).toBeDisabled();

    // Neither does Guardar in the question before leaving save without the confirmation.
    await modal.getByRole("button", { name: "Cancelar", exact: true }).click();
    await responder(p, "Guardar");
    await expect(modal.getByRole("alert")).toContainText("marque antes la casilla");

    const checkConfirmar = modal.getByRole("checkbox", {
      name: /Confirmo que deseo guardar estos cambios actuando en nombre de/,
    });
    await checkConfirmar.check();
    await expect(botonCrear).toBeEnabled();
    await captura(p, "ES06", "-actuar-modal");

    const [respuestaCrear] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/seguridad/api/registros/18",
      ),
      botonCrear.click(),
    ]);
    expect(respuestaCrear.request().headers()["x-confirmar-actuar"]).toBe("1");
    expect(respuestaCrear.status()).toBe(201);

    await expect(p).toHaveURL(/\/seguridad\/registros\/18\/\d+$/);
    creadoActuarId = extraerIdDeUrl(p.url(), 18);
    await expect(avisoEstado(p)).toContainText("Registro creado correctamente.");
    await expect(
      p.getByRole("heading", {
        name: `#${creadoActuarId} · Prueba UAT actuar como 2026`,
        level: 1,
      }),
    ).toBeVisible();

    // Clean up through the UI delete flow in actuar mode (also requiring explicit confirmation).
    await p.getByRole("button", { name: "Eliminar", exact: true }).click();
    const modalBorrar = dialogoEliminar(p);
    await expect(modalBorrar).toBeVisible();
    const botonBorrar = modalBorrar.getByRole("button", {
      name: "Eliminar definitivamente",
      exact: true,
    });
    await expect(botonBorrar).toBeDisabled();
    await modalBorrar
      .getByRole("checkbox", {
        name: /Confirmo que deseo eliminar este registro actuando en nombre de/,
      })
      .check();
    await expect(botonBorrar).toBeEnabled();

    const [respuestaBorrar] = await Promise.all([
      p.waitForResponse(
        (r) =>
          r.request().method() === "DELETE" &&
          new URL(r.url()).pathname === `/seguridad/api/registros/18/${creadoActuarId}`,
      ),
      botonBorrar.click(),
    ]);
    expect(respuestaBorrar.request().headers()["x-confirmar-actuar"]).toBe("1");
    expect(respuestaBorrar.status()).toBe(204);

    await expect(p).toHaveURL(/\/seguridad\/buscador\?tipo=18$/);
    await expect(avisoEstado(p)).toContainText("Registro eliminado correctamente.");
    await captura(p, "ES06");
    creadoActuarId = undefined;
  } finally {
    await borrarRegistroApi(p, puertaActuar.url, 18, creadoActuarId, true);
  }
});

testConBase(titulo("ES07"), async ({ page: p, abrir, servidorConBase }) => {
  const { url } = await abrir({});
  const base = new pg.Client({ connectionString: servidorConBase.databaseUrl });
  await base.connect();
  const fila = async () =>
    (
      await base.query(
        "SELECT to_jsonb(r) AS fila FROM seguridad_legacy.tbcertificados r WHERE idcertificado = $1",
        [id],
      )
    ).rows[0].fila as Record<string, unknown>;
  const id = await crearRegistroApi(p, url, 18, {
    asunto: "Prueba UAT sin alterar",
    fecha: "2026-04-16",
    juridicas: { tde: true, tme: false, tsol: false, tis: false },
  });
  try {
    await base.query(
      `UPDATE seguridad_legacy.tbcertificados SET fechacertificado = '2026-04-16 17:45:06',
        juridicatme = NULL, emisorautorcertificado = '  Entidad Prueba ',
        notascertificado = E'  Primera línea\\r\\nSegunda línea \\r\\n', usuarioregistra = 'anterior',
        fecharegistro = '2020-01-02 03:04:05' WHERE idcertificado = $1`,
      [id],
    );
    const antes = await fila();

    await p.clock.install();
    await p.goto(`${url}/seguridad/registros/18/${id}`);
    await p.getByRole("button", { name: "Editar", exact: true }).click();
    const formulario = p.locator(".ficha-bloque-edicion");
    await expect(juridicaCheckbox(formulario, "TME")).toBeChecked();
    await expect(juridicaCheckbox(formulario, "TSOL")).not.toBeChecked();
    const guardar = formulario.getByRole("button", { name: "Guardar cambios", exact: true });
    await guardar.click();
    await expect(formulario.getByRole("alert")).toHaveText("Ningún cambio que registrar.");
    await captura(p, "ES07", "-sin-cambios");
    expect(await fila()).toEqual(antes);

    // Meanwhile somebody else changes another field and the page reads the record again.
    await base.query(
      "UPDATE seguridad_legacy.tbcertificados SET emisorautorcertificado = 'De otra persona' WHERE idcertificado = $1",
      [id],
    );
    await p.clock.fastForward("01:00");
    await Promise.all([
      p.waitForResponse((r) => new URL(r.url()).pathname.endsWith(`/api/registros/18/${id}`)),
      p.evaluate(() => window.dispatchEvent(new Event("visibilitychange"))),
    ]);
    await formulario.getByLabel("Asunto").fill("Prueba UAT solo asunto");
    await guardar.click();
    await expect(avisoEstado(p)).toContainText("Cambios guardados correctamente.");
    const despues = await fila();
    expect(despues).toEqual({
      ...antes,
      asuntocertificado: "Prueba UAT solo asunto",
      emisorautorcertificado: "De otra persona",
      fecharegistro: despues.fecharegistro,
      usuarioregistra: despues.usuarioregistra,
    });
    expect(despues.fecharegistro).not.toBe(antes.fecharegistro);
    await captura(p, "ES07");
  } finally {
    await base.end();
    await borrarRegistroApi(p, url, 18, id);
  }
});

testConBase(titulo("ES08"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  const sugerencias = (campo: Locator) =>
    campo.evaluate((e) => [...((e as HTMLInputElement).list?.options ?? [])].map((o) => o.value));
  const nuevo = "Organismo Prueba Nuevo";
  let id: number | undefined;
  try {
    // In the filter, before there is the new value.
    await p.goto(`${url}/seguridad/buscador?modo=avanzada&tipo=13`);
    const filtro = p.getByLabel("Remitente", { exact: true });
    await expect
      .poll(() => sugerencias(filtro))
      .toEqual(["Organismo Prueba A", "Seguridad Prueba"]);
    expect(await sugerencias(p.getByLabel("Referencia", { exact: true }))).toEqual([]);

    // In the form: one already used and a new one.
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    const modal = dialogoRegistro(p);
    const remitente = modal.getByLabel("Remitente", { exact: true });
    await expect
      .poll(() => sugerencias(remitente))
      .toEqual(["Organismo Prueba A", "Seguridad Prueba"]);
    await modal.getByLabel("Asunto").fill("Prueba UAT sugerencias");
    await modal.getByLabel(/^Fecha\b/).fill("2026-04-21");
    await juridicaCheckbox(modal, "TdE").check();
    await modal.getByLabel("Destinatario", { exact: true }).fill("Seguridad Prueba");
    await remitente.fill(nuevo);
    await captura(p, "ES08", "-alta");
    await modal.getByRole("button", { name: "Crear registro", exact: true }).click();
    await expect(p).toHaveURL(/\/seguridad\/registros\/13\/\d+$/);
    id = extraerIdDeUrl(p.url(), 13);

    // Without reloading, the new value is already suggested, and part of it is enough to find the record.
    await p.getByRole("link", { name: "Correspondencia", exact: true }).click();
    await expect.poll(() => sugerencias(filtro)).toContain(nuevo);
    await filtro.fill("prueba nuevo");
    await p.getByRole("button", { name: "Buscar", exact: true }).click();
    const resultados = p.getByRole("region", { name: "Resultados de búsqueda" });
    await expect(resultados.locator("tbody tr")).toHaveCount(1);
    await expect(resultados).toContainText("Prueba UAT sugerencias");
    await captura(p, "ES08");
  } finally {
    await borrarRegistroApi(p, url, 13, id);
  }
});

testConBase(titulo("ES09"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  const pregunta = preguntaSalir(p);
  const seguir = pregunta.getByRole("button", { name: "Seguir editando", exact: true });
  const escrituras: string[] = [];
  p.on("request", (r) => r.method() !== "GET" && escrituras.push(r.method()));
  let id: number | undefined;
  let copiaId: number | undefined;
  try {
    id = await crearRegistroApi(p, url, 18, {
      asunto: "Prueba UAT salida",
      fecha: "2026-04-22",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
      camposEspecificos: { emisorautorcertificado: "Entidad Prueba" },
    });
    const editar = p.getByRole("button", { name: "Editar", exact: true });
    const formulario = p.locator(".ficha-bloque-edicion");
    const asunto = formulario.getByLabel("Asunto");
    const cancelar = formulario.getByRole("button", { name: "Cancelar", exact: true });
    const inicio = p.getByRole("link", { name: "Inicio", exact: true });

    // Leaves another page of the application ahead in the browser history.
    const abrirFicha = async () => {
      await p.goto(`${url}/seguridad/registros/18/${id}`);
      await inicio.click();
      await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
      await p.evaluate(() => window.history.back());
      await expect(editar).toBeVisible();
    };
    await abrirFicha();

    // Edit. Without changes, also after undoing them, it leaves without asking.
    await editar.click();
    await asunto.fill("Otro");
    await asunto.fill("Prueba UAT salida");
    await cancelar.click();
    await expect(formulario).toHaveCount(0);

    // With changes, Cancelar asks: starts in the answer that loses nothing, and keeps the focus inside.
    await editar.click();
    await asunto.fill("Prueba UAT salida cambiada");
    await cancelar.click();
    await expect(seguir).toBeFocused();
    for (const tecla of ["Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
      await p.keyboard.press(tecla);
      expect(await cancelar.evaluate((e) => e === document.activeElement)).toBe(false);
      expect(await asunto.evaluate((e) => e === document.activeElement)).toBe(false);
    }
    await captura(p, "ES09", "-claro");
    await p.keyboard.press("Escape");
    await expect(pregunta).toHaveCount(0);
    await expect(cancelar).toBeFocused();
    await expect(asunto).toHaveValue("Prueba UAT salida cambiada");

    // If the record cannot be read again meanwhile (coming back to the tab), what is typed stays.
    const fallaAlReleer = async () => {
      const lectura = `**/api/registros/18/${id}`;
      await p.route(lectura, (ruta) => ruta.fulfill({ status: 500, json: { error: "Fallo" } }));
      await Promise.all([
        p.waitForResponse((r) => r.status() === 500),
        p.evaluate(() => {
          const ahora = Date.now;
          Date.now = () => ahora() + 60_000;
          window.dispatchEvent(new Event("visibilitychange"));
        }),
      ]);
      await expect(p.getByRole("button", { name: "Reintentar", exact: true })).toBeVisible();
      await p.unroute(lectura);
    };
    await fallaAlReleer();
    await expect(asunto).toHaveValue("Prueba UAT salida cambiada");

    // Changing page, with a link and with the buttons of the browser.
    await inicio.click();
    await responder(p, "Seguir editando");
    await expect(p).toHaveURL(new RegExp(`/registros/18/${id}$`));
    await p.evaluate(() => window.history.forward());
    await expect(pregunta).toBeVisible();
    await p.evaluate(() => {
      document.documentElement.dataset.tema = "oscuro";
    });
    await p.setViewportSize({ width: 390, height: 844 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await captura(p, "ES09", "-oscuro-movil");
    await p.setViewportSize({ width: 1366, height: 768 });
    await responder(p, "Seguir editando");
    await expect(asunto).toHaveValue("Prueba UAT salida cambiada");

    // Reloading: the browser asks with its own text.
    const [aviso] = await Promise.all([
      p.waitForEvent("dialog"),
      p.evaluate(() => setTimeout(() => window.location.reload())),
    ]);
    expect(aviso.type()).toBe("beforeunload");
    await aviso.dismiss();
    await expect(asunto).toHaveValue("Prueba UAT salida cambiada");

    // Guardar with something missing stays in the form with its errors; leaving without saving, saves nothing.
    await asunto.fill("");
    await inicio.click();
    await responder(p, "Guardar");
    await expect(formulario.locator(".campo-error")).toHaveText("El asunto es obligatorio.");
    expect(escrituras).toEqual([]);
    await inicio.click();
    await responder(p, "Salir sin guardar");
    await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
    expect(escrituras).toEqual([]);

    // Guardar saves, and then nothing is asked.
    await abrirFicha();
    await editar.click();
    await asunto.fill("Prueba UAT salida guardada");
    await cancelar.click();
    await responder(p, "Guardar");
    await expect(avisoEstado(p)).toContainText("Cambios guardados correctamente.");
    await expect(formulario).toHaveCount(0);
    expect(escrituras).toEqual(["PUT"]);

    // Without connection it says so, every time, and what is typed stays.
    await editar.click();
    await asunto.fill("Prueba UAT sin conexión");
    await p.context().setOffline(true);
    const intentos: string[] = [];
    p.on("requestfailed", (r) => r.method() === "PUT" && intentos.push(r.method()));
    for (const veces of [1, 2]) {
      await formulario.getByRole("button", { name: "Guardar cambios", exact: true }).click();
      await expect(formulario).toContainText("No se ha podido conectar");
      await expect.poll(() => intentos.length).toBe(veces);
    }
    await p.context().setOffline(false);
    await expect(asunto).toHaveValue("Prueba UAT sin conexión");
    await cancelar.click();
    await responder(p, "Salir sin guardar");
    escrituras.splice(1);

    // Asked on the way to another page, Guardar saves once, even with a double click, and goes there.
    await editar.click();
    await asunto.fill("Prueba UAT salida guardada al irse");
    await p.getByRole("link", { name: "Volver al buscador", exact: true }).click();
    await pregunta.getByRole("button", { name: "Guardar", exact: true }).evaluate((boton) => {
      (boton as HTMLButtonElement).click();
      (boton as HTMLButtonElement).click();
    });
    await expect(p).toHaveURL(new RegExp(`^${url}/seguridad/buscador(\\?|$)`));
    expect(escrituras).toEqual(["PUT", "PUT"]);
    await abrirFicha();
    await expect(p.getByRole("heading", { level: 1 })).toContainText("guardada al irse");

    // The dialogs of the left panel stay too when the record cannot be read again.
    await p.getByRole("button", { name: "Añadir relación", exact: true }).click();
    const relacion = p.getByRole("dialog", { name: "Añadir relación" });
    await relacion.getByLabel(/^Buscar registro/).fill("Texto a medias");
    await fallaAlReleer();
    await expect(relacion.getByLabel(/^Buscar registro/)).toHaveValue("Texto a medias");
    await p.keyboard.press("Escape");
    await expect(relacion).toHaveCount(0);

    // Copy: only what changes over the copied data counts. The X, a click outside and Escape ask too.
    const modal = dialogoRegistro(p);
    const copiar = p.getByRole("button", { name: "Copiar registro", exact: true });
    await copiar.click();
    await p.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    await copiar.click();
    await modal.getByLabel("Asunto").fill("Prueba UAT salida copiada");
    for (const salir of [
      () => modal.getByRole("button", { name: "Cerrar formulario de registro" }).click(),
      () => modal.click({ position: { x: 5, y: 5 } }),
      () => p.keyboard.press("Escape"),
    ]) {
      await salir();
      await responder(p, "Seguir editando");
      await expect(modal.getByLabel("Asunto")).toHaveValue("Prueba UAT salida copiada");
    }

    // Escape goes on editing also when the question has lost the focus.
    await p.keyboard.press("Escape");
    await pregunta.getByRole("heading").click();
    await p.keyboard.press("Escape");
    await expect(pregunta).toHaveCount(0);
    await expect(modal).toBeVisible();

    // While it is being saved nobody leaves; then it goes to the new record without asking.
    let soltar = () => {};
    const retenida = new Promise<void>((r) => {
      soltar = r;
    });
    await p.route("**/api/registros/18", async (ruta) => {
      await retenida;
      await ruta.continue();
    });
    await modal.getByRole("button", { name: "Cancelar", exact: true }).click();
    await responder(p, "Guardar");
    await expect(modal.getByRole("button", { name: "Creando copia…" })).toBeVisible();
    await p.evaluate(() => window.history.forward());
    await p.keyboard.press("Escape");
    await expect(modal).toBeVisible();
    await expect(pregunta).toHaveCount(0);
    soltar();
    await expect(avisoEstado(p)).toContainText("Registro copiado correctamente.");
    copiaId = extraerIdDeUrl(p.url(), 18);
    expect(copiaId).not.toBe(id);
    expect(escrituras).toEqual(["PUT", "PUT", "POST"]);

    // New record: leaves without asking if nothing is typed.
    await p.goto(`${url}/seguridad/buscador`);
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    await modal.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(modal).toHaveCount(0);
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    await modal.getByLabel("Asunto").fill("Prueba UAT sin guardar");
    await p.keyboard.press("Escape");
    await captura(p, "ES09");
    await responder(p, "Salir sin guardar");
    await expect(modal).toHaveCount(0);
    expect(escrituras).toEqual(["PUT", "PUT", "POST"]);
  } finally {
    await borrarRegistroApi(p, url, 18, id);
    await borrarRegistroApi(p, url, 18, copiaId);
  }
});

testConBase(titulo("ES10"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  const actuar = await abrir({
    cambios: {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo: "actuar" },
    },
  });
  const pdf = (name: string) => ({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nPrueba\n%%EOF\n"),
  });
  // With the accent apart from its letter, as macOS names files; the server stores them together.
  const FALLA = "fallo\u0301.pdf";
  const modal = dialogoRegistro(p);
  const entrada = modal.getByLabel(/Seleccionar archivos/);
  let id: number | undefined;
  let copiaId: number | undefined;
  try {
    // With only a file chosen, leaving asks.
    await p.goto(`${url}/seguridad/buscador?tipo=18`);
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    await entrada.setInputFiles([pdf("uno.pdf")]);
    await p.keyboard.press("Escape");
    await responder(p, "Seguir editando");
    await entrada.setInputFiles([pdf("dos.pdf")]);
    await expect(modal.getByRole("listitem")).toHaveText([/uno\.pdf/, /dos\.pdf/]);

    await modal.getByLabel("Asunto").fill("Prueba UAT alta con adjuntos");
    await modal.getByLabel(/^Fecha\b/).fill("2026-04-27");
    await juridicaCheckbox(modal, "TdE").check();
    await entrada.scrollIntoViewIfNeeded();
    await captura(p, "ES10", "-alta");
    await modal.getByRole("button", { name: "Crear registro", exact: true }).click();
    await expect(avisoEstado(p)).toContainText(
      "Registro creado correctamente. Se han adjuntado 2 documentos.",
    );
    id = extraerIdDeUrl(p.url(), 18);
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (2)");

    // A copy, acting as another person and on the way to another page, with a file that fails.
    await p.goto(`${actuar.url}/seguridad/buscador`);
    await p.goto(`${actuar.url}/seguridad/registros/18/${id}`);
    await p.getByRole("link", { name: "Inicio", exact: true }).click();
    await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
    await p.evaluate(() => window.history.back());
    const envios: string[] = [];
    p.on("request", (r) => {
      if (r.method() !== "POST") return;
      const { "x-nombre-archivo": nombre, "x-confirmar-actuar": confirmado } = r.headers();
      envios.push(`${nombre ?? "registro"} ${confirmado}`);
    });
    let soltar = () => {};
    const retenida = new Promise<void>((r) => {
      soltar = r;
    });
    await p.route("**/api/registros/18/*/adjuntos", async (ruta) => {
      if (ruta.request().headers()["x-nombre-archivo"] !== encodeURIComponent(FALLA))
        return ruta.continue();
      await retenida;
      return ruta.fulfill({ status: 502, json: { error: "Fallo de prueba del almacén." } });
    });
    await p.getByRole("button", { name: "Copiar registro", exact: true }).click();
    await expect(modal.getByRole("listitem")).toHaveCount(0);
    await entrada.setInputFiles([pdf(FALLA), pdf("tres.pdf")]);
    await modal.getByRole("checkbox", { name: /actuando en nombre de/ }).check();
    await p.evaluate(() => window.history.forward());
    await responder(p, "Guardar");

    // While they upload, nobody leaves.
    await expect(modal.getByRole("listitem").first()).toContainText("Subiendo…");
    await expect(modal.getByRole("status")).toContainText([/El registro #\d+ ya está creado/]);
    await p.evaluate(() => window.history.forward());
    await p.keyboard.press("Escape");
    await expect(modal).toBeVisible();
    await expect(preguntaSalir(p)).toHaveCount(0);
    // A file dropped beside the zone does not make the browser open it; text can still be dragged.
    expect(
      await modal.evaluate((m) => {
        const soltar = (dataTransfer: DataTransfer) =>
          m.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
        const [archivo, texto] = [new DataTransfer(), new DataTransfer()];
        archivo.items.add(new File(["Prueba"], "fuera.pdf"));
        texto.setData("text/plain", "Prueba");
        return { archivo: soltar(archivo), texto: soltar(texto) };
      }),
    ).toEqual({ archivo: false, texto: true });
    // The session expires meanwhile: the record cannot be read.
    const lectura = /\/api\/registros\/18\/\d+$/;
    await p.route(lectura, (ruta) => ruta.fulfill({ status: 401, json: { error: "Sin sesión." } }));
    soltar();

    // The record stays, and its page says what could not be attached, also if it cannot be read.
    await expect(avisoEstado(p)).toContainText(
      "Registro copiado correctamente. Se ha adjuntado 1 documento.",
    );
    copiaId = extraerIdDeUrl(p.url(), 18);
    expect(copiaId).not.toBe(id);
    const fallos = p.getByRole("alert").filter({ hasText: "No se han podido adjuntar" });
    await expect(fallos.getByRole("listitem")).toHaveText([
      `${FALLA}: Fallo de prueba del almacén.`,
    ]);
    await captura(p, "ES10", "-sin-sesion");
    await p.unroute(lectura);
    await p.getByRole("button", { name: "Reintentar", exact: true }).click();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");
    await expect(fallos).toBeVisible();
    await expect(modal).toHaveCount(0);
    expect(envios).toEqual(["registro 1", `${encodeURIComponent(FALLA)} 1`, "tres.pdf 1"]);
    await captura(p, "ES10");

    // Once it is attached from the panel, it is no longer said that it could not be.
    await p.unroute("**/api/registros/18/*/adjuntos");
    await panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }).click();
    const subida = p.getByRole("dialog", { name: "Subir documento adjunto" });
    await subida.getByLabel(/Seleccionar archivos/).setInputFiles([pdf(FALLA)]);
    await subida.getByRole("checkbox", { name: /actuando en nombre de/ }).check();
    await subida.getByRole("button", { name: "Subir adjunto", exact: true }).click();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (2)");
    await expect(fallos).toHaveCount(0);
  } finally {
    await borrarRegistroApi(p, url, 18, id);
    await borrarRegistroApi(p, actuar.url, 18, copiaId, true);
  }
});

testConBase(titulo("ES11"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  const fondo = p.locator(".modal-fondo");
  const dentro = () => fondo.evaluate((e) => e.contains(document.activeElement));
  const boton = (name: string | RegExp) => p.getByRole("button", { name, exact: true }).first();
  /** Goes round from the first control backwards to the last one, and forwards to the first one again. */
  const darLaVuelta = async () => {
    await expect(fondo).toBeVisible();
    expect(await dentro()).toBe(true);
    await p.keyboard.press("Tab");
    const primero = await p.evaluateHandle(() => document.activeElement);
    const esElPrimero = () => primero.evaluate((e) => e === document.activeElement);
    await p.keyboard.press("Shift+Tab");
    expect(await dentro()).toBe(true);
    expect(await esElPrimero()).toBe(false);
    await p.keyboard.press("Tab");
    expect(await esElPrimero()).toBe(true);
  };

  for (const [ruta, nombres] of [
    ["", ["Nuevo registro"]],
    ["buscador", ["Catálogo de tipos", "Nuevo registro"]],
    [
      "registros/13/1",
      [
        "Copiar registro",
        "Eliminar",
        "Subir adjunto",
        "Quitar adjunto oficio-entrada-01.pdf",
        "Añadir relación",
        "Quitar relación con Buzón TE #1",
      ],
    ],
  ] as const) {
    await p.goto(`${url}/seguridad/${ruta}`);
    for (const nombre of nombres) {
      await boton(nombre).press("Enter");
      await darLaVuelta();
      await p.keyboard.press("Escape");
      await expect(fondo).toHaveCount(0);
      await expect(boton(nombre)).toBeFocused();
    }
  }

  // From the catalogue to a new record, and out through the question: back to where it all began.
  await p.goto(`${url}/seguridad/buscador`);
  await boton("Catálogo de tipos").press("Enter");
  await p.getByRole("button", { name: "Nuevo registro de Certificados" }).press("Enter");
  const modal = dialogoRegistro(p);
  await darLaVuelta();
  await modal.getByLabel("Asunto").fill("Prueba UAT teclado");
  await p.keyboard.press("Escape");
  await responder(p, "Salir sin guardar");
  await expect(fondo).toHaveCount(0);
  await expect(boton("Catálogo de tipos")).toBeFocused();

  // From Inicio no type comes chosen, and nothing of any type is asked for.
  const opciones: string[] = [];
  p.on("request", (r) => r.url().endsWith("/opciones") && opciones.push(r.url()));
  await p.goto(`${url}/seguridad/`);
  await boton("Nuevo registro").click();
  await expect(modal.getByLabel("Tipo de registro").locator("option:checked")).toHaveText(
    "Seleccione un tipo",
  );
  expect(opciones).toEqual([]);
  await captura(p, "ES11");
});
