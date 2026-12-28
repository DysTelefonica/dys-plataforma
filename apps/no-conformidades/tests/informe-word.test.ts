import JSZip from "jszip";
import { expect, it } from "vitest";
import { crearInforme, type NcInforme } from "../src/server/informe-word.js";
import { leerDocx, plantillaDePrueba } from "./docx.js";

const nc = (cambios: Partial<NcInforme> = {}): NcInforme => ({
  titulo: "NO CONFORMIDAD NC0001",
  principales: [
    ["NC", "NC0001"],
    ["F.Cierre", ""],
  ],
  detalle: [["Descripción", "Inventada"]],
  acciones: [],
  ...cambios,
});
const crear = async (...ncs: NcInforme[]) =>
  leerDocx(await crearInforme(await plantillaDePrueba("INFORME"), ncs, "lunes, 1 de enero"));

it("las tablas del Access, en su orden; una acción sin tareas no lleva la suya", async () => {
  const { cuerpo, paginas } = await crear(
    nc({
      acciones: [
        {
          numero: "1",
          texto: "Primera",
          tareas: [{ texto: "Tarea", inicio: "01/02/2026", previsto: "02/02/2026", real: "" }],
        },
        { numero: "2", texto: "Segunda", tareas: [] },
      ],
    }),
  );
  expect(cuerpo).toEqual([
    "NO CONFORMIDAD NC0001",
    [
      ["NC", "F.Cierre"],
      ["NC0001", ""],
    ],
    [["Descripción", "Inventada"]],
    [["Acciones Correctivas"]],
    [["Nº:1      Primera"]],
    [
      ["Tarea", "Fecha Inicio", "F. Fin Prevista", "Fecha Fin Real"],
      ["Tarea", "01/02/2026", "02/02/2026", ""],
    ],
    [["Nº:2      Segunda"]],
  ]);
  expect(paginas).toBe(1);
});

it("cada una en su página, y sin el apartado de acciones si no lo lleva", async () => {
  const { xml, cuerpo, paginas } = await crear(nc(), nc({ titulo: "OTRA", acciones: null }));
  expect(paginas).toBe(2);
  // El salto, en el primer párrafo de la segunda y pegado a la tabla de antes: suelto, dejaría una hoja en blanco.
  expect(xml).toContain("</w:tbl><w:p><w:pPr><w:pageBreakBefore/></w:pPr></w:p>");
  expect(xml).not.toContain('w:type="page"');
  expect(cuerpo.filter((x) => typeof x === "string")).toEqual(["NO CONFORMIDAD NC0001", "OTRA"]);
  expect(cuerpo.filter((x) => JSON.stringify(x).includes("Acciones Correctivas"))).toHaveLength(1);
});

it("lo escrito sale tal cual: signos, líneas y tabuladores; lo que Word no admite se quita", async () => {
  const { xml, cuerpo } = await crear(
    nc({ detalle: [["Notas", "a < b & c > d\r\nsegunda\ntercera\tcon tabulador\u0001\uFFFF"]] }),
  );
  expect(cuerpo[2]).toEqual([
    ["Notas", "a &lt; b &amp; c &gt; d\nsegunda\ntercera\tcon tabulador"],
  ]);
  for (const malo of ["\u0001", "\uFFFF"]) expect(xml).not.toContain(malo);
});

it("la cabecera, de la plantilla; el pie, con la fecha de hoy; los márgenes, de un centímetro", async () => {
  const { xml, cabecera, pie } = await crear(nc());
  expect(cabecera).toContain("INFORME");
  expect(pie).toContain("<w:t>lunes, 1 de enero</w:t>");
  expect(pie).toContain('TIME \\@ "dddd"');
  expect(xml).toContain(
    '<w:pgMar w:top="567" w:right="567" w:bottom="567" w:left="567" w:header="500" w:footer="500" w:gutter="0"/>',
  );
  expect(xml).not.toContain("Se sustituye");
});

it("una plantilla sin cuerpo es un error, no un informe vacío", async () => {
  const vacia = await new JSZip().file("otra.txt", "").generateAsync({ type: "nodebuffer" });
  await expect(crearInforme(vacia, [nc()], "")).rejects.toThrow("template");
});
