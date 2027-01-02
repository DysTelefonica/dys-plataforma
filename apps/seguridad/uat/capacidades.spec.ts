import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { IDS_TIPOS_CERTIFICADOS, TIPOS_CERTIFICADOS } from "../src/shared/tipos.js";
import { captura, testConBase, titulo } from "./ayudas.js";

const PDF = Buffer.from("%PDF-1.4\nPrueba UAT capacidades\n%%EOF\n", "utf8");
const CERTIFICADOS = 18;

const resultados = (p: Page) => p.getByRole("region", { name: "Resultados de búsqueda" });
const vistaRapida = (p: Page) =>
  p.getByRole("complementary", { name: "Vista rápida del registro" });
const panelContexto = (p: Page) =>
  p.getByRole("complementary", { name: "Documentos adjuntos, relaciones y ayuda" });
const aviso = (p: Page) => p.locator(".aviso-estado");
const ficha = (p: Page, id: number, asunto: string) =>
  p.getByRole("heading", { name: `#${id} · ${asunto}`, level: 1 });
const conteo = (p: Page) => resultados(p).locator(".resumen-conteo");
const boton = (donde: Page | Locator, name: string) =>
  donde.getByRole("button", { name, exact: true });

const buscador = (url: string, avanzada = false) =>
  `${url}/seguridad/buscador?tipo=${CERTIFICADOS}${avanzada ? "&modo=avanzada" : ""}`;

/** What an input offers from the values already used. */
const sugeridos = (campo: Locator) =>
  campo.evaluate((e) => [...((e as HTMLInputElement).list?.options ?? [])].map((o) => o.value));

const idDeLaUrl = (p: Page) =>
  Number(/\/registros\/18\/(\d+)$/.exec(new URL(p.url()).pathname)?.[1]);

async function bytesDe(p: Page, enlace: Locator): Promise<Buffer> {
  const [descarga] = await Promise.all([p.waitForEvent("download"), enlace.click()]);
  return readFileSync(await descarga.path());
}

/** New record from the list on screen, of the type it is filtered by. Gives back its number. */
async function alta(p: Page, asunto: string): Promise<number> {
  await boton(p, "Nuevo registro").click();
  const dialogo = p.getByRole("dialog", { name: "Nuevo registro de Seguridad" });
  await expect(dialogo.getByLabel("Tipo de registro")).toHaveValue(String(CERTIFICADOS));
  await dialogo.getByLabel("Asunto").fill(asunto);
  await dialogo.getByLabel(/^Fecha\b/).fill("2026-05-04");
  await dialogo.getByRole("checkbox", { name: "TdE", exact: true }).check();
  const emisor = dialogo.getByLabel("Emisor / Autor", { exact: true });
  await expect.poll(() => sugeridos(emisor)).toContain("Entidad Certificadora Prueba");
  await emisor.fill("Entidad Certificadora Prueba");
  await boton(dialogo, "Crear registro").click();
  await expect(aviso(p)).toContainText("Registro creado correctamente.");
  const id = idDeLaUrl(p);
  await expect(ficha(p, id, asunto)).toBeVisible();
  return id;
}

async function adjuntar(p: Page, nombre: string): Promise<void> {
  await boton(panelContexto(p), "Subir adjunto").click();
  const dialogo = p.getByRole("dialog", { name: "Subir documento adjunto" });
  await dialogo
    .locator('input[type="file"]')
    .setInputFiles({ name: nombre, mimeType: "application/pdf", buffer: PDF });
  await boton(dialogo, "Subir adjunto").click();
  await expect(dialogo).toHaveCount(0);
  await expect(panelContexto(p)).toContainText(nombre);
}

/** From the list, looks the record up by its subject and opens its quick view. */
async function elegirEnLaLista(p: Page, destino: string, id: number, asunto: string) {
  await p.goto(destino);
  await p.locator("#buscador-q").fill(asunto);
  await boton(p, "Buscar").click();
  await expect(conteo(p)).toContainText("1 registro encontrado");
  await boton(resultados(p), `Abrir vista rápida del registro ${id} de Certificados`).click();
  await expect(vistaRapida(p).getByRole("heading", { level: 2 })).toContainText(asunto);
}

async function abrirDesdeLaLista(p: Page, destino: string, id: number, asunto: string) {
  await elegirEnLaLista(p, destino, id, asunto);
  await vistaRapida(p).getByRole("link", { name: "Abrir ficha completa" }).click();
  await expect(ficha(p, id, asunto)).toBeVisible();
}

async function copiar(p: Page, id: number, asunto: string): Promise<number> {
  await boton(p, "Copiar registro").click();
  const dialogo = p.getByRole("dialog", { name: /Copiar registro/ });
  await expect(dialogo.getByLabel("Asunto")).toHaveValue(asunto);
  await boton(dialogo, "Crear copia").click();
  await expect(aviso(p)).toContainText("Registro copiado correctamente.");
  const copia = idDeLaUrl(p);
  expect(copia).not.toBe(id);
  await expect(ficha(p, copia, asunto)).toBeVisible();
  await expect(panelContexto(p)).toContainText("Documentos adjuntos (0)");
  return copia;
}

async function eliminar(p: Page): Promise<void> {
  await boton(p, "Eliminar").click();
  await boton(
    p.getByRole("dialog", { name: /Eliminar registro/ }),
    "Eliminar definitivamente",
  ).click();
  await expect(aviso(p)).toContainText("Registro eliminado correctamente.");
}

/** Relates the record on screen with the seeded Correspondencia n.º 1, looked up by type and text. */
async function relacionar(p: Page): Promise<void> {
  await boton(panelContexto(p), "Añadir relación").click();
  const dialogo = p.getByRole("dialog", { name: "Añadir relación" });
  await dialogo.getByLabel(/^Tipo de registro/).selectOption("13");
  const texto = dialogo.getByLabel(/^Buscar registro/);
  await texto.fill("Oficio de entrada");
  await boton(dialogo, "Buscar").click();
  const encontrados = dialogo.locator(".relacion-candidato-item");
  await expect(encontrados).toHaveCount(1);
  // Without the text, every one of the chosen type is back.
  await texto.fill("");
  await boton(dialogo, "Buscar").click();
  await expect(encontrados).toHaveCount(2);
  const elegido = encontrados.filter({ hasText: "#1 · Oficio de entrada prueba 01" });
  await expect(elegido).toContainText("Correspondencia");
  await boton(elegido, "Vincular").click();
  await expect(dialogo).toHaveCount(0);
  await expect(aviso(p)).toContainText("Relación añadida correctamente.");
  await expect(panelContexto(p)).toContainText("#1 · Oficio de entrada prueba 01");
}

testConBase(
  `${titulo("CP01")} [SEG-002/elegir-el-tipo-desde-el-menu] [SEG-011/elegir-el-tipo] [SEG-102/filtrar-por-el-tipo-elegido] [SEG-104/ver-todos-los-tipos] [SEG-105/leer-la-descripcion]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    await p.goto(`${url}/seguridad/`);
    await p
      .getByRole("navigation", { name: "Menú principal de Seguridad" })
      .getByRole("link", { name: "Búsqueda avanzada por tipo" })
      .click();
    await expect(
      p.getByRole("heading", { name: "Búsqueda avanzada por tipo", level: 1 }),
    ).toBeVisible();
    await boton(p, "Catálogo de tipos").click();
    const dialogo = p.getByRole("dialog", { name: /Catálogo de tipos de registro/ });
    const filas = dialogo.locator("tbody tr");
    await expect(filas).toHaveCount(21);
    await dialogo.locator("#filtro-catalogo-tipos").fill("Certificados");
    await expect(filas).toHaveCount(1);
    await expect(filas).toContainText("Certificados de seguridad emitidos o recibidos.");
    await dialogo.locator("#filtro-catalogo-tipos").fill("");
    await expect(filas).toHaveCount(21);
    for (const { nombre, descripcion } of TIPOS_CERTIFICADOS) {
      const fila = filas.filter({ has: p.getByText(nombre, { exact: true }) });
      await expect(fila).toContainText(descripcion);
    }
    await captura(p, "CP01");
    await boton(
      filas.filter({ has: p.getByText("Certificados", { exact: true }) }),
      "Buscar",
    ).click();
    await expect(dialogo).toHaveCount(0);
    await expect(p.locator("#titulo-campos-tipo")).toHaveText(
      "Filtros específicos · 18. Certificados",
    );
    await expect(conteo(p)).toContainText("2 registros encontrados");

    // The same list, from the unified search.
    await p.goto(`${url}/seguridad/buscador`);
    await boton(p, "Catálogo de tipos").click();
    await boton(
      filas.filter({ has: p.getByText("Normativas", { exact: true }) }),
      "Buscar",
    ).click();
    await expect(p.locator("#buscador-tipo")).toHaveValue("22");
    await expect(conteo(p)).toContainText("2 registros encontrados");
  },
);

testConBase(
  `${titulo("CP02")} [SEG-100/quitar-cada-filtro] [SEG-114/vaciar-los-criterios]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    await p.goto(
      `${url}/seguridad/buscador?tipo=13&asunto=Oficio&notas=Correspondencia&desde=2020-01-01&hasta=2030-12-31&q=entrada`,
    );
    const filtros = p.getByRole("region", { name: "Filtros aplicados" });
    await expect(conteo(p)).toContainText("1 registro encontrado");
    await captura(p, "CP02");
    await boton(filtros, "Quitar filtro Texto").click();
    await expect(conteo(p)).toContainText("2 registros encontrados");
    await expect(p.locator("#buscador-q")).toHaveValue("");
    for (const [filtro, campo] of [
      ["Notas", "#filtro-notas"],
      ["Desde", "#filtro-desde"],
      ["Hasta", "#filtro-hasta"],
      ["Tipo", "#buscador-tipo"],
      ["Asunto", "#filtro-asunto"],
    ] as const) {
      await boton(filtros, `Quitar filtro ${filtro}`).click();
      await expect(p.locator(campo)).toHaveValue("");
    }
    await expect(filtros).toHaveCount(0);

    await p.goto(`${url}/seguridad/buscador?modo=avanzada&tipo=13`);
    await p.locator("#campo-referenciacorrespondencia").fill("COR-PRUEBA-001");
    await p.locator("#filtro-asunto").fill("Oficio");
    await p.getByRole("button", { name: "TdE", exact: true }).click();
    await boton(p, "Buscar").click();
    await expect(conteo(p)).toContainText("1 registro encontrado");
    await boton(p, "Limpiar").click();
    await expect(filtros).toHaveCount(0);
    await expect(p.locator("#filtro-asunto")).toHaveValue("");
    await expect(p.getByRole("button", { name: "TdE", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await p.locator("#buscador-tipo").selectOption("13");
    await expect(p.locator("#campo-referenciacorrespondencia")).toHaveValue("");
    await expect(conteo(p)).toContainText("2 registros encontrados");
  },
);

testConBase(
  `${titulo("CP03")} [SEG-008/alta-desde-el-buscador] [SEG-071/alta-eligiendo-el-tipo] [SEG-087/guardar-el-registro] [SEG-112/dar-el-numero] [SEG-091/sugerir-los-valores-usados] [SEG-061/anadir-adjuntos] [SEG-067/abrir-el-adjunto] [SEG-068/copiar-el-registro] [SEG-069/eliminar-el-registro] [SEG-094/quitar-el-adjunto]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    const asunto = "Prueba UAT ciclo del buscador";
    await p.goto(`${url}/seguridad/buscador`);
    await p.locator("#buscador-tipo").selectOption(String(CERTIFICADOS));
    const id = await alta(p, asunto);
    await expect(p.locator(".ficha-principal")).toContainText("Entidad Certificadora Prueba");
    await adjuntar(p, "ciclo-buscador.pdf");

    await elegirEnLaLista(p, buscador(url), id, asunto);
    const descargar = vistaRapida(p).getByRole("link", { name: "Descargar ciclo-buscador.pdf" });
    expect(await bytesDe(p, descargar)).toEqual(PDF);
    await captura(p, "CP03");

    await abrirDesdeLaLista(p, buscador(url), id, asunto);
    await copiar(p, id, asunto);
    await eliminar(p);

    await abrirDesdeLaLista(p, buscador(url), id, asunto);
    await boton(panelContexto(p), "Quitar adjunto ciclo-buscador.pdf").click();
    await boton(
      p.getByRole("dialog", { name: "Quitar documento adjunto" }),
      "Eliminar adjunto",
    ).click();
    await expect(panelContexto(p)).toContainText("Documentos adjuntos (0)");
    await eliminar(p);
    await p.goto(`${buscador(url)}&q=${encodeURIComponent(asunto)}`);
    await expect(resultados(p).getByRole("heading", { name: "Sin resultados" })).toBeVisible();
  },
);

testConBase(
  `${titulo("CP04")} [SEG-070/relacionar-el-registro] [SEG-093/relacionar-desde-la-ficha] [SEG-106/buscar-por-tipo-y-asunto] [SEG-107/vaciar-el-asunto] [SEG-017/relacionar-el-elegido] [SEG-016/quitar-la-relacion]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    const asunto = "Prueba UAT relacionar";
    await p.goto(buscador(url));
    const id = await alta(p, asunto);
    await abrirDesdeLaLista(p, buscador(url), id, asunto);
    await relacionar(p);
    await p.reload();
    await expect(panelContexto(p)).toContainText("Registros relacionados (1)");
    await captura(p, "CP04");
    await boton(panelContexto(p), "Quitar relación con Correspondencia #1").click();
    await boton(p.getByRole("dialog", { name: "Quitar relación" }), "Quitar relación").click();
    await expect(panelContexto(p)).toContainText("Registros relacionados (0)");
    await p.goto(`${url}/seguridad/registros/13/1`);
    await expect(ficha(p, 1, "Oficio de entrada prueba 01")).toBeVisible();
    await p.goto(`${url}/seguridad/registros/18/${id}`);
    await eliminar(p);
  },
);

testConBase(
  `${titulo("CP05")} [SEG-088/guardar-los-cambios] [SEG-089/preguntar-al-salir] [SEG-101/actualizar-el-listado]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    const asunto = "Prueba UAT antes de editar";
    await p.goto(buscador(url));
    const id = await alta(p, asunto);
    await abrirDesdeLaLista(p, buscador(url), id, asunto);

    await boton(p, "Editar").click();
    const edicion = p.locator(".ficha-bloque-edicion");
    await edicion.getByLabel("Referencia", { exact: true }).fill("CRT-UAT-CP05");
    await boton(edicion, "Cancelar").click();
    const pregunta = p.getByRole("dialog", {
      name: "¿Desea guardar los cambios antes de salir?",
    });
    await expect(pregunta).toBeVisible();
    await captura(p, "CP05");
    await boton(pregunta, "Guardar").click();
    await expect(aviso(p)).toContainText("Cambios guardados correctamente.");
    await expect(p.locator(".ficha-principal")).toContainText("CRT-UAT-CP05");

    await boton(p, "Editar").click();
    await edicion.getByLabel("Asunto").fill(`${asunto}: cambiado`);
    await boton(edicion, "Guardar cambios").click();
    await expect(ficha(p, id, `${asunto}: cambiado`)).toBeVisible();

    // Back in the list, with the same search, the new subject is there.
    await p.goBack();
    await expect(conteo(p)).toContainText("1 registro encontrado");
    await expect(resultados(p).locator("tbody tr")).toContainText(`${asunto}: cambiado`);
    await p.goto(`${url}/seguridad/registros/18/${id}`);
    await eliminar(p);
  },
);

testConBase(
  `${titulo("CP06")} [SEG-013/alta-del-mismo-tipo] [SEG-116/sugerir-los-valores-usados] [SEG-073/abrir-la-ficha] [SEG-074/abrir-el-adjunto] [SEG-075/exportar-los-resultados] [SEG-076/copiar-el-registro] [SEG-077/eliminar-el-registro] [SEG-078/ver-las-relaciones] [SEG-079/relacionar-el-registro]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    const asunto = "Prueba UAT ciclo de la avanzada";
    const avanzada = buscador(url, true);
    await p.goto(avanzada);
    await expect
      .poll(() => sugeridos(p.locator("#campo-emisorautorcertificado")))
      .toContain("Entidad Certificadora Prueba");
    const id = await alta(p, asunto);
    await adjuntar(p, "ciclo-avanzada.pdf");

    await abrirDesdeLaLista(p, avanzada, id, asunto);
    await relacionar(p);

    await elegirEnLaLista(p, avanzada, id, asunto);
    await expect(vistaRapida(p)).toContainText("Registros relacionados (1)");
    await expect(
      vistaRapida(p).getByRole("link", { name: /Oficio de entrada prueba 01/ }),
    ).toHaveAttribute("href", "/seguridad/registros/13/1");
    const descargar = vistaRapida(p).getByRole("link", { name: "Descargar ciclo-avanzada.pdf" });
    expect(await bytesDe(p, descargar)).toEqual(PDF);
    await captura(p, "CP06");

    const libro = await bytesDe(p, boton(resultados(p), "Exportar Excel"));
    expect(libro.subarray(0, 2).toString("ascii")).toBe("PK");

    await vistaRapida(p).getByRole("link", { name: "Abrir ficha completa" }).click();
    await copiar(p, id, asunto);
    await eliminar(p);
    await abrirDesdeLaLista(p, avanzada, id, asunto);
    await eliminar(p);
    await p.goto(`${avanzada}&q=${encodeURIComponent(asunto)}`);
    await expect(resultados(p).getByRole("heading", { name: "Sin resultados" })).toBeVisible();
  },
);

testConBase(
  `${titulo("CP07")} [SEG-099/volver-a-contar] [SEG-108/abrir-la-ficha]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    await p.goto(`${url}/seguridad/anexos-inalcanzables`);
    await boton(p, "Comprobar anexos ahora").click();
    const inalcanzables = p
      .getByRole("region", { name: "Resumen de la comprobación" })
      .locator(".kpi-valor")
      .nth(2);
    await expect(inalcanzables).toHaveText("1");
    const [respuesta] = await Promise.all([
      p.waitForResponse((r) => r.url().endsWith("/api/anexos-inalcanzables/comprobar")),
      boton(p, "Volver a comprobar ahora").first().click(),
    ]);
    expect(respuesta.status()).toBe(200);
    await expect(inalcanzables).toHaveText("1");

    await p.goto(`${url}/seguridad/relaciones?tipo=13`);
    await p
      .getByRole("button", { name: /Ver relaciones del registro 1 de Correspondencia/ })
      .click();
    await captura(p, "CP07");
    await p
      .getByRole("complementary", { name: "Detalle de relaciones" })
      .getByRole("link", { name: /Consulta buzón seguridad industrial prueba 01/ })
      .click();
    await expect(ficha(p, 1, "Consulta buzón seguridad industrial prueba 01")).toBeVisible();
  },
);

testConBase(
  `${titulo("TI01")} [SEG-039/datos-de-su-busqueda] [SEG-040/datos-de-su-busqueda] [SEG-041/datos-de-su-busqueda] [SEG-042/datos-de-su-busqueda] [SEG-043/datos-de-su-busqueda] [SEG-044/datos-de-su-busqueda] [SEG-045/datos-de-su-busqueda] [SEG-046/datos-de-su-busqueda] [SEG-047/datos-de-su-busqueda] [SEG-048/datos-de-su-busqueda] [SEG-049/datos-de-su-busqueda] [SEG-050/datos-de-su-busqueda] [SEG-051/datos-de-su-busqueda] [SEG-052/datos-de-su-busqueda] [SEG-053/datos-de-su-busqueda] [SEG-054/datos-de-su-busqueda] [SEG-055/datos-de-su-busqueda] [SEG-056/datos-de-su-busqueda] [SEG-057/datos-de-su-busqueda] [SEG-058/datos-de-su-busqueda] [SEG-059/datos-de-su-busqueda]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    await p.goto(`${url}/seguridad/buscador?modo=avanzada`);
    for (const { id, nombre, campos } of TIPOS_CERTIFICADOS) {
      await p.locator("#buscador-tipo").selectOption(String(id));
      const suyos = p.locator(".panel-campos-tipo");
      await expect(suyos.getByRole("heading")).toHaveText(`Filtros específicos · ${id}. ${nombre}`);
      for (const { etiqueta, tipo } of campos) {
        const nombres = tipo === "fecha" ? [`${etiqueta} desde`, `${etiqueta} hasta`] : [etiqueta];
        for (const suyo of nombres) {
          await expect(suyos.getByLabel(suyo, { exact: true }), `${id}: ${suyo}`).toBeVisible();
        }
      }
      // Its records, and of no other type.
      await expect(resultados(p).locator("tbody tr").first()).toBeVisible();
      await expect
        .poll(() =>
          resultados(p)
            .locator("tbody .insignia-tipo")
            .evaluateAll((e) => [...new Set(e.map((x) => x.getAttribute("title")))]),
        )
        .toEqual([`${id} · ${nombre}`]);
    }
    await captura(p, "TI01");
  },
);

testConBase(
  `${titulo("TI02")} [SEG-018/datos-de-su-ficha] [SEG-019/datos-de-su-ficha] [SEG-020/datos-de-su-ficha] [SEG-021/datos-de-su-ficha] [SEG-022/datos-de-su-ficha] [SEG-023/datos-de-su-ficha] [SEG-024/datos-de-su-ficha] [SEG-025/datos-de-su-ficha] [SEG-026/datos-de-su-ficha] [SEG-027/datos-de-su-ficha] [SEG-028/datos-de-su-ficha] [SEG-029/datos-de-su-ficha] [SEG-030/datos-de-su-ficha] [SEG-031/datos-de-su-ficha] [SEG-032/datos-de-su-ficha] [SEG-033/datos-de-su-ficha] [SEG-034/datos-de-su-ficha] [SEG-035/datos-de-su-ficha] [SEG-036/datos-de-su-ficha] [SEG-037/datos-de-su-ficha] [SEG-038/datos-de-su-ficha]`,
  async ({ page: p, abrir }) => {
    const { url } = await abrir({});
    expect(IDS_TIPOS_CERTIFICADOS).toHaveLength(21);
    for (const { id, nombre, etiquetaFecha, campos } of TIPOS_CERTIFICADOS) {
      await p.goto(`${url}/seguridad/registros/${id}/1`);
      await expect(p.locator(".ficha-cabecera")).toContainText(`${id} · ${nombre}`);
      await expect(p.locator(".ficha-principal dt")).toHaveText(campos.map((c) => c.etiqueta));
      await boton(p, "Editar").click();
      const edicion = p.locator(".ficha-bloque-edicion");
      for (const suyo of ["Asunto", etiquetaFecha, "Notas", ...campos.map((c) => c.etiqueta)]) {
        await expect(
          edicion.getByLabel(new RegExp(`^${suyo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( \\*)?$`)),
          `${id}: ${suyo}`,
        ).not.toHaveCount(0);
      }
    }
    await captura(p, "TI02");
  },
);
