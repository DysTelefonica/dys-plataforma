/* Lo único de Node que usan las pruebas: leer una hoja de estilo como texto. El paquete no depende de `@types/node`. */
declare module "node:fs" {
  export function readFileSync(ruta: URL, codificacion: "utf8"): string;
}
