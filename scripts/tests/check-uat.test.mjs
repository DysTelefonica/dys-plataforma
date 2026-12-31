import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	analizarWorkflowUat,
	appsConUat,
	appsPendientesDeWorkflow,
	codigoDeSalida,
	esExigente,
	esRutaVisual,
	hallazgosDeCobertura,
	hallazgosDeEvidencia,
} from "../check-uat.mjs";

const APPS = ["lanzadera", "expedientes"];

test("esRutaVisual reconoce las rutas visuales de una aplicación con uat/ y la interfaz compartida", () => {
	assert.equal(esRutaVisual("apps/lanzadera/src/web/Home.tsx", APPS), true);
	assert.equal(
		esRutaVisual("apps/lanzadera/uat/zz-tokens.spec.ts", APPS),
		true,
	);
	assert.equal(
		esRutaVisual("apps/lanzadera/src/shared/ambitos.ts", APPS),
		true,
	);
	assert.equal(esRutaVisual("paquetes/ui/src/Campana.tsx", APPS), true);
	assert.equal(
		esRutaVisual("apps/lanzadera/src/server/ordenes.ts", APPS),
		false,
	);
	assert.equal(esRutaVisual("apps/seguridad/src/web/Home.tsx", APPS), false);
	assert.equal(esRutaVisual("docs/lo-que-sea.md", APPS), false);
});

test("hallazgosDeEvidencia no pide nada si no hay cambios visuales", () => {
	assert.deepEqual(
		hallazgosDeEvidencia({
			cambiados: ["apps/lanzadera/src/server/app.ts"],
			cuerpo: "",
			apps: APPS,
		}),
		[],
	);
});

test("hallazgosDeEvidencia pide SHA de 40 y enlace a la evidencia en un cambio visual", () => {
	const sinNada = hallazgosDeEvidencia({
		cambiados: ["apps/lanzadera/src/web/Home.tsx"],
		cuerpo: "UAT pasada",
		apps: APPS,
	});
	assert.equal(sinNada.length, 2);

	const sinEnlace = hallazgosDeEvidencia({
		cambiados: ["paquetes/ui/src/Campana.tsx"],
		cuerpo: `Probado en ${"a".repeat(40)}.`,
		apps: APPS,
	});
	assert.equal(sinEnlace.length, 1);
	assert.match(sinEnlace[0], /actions\/(?:runs|artifacts)/);

	const completa = hallazgosDeEvidencia({
		cambiados: ["apps/lanzadera/uat/zz-tokens.spec.ts"],
		cuerpo: `UAT sobre ${"0123456789abcdef".repeat(2) + "01234567"} en https://github.com/DysTelefonica/dys-plataforma/actions/runs/52739081982`,
		apps: APPS,
	});
	assert.deepEqual(completa, []);
});

test("en ensayo el guard avisa y no falla; en exigente falla con hallazgos", () => {
	assert.equal(esExigente({ UAT_GUARD_MODO: "exigente" }), true);
	assert.equal(esExigente({}), false);
	assert.equal(esExigente({ UAT_GUARD_MODO: "ensayo" }), false);

	assert.equal(codigoDeSalida(["falta algo"], false), 0);
	assert.equal(codigoDeSalida(["falta algo"], true), 1);
	assert.equal(codigoDeSalida([], true), 0);
});

test("si git no puede calcular los cambios de la PR, el guard lo dice y en exigente falla", () => {
	const carpeta = mkdtempSync(join(tmpdir(), "check-uat-"));
	try {
		const evento = join(carpeta, "evento.json");
		writeFileSync(evento, JSON.stringify({ pull_request: { body: "" } }));
		const guard = (modo) =>
			spawnSync(
				process.execPath,
				[fileURLToPath(new URL("../check-uat.mjs", import.meta.url))],
				{
					encoding: "utf8",
					env: {
						...process.env,
						GITHUB_EVENT_NAME: "pull_request",
						GITHUB_EVENT_PATH: evento,
						GITHUB_BASE_REF: "rama-que-no-existe",
						GITHUB_STEP_SUMMARY: "",
						UAT_GUARD_MODO: modo,
					},
				},
			);
		const mensaje =
			"No se ha podido calcular qué ficheros cambia la PR frente a origin/rama-que-no-existe: sin esa lista no se sabe si necesita evidencia de UAT.\n";
		const exigente = guard("exigente");
		assert.equal(exigente.stdout, `::error::${mensaje}`);
		assert.equal(exigente.status, 1);
		const ensayo = guard("ensayo");
		assert.equal(ensayo.stdout, `::warning::${mensaje}`);
		assert.equal(ensayo.status, 0);
	} finally {
		rmSync(carpeta, { recursive: true, force: true });
	}
});

test("si no se puede leer el evento de una PR, el guard lo dice y en exigente falla; en push sigue igual", () => {
	const carpeta = mkdtempSync(join(tmpdir(), "check-uat-"));
	try {
		const roto = join(carpeta, "roto.json");
		writeFileSync(roto, "{");
		const guard = (evento, ruta, modo) =>
			spawnSync(
				process.execPath,
				[fileURLToPath(new URL("../check-uat.mjs", import.meta.url))],
				{
					encoding: "utf8",
					env: {
						...process.env,
						GITHUB_EVENT_NAME: evento,
						GITHUB_EVENT_PATH: ruta,
						GITHUB_BASE_REF: "",
						GITHUB_STEP_SUMMARY: "",
						UAT_GUARD_MODO: modo,
					},
				},
			);
		const mensaje =
			"No se ha podido leer el evento de la PR (GITHUB_EVENT_PATH): sin su descripción no se sabe si enlaza la evidencia de UAT.\n";
		for (const ruta of ["", join(carpeta, "no-existe.json"), roto]) {
			const exigente = guard("pull_request", ruta, "exigente");
			assert.equal(exigente.stdout, `::error::${mensaje}`, ruta);
			assert.equal(exigente.status, 1, ruta);
			const ensayo = guard("pull_request", ruta, "ensayo");
			assert.equal(ensayo.stdout, `::warning::${mensaje}`, ruta);
			assert.equal(ensayo.status, 0, ruta);
			const push = guard("push", ruta, "exigente");
			assert.equal(push.stdout, "", ruta);
			assert.equal(push.status, 0, ruta);
		}
	} finally {
		rmSync(carpeta, { recursive: true, force: true });
	}
});

test("el workflow lanzadera-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL("../../.github/workflows/lanzadera-uat.yml", import.meta.url),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/lanzadera\/src\/web\/\*\*/);
	assert.match(texto, /apps\/lanzadera\/uat\/\*\*/);
	assert.match(texto, /apps\/lanzadera\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("el workflow seguridad-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL("../../.github/workflows/seguridad-uat.yml", import.meta.url),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/seguridad\/src\/web\/\*\*/);
	assert.match(texto, /apps\/seguridad\/uat\/\*\*/);
	assert.match(texto, /apps\/seguridad\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("el workflow hps-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL("../../.github/workflows/hps-uat.yml", import.meta.url),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/hps\/src\/web\/\*\*/);
	assert.match(texto, /apps\/hps\/uat\/\*\*/);
	assert.match(texto, /apps\/hps\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("el workflow condor-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL("../../.github/workflows/condor-uat.yml", import.meta.url),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/condor\/src\/web\/\*\*/);
	assert.match(texto, /apps\/condor\/uat\/\*\*/);
	assert.match(texto, /apps\/condor\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("el workflow gestion-riesgos-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL("../../.github/workflows/gestion-riesgos-uat.yml", import.meta.url),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/gestion-riesgos\/src\/web\/\*\*/);
	assert.match(texto, /apps\/gestion-riesgos\/uat\/\*\*/);
	assert.match(texto, /apps\/gestion-riesgos\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("el workflow expedientes-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL("../../.github/workflows/expedientes-uat.yml", import.meta.url),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/expedientes\/src\/web\/\*\*/);
	assert.match(texto, /apps\/expedientes\/uat\/\*\*/);
	assert.match(texto, /apps\/expedientes\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("todos los workflows de UAT guardan su evidencia 7 días", () => {
	const carpeta = new URL("../../.github/workflows/", import.meta.url);
	const nombres = readdirSync(carpeta).filter((n) => n.endsWith("-uat.yml"));
	assert.ok(nombres.length > 0);
	const sinPlazo = nombres.filter((nombre) => {
		const texto = readFileSync(new URL(nombre, carpeta), "utf8");
		const subidas = texto.split(/uses: actions\/upload-artifact@/).slice(1);
		return (
			subidas.length === 0 ||
			subidas.some(
				(s) => !/^\s+retention-days: 7$/m.test(s.split(/^\s*- /m)[0]),
			)
		);
	});
	assert.deepEqual(sinPlazo, []);
});

test("todos los workflows de UAT vigilan el servidor, exigen Roboto y anotan los commits probados", () => {
	const carpeta = new URL("../../.github/workflows/", import.meta.url);
	const nombres = readdirSync(carpeta).filter((n) => n.endsWith("-uat.yml"));
	assert.ok(nombres.length > 0);
	for (const nombre of nombres) {
		const texto = readFileSync(new URL(nombre, carpeta), "utf8");
		const app = nombre.slice(0, -"-uat.yml".length);
		assert.ok(texto.includes(`      - apps/${app}/src/server/**\n`), nombre);
		assert.match(
			texto,
			/^\s+fc-match system-ui \| grep -q '"Roboto"'$/m,
			nombre,
		);
		assert.match(
			texto,
			/^\s+SHA_PR: \$\{\{ inputs\.sha \|\| github\.event\.pull_request\.head\.sha \}\}$/m,
			nombre,
		);
		assert.match(
			texto,
			/"\$SHA_PR" "\$\(git rev-parse HEAD\)" >> "\$GITHUB_STEP_SUMMARY"$/m,
			nombre,
		);
	}
});

test("el workflow apgedys-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL("../../.github/workflows/apgedys-uat.yml", import.meta.url),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/apgedys\/src\/web\/\*\*/);
	assert.match(texto, /apps\/apgedys\/uat\/\*\*/);
	assert.match(texto, /apps\/apgedys\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("el workflow no-conformidades-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL(
			"../../.github/workflows/no-conformidades-uat.yml",
			import.meta.url,
		),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/no-conformidades\/src\/web\/\*\*/);
	assert.match(texto, /apps\/no-conformidades\/uat\/\*\*/);
	assert.match(texto, /apps\/no-conformidades\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("el workflow servicios-comunes-uat cubre la UAT y todas sus acciones van fijadas por commit", () => {
	const texto = readFileSync(
		new URL(
			"../../.github/workflows/servicios-comunes-uat.yml",
			import.meta.url,
		),
		"utf8",
	);
	const { dispara, publica } = analizarWorkflowUat(texto);
	assert.equal(dispara, true);
	assert.equal(publica, true);
	assert.match(texto, /apps\/servicios-comunes\/src\/web\/\*\*/);
	assert.match(texto, /apps\/servicios-comunes\/uat\/\*\*/);
	assert.match(texto, /apps\/servicios-comunes\/src\/shared\/\*\*/);
	assert.match(texto, /paquetes\/ui\/\*\*/);

	const lineas = texto.split("\n");
	const sueltas = lineas.filter(
		(l) =>
			/^\s*(?:- )?uses:/.test(l) &&
			!/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(l),
	);
	assert.deepEqual(sueltas, []);

	const indiceCheckout = lineas.findIndex((l) =>
		l.includes("uses: actions/checkout@"),
	);
	assert.notEqual(indiceCheckout, -1);
	const resto = lineas.slice(indiceCheckout + 1);
	const fin = resto.findIndex((l) => /^\s*- /.test(l));
	const paso = fin < 0 ? resto : resto.slice(0, fin);
	assert.ok(paso.some((l) => /^\s+persist-credentials: false$/.test(l)));
});

test("la cobertura exige las aplicaciones obligatorias y solo informa de las demás aplicaciones con uat/", () => {
	const apps = appsConUat();
	assert.ok(apps.includes("lanzadera"));
	assert.ok(apps.includes("seguridad"));
	assert.ok(apps.includes("hps"));
	assert.ok(apps.includes("apgedys"));
	assert.ok(apps.includes("condor"));
	assert.ok(apps.includes("gestion-riesgos"));
	assert.ok(apps.includes("expedientes"));
	assert.ok(apps.includes("no-conformidades"));
	assert.ok(apps.includes("servicios-comunes"));
	assert.deepEqual(
		hallazgosDeCobertura(undefined, [
			"lanzadera",
			"seguridad",
			"hps",
			"condor",
			"gestion-riesgos",
			"apgedys",
			"expedientes",
			"no-conformidades",
			"servicios-comunes",
		]),
		[],
	);
	const pendientes = appsPendientesDeWorkflow();
	assert.equal(pendientes.includes("lanzadera"), false);
	assert.equal(pendientes.includes("seguridad"), false);
	assert.equal(pendientes.includes("hps"), false);
	assert.equal(pendientes.includes("condor"), false);
	assert.equal(pendientes.includes("gestion-riesgos"), false);
	assert.equal(pendientes.includes("apgedys"), false);
	assert.equal(pendientes.includes("expedientes"), false);
	assert.equal(pendientes.includes("no-conformidades"), false);
	assert.equal(pendientes.includes("servicios-comunes"), false);
});
