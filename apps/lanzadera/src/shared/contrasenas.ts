export const MENSAJE_CONTRASENA_DEBIL =
  "La contraseña es demasiado fácil de adivinar. Evite palabras comunes, secuencias, repeticiones, su correo y el nombre de la aplicación.";

/** Lo que debe quedar, como mínimo, al quitar todo lo que se adivina. */
const RESTO_MIN = 8;
const APLICACION = "lanzadera";
const COMUNES = [
  "administrador",
  "administrator",
  "admin",
  "bienvenido",
  "bienvenida",
  "welcome",
  "contrasena",
  "password",
  "p@ssw0rd",
  "passw0rd",
  "clave",
  "secreto",
  "usuario",
  "telefonica",
  "movistar",
  "defensa",
  "seguridad",
  "madrid",
  "espana",
  "primavera",
  "verano",
  "otono",
  "invierno",
  "iloveyou",
  "teamo",
];
const FILAS = [
  "abcdefghijklmnopqrstuvwxyz",
  "01234567890",
  "qwertyuiop",
  "asdfghjkl",
  "zxcvbnm",
  "1q2w3e4r5t6y7u8i9o0p",
  "1qaz2wsx3edc4rfv5tgb6yhn7ujm",
];
const SECUENCIAS = FILAS.flatMap((f) => [f, [...f].reverse().join("")]);

/** Sin mayúsculas ni tildes, para que «Contraseña» y «contrasena» sean lo mismo. */
const plano = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Quita los tramos de tres o más caracteres seguidos del alfabeto, de los números o del teclado. */
function sinSecuencias(texto: string): string {
  let resto = "";
  let i = 0;
  while (i < texto.length) {
    let largo = 0;
    for (const secuencia of SECUENCIAS) {
      let n = 3;
      while (i + n <= texto.length && secuencia.includes(texto.slice(i, i + n))) n++;
      if (n > 3) largo = Math.max(largo, n - 1);
    }
    if (largo === 0) resto += texto[i];
    i += largo || 1;
  }
  return resto;
}

/** ¿Se adivina con facilidad? Con `correo`, tiene en cuenta también el de la persona. */
export function contrasenaDebil(password: string, correo = ""): boolean {
  const clave = plano(password);
  const usuario = plano(correo.split("@")[0] ?? "");
  if (clave.includes(APLICACION)) return true;
  if (usuario.length >= 4 && clave.includes(usuario)) return true;
  const partes = usuario.split(/[^a-z0-9]+/).filter((p) => p.length >= 4);
  let resto = clave;
  for (const palabra of [...COMUNES, ...partes]) resto = resto.replaceAll(palabra, " ");
  resto = sinSecuencias(resto)
    .replace(/(.+?)\1+/gs, "$1")
    .replace(/\s/g, "");
  return resto.length < RESTO_MIN;
}
