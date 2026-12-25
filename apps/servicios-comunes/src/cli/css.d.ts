/** El CSS de @dys/ui entra como texto al compilar el CLI (esbuild, `--loader:.css=text`). */
declare module "*.css" {
  const texto: string;
  export default texto;
}
