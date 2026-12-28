import JSZip from "jszip";

/** Una plantilla inventada con lo que usa el informe: la cabecera con su título, el pie con la fecha y la página apaisada. */
export async function plantillaDePrueba(titulo: string): Promise<Buffer> {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const P = "http://schemas.openxmlformats.org/package/2006";
  const TIPO = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="${TIPO}.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="${TIPO}.header+xml"/><Override PartName="/word/footer1.xml" ContentType="${TIPO}.footer+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/header" Target="header1.xml"/><Relationship Id="rId2" Type="${R}/footer" Target="footer1.xml"/></Relationships>`,
  );
  zip.file("word/header1.xml", `<w:hdr ${W}><w:p><w:r><w:t>${titulo}</w:t></w:r></w:p></w:hdr>`);
  zip.file(
    "word/footer1.xml",
    `<w:ftr ${W}><w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TIME \\@ "dddd" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>una fecha antigua</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
  );
  zip.file(
    "word/document.xml",
    `<w:document ${W} xmlns:r="${R}"><w:body><w:p><w:r><w:t>Se sustituye</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rId1"/><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1701" w:right="1417" w:bottom="1701" w:left="1417" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

export type Bloque = string | string[][];

/** Lo que se lee en un informe: los títulos y párrafos sueltos, y cada tabla por filas; dentro de una celda, por líneas. */
export async function leerDocx(docx: Buffer) {
  const zip = await JSZip.loadAsync(docx);
  const parte = (nombre: string) => zip.file(nombre)?.async("string") ?? "";
  const xml = await parte("word/document.xml");
  const lineas = (trozo: string) =>
    [...trozo.matchAll(/<w:p>([\s\S]*?)<\/w:p>|<w:p\/>/g)].map(([, p = ""]) =>
      [...p.matchAll(/<w:t [^>]*>([^<]*)<\/w:t>|<w:tab\/>/g)].map(([, t]) => t ?? "\t").join(""),
    );
  const bloques = [...xml.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p>[\s\S]*?<\/w:p>/g)];
  const cuerpo = bloques.flatMap(([todo, tabla]): Bloque[] => {
    if (tabla === undefined) return lineas(todo).filter(Boolean);
    const filas = [...tabla.matchAll(/<w:tr>([\s\S]*?)<\/w:tr>/g)].map(([, tr = ""]) => tr);
    return [
      filas.map((tr) =>
        [...tr.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map(([, tc = ""]) => lineas(tc).join("\n")),
      ),
    ];
  });
  return {
    xml,
    cuerpo,
    paginas: xml.split('<w:br w:type="page"/>').length,
    cabecera: await parte("word/header1.xml"),
    pie: await parte("word/footer1.xml"),
  };
}
