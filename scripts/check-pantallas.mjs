// Comprueba las pantallas que una aplicación enseña como «Próximamente» (issue #608).
// Cada aplicación que las tiene guarda dos ficheros, los dos generados:
//   apps/<app>/pantallas-access.json                   qué se ha hecho con cada formulario que se puede abrir
//   apps/<app>/src/web/pendientes/pantallas.json       la descripción de las pantallas pintadas
// P1  cada formulario tiene pantalla, hecha o pintada, o dice a cuál equivale o por qué queda fuera.
// P2  cada función pendiente de paridad.json está dentro de la pantalla de su formulario.
// P3  no se pinta como próxima una pantalla que la web ya tiene.
// P4  las descripciones son coherentes: títulos sin repetir y enlaces a pantallas que existen.
// P5  las descripciones no llevan nada que parezca un dato personal o de la instalación.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REGISTRO = "pantallas-access.json";
const PINTADAS = "src/web/pendientes/pantallas.json";

const PROHIBIDO = [
  ["un correo", /[^\s@]+@[^\s@]+\.[a-z]{2,}/i],
  ["un documento de identidad", /\b(?:\d{8}|[XYZ]\d{7})[\s-]?[A-Z]\b/i],
  ["un teléfono", /\b[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{3}\b/],
  ["una ruta", /\b[a-z]:[\\/]|\\\\\w|(?:^|\s)\/\w+\/\w/i],
  ["una dirección web", /\bhttps?:|\bwww\./i],
];

const seccionesDe = (pantalla) => [
  ...(pantalla.pestanas ?? []).flatMap((p) => p.secciones),
  ...(pantalla.secciones ?? []),
];
const elementosDe = (pantalla) => seccionesDe(pantalla).flatMap((s) => s.elementos);
const capacidadesDe = (pantalla) =>
  new Set([pantalla, ...elementosDe(pantalla)].flatMap((cosa) => cosa.caps ?? []));
const repetidos = (valores) => [...new Set(valores.filter((v, i) => valores.indexOf(v) !== i))];

/** Todos los textos de un valor, también los de dentro. */
const textosDe = (valor) =>
  typeof valor === "string"
    ? [valor]
    : valor && typeof valor === "object"
      ? Object.values(valor).flatMap(textosDe)
      : [];

/** Los fallos de una aplicación, cada uno con su regla. `rutas`: las direcciones que sirve la web. */
export function comprobarPantallas({ formularios, pantallas, funciones, rutas }) {
  const fallos = [];
  const falla = (regla, mensaje) => fallos.push(`[${regla}] ${mensaje}`);
  const pendiente = (id) =>
    Object.values(funciones[id]?.comportamientos ?? {}).some((c) => "pendiente" in c);
  const usadas = new Set();

  for (const [formulario, { estado, pantalla, ruta, motivo }] of Object.entries(formularios)) {
    if (estado === "pintado" || estado === "equivalente") {
      if (!Object.hasOwn(pantallas, pantalla ?? "")) {
        falla("P1", `${formulario}: no existe su pantalla «${pantalla}»`);
      } else if (estado === "pintado") usadas.add(pantalla);
      if (ruta) falla("P3", `${formulario}: se pinta como próximo y ya está hecho en ${ruta}`);
    } else if (estado === "construido") {
      if (!rutas.has(ruta)) falla("P1", `${formulario}: la web no tiene la dirección «${ruta}»`);
      if (pantalla) falla("P3", `${formulario}: ya está hecho y todavía se pinta en «${pantalla}»`);
    } else if (estado !== "fuera") {
      falla("P1", `${formulario}: no tiene pantalla ni equivalencia`);
    }
    if (estado !== "pintado" && !motivo?.trim()) falla("P1", `${formulario}: falta el motivo`);
  }

  // Una aplicación de un solo repositorio puede escribir sus referencias sin él: se busca por el formulario.
  const porNombre = new Map(Object.keys(formularios).map((f) => [f.split("/").at(-1), f]));
  for (const [id, { comportamientos }] of Object.entries(funciones)) {
    for (const { legacy = "" } of Object.values(comportamientos)) {
      const partes = /^(?:([^/]+)\/)?src\/forms\/(?:Form_)?([^/]+?)\.(?:cls|form\.txt)\b/.exec(legacy);
      if (!partes) continue;
      const formulario = partes[1] ? `${partes[1]}/${partes[2]}` : (porNombre.get(partes[2]) ?? partes[2]);
      const entrada = formularios[formulario];
      if (!entrada) {
        falla("P1", `${formulario}: no está en ${REGISTRO} y es el formulario de ${id}`);
      } else if (pendiente(id) && ["pintado", "equivalente"].includes(entrada.estado)) {
        const clave = entrada.pantalla;
        const dentro = Object.hasOwn(pantallas, clave) && capacidadesDe(pantallas[clave]).has(id);
        if (!dentro && !entrada.caps?.includes(id)) {
          falla("P2", `${id}: está pendiente y no aparece en «${clave}»`);
        }
      }
    }
  }

  for (const [clave, pantalla] of Object.entries(pantallas)) {
    if (!usadas.has(clave)) falla("P1", `«${clave}»: ningún formulario tiene esta pantalla`);
    const conocidas = [...capacidadesDe(pantalla)].filter((id) => Object.hasOwn(funciones, id));
    if (conocidas.length > 0 && !conocidas.some(pendiente)) {
      falla("P3", `«${clave}»: se anuncia como próxima y todo lo suyo está hecho`);
    }
    if (!pantalla.titulo?.trim()) falla("P4", `«${clave}»: no tiene título`);
    if (elementosDe(pantalla).length === 0) falla("P4", `«${clave}»: está vacía`);
    const grupos = [pantalla.secciones ?? [], ...(pantalla.pestanas ?? []).map((p) => p.secciones)];
    const titulos = [pantalla.pestanas ?? [], ...grupos].map((g) => g.map((s) => s.titulo ?? ""));
    for (const titulo of titulos.flatMap(repetidos)) {
      falla("P4", `«${clave}»: el apartado «${titulo}» está repetido`);
    }
    for (const { tabla, columnas = [] } of elementosDe(pantalla)) {
      for (const columna of repetidos(columnas)) {
        falla("P4", `«${clave}»: la lista «${tabla}» repite la columna «${columna}»`);
      }
    }
    const enlaces = [pantalla.de, ...elementosDe(pantalla).map((e) => e.abre)];
    for (const destino of enlaces.filter(Boolean)) {
      const existe = destino.startsWith("/") ? rutas.has(destino) : Object.hasOwn(pantallas, destino);
      if (!existe) falla("P4", `«${clave}»: no existe «${destino}»`);
    }
  }

  // Las direcciones de la propia web son las únicas que pueden parecer una ruta.
  const textos = [...textosDe(pantallas), ...textosDe(formularios)];
  for (const texto of textos.filter((t) => !rutas.has(t))) {
    for (const [nombre, patron] of PROHIBIDO) {
      // El texto no se repite en el registro público de la comprobación.
      if (patron.test(texto)) falla("P5", `un texto de ${texto.length} caracteres parece ${nombre}`);
    }
  }
  return fallos;
}

/** Las aplicaciones que enseñan sus pantallas pendientes, con sus fallos. */
export function comprobarRepositorio(raiz) {
  const leer = (...partes) => JSON.parse(readFileSync(join(raiz, "apps", ...partes), "utf8"));
  const resultado = new Map();
  for (const app of readdirSync(join(raiz, "apps")).sort()) {
    const partes = [REGISTRO, PINTADAS].map((f) => existsSync(join(raiz, "apps", app, f)));
    if (!partes.includes(true)) continue;
    if (partes.includes(false)) {
      resultado.set(app, [`[P1] hacen falta los dos ficheros: ${REGISTRO} y ${PINTADAS}`]);
      continue;
    }
    const codigo = readFileSync(join(raiz, "apps", app, "src/web/App.tsx"), "utf8");
    const rutas = new Set(["/", ...[...codigo.matchAll(/\bpath="(\/[^"]*)"/g)].map((m) => m[1])]);
    resultado.set(
      app,
      comprobarPantallas({
        formularios: leer(app, REGISTRO).formularios,
        pantallas: leer(app, PINTADAS),
        funciones: leer(app, "paridad.json").funciones,
        rutas,
      }),
    );
  }
  return resultado;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const resultado = comprobarRepositorio(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
  let total = 0;
  for (const [app, fallos] of resultado) {
    for (const fallo of fallos) console.log(`PANTALLAS ${app}: ${fallo}`);
    total += fallos.length;
  }
  console.log(`Pantallas pendientes: ${resultado.size} aplicación(es), ${total} fallo(s).`);
  if (total > 0) process.exitCode = 1;
}
