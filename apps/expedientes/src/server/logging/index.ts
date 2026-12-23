// Shim: el registro vive en `@dys/registro`. Se mantiene esta ruta para los módulos
// que aún la importan; `userContextFromIdentity` es de la aplicación (conoce `Identidad`).
export * from "@dys/registro";
export { userContextFromIdentity } from "../logging-identidad.js";
