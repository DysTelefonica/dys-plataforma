import JSZip from "jszip";

/*
 * El informe Word de las no conformidades (Informe.cls). La plantilla pone la cabecera, el pie y los estilos; aquí se escribe
 * el cuerpo, con las mismas tablas, colores y tamaños que deja Word cuando lo hace el Access.
 */

export type TareaInforme = { texto: string; inicio: string; previsto: string; real: string };
export type AccionInforme = { numero: string; texto: string; tareas: TareaInforme[] };
export type NcInforme = {
  titulo: string;
  /** Rótulo y valor: una columna cada uno. */
  principales: [rotulo: string, valor: string][];
  /** Una fila cada uno. */
  detalle: [rotulo: string, valor: string][];
  /** `null`: sin el apartado de acciones correctivas. */
  acciones: AccionInforme[] | null;
};

const AZUL = "0066FF";
const CELESTE = "C6D9F1";
const SEGOE = '<w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:cs="Segoe UI"/>';
/** Sin espacio entre párrafos: así van las tareas. */
const JUNTO = '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>';
const BORDES = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"]
  .map((lado) => `<w:${lado} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`)
  .join("")}</w:tblBorders>`;
/** El margen de la página: 1 cm (Informe.cls:63-70). */
const MARGEN = 567;

const ENTIDADES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
/** Lo que XML no admite se quita: con un solo carácter de esos, Word no abre el fichero. */
const escapar = (texto: string) =>
  texto
    // biome-ignore lint/suspicious/noControlCharactersInRegex: son justo los que hay que quitar
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/[&<>]/g, (c) => ENTIDADES[c] as string);

/** Cada línea, un párrafo, como al escribirlo con Word. */
const parrafos = (texto: string, letra = "", parrafo = "") =>
  texto
    .split(/\r\n|[\r\n\v]/)
    .map((linea) => {
      const formato = letra && `<w:rPr>${letra}</w:rPr>`;
      const propiedades = parrafo + formato;
      const trozos = escapar(linea)
        .split("\t")
        .map((trozo) => `<w:t xml:space="preserve">${trozo}</w:t>`)
        .join("<w:tab/>");
      return `<w:p>${propiedades && `<w:pPr>${propiedades}</w:pPr>`}${
        linea && `<w:r>${formato}${trozos}</w:r>`
      }</w:p>`;
    })
    .join("");

type Celda = { ancho: number; contenido: string; fondo?: string };
const fila = (celdas: Celda[], propiedades = "") =>
  `<w:tr>${propiedades && `<w:trPr>${propiedades}</w:trPr>`}${celdas
    .map(
      ({ ancho, contenido, fondo }) =>
        `<w:tc><w:tcPr><w:tcW w:w="${ancho}" w:type="pct"/>${
          fondo ? `<w:shd w:val="clear" w:color="auto" w:fill="${fondo}"/>` : ""
        }</w:tcPr>${contenido}</w:tc>`,
    )
    .join("")}</w:tr>`;

/** `anchos`, en cincuentavos de tanto por ciento, como los guarda Word: 5000 es la página entera. */
const tabla = (anchos: number[], filas: string[], bordes = BORDES) =>
  `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${bordes}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="70" w:type="dxa"/><w:right w:w="70" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${anchos
    .map((ancho) => `<w:gridCol w:w="${Math.round((ancho / 5000) * ANCHO_UTIL)}"/>`)
    .join("")}</w:tblGrid>${filas.join("")}</w:tbl>`;
/** El de un A4 apaisado con esos márgenes, en vigésimos de punto. */
const ANCHO_UTIL = 16_838 - 2 * MARGEN;

const NEGRITA_AZUL = `<w:b/><w:color w:val="${AZUL}"/>`;
const ROTULO = `${SEGOE}${NEGRITA_AZUL}`;
const TITULO_ACCION = `${ROTULO}<w:sz w:val="24"/>`;

const ANCHOS_DETALLE = [750, 4250];
const ANCHOS_TAREA = [3500, 500, 500, 500];
const celdas = (anchos: number[], textos: string[], letra = "", parrafo = "", fondo?: string) =>
  anchos.map((ancho, i) => ({
    ancho,
    contenido: parrafos(textos[i] ?? "", letra, parrafo),
    ...(fondo && { fondo }),
  }));

/** `InsertarTablaTareas`: la cabecera se repite en cada página. */
const tablaTareas = (tareas: TareaInforme[]) =>
  tabla(ANCHOS_TAREA, [
    fila(
      celdas(
        ANCHOS_TAREA,
        ["Tarea", "Fecha Inicio", "F. Fin Prevista", "Fecha Fin Real"],
        NEGRITA_AZUL,
        JUNTO,
        CELESTE,
      ),
      "<w:tblHeader/>",
    ),
    ...tareas.map((t) =>
      fila(celdas(ANCHOS_TAREA, [t.texto, t.inicio, t.previsto, t.real], "", JUNTO)),
    ),
  ]);

/** `InsertarAccionesCorrectivas`. */
const apartadoAcciones = (acciones: AccionInforme[]) => [
  tabla(
    [5000],
    [
      fila(
        celdas(
          [5000],
          ["Acciones Correctivas"],
          `${SEGOE}<w:b/><w:color w:val="FFFFFF"/><w:sz w:val="24"/>`,
          "",
          AZUL,
        ),
      ),
    ],
  ),
  ...acciones.flatMap(({ numero, texto, tareas }) => [
    parrafos("", "", JUNTO),
    tabla([5000], [fila(celdas([5000], [`Nº:${numero}      ${texto}`], TITULO_ACCION))], ""),
    ...(tareas.length > 0 ? [parrafos("", "", JUNTO), tablaTareas(tareas)] : []),
  ]),
];

/**
 * `InsertarNoConformidad`. Cada una empieza página con su primer párrafo y no deja ninguno detrás: un salto aparte, si la
 * anterior llena la hoja, cae en la siguiente y la deja en blanco.
 */
function bloque(nc: NcInforme, i: number): string {
  const anchos = nc.principales.map(() => Math.floor(5000 / nc.principales.length));
  return [
    parrafos("", "", i > 0 ? "<w:pageBreakBefore/>" : ""),
    parrafos(nc.titulo, "", '<w:pStyle w:val="Ttulo1"/>'),
    tabla(anchos, [
      fila(
        celdas(
          anchos,
          nc.principales.map(([rotulo]) => rotulo),
          NEGRITA_AZUL,
          "",
          CELESTE,
        ),
      ),
      fila(
        celdas(
          anchos,
          nc.principales.map(([, valor]) => valor),
        ),
      ),
    ]),
    "<w:p/>",
    tabla(
      ANCHOS_DETALLE,
      nc.detalle.map(([rotulo, valor]) =>
        fila([
          { ancho: 750, contenido: parrafos(rotulo, ROTULO) },
          { ancho: 4250, contenido: parrafos(valor, `${SEGOE}<w:color w:val="000000"/>`) },
        ]),
      ),
    ),
    ...(nc.acciones ? ["<w:p/>", ...apartadoAcciones(nc.acciones)] : []),
  ].join("");
}

/** Detrás de la última tabla Word exige un párrafo: uno de un punto, que no abre otra página. */
const FINAL =
  '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>';
const DOCUMENTO = "word/document.xml";

/**
 * Cada NC, en su página. `fecha` es la del pie: Word la actualiza al abrirlo, pero otros programas enseñan la que hubiera
 * guardada en la plantilla.
 */
export async function crearInforme(
  plantilla: Buffer,
  ncs: NcInforme[],
  fecha: string,
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(plantilla);
  const original = await zip.file(DOCUMENTO)?.async("string");
  const partes = original?.match(
    /^([\s\S]*?<w:body>)[\s\S]*?(<w:sectPr\b(?:(?!<w:sectPr\b)[\s\S])*<\/w:sectPr>\s*<\/w:body>[\s\S]*)$/,
  );
  if (!partes) throw new Error("The report template has no body or page settings");
  const [, principio, final] = partes as unknown as [string, string, string];
  const conMargenes = final.replace(/<w:pgMar\b[^>]*>/, (margenes) =>
    margenes.replace(/\bw:(top|right|bottom|left)="[^"]*"/g, `w:$1="${MARGEN}"`),
  );
  zip.file(DOCUMENTO, principio + ncs.map(bloque).join("") + FINAL + conMargenes);

  for (const pie of zip.file(/^word\/footer\d*\.xml$/)) {
    const xml = await pie.async("string");
    zip.file(
      pie.name,
      xml.replace(
        /(<w:instrText[^>]*> *TIME\b[^<]*<\/w:instrText>(?:(?!<w:t[ >])[\s\S])*?<w:t(?: [^>]*)?>)[^<]*/g,
        (_todo, antes: string) => antes + escapar(fecha),
      ),
    );
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
