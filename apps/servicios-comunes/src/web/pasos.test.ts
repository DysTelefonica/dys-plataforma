import { describe, expect, it } from "vitest";
import { PASOS } from "../shared/pasos";
import { COLUMNAS } from "../shared/tablero";
import {
  avisoDeFaltas,
  esColumnaFinal,
  explicarDestino,
  faltasAlMover,
  modoDeMover,
  pasosDesde,
} from "./pasos";
import {
  capacidades,
  explicarSoltar,
  pistaDescartar,
  puedeAnadirOlvidado,
  puedeEditarTarea,
  puedeMover,
  puedeProbarTarea,
  puedeRecolocarTarea,
  puedeRetirarPantallazo,
  quienPrueba,
} from "./permisos";

describe("pasos permitidos", () => {
  it("ofrece desde cada columna solo los pasos de la regla", () => {
    expect(pasosDesde("backlog").map((p) => p.a)).toEqual(["planificada", "descartada"]);
    expect(pasosDesde("planificada").map((p) => p.a)).toEqual(["desarrollo"]);
    expect(pasosDesde("desarrollo").map((p) => p.a)).toEqual(["prueba"]);
    expect(pasosDesde("rechazada").map((p) => p.a)).toEqual(["desarrollo"]);
    for (const c of ["prueba", "aprobada", "descartada"] as const) {
      expect(pasosDesde(c)).toEqual([]);
    }
  });

  it("sale de la tabla compartida con el servidor: cada paso de movimiento está, y ninguno más", () => {
    const deLaTabla = PASOS.filter((p) => p.via !== "ficha").map((p) => `${p.de}>${p.a}`);
    const ofrecidos = COLUMNAS.flatMap((c) => pasosDesde(c).map((p) => `${c}>${p.a}`));
    expect(ofrecidos.sort()).toEqual(deLaTabla.sort());
  });

  it("pide los campos de cada paso", () => {
    expect(pasosDesde("backlog")[0]?.campos).toEqual(["fecha", "motivo"]);
    expect(pasosDesde("backlog")[1]?.campos).toEqual(["motivo"]);
    expect(pasosDesde("planificada")[0]?.campos).toContain("issue");
  });

  it("un destino no válido nombra los permitidos", () => {
    expect(explicarDestino("backlog", "desarrollo")).toEqual({
      permitido: false,
      mensaje:
        "No se puede pasar de «Propuestas» a «En desarrollo». Desde aquí solo a «Planificadas» o «Descartadas».",
    });
    expect(explicarDestino("backlog", "planificada")).toEqual({ permitido: true });
  });

  it("de «Para prueba» no se arrastra: remite a la ficha", () => {
    const e = explicarDestino("prueba", "aprobada");
    expect(e.permitido).toBe(false);
    expect(e.permitido ? "" : e.mensaje).toContain("ficha de prueba");
  });

  it("las columnas finales no admiten movimientos", () => {
    expect(explicarDestino("aprobada", "backlog")).toEqual({
      permitido: false,
      mensaje:
        "No se puede pasar de «Aprobadas» a «Propuestas». Esta tarea ya no admite movimientos.",
    });
    expect(COLUMNAS.filter(esColumnaFinal)).toEqual(["aprobada", "descartada"]);
  });
});

const me = (extra: object = {}) => ({
  id: "101",
  name: "Persona Prueba01",
  adminGeneral: false,
  permisosPorAplicacion: {},
  datosReales: false,
  aplicaciones: [{ clave: "alfa", nombre: "Alfa", repositorio: "org-ejemplo/repo-alfa" }],
  ...extra,
});

const enPrueba = { aplicacionActiva: true, columna: "prueba" } as const;

describe("capacidades por papel y suplantación", () => {
  it("soltar una tarjeta pide el mismo permiso que el botón de mover", () => {
    const persona = (adminGeneral: boolean) =>
      capacidades({
        id: "101",
        name: "Persona Prueba01",
        adminGeneral,
        permisosPorAplicacion: {},
        datosReales: false,
        aplicaciones: [
          { clave: "alfa", nombre: "Aplicación Alfa", repositorio: "org-ejemplo/repo-alfa" },
        ],
      });
    const tarea = { aplicacionActiva: true, columna: "backlog" } as const;
    expect(explicarSoltar(persona(true), tarea, "planificada")).toEqual({ permitido: true });
    expect(explicarSoltar(persona(false), tarea, "planificada")).toEqual({
      permitido: false,
      mensaje: "No tiene permiso para mover esta tarea.",
    });
    expect(
      explicarSoltar(persona(true), { ...tarea, aplicacionActiva: false }, "planificada").permitido,
    ).toBe(false);
  });

  it("el tramitador escribe pero no administra", () => {
    const c = capacidades(me());
    expect(c).toMatchObject({
      papel: "tramitador",
      puedeEscribir: true,
      puedeAdministrar: false,
      puedeProbar: true,
    });
  });

  it("sin papel no hay nada que hacer", () => {
    const c = capacidades(me({ aplicaciones: [] }));
    expect(c).toMatchObject({ papel: "ninguno", puedeEscribir: false, puedeProbar: false });
  });

  it("en solo lectura no se escribe", () => {
    const c = capacidades(me({ adminGeneral: true, impersonation: { actor: "A", mode: "ver" } }));
    expect(c).toMatchObject({ puedeEscribir: false, puedeAdministrar: false, puedeProbar: false });
  });

  it("en «actuar» se escribe con confirmación, y la ficha nunca", () => {
    const c = capacidades(
      me({ adminGeneral: true, impersonation: { actor: "A", mode: "actuar" } }),
    );
    expect(c).toMatchObject({ puedeEscribir: true, confirmaActuar: true, puedeProbar: false });
    expect(puedeMover(c, { aplicacionActiva: true, columna: "backlog" })).toBe(true);
    expect(puedeProbarTarea(c, { ...enPrueba, esMia: true })).toBe(false);
    expect(
      quienPrueba(c, { ...enPrueba, esMia: true, autor: "Persona Prueba03", autorConocido: true }),
    ).toBeNull();
  });

  describe("la ficha: quien propuso la tarea o la administración general", () => {
    const ajena = { ...enPrueba, esMia: false, autor: "Persona Prueba03", autorConocido: true };
    const tramitador = capacidades(me());
    const admin = capacidades(me({ adminGeneral: true }));

    it("quien propuso ve el botón y ninguna frase", () => {
      const propia = { ...ajena, esMia: true };
      expect(puedeProbarTarea(tramitador, propia)).toBe(true);
      expect(quienPrueba(tramitador, propia)).toBeNull();
    });

    it("otra persona de la aplicación no ve el botón, sino quién tiene que probarla", () => {
      expect(puedeProbarTarea(tramitador, ajena)).toBe(false);
      expect(quienPrueba(tramitador, ajena)).toBe("La prueba quien la propuso: Persona Prueba03.");
    });

    it("sin cuenta de quien la propuso, lo hace la administración general", () => {
      const antigua = { ...ajena, autorConocido: false };
      expect(quienPrueba(tramitador, antigua)).toBe("La prueba la hace la administración general.");
    });

    it("la administración general ve el botón en cualquiera y nunca la frase", () => {
      for (const t of [ajena, { ...ajena, autorConocido: false }]) {
        expect(puedeProbarTarea(admin, t)).toBe(true);
        expect(quienPrueba(admin, t)).toBeNull();
      }
    });

    it("fuera de «Para prueba», con la aplicación retirada o sin papel no hay frase", () => {
      expect(quienPrueba(tramitador, { ...ajena, columna: "desarrollo" })).toBeNull();
      expect(quienPrueba(tramitador, { ...ajena, aplicacionActiva: false })).toBeNull();
      expect(quienPrueba(capacidades(me({ aplicaciones: [] })), ajena)).toBeNull();
    });
  });

  it("la pista de «Descartar…»: en nombre propio lleva a «Mover a…»; en «actuar», solo desde «Propuestas»", () => {
    const propio = capacidades(me({ adminGeneral: true }));
    const actuando = capacidades(
      me({ adminGeneral: true, impersonation: { actor: "A", mode: "actuar" } }),
    );
    for (const columna of COLUMNAS) {
      const activa = columna !== "backlog" && !esColumnaFinal(columna);
      const t = { aplicacionActiva: true, columna };
      expect(pistaDescartar(propio, t), columna).toBe(
        activa ? "Para descartarla desde esta columna, use «Mover a…». " : "",
      );
      expect(pistaDescartar(actuando, t), columna).toBe(
        activa ? "Descartar solo es posible desde Propuestas. " : "",
      );
    }
  });

  describe("editar la propuesta: quien la propuso en «Propuestas» o la administración general fuera de las finales", () => {
    const tramitador = capacidades(me());
    const admin = capacidades(me({ adminGeneral: true }));
    const tarea = (
      columna: (typeof COLUMNAS)[number],
      esMia: boolean,
      aplicacionActiva = true,
    ) => ({
      aplicacionActiva,
      columna,
      esMia,
    });

    it("quien propuso la tarea solo la edita en «Propuestas»", () => {
      for (const columna of COLUMNAS) {
        expect(puedeEditarTarea(tramitador, tarea(columna, true)), columna).toBe(
          columna === "backlog",
        );
      }
    });

    it("otra persona de la aplicación nunca la edita", () => {
      for (const columna of COLUMNAS) {
        expect(puedeEditarTarea(tramitador, tarea(columna, false)), columna).toBe(false);
      }
    });

    it("la administración general la edita en cualquier columna menos «Aprobadas» y «Descartadas»", () => {
      for (const columna of COLUMNAS) {
        for (const esMia of [true, false]) {
          expect(puedeEditarTarea(admin, tarea(columna, esMia)), columna).toBe(
            !esColumnaFinal(columna),
          );
        }
      }
    });

    it("con la aplicación retirada, sin papel o en solo lectura, nadie", () => {
      expect(puedeEditarTarea(admin, tarea("backlog", true, false))).toBe(false);
      expect(puedeEditarTarea(tramitador, tarea("backlog", true, false))).toBe(false);
      expect(puedeEditarTarea(capacidades(me({ aplicaciones: [] })), tarea("backlog", true))).toBe(
        false,
      );
      for (const adminGeneral of [true, false]) {
        const lectura = capacidades(
          me({ adminGeneral, impersonation: { actor: "A", mode: "ver" } }),
        );
        expect(puedeEditarTarea(lectura, tarea("backlog", true))).toBe(false);
      }
    });

    it("en «actuar» se edita como la persona suplantada, con confirmación", () => {
      const actuando = (adminGeneral: boolean) =>
        capacidades(me({ adminGeneral, impersonation: { actor: "A", mode: "actuar" } }));
      expect(puedeEditarTarea(actuando(false), tarea("backlog", true))).toBe(true);
      expect(puedeEditarTarea(actuando(false), tarea("planificada", true))).toBe(false);
      expect(puedeEditarTarea(actuando(true), tarea("desarrollo", false))).toBe(true);
    });
  });

  it("un enlace olvidado en una ronda cerrada solo lo añade la administración general, y con la aplicación activa", () => {
    const admin = capacidades(me({ adminGeneral: true }));
    const tramitador = capacidades(me());
    for (const columna of ["rechazada", "aprobada", "desarrollo"] as const) {
      expect(puedeAnadirOlvidado(admin, { aplicacionActiva: true, columna })).toBe(true);
      expect(puedeAnadirOlvidado(tramitador, { aplicacionActiva: true, columna })).toBe(false);
    }
    expect(puedeAnadirOlvidado(admin, { aplicacionActiva: false, columna: "aprobada" })).toBe(
      false,
    );
    const lectura = capacidades(
      me({ adminGeneral: true, impersonation: { actor: "A", mode: "ver" } }),
    );
    expect(puedeAnadirOlvidado(lectura, { aplicacionActiva: true, columna: "aprobada" })).toBe(
      false,
    );
  });

  it("retirar un pantallazo es solo de la administración general, sin suplantar en ningún modo y con la aplicación activa", () => {
    const activa = { aplicacionActiva: true };
    expect(puedeRetirarPantallazo(capacidades(me({ adminGeneral: true })), activa)).toBe(true);
    expect(puedeRetirarPantallazo(capacidades(me()), activa)).toBe(false);
    expect(puedeRetirarPantallazo(capacidades(me({ aplicaciones: [] })), activa)).toBe(false);
    expect(
      puedeRetirarPantallazo(capacidades(me({ adminGeneral: true })), { aplicacionActiva: false }),
    ).toBe(false);
    for (const mode of ["ver", "actuar"] as const) {
      const suplantando = capacidades(
        me({ adminGeneral: true, impersonation: { actor: "A", mode } }),
      );
      expect(puedeRetirarPantallazo(suplantando, activa), mode).toBe(false);
    }
  });

  it("una aplicación retirada solo se lee", () => {
    const c = capacidades(me({ adminGeneral: true }));
    expect(puedeMover(c, { aplicacionActiva: false, columna: "backlog" })).toBe(false);
    expect(puedeRecolocarTarea(c, { aplicacionActiva: false })).toBe(false);
    expect(
      explicarSoltar(c, { aplicacionActiva: false, columna: "backlog" }, "aprobada").permitido,
    ).toBe(false);
  });

  it("quien no es administración general sigue sin mover desde una columna final", () => {
    const c = capacidades(me());
    expect(puedeMover(c, { aplicacionActiva: true, columna: "aprobada" })).toBe(false);
    expect(puedeMover(c, { aplicacionActiva: true, columna: "descartada" })).toBe(false);
    expect(puedeRecolocarTarea(c, { aplicacionActiva: true })).toBe(false);
  });

  it("la administración general, en nombre propio, mueve cualquier tarjeta a cualquier otra columna", () => {
    const c = capacidades(me({ adminGeneral: true }));
    expect(c.puedeRecolocar).toBe(true);
    for (const de of COLUMNAS) {
      const t = { aplicacionActiva: true, columna: de } as const;
      expect(puedeMover(c, t), de).toBe(true);
      expect(puedeRecolocarTarea(c, t), de).toBe(true);
      for (const a of COLUMNAS) {
        expect(explicarSoltar(c, t, a).permitido, `${de}>${a}`).toBe(de !== a);
      }
    }
    expect(explicarSoltar(c, { aplicacionActiva: true, columna: "aprobada" }, "aprobada")).toEqual({
      permitido: false,
      mensaje: "La tarea ya está en esa columna.",
    });
  });

  it("suplantando, en ningún modo hay movimiento libre; en «actuar» los pasos normales siguen como hasta ahora", () => {
    for (const mode of ["ver", "actuar"] as const) {
      const c = capacidades(me({ adminGeneral: true, impersonation: { actor: "A", mode } }));
      expect(c.puedeRecolocar, mode).toBe(false);
      expect(puedeRecolocarTarea(c, { aplicacionActiva: true }), mode).toBe(false);
    }
    const c = capacidades(
      me({ adminGeneral: true, impersonation: { actor: "A", mode: "actuar" } }),
    );
    const t = { aplicacionActiva: true, columna: "backlog" } as const;
    expect(explicarSoltar(c, t, "planificada")).toEqual({ permitido: true });
    expect(explicarSoltar(c, t, "desarrollo")).toEqual({
      permitido: false,
      mensaje:
        "No se puede pasar de «Propuestas» a «En desarrollo». Desde aquí solo a «Planificadas» o «Descartadas».",
    });
    expect(puedeMover(c, { aplicacionActiva: true, columna: "aprobada" })).toBe(false);
    expect(puedeMover(c, { aplicacionActiva: true, columna: "prueba" })).toBe(true);
  });

  it("quien tramita sigue con los avisos de siempre al soltar donde no hay paso", () => {
    const c = capacidades(me());
    const t = { aplicacionActiva: true, columna: "backlog" } as const;
    expect(explicarSoltar(c, t, "aprobada").permitido).toBe(false);
  });
});

describe("modo del movimiento (normal o libre)", () => {
  const vacio = { fecha: "", motivo: "", numero: "", repositorio: "" };
  const planificar = pasosDesde("backlog")[0];
  const descartar = pasosDesde("backlog")[1];
  const issue = pasosDesde("planificada")[0];
  const aPrueba = pasosDesde("desarrollo")[0];

  it("un destino fuera del recorrido normal es siempre libre", () => {
    expect(modoDeMover(undefined, vacio, 0)).toBe("libre");
    expect(modoDeMover(undefined, { ...vacio, motivo: "x" }, 3)).toBe("libre");
  });

  it("con los campos del paso vacíos es libre; con algo escrito, normal (y se valida)", () => {
    expect(modoDeMover(planificar, vacio, 0)).toBe("libre");
    expect(modoDeMover(planificar, { ...vacio, fecha: "2027-01-20" }, 0)).toBe("normal");
    expect(modoDeMover(descartar, vacio, 0)).toBe("libre");
    expect(modoDeMover(descartar, { ...vacio, motivo: "Ya existe" }, 0)).toBe("normal");
    expect(modoDeMover(issue, vacio, 0)).toBe("libre");
    expect(modoDeMover(issue, { ...vacio, numero: "12" }, 0)).toBe("normal");
  });

  it("un número de issue mal escrito, o solo el repositorio, no se convierte en libre", () => {
    expect(modoDeMover(issue, { ...vacio, numero: "doce" }, 0)).toBe("normal");
    expect(modoDeMover(issue, { ...vacio, repositorio: "org-ejemplo/repo-alfa" }, 0)).toBe(
      "normal",
    );
  });

  it("de desarrollo a prueba, sin PR no hay paso normal que valga", () => {
    expect(modoDeMover(aPrueba, vacio, 0)).toBe("libre");
    expect(modoDeMover(aPrueba, vacio, 2)).toBe("normal");
  });
});

describe("qué falta al mover sin el paso normal", () => {
  const t = (extra: object = {}) => ({
    columna: "backlog" as const,
    fechaPrevista: null,
    numIssues: 0,
    numPrs: 0,
    ultimaFicha: null,
    ...extra,
  });

  it("a planificadas falta la fecha prevista, salvo que ya la tenga", () => {
    expect(faltasAlMover(t(), "planificada")).toEqual(["La fecha prevista."]);
    expect(faltasAlMover(t({ fechaPrevista: "2027-01-20" }), "planificada")).toEqual([]);
  });

  it("a desarrollo y a prueba cuenta la ronda abierta; fuera de ellas la ronda nueva está vacía", () => {
    expect(faltasAlMover(t({ columna: "planificada", numIssues: 2 }), "desarrollo")).toEqual([
      "La issue de la ronda.",
    ]);
    expect(faltasAlMover(t({ columna: "prueba", numIssues: 1, numPrs: 0 }), "desarrollo")).toEqual(
      [],
    );
    expect(faltasAlMover(t({ columna: "desarrollo", numIssues: 1, numPrs: 0 }), "prueba")).toEqual([
      "Una PR en la ronda.",
    ]);
    expect(faltasAlMover(t({ columna: "aprobada", numPrs: 3 }), "prueba")).toEqual([
      "Una PR en la ronda.",
    ]);
  });

  it("a aprobadas falta la ficha aprobada; a rechazadas, cualquier ficha", () => {
    expect(faltasAlMover(t({ columna: "prueba" }), "aprobada")).toEqual([
      "La ficha de prueba aprobada.",
    ]);
    expect(faltasAlMover(t({ ultimaFicha: "rechazada" }), "aprobada")).toEqual([
      "La ficha de prueba aprobada.",
    ]);
    expect(faltasAlMover(t({ ultimaFicha: "aprobada" }), "aprobada")).toEqual([]);
    expect(faltasAlMover(t({ columna: "prueba" }), "rechazada")).toEqual(["La ficha de prueba."]);
    expect(faltasAlMover(t({ ultimaFicha: "aprobada" }), "rechazada")).toEqual([]);
  });

  it("a propuestas y descartadas no falta nada", () => {
    expect(faltasAlMover(t({ columna: "aprobada" }), "backlog")).toEqual([]);
    expect(faltasAlMover(t({ columna: "backlog" }), "descartada")).toEqual([]);
  });

  it("dice con palabras llanas cuántas cosas faltaban", () => {
    expect(avisoDeFaltas(0)).toBe("");
    expect(avisoDeFaltas(1)).toBe(" Se ha movido sin 1 dato que pide el paso normal.");
    expect(avisoDeFaltas(3)).toBe(" Se ha movido sin 3 datos que pide el paso normal.");
  });
});
