import { expect, type Locator, type Page, type Route } from "@playwright/test";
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
    const nota = modal.getByRole("status").filter({ hasText: "Se copian exactamente" });
    await expect(nota).toContainText("sin documentos adjuntos ni relaciones");
    await expect(nota).toContainText("identificador distinto");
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
    // An answer lost on the way does not say whether the record was deleted, and here it was.
    const cortes: ((ruta: Route) => Promise<void>)[] = [
      (ruta) => ruta.abort(),
      async (ruta) => {
        expect((await ruta.fetch()).status()).toBe(204);
        await ruta.fulfill({ status: 504, contentType: "text/html", body: "<h1>504</h1>" });
      },
    ];
    const rutaBaja = `**/api/registros/18/${temporalId}?adjuntos=1&relaciones=2`;
    for (const corte of cortes) {
      await p.route(rutaBaja, corte, { times: 1 });
      await botonDefinitivo.click();
      const duda = modal.getByText("No se sabe si el registro se ha eliminado");
      await expect(duda).toBeVisible();
      await expect(modal).not.toContainText(/No se ha (podido eliminar|eliminado nada)/);
    }
    await captura(p, "ES04", "-sin-respuesta");
    expect(await eliminar()).toEqual({ estado: 404, consulta: "?adjuntos=1&relaciones=2" });

    // It is no longer there: back to the search, saying so.
    await expect(p).toHaveURL(/\/seguridad\/buscador\?tipo=18$/);
    await expect(avisoEstado(p)).toContainText("El registro ya está eliminado.");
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
  await modal.getByLabel("Tipo de registro").selectOption("5");

  // The date starts empty, as in the legacy form: keep it, keep asunto empty and zero jurídicas selected, then submit.
  let enviosPost = 0;
  p.on("request", (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/seguridad/api/registros/5") {
      enviosPost += 1;
    }
  });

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
    await seguir.evaluate((boton) => boton.blur());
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
  const pdf = (name: string, texto = "x") => ({ name, mimeType: "", buffer: Buffer.from(texto) });
  const largo = `${"nombre_largo_de_prueba_".repeat(5)}.pdf`;
  // With the accent apart from its letter, as macOS names files; the server stores them together.
  const FALLA = "fallo\u0301.pdf";
  const modal = dialogoRegistro(p);
  const filas = modal.getByRole("listitem");
  const entrada = modal.getByLabel(/Seleccionar archivos/);
  const crear = modal.getByRole("button", { name: "Crear registro", exact: true });
  const faltan = p.getByRole("alert").filter({ hasText: "no constan como adjuntados" });
  const envios: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "POST") return;
    const { "x-nombre-archivo": nombre, "x-confirmar-actuar": confirmado } = r.headers();
    envios.push(`${decodeURIComponent(nombre ?? "registro")} ${confirmado ?? ""}`.trim());
  });
  const sinDesborde = async (ancho: number) =>
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);
  let id: number | undefined;
  let copiaId: number | undefined;
  try {
    // With only files chosen, leaving asks.
    await p.goto(`${url}/seguridad/buscador?tipo=18`);
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    await entrada.setInputFiles([pdf("uno.pdf"), pdf(largo, "")]);
    await p.keyboard.press("Escape");
    await responder(p, "Seguir editando");
    await entrada.setInputFiles([pdf("dos.pdf")]);
    // What is already known to be wrong is said before saving.
    const elegidos = [/^uno\.pdf.*En espera$/, /El archivo está vacío\.$/, /^dos\.pdf.*En espera$/];
    await expect(filas).toHaveText(elegidos);
    await modal.getByLabel("Asunto").fill("Prueba UAT alta con adjuntos");
    await modal.getByLabel(/^Fecha\b/).fill("2026-04-27");
    await juridicaCheckbox(modal, "TdE").check();
    for (const [width, height, tema] of [
      [390, 844, "oscuro"],
      [1366, 768, "oscuro"],
      [1366, 768, "claro"],
    ] as const) {
      await p.setViewportSize({ width, height });
      await p.evaluate((t) => {
        document.documentElement.dataset.tema = t;
      }, tema);
      await crear.scrollIntoViewIfNeeded();
      await sinDesborde(width);
      const cuerpo = modal.locator(".modal-cuerpo");
      expect(await cuerpo.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      await captura(p, "ES10", `-alta-${tema}-${width}`);
    }

    // The answer to the creation is lost: nobody knows whether it was created, no file is sent and nothing is lost.
    for (const perder of [
      (ruta: Route) => ruta.abort(),
      (ruta: Route) => ruta.fulfill({ status: 502, body: "" }),
    ]) {
      await p.route("**/api/registros/18", perder, { times: 1 });
      await crear.click();
      await expect(crear).toBeEnabled();
      await expect(modal.getByRole("alert")).toContainText(
        "no se sabe si el registro se ha creado",
      );
      await expect(modal.getByLabel("Asunto")).toHaveValue("Prueba UAT alta con adjuntos");
      await expect(filas).toHaveText(elegidos);
    }
    expect(envios.splice(0)).toEqual(["registro", "registro"]);

    // The connection is lost once the first file has arrived, before its answer.
    await p.route("**/api/registros/18/*/adjuntos", async (ruta) => {
      expect((await ruta.fetch({ postData: "x" })).status()).toBe(201);
      await p.context().setOffline(true);
      await ruta.abort();
      await p.unroute("**/api/registros/18/*/adjuntos");
    });
    await crear.click();
    await expect(avisoEstado(p)).toHaveText("Registro creado correctamente.");
    id = extraerIdDeUrl(p.url(), 18);
    await expect(faltan.getByRole("listitem")).toHaveText([
      `${largo}: El archivo está vacío.`,
      /^uno\.pdf: .*no se sabe si el archivo se ha guardado/,
      /^dos\.pdf: .*no se sabe si el archivo se ha guardado/,
    ]);
    expect(envios).toEqual(["registro", "uno.pdf", "dos.pdf"]);
    // Once the record can be read, the one that did arrive is no longer missing.
    await p.context().setOffline(false);
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");
    await expect(faltan.getByRole("listitem")).toHaveText([/vacío/, /^dos\.pdf/]);
    await p.setViewportSize({ width: 390, height: 844 });
    await sinDesborde(390);
    await captura(p, "ES10", "-faltan-390");
    await p.setViewportSize({ width: 1366, height: 768 });

    // A copy, acting as another person and on the way to another page.
    await p.goto(`${actuar.url}/seguridad/registros/18/${id}`);
    await p.getByRole("link", { name: "Inicio", exact: true }).click();
    await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
    await p.evaluate(() => window.history.back());
    envios.length = 0;
    let retenido = true;
    await p.route("**/api/registros/18/*/adjuntos", async (ruta) => {
      const nombre = decodeURIComponent(ruta.request().headers()["x-nombre-archivo"] ?? "");
      if (nombre === "pasarela.pdf") return ruta.fulfill({ status: 502, body: "" });
      if (nombre !== FALLA) return ruta.continue();
      await expect.poll(() => retenido).toBe(false);
      return ruta.fulfill({ status: 503, json: { error: "Almacén no disponible de prueba." } });
    });
    await p.getByRole("button", { name: "Copiar registro", exact: true }).click();
    await expect(filas).toHaveCount(0);
    await entrada.setInputFiles(
      ["tres.pdf", "pasarela.pdf", FALLA, "cuatro.pdf"].map((n) => pdf(n)),
    );
    await modal.getByRole("checkbox", { name: /actuando en nombre de/ }).check();
    await p.evaluate(() => window.history.forward());
    await responder(p, "Guardar");

    // While they upload, nobody leaves.
    await expect(filas).toHaveText([/Subido$/, /^pasarela/, /Subiendo…$/, /En espera$/]);
    await expect(modal.getByRole("status").first()).toHaveText(/El registro #\d+ ya está creado/);
    await p.evaluate(() => window.history.forward());
    await p.keyboard.press("Escape");
    await expect(modal).toBeVisible();
    await expect(preguntaSalir(p)).toHaveCount(0);

    // The store fails with one and the session expires before the next: it says so, also if the record cannot be read.
    actuar.sesionCerrada = true;
    retenido = false;
    await expect(avisoEstado(p)).toHaveText(
      "Registro copiado correctamente. Se ha adjuntado 1 documento.",
    );
    copiaId = extraerIdDeUrl(p.url(), 18);
    expect(copiaId).not.toBe(id);
    await expect(faltan.getByRole("listitem")).toHaveText([
      /^pasarela\.pdf: .*no se sabe si el archivo se ha guardado/,
      `${FALLA}: Almacén no disponible de prueba.`,
      "cuatro.pdf: Inicie sesión en la Lanzadera.",
    ]);
    await captura(p, "ES10", "-sin-sesion");
    actuar.sesionCerrada = false;
    await p.getByRole("button", { name: "Reintentar", exact: true }).click();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (1)");
    await expect(faltan.getByRole("listitem")).toHaveCount(3);
    expect(envios).toEqual([
      "registro 1",
      "tres.pdf 1",
      "pasarela.pdf 1",
      `${FALLA} 1`,
      "cuatro.pdf 1",
    ]);
    await captura(p, "ES10");

    // Once they are attached from the panel, nothing is missing.
    await p.unroute("**/api/registros/18/*/adjuntos");
    await panelContexto(p).getByRole("button", { name: "Subir adjunto", exact: true }).click();
    const subida = p.getByRole("dialog", { name: "Subir documento adjunto" });
    await subida
      .getByLabel(/Seleccionar archivos/)
      .setInputFiles(["pasarela.pdf", FALLA, "cuatro.pdf"].map((n) => pdf(n)));
    await subida.getByRole("checkbox", { name: /actuando en nombre de/ }).check();
    await subida.getByRole("button", { name: "Subir 3 adjuntos", exact: true }).click();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (4)");
    await expect(faltan).toHaveCount(0);
  } finally {
    actuar.sesionCerrada = false;
    await borrarRegistroApi(p, url, 18, id);
    await borrarRegistroApi(p, actuar.url, 18, copiaId, true);
  }
});

testConBase(titulo("ES12"), async ({ page: p, abrir, servidorConBase }) => {
  const { url } = await abrir({ cambios: { usuario_red: null } });
  const base = new pg.Client({ connectionString: servidorConBase.databaseUrl });
  await base.connect();
  const filas = async () =>
    (await base.query("SELECT * FROM seguridad_legacy.tbcertificados ORDER BY idcertificado")).rows;
  const SIN_USUARIO = "su cuenta no tiene usuario de red. Pida a la administración de la Lanzadera";
  try {
    const antes = await filas();
    await p.goto(`${url}/seguridad/buscador?tipo=18`);
    await p.getByRole("button", { name: "Nuevo registro", exact: true }).click();
    const modal = dialogoRegistro(p);
    await modal.getByLabel("Asunto").fill("Prueba UAT sin usuario de red");
    await modal.getByLabel(/^Fecha\b/).fill("2026-04-28");
    await juridicaCheckbox(modal, "TdE").check();
    await modal.getByRole("button", { name: "Crear registro", exact: true }).click();
    await expect(modal.getByRole("alert")).toContainText(SIN_USUARIO);
    await expect(modal.getByLabel("Asunto")).toHaveValue("Prueba UAT sin usuario de red");
    await captura(p, "ES12", "-alta");

    await p.goto(`${url}/seguridad/registros/18/1`);
    await p.getByRole("button", { name: "Editar", exact: true }).click();
    const formulario = p.locator(".ficha-bloque-edicion");
    await formulario.getByLabel("Asunto").fill("Prueba UAT sin usuario de red");
    await formulario.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await expect(formulario.getByRole("alert")).toContainText(SIN_USUARIO);
    await expect(formulario.getByLabel("Asunto")).toHaveValue("Prueba UAT sin usuario de red");
    await captura(p, "ES12");
    expect(await filas()).toEqual(antes);
  } finally {
    await base.end();
  }
});
