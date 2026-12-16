import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve("scripts/docs-check.mjs");
const dirs: string[] = [];

function crearRepoFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docs-check-"));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, ".agents/skills/demo"), { recursive: true });
  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });

  fs.writeFileSync(path.join(dir, "README.md"), "# Demo\n\nVer [guía](docs/guia-del-codigo.md).\n");
  fs.writeFileSync(path.join(dir, "src/index.ts"), "export const ok = true;\n");
  fs.writeFileSync(
    path.join(dir, ".agents/skills/demo/SKILL.md"),
    `---
name: demo
description: "Trigger: probar algo. Resumen breve."
license: Apache-2.0
metadata:
  author: test
  version: "1.0"
---

## Contrato de activación
Úsese en pruebas.

## Reglas duras
- Una regla.

## Decisiones
| Situación | Acción |
| --- | --- |
| A | B |

## Pasos
1. Hacer A.

## Salida
Resultado.

## Referencias
- [README](../../../README.md)
`,
  );
  fs.writeFileSync(
    path.join(dir, "AGENTS.md"),
    `# AGENTS.md

<!-- skills:inicio -->
| Skill  | Cuándo      | Ruta                                          |
| ------ | ----------- | --------------------------------------------- |
| \`demo\` | Probar algo | [demo/SKILL.md](.agents/skills/demo/SKILL.md) |
<!-- skills:fin -->
`,
  );
  fs.writeFileSync(
    path.join(dir, "docs/guia-del-codigo.md"),
    `# Guía

## Dónde está cada cosa

| Ruta | Qué contiene | Qué no poner aquí |
| --- | --- | --- |
| \`.agents/skills/\` | Skills | Reglas |
| \`docs/\` | Documentación | Código |
| \`src/\` | Código | Docs |
`,
  );
  return dir;
}

function ejecutar(
  root: string,
  extra: string[] = [],
): { status: number; stdout: string; stderr: string } {
  const res = spawnSync("node", [SCRIPT, "--root", root, ...extra], {
    encoding: "utf8",
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

afterEach(() => {
  for (const d of dirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("scripts/docs-check.mjs", () => {
  it("pasa sobre el repositorio real sin errores", () => {
    const res = ejecutar(process.cwd());
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain("Documentación verificada");
  });

  it("detecta la tabla de skills desactualizada y --fix la regenera", () => {
    const dir = crearRepoFixture();
    fs.writeFileSync(
      path.join(dir, "AGENTS.md"),
      "# AGENTS.md\n\n<!-- skills:inicio -->\nvieja\n<!-- skills:fin -->\n",
    );

    const before = ejecutar(dir);
    expect(before.status).toBe(1);
    expect(before.stderr).toContain("pnpm docs:fix");

    const fixed = ejecutar(dir, ["--fix"]);
    expect(fixed.status, fixed.stderr).toBe(0);
    expect(fixed.stdout).toContain("AGENTS.md");

    const after = ejecutar(dir);
    expect(after.status, after.stderr).toBe(0);
  });

  it("detecta carpetas sin mapear, --fix añade fila pendiente y falla hasta describirla", () => {
    const dir = crearRepoFixture();
    fs.mkdirSync(path.join(dir, "nueva"), { recursive: true });
    fs.writeFileSync(path.join(dir, "nueva/a.ts"), "export {};\n");

    const missing = ejecutar(dir);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("«nueva/» no figura en docs/guia-del-codigo.md");

    const fixed = ejecutar(dir, ["--fix"]);
    expect(fixed.status, fixed.stderr).toBe(0);

    const pending = ejecutar(dir);
    expect(pending.status).toBe(1);
    expect(pending.stderr).toContain("«nueva/» en docs/guia-del-codigo.md sigue pendiente");

    const guidePath = path.join(dir, "docs/guia-del-codigo.md");
    fs.writeFileSync(
      guidePath,
      fs.readFileSync(guidePath, "utf8").replaceAll("Pendiente de describir", "Carpeta nueva"),
    );
    expect(ejecutar(dir).status).toBe(0);

    fs.rmSync(path.join(dir, "nueva"), { recursive: true, force: true });
    const stale = ejecutar(dir);
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain("«nueva/» figura en docs/guia-del-codigo.md pero no existe");
  });

  it("detecta enlaces relativos rotos indicando fichero y línea", () => {
    const dir = crearRepoFixture();
    fs.appendFileSync(path.join(dir, "README.md"), "\nVer [roto](docs/no-existe.md).\n");

    const res = ejecutar(dir);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("Enlace roto en README.md:5: «docs/no-existe.md» no existe.");
  });

  it("valida cabecera, secciones obligatorias y tamaño de las skills", () => {
    const dir = crearRepoFixture();
    fs.writeFileSync(
      path.join(dir, ".agents/skills/demo/SKILL.md"),
      "---\nname: otro\ndescription: Sin trigger\n---\n\n## Contrato de activación\n",
    );

    const res = ejecutar(dir);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("declara name «otro»");
    expect(res.stderr).toContain("Trigger:");
    expect(res.stderr).toContain("## Reglas duras");
  });

  it("avisa sin bloquear cuando se toca un módulo en src/server/ sin tocar docs/roadmap.md", () => {
    const dir = crearRepoFixture();
    execFileSync("git", ["init", "-q"], { cwd: dir });
    execFileSync("git", ["config", "user.email", "test@ejemplo.invalid"], { cwd: dir });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
    fs.mkdirSync(path.join(dir, "src/server"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src/server/hitos.ts"), "export const v = 1;\n");
    fs.appendFileSync(
      path.join(dir, "docs/guia-del-codigo.md"),
      "| `src/server/` | Servidor | Web |\n",
    );
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });

    fs.writeFileSync(path.join(dir, "src/server/hitos.ts"), "export const v = 2;\n");

    const res = ejecutar(dir);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stderr).toContain("AVISO:");
    expect(res.stderr).toContain("docs/roadmap.md");
  });
});
