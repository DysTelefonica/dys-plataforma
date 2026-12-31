// Compuerta determinista de evidencia de UAT para cambios visuales (issue #325).
// En modo de ensayo (por defecto) avisa con anotaciones y sale con 0; con UAT_GUARD_MODO=exigente falla.
// Comprueba dos cosas: que toda aplicación con uat/ obligatoria tiene su workflow <app>-uat.yml, y que el cuerpo
// de una PR que toca rutas visuales enlaza el SHA exacto probado y el informe o las capturas de esa ejecución.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** Aplicaciones cuya UAT ya está exigida en CI; las demás se informan sin contar como hallazgo. */
export const APLICACIONES_OBLIGATORIAS = [
	"lanzadera",
	"seguridad",
	"hps",
	"condor",
	"gestion-riesgos",
	"apgedys",
	"expedientes",
	"no-conformidades",
	"servicios-comunes",
];

/** Aplicaciones con carpeta uat/ propia. */
export function appsConUat(raiz = RAIZ) {
	const carpeta = join(raiz, "apps");
	if (!existsSync(carpeta)) return [];
	return readdirSync(carpeta, { withFileTypes: true })
		.filter(
			(entrada) =>
				entrada.isDirectory() && existsSync(join(carpeta, entrada.name, "uat")),
		)
		.map((entrada) => entrada.name)
		.sort();
}

/** ¿La ruta cambiada exige evidencia de UAT? */
export function esRutaVisual(ruta, apps = appsConUat()) {
	const limpia = String(ruta).replace(/\\/g, "/").replace(/^\.\//, "");
	if (limpia.startsWith("paquetes/ui/")) return true;
	const coincidencia = /^apps\/([^/]+)\/(?:src\/(?:web|shared)\/|uat\/)/.exec(
		limpia,
	);
	return Boolean(coincidencia && apps.includes(coincidencia[1]));
}

/** ¿El workflow de UAT de una aplicación dispara en pull_request y publica el informe y las capturas? */
export function analizarWorkflowUat(contenido) {
	const dispara = /^\s+pull_request:/m.test(contenido);
	const publica =
		/uses: actions\/upload-artifact@/.test(contenido) &&
		/if-no-files-found:\s*error/.test(contenido);
	return { dispara, publica };
}

const SHA_COMPLETO = /\b[0-9a-f]{40}\b/;
const ENLACE_EVIDENCIA =
	/github\.com\/[^\s)]+\/actions\/(?:runs|artifacts)\/\d+|actions\/(?:runs|artifacts)\/\d+/;

/** Hallazgos del cuerpo de la PR: SHA completo del commit probado y enlace a la evidencia de esa ejecución. */
export function hallazgosDeEvidencia({ cambiados, cuerpo, apps = [] }) {
	const visuales = cambiados.filter((ruta) => esRutaVisual(ruta, apps));
	if (visuales.length === 0) return [];
	const texto = typeof cuerpo === "string" ? cuerpo : "";
	const faltas = [];
	if (!SHA_COMPLETO.test(texto)) {
		faltas.push(
			"El cuerpo de la PR no incluye el SHA completo de 40 caracteres del commit sobre el que se pasó la UAT.",
		);
	}
	if (!ENLACE_EVIDENCIA.test(texto)) {
		faltas.push(
			"El cuerpo de la PR no enlaza el informe o las capturas de la UAT de esa ejecución (actions/runs o actions/artifacts).",
		);
	}
	return faltas;
}

/** Hallazgos de cobertura: falta o está incompleto el workflow <app>-uat.yml de una aplicación obligatoria. */
export function hallazgosDeCobertura(raiz = RAIZ, apps = appsConUat(raiz)) {
	const faltas = [];
	for (const app of apps) {
		if (!APLICACIONES_OBLIGATORIAS.includes(app)) continue;
		const ruta = join(raiz, ".github", "workflows", `${app}-uat.yml`);
		if (!existsSync(ruta)) {
			faltas.push(
				`Falta el workflow .github/workflows/${app}-uat.yml para la UAT de la aplicación «${app}».`,
			);
			continue;
		}
		const { dispara, publica } = analizarWorkflowUat(
			readFileSync(ruta, "utf8"),
		);
		if (!dispara) {
			faltas.push(`El workflow ${app}-uat.yml no se dispara en pull_request.`);
		}
		if (!publica) {
			faltas.push(
				`El workflow ${app}-uat.yml no publica el informe y las capturas como artifact.`,
			);
		}
	}
	return faltas;
}

/** Aplicaciones con uat/ que todavía no tienen workflow <app>-uat.yml: se informa, no cuenta como hallazgo. */
export function appsPendientesDeWorkflow(raiz = RAIZ, apps = appsConUat(raiz)) {
	return apps.filter(
		(app) => !existsSync(join(raiz, ".github", "workflows", `${app}-uat.yml`)),
	);
}

/** Descripción de la PR, o null si el evento no se puede leer: no es lo mismo que una descripción vacía. */
function cuerpoDePullRequest() {
	try {
		const evento = JSON.parse(
			readFileSync(process.env.GITHUB_EVENT_PATH ?? "", "utf8"),
		);
		return evento.pull_request?.body ?? "";
	} catch {
		return null;
	}
}

/** Ficheros que cambia la PR, o null si git no puede calcularlos: no es lo mismo que no cambiar nada. */
function archivosCambiados(raiz = RAIZ) {
	const base = process.env.GITHUB_BASE_REF;
	if (!base) return [];
	try {
		return execFileSync(
			"git",
			["diff", "--name-only", `origin/${base}`, "HEAD"],
			{
				cwd: raiz,
				encoding: "utf8",
			},
		)
			.split(/\r?\n/)
			.map((linea) => linea.trim())
			.filter(Boolean);
	} catch {
		return null;
	}
}

export function esExigente(entorno = process.env) {
	return entorno.UAT_GUARD_MODO === "exigente";
}

/** En ensayo nunca falla; en exigente falla si hay algún hallazgo. */
export function codigoDeSalida(hallazgos, exigente) {
	return exigente && hallazgos.length > 0 ? 1 : 0;
}

/** Reúne los hallazgos de la ejecución y decide el código de salida. */
export function evaluar({ raiz = RAIZ, entorno = process.env } = {}) {
	const apps = appsConUat(raiz);
	const hallazgos = hallazgosDeCobertura(raiz, apps);
	const esPr = process.env.GITHUB_EVENT_NAME === "pull_request";
	const cuerpo = esPr ? cuerpoDePullRequest() : null;
	if (esPr && cuerpo === null) {
		hallazgos.push(
			"No se ha podido leer el evento de la PR (GITHUB_EVENT_PATH): sin su descripción no se sabe si enlaza la evidencia de UAT.",
		);
	}
	if (cuerpo !== null) {
		const cambiados = archivosCambiados(raiz);
		hallazgos.push(
			...(cambiados === null
				? [
						`No se ha podido calcular qué ficheros cambia la PR frente a origin/${process.env.GITHUB_BASE_REF}: sin esa lista no se sabe si necesita evidencia de UAT.`,
					]
				: hallazgosDeEvidencia({ cambiados, cuerpo, apps })),
		);
	}
	return {
		hallazgos,
		pendientes: appsPendientesDeWorkflow(raiz, apps),
		exigente: esExigente(entorno),
	};
}

export function main() {
	const { hallazgos, pendientes, exigente } = evaluar();
	const nivel = exigente ? "error" : "warning";
	for (const hallazgo of hallazgos) console.log(`::${nivel}::${hallazgo}`);
	const resumen = process.env.GITHUB_STEP_SUMMARY;
	if (resumen) {
		const lineas = [
			"### Guard de evidencia de UAT",
			"",
			`Modo: ${exigente ? "exigente" : "ensayo"}. Hallazgos: ${hallazgos.length}.`,
			...(hallazgos.length > 0 ? ["", ...hallazgos.map((h) => `- ${h}`)] : []),
			...(pendientes.length > 0
				? [
						"",
						`Aplicaciones con uat/ sin workflow todavía (no bloquean): ${pendientes.join(", ")}.`,
					]
				: []),
			"",
		];
		try {
			appendFileSync(resumen, `${lineas.join("\n")}\n`);
		} catch {
			// El resumen no debe hacer fallar la comprobación.
		}
	}
	process.exitCode = codigoDeSalida(hallazgos, exigente);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
	main();
}
