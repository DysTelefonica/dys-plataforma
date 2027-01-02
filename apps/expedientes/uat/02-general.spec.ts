import { abrirFicha, expect, foto, iniciarSesion, test, titulo, valorCampo } from "./ayudas";

const cabecera = (page: import("@playwright/test").Page) => page.locator(".fi-titulo");
const editar = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "Editar", exact: true }).click();
const registrar = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "Registrar", exact: true }).click();
const cancelar = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "Cancelar", exact: true }).click();
const alerta = (page: import("@playwright/test").Page) => page.getByRole("alert");
const campoTitulo = (page: import("@playwright/test").Page) =>
  page.getByLabel("Título", { exact: true });

test(`${titulo("U05")} [EXP-073/registrar]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 46);
  await editar(page);
  await campoTitulo(page).fill("Soporte logístico de simuladores UAT registrado");
  await foto(page, "U05", "titulo-editado");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Editar", exact: true })).toBeVisible();
  await foto(page, "U05", "expediente-registrado");
  await page.reload();
  await expect(cabecera(page)).toHaveText("Soporte logístico de simuladores UAT registrado");
  await expect(valorCampo(page, "Título")).toHaveText(
    "Soporte logístico de simuladores UAT registrado",
  );
  await expect(page.locator(".fi-marcas .badge").first()).toContainText("Cerrado");
  await foto(page, "U05", "tras-recargar");
});

test(titulo("U06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 62);
  await editar(page);
  await registrar(page);
  await expect(alerta(page)).toContainText("Ningún cambio que guardar");
  await expect(page.getByRole("button", { name: "Registrar", exact: true })).toBeVisible();
  await foto(page, "U06", "ningun-cambio");
});

test(`${titulo("U07")} [EXP-172/datos-obligatorios-y-tipo]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 62);
  const original =
    "Mantenimiento integral de simuladores de entrenamiento de tripulaciones para unidades de la Fuerza Conjunta";
  await expect(cabecera(page)).toHaveText(original);
  await editar(page);
  await campoTitulo(page).fill("");
  await registrar(page);
  await expect(alerta(page)).toContainText("El título del expediente es obligatorio");
  await foto(page, "U07", "titulo-vacio");
  await campoTitulo(page).fill("   ");
  await registrar(page);
  await expect(alerta(page)).toContainText("El título del expediente es obligatorio");
  await foto(page, "U07", "tres-espacios");
  await cancelar(page);
  await expect(cabecera(page)).toHaveText(original);
  await expect(valorCampo(page, "Título")).toHaveText(original);
  await foto(page, "U07", "titulo-original");
});

test(titulo("U08"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 70);
  await editar(page);
  await campoTitulo(page).fill("  Título UAT con espacios  ");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(cabecera(page)).toHaveText("Título UAT con espacios");
  await foto(page, "U08", "primer-registro");
  await editar(page);
  // Con los espacios recortados, el campo parte de «Título UAT con espacios».
  await expect(campoTitulo(page)).toHaveValue("Título UAT con espacios");
  await campoTitulo(page).fill(
    "  Soporte logístico de vehículos de combate sobre ruedas 8x8 para la Armada  ",
  );
  await registrar(page);
  await expect(alerta(page)).toContainText("El Título ya existe en el Expediente ID: 71");
  await foto(page, "U08", "titulo-repetido");
  await cancelar(page);
  await expect(cabecera(page)).toHaveText("Título UAT con espacios");
});

test(titulo("U09"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 76);
  await editar(page);
  await campoTitulo(page).fill("L'Oréal UAT");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(alerta(page)).toHaveCount(0);
  await expect(cabecera(page)).toHaveText("L'Oréal UAT");
  await foto(page, "U09", "titulo-con-comilla");
});

test(titulo("U10"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 77);
  const original = ((await cabecera(page).textContent()) ?? "").trim();
  await editar(page);
  await campoTitulo(page).fill(
    "Modernización de munición de artillería de 155 mm para las bases de la Península",
  );
  await registrar(page);
  await expect(alerta(page)).toContainText("El Título ya existe en el Expediente ID: 97");
  await foto(page, "U10", "titulo-repetido");
  await cancelar(page);
  await expect(cabecera(page)).toHaveText(original);
  await foto(page, "U10", "titulo-sin-cambios");
});

test(titulo("U11"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 12);
  await editar(page);
  await expect(page.getByLabel("Tipo", { exact: true })).toHaveValue("Lote");
  await expect(page.getByLabel("Tipo", { exact: true })).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("N.º de lote")).toBeVisible();
  await foto(page, "U11", "lote");
  await cancelar(page);
  await abrirFicha(page, 1);
  await editar(page);
  await expect(page.getByLabel("Tipo", { exact: true })).toHaveValue("Acuerdo Marco");
  await expect(page.getByLabel("Tipo", { exact: true })).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("N.º de lote")).toHaveCount(0);
  await expect(page.getByLabel("N.º de basado")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rellenar" })).toHaveCount(0);
  await foto(page, "U11", "acuerdo-marco");
});

test(`${titulo("U12")} [EXP-080/n-de-lote-n-de-basado]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  const avisos = page.locator(".fi-aviso");

  await abrirFicha(page, 14);
  await editar(page);
  await page.getByLabel("N.º de lote").selectOption({ label: "02" });
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(avisos).toHaveCount(0);
  await foto(page, "U12", "lote-14-sin-avisos");

  await abrirFicha(page, 17);
  await editar(page);
  await page.getByLabel("N.º de lote").selectOption({ label: "02" });
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(avisos).toHaveText("El número ya ha sido usado para el Expediente : 24/0014");
  await foto(page, "U12", "lote-17-con-aviso");

  await abrirFicha(page, 14);
  await editar(page);
  await page.getByLabel("Observaciones").fill("UAT sin cambio de número");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await expect(avisos).toHaveCount(0);
  await foto(page, "U12", "lote-14-sin-aviso-propio");
});

test(`${titulo("U63")} [EXP-078/identificacion]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 144);
  await editar(page);
  await page.getByLabel("Nemotécnico", { exact: true }).fill("UAT-NEMO-0144");
  await page.getByLabel("Código", { exact: true }).fill("24/UAT144");
  await page.getByLabel("N.º de pedido", { exact: true }).fill("4599000144");
  await page.getByLabel("Código de proyecto", { exact: true }).fill("PRY-UAT144");
  await foto(page, "U63", "identificacion-editada");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await page.reload();
  await expect(valorCampo(page, "Nemotécnico")).toHaveText("UAT-NEMO-0144");
  await expect(valorCampo(page, "Código")).toHaveText("24/UAT144");
  await expect(valorCampo(page, "N.º de pedido")).toHaveText("4599000144");
  await expect(valorCampo(page, "Código de proyecto")).toHaveText("PRY-UAT144");
  await foto(page, "U63", "tras-recargar");

  // Restaura los valores originales para no alterar otros casos.
  await editar(page);
  await page.getByLabel("Nemotécnico", { exact: true }).fill("MUN15524-0144");
  await page.getByLabel("Código", { exact: true }).fill("24/0144");
  await page.getByLabel("N.º de pedido", { exact: true }).fill("4500002448");
  await page.getByLabel("Código de proyecto", { exact: true }).fill("PRY-006");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
});

test(`${titulo("U64")} [EXP-079/autorrellenar-nemotecnico]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 19);
  await editar(page);
  await expect(page.getByLabel("N.º de lote", { exact: true })).toHaveValue("19");
  await page.getByRole("button", { name: "Rellenar el nemotécnico" }).click();
  await expect(page.getByLabel("Nemotécnico", { exact: true })).toHaveValue("MUN15525-0003_L19");
  await foto(page, "U64", "nemotecnico-calculado");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await page.reload();
  await expect(valorCampo(page, "Nemotécnico")).toHaveText("MUN15525-0003_L19");
  await foto(page, "U64", "tras-recargar");
});

test(`${titulo("U65")} [EXP-084/ambito] [EXP-225/indicar-si-aplica-hps]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 149);
  await expect(valorCampo(page, "Ámbito")).toHaveText("FUERA");
  await expect(valorCampo(page, "Aplica HPS")).toHaveText("No");
  await editar(page);
  await page.getByLabel("Ámbito", { exact: true }).selectOption("HPS");
  await expect(page.getByLabel("Aplica HPS", { exact: true })).toHaveValue("Sí");
  await foto(page, "U65", "ambito-hps-marca-aplica-hps");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await page.reload();
  await expect(valorCampo(page, "Ámbito")).toHaveText("HPS");
  await expect(valorCampo(page, "Aplica HPS")).toHaveText("Sí");
  await foto(page, "U65", "tras-recargar");
});

test(`${titulo("U66")} [EXP-085/indicar-si-aplica-agedys] [EXP-226/indicar-si-se-hace-seguimiento-del-estado] [EXP-227/indicar-si-el-expediente-esta-en-listas] [EXP-228/indicar-si-aplica-la-tarea-s4h]`, async ({
  page,
}) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 112);
  await editar(page);
  await page.getByLabel("Aplica HPS", { exact: true }).selectOption("Sí");
  await page.getByLabel("Post-AGEDO", { exact: true }).selectOption("No");
  await page.getByLabel("Tarea S4H", { exact: true }).selectOption("No");
  await page.getByLabel("Aplica estado", { exact: true }).selectOption("No");
  await page.getByLabel("AGEDYS", { exact: true }).selectOption("generico");
  await foto(page, "U66", "indicadores-editados");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await page.reload();
  await expect(valorCampo(page, "Aplica HPS")).toHaveText("Sí");
  await expect(valorCampo(page, "Tarea S4H")).toHaveText("No");
  await expect(valorCampo(page, "Aplica estado")).toHaveText("No");
  await expect(valorCampo(page, "AGEDYS")).toHaveText("Sí, genérico (OTROS_COMERCIALES)");
  await editar(page);
  await expect(page.getByLabel("Post-AGEDO", { exact: true })).toHaveValue("No");
  await expect(page.getByLabel("AGEDYS", { exact: true })).toHaveValue("generico");
  await foto(page, "U66", "tras-recargar");
  await cancelar(page);
});

test(`${titulo("U67")} [EXP-086/importes]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 146);
  await editar(page);
  const lic = page.getByLabel("Importe de licitación (€)", { exact: true });
  const cont = page.getByLabel("Importe de contratación (€)", { exact: true });
  const guardados = async () => {
    const respuesta = await page.request.get("/api/expedientes/146");
    expect(respuesta.status()).toBe(200);
    const { general } = (await respuesta.json()) as {
      general: { clave: string; valor: unknown }[];
    };
    return ["importelicitacion", "importecontratacion"].map(
      (clave) => general.find((c) => c.clave === clave)?.valor,
    );
  };
  const antes = await guardados();
  for (const mal of ["abc", "1234.56"]) {
    await lic.fill(mal);
    await registrar(page);
    await expect(alerta(page)).toContainText(
      "El importe de licitación no es válido. Use el punto solo para los millares y la coma para los decimales, como en 1.234,56.",
    );
    await foto(page, "U67", mal === "abc" ? "importe-no-valido" : "punto-mal-puesto");
  }
  expect(await guardados()).toEqual(antes);

  await lic.fill("125.000,50");
  await cont.fill("98.500,25");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  await page.reload();
  await expect(valorCampo(page, "Importe de licitación")).toHaveText("125.000,50 €");
  await expect(valorCampo(page, "Importe de contratación")).toHaveText("98.500,25 €");
  await foto(page, "U67", "importes-guardados");

  // Abrir y registrar sin tocar nada: los importes se muestran con coma y el servidor no ve ningún cambio.
  await editar(page);
  await expect(lic).toHaveValue("125.000,5");
  await expect(cont).toHaveValue("98.500,25");
  await registrar(page);
  await expect(alerta(page)).toContainText("Ningún cambio que guardar");
  expect(await guardados()).toEqual([125000.5, 98500.25]);
  await foto(page, "U67", "sin-tocar-no-cambia");

  await lic.fill("1.234");
  await registrar(page);
  await expect(page.getByText("Expediente registrado.")).toBeVisible();
  expect(await guardados()).toEqual([1234, 98500.25]);
  await foto(page, "U67", "punto-de-millares");
});

test(titulo("U72"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 147);
  await editar(page);
  await page.getByLabel("Aplica estado", { exact: true }).selectOption("");
  await registrar(page);
  await expect(alerta(page)).toContainText("APLICAESTADO se ha de rellenar");
  await foto(page, "U72", "sin-aplica-estado");

  await page.getByLabel("Aplica estado", { exact: true }).selectOption("Sí");
  await page.getByLabel("AGEDYS", { exact: true }).selectOption("");
  await registrar(page);
  await expect(alerta(page)).toContainText("Se ha de indicar si aplica a AGEDYS");
  await foto(page, "U72", "sin-agedys");
  await cancelar(page);
  await expect(valorCampo(page, "Aplica estado")).toHaveText("Sí");
  await expect(valorCampo(page, "AGEDYS")).toHaveText("No");

  // El combo del ordinal solo ofrece 01..20; la regla del ordinal no numérico se comprueba también por la API.
  const fichaResp = await page.request.get("/api/expedientes/147");
  expect(fichaResp.status()).toBe(200);
  const ficha = (await fichaResp.json()) as {
    general: { clave: string; valor: string | number | null }[];
    fechas: { clave: string; valor: string | number | null }[];
    edicion: Record<string, string | number | null>;
  };
  const g = (clave: string) => String(ficha.general.find((c) => c.clave === clave)?.valor ?? "");
  const f = (clave: string) => String(ficha.fechas.find((c) => c.clave === clave)?.valor ?? "");
  const num = (clave: string) => {
    const v = ficha.general.find((c) => c.clave === clave)?.valor;
    return v === null || v === undefined || v === "" ? null : Number(v);
  };
  const idEd = (clave: string) => {
    const v = ficha.edicion[clave];
    return v === null || v === undefined || v === "" ? null : Number(v);
  };
  const putResp = await page.request.put("/api/expedientes/147", {
    data: {
      ambito: g("ambito"),
      aplicaestado: String(ficha.edicion.aplicaestado ?? ""),
      agedys: "no",
      hpsaplica: g("hpsaplica"),
      codexp: g("codexp"),
      codexplargo: g("codexplargo"),
      importelicitacion: num("importelicitacion"),
      importecontratacion: num("importecontratacion"),
      titulo: g("titulo"),
      objetocontrato: g("objetocontrato"),
      idgradoclasificacion: idEd("idgradoclasificacion"),
      nemotecnico: g("nemotecnico"),
      ordinal: "abc",
      idorganocontratacion: idEd("idorganocontratacion"),
      idejercito: idEd("idejercito"),
      idoficinaprograma: idEd("idoficinaprograma"),
      cods4h: g("cods4h"),
      npedido: g("npedido"),
      codproyecto: g("codproyecto"),
      codigoactividad: g("codigoactividad"),
      accesosharepoint: g("accesosharepoint"),
      observaciones: g("observaciones"),
      postagedo: String(ficha.edicion.postagedo ?? "Sí"),
      aplicatareas4h: g("aplicatareas4h"),
      fechainiciolicitacion: f("fechainiciolicitacion"),
      fechapreoferta: f("fechapreoferta"),
      fechaoferta: f("fechaoferta"),
      fechadesestimada: f("fechadesestimada"),
      fechaperdida: f("fechaperdida"),
      fechainiciocontrato: f("fechainiciocontrato"),
      fechafincontrato: f("fechafincontrato"),
      garantiameses: String(ficha.edicion.garantiameses ?? ""),
      fechaadjudicacion: f("fechaadjudicacion"),
      fechafirmacontrato: f("fechafirmacontrato"),
      fechacertificacion: f("fechacertificacion"),
    },
  });
  expect(putResp.status()).toBe(409);
  expect(await putResp.json()).toEqual({ error: "El ordinal ha de ser un valor numérico" });
});

test(`${titulo("U73")} [EXP-173/duplicados]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 147);
  await editar(page);

  const casos: [string, string, string, string][] = [
    ["Código", "24/0001", "El Código corto ya existe en el Expediente ID: 1", "codexp-duplicado"],
    [
      "N.º de pedido",
      "4500000017",
      "El NPedido ya existe en el Expediente ID: 1",
      "npedido-duplicado",
    ],
    [
      "Nemotécnico",
      "MUN15524-0001",
      "El Nemotécnico ya existe en el Expediente ID: 1",
      "nemotecnico-duplicado",
    ],
    [
      "Código de proyecto",
      "PRY-012",
      "El Código de Proyecto ya existe en el Expediente ID: 1",
      "codproyecto-duplicado",
    ],
  ];
  for (const [etiqueta, repetido, mensaje, slug] of casos) {
    const campo = page.getByLabel(etiqueta, { exact: true });
    const original = await campo.inputValue();
    await campo.fill(repetido);
    await registrar(page);
    await expect(alerta(page)).toContainText(mensaje);
    await foto(page, "U73", slug);
    await campo.fill(original);
  }
  await cancelar(page);
  await expect(valorCampo(page, "Código")).toHaveText("26/0147");
  await expect(valorCampo(page, "Nemotécnico")).toHaveText("REDSEC26-0147");
});

test(`${titulo("U75")} [EXP-175/no-quitar-agedys-con-dpd-vinculados]`, async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirFicha(page, 117);
  await expect(valorCampo(page, "AGEDYS")).toHaveText("Sí, expediente normal");
  await editar(page);
  await page.getByLabel("AGEDYS", { exact: true }).selectOption("no");
  await registrar(page);
  await expect(alerta(page)).toContainText("No se puede quitar AGEDYS: ya tiene DPDs vinculados.");
  await foto(page, "U75", "rechazo-quitar-agedys-con-dpds");
  await cancelar(page);
  await expect(valorCampo(page, "AGEDYS")).toHaveText("Sí, expediente normal");
});
