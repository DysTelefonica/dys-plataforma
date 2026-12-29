import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

function fixture(t, app, script) {
	const cwd = mkdtempSync(join(tmpdir(), "local-config-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	execFileSync("git", ["init", "-q"], { cwd });
	writeFileSync(join(cwd, ".gitignore"), ".env\n.env.*\n");
	mkdirSync(join(cwd, "scripts"));
	copyFileSync(
		new URL(`../../apps/${app}/scripts/${script}.ps1`, import.meta.url),
		join(cwd, "scripts", "run.ps1"),
	);
	return cwd;
}

const noPwsh =
	spawnSync("pwsh", ["-NoProfile", "-Command", "exit"]).status !== 0;

test("anexos actualiza solo destinos ignorados por Git", {
	skip: noPwsh,
}, (t) => {
	const cwd = fixture(t, "expedientes", "configurar-anexos");
	const run = (name) =>
		spawnSync(
			"pwsh",
			[
				"-NoProfile",
				"-NonInteractive",
				"-Command",
				`function Read-Host { 'no' }; & ./scripts/run.ps1 -Fichero '${name}'`,
			],
			{ cwd, encoding: "utf8" },
		);
	for (const name of ["config.txt", ".env.local"]) {
		writeFileSync(join(cwd, name), "OTRA=1\nANEXOS_ALMACEN=fs\n");
	}
	const rejected = run("config.txt");
	assert.equal(rejected.status, 1);
	assert.match(rejected.stderr, /Git/);
	assert.equal(
		readFileSync(join(cwd, "config.txt"), "utf8"),
		"OTRA=1\nANEXOS_ALMACEN=fs\n",
	);
	assert.equal(run(".env.local").status, 0);
	assert.equal(readFileSync(join(cwd, ".env.local"), "utf8").trim(), "OTRA=1");
});

test("el entorno de Lanzadera conserva los valores y queda reservado al usuario actual", {
	skip: process.platform !== "win32",
}, (t) => {
	const cwd = fixture(t, "lanzadera", "preparar-entorno");
	const command = `
      $env:PSModulePath = Join-Path $PSHOME Modules
      $ErrorActionPreference = 'Stop'
      function Read-Host($prompt, [switch]$AsSecureString) {
        if ($AsSecureString) { return ConvertTo-SecureString ([guid]::Empty.ToString()) -AsPlainText -Force }
        if ($prompt -like 'Correo*') { return 'prueba@example.invalid' }
        return 'Persona Prueba01'
      }
      & ./scripts/run.ps1
      $acl = Get-Acl -LiteralPath .env
      $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
      if (!$acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or
          $rules[0].IdentityReference -ne [Security.Principal.WindowsIdentity]::GetCurrent().User) { exit 2 }
    `;
	for (const shell of ["powershell.exe", ...(noPwsh ? [] : ["pwsh"])]) {
		const file = join(cwd, ".env");
		if (shell === "pwsh") writeFileSync(file, "OTRA=1\n");
		const result = spawnSync(
			shell,
			["-NoProfile", "-NonInteractive", "-Command", command],
			{ cwd },
		);
		assert.equal(result.status, 0, shell);
		const contents = readFileSync(file, "utf8");
		assert.ok(contents.includes("LANZADERA_ADMIN_EMAIL="));
		if (shell === "pwsh") assert.match(contents, /^OTRA='1'/);
	}
});
