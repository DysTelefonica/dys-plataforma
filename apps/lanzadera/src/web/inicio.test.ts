import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { Me } from "../shared/auth";
import type { Resumen, ResumenApp } from "../shared/resumen";
import { Inicio } from "./Home";
import { Lateral } from "./Lateral";
import { Layout } from "./Layout";
import type { Lecturas } from "./resumen";

const permisos = {} as Me["aplicaciones"][number]["permisos"];
const app = (clave: string, nombre: string, url: string | null) => ({
  clave,
  nombre,
  descripcion: "",
  permisos,
  url,
});
const me = (aplicaciones: Me["aplicaciones"], entornoPruebas = false): Me => ({
  ahora: "2030-03-01T10:00:00.000Z",
  usuario: { id: 1, email: "p1@ejemplo.invalid", nombre: "Persona 1", cargo: "Cargo" },
  esAdmin: false,
  tokens: false,
  entornoPruebas,
  aplicaciones,
  otrasAplicaciones: [],
  suplantacion: null,
});
const CON_TODO = me([
  app("expedientes", "Expedientes", "/expedientes/"),
  app("hps", "HPS", "/hps/"),
  app("riesgos", "Riesgos", null),
]);
const SIN_EXPEDIENTES = me([app("hps", "HPS", "/hps/")]);

const AHORA = "2030-03-01T10:00:00.000Z";
const ejemplo = (clave: string, pendientes: number, urgentes: number): ResumenApp => ({
  clave,
  estado: "fresco",
  actualizadoEn: AHORA,
  destacados:
    clave === "hps"
      ? [
          {
            titulo: "Autorización inventada",
            referencia: "HPS-2026-1187",
            plazo: "Vence hoy",
            urgencia: "alta",
            enlace: "/hps/x",
          },
        ]
      : [
          {
            titulo: "Hito inventado",
            referencia: "EXP-2026-0388",
            plazo: "Hoy",
            urgencia: "alta",
            enlace: "/expedientes/x",
          },
        ],
  contadores: { pendientes, urgentes, etiqueta: "tareas", detalle: "Detalle inventado" },
});
const RESUMEN: Resumen = {
  generadoEn: AHORA,
  // El número de Expedientes del servidor es de ejemplo (23 y 9): nunca debe salir en pantalla.
  aplicaciones: [
    ejemplo("expedientes", 23, 9),
    ejemplo("hps", 11, 3),
    { clave: "riesgos", estado: "no_disponible", ultimaLectura: null, destacados: [] },
  ],
};
const DETALLE = "Las listas son las del departamento, no las de cada persona.";
const LEIDA: Lecturas = {
  expedientes: { estado: "ok", datos: { pendientes: 33, urgentes: 13, detalle: DETALLE } },
};

const acciones = {
  onReintentar: () => {},
  onReintentarEjemplo: () => {},
  reintentandoEjemplo: false,
};
const inicio = (datos: Me, lecturas: Lecturas, resumen: Resumen | undefined = RESUMEN) =>
  renderToString(createElement(Inicio, { me: datos, resumen, lecturas, ...acciones })).replace(
    /<!-- -->/g,
    "",
  );
/** Lo que lee una persona: sin etiquetas, con los espacios normalizados. */
const texto = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
/** El HTML de la tarjeta de una aplicación. */
const tarjeta = (html: string, nombre: string) => {
  const trozo = html.split("<article").find((t) => t.includes(`>${nombre}<`));
  if (!trozo) throw new Error(`Sin tarjeta de ${nombre}`);
  return trozo.split("</article>")[0] ?? "";
};

describe("la tarjeta con datos reales", () => {
  const html = inicio(CON_TODO, LEIDA);
  const exp = tarjeta(html, "Expedientes");

  it("enseña los números de la aplicación, no los de ejemplo, y la marca de urgentes", () => {
    expect(texto(exp)).toContain("33 tareas");
    expect(exp).toContain("13");
    expect(texto(exp)).toContain("13 urgentes");
    expect(exp).not.toContain(">23<");
    expect(exp).not.toContain(">9<");
  });

  it("dice con texto visible, no en un título, que las listas son del departamento", () => {
    expect(exp).toContain(`<p class="sub det">${DETALLE}</p>`);
    expect(exp).not.toContain("title=");
  });

  it("sin los destacados inventados y sin la palabra «Ejemplo»", () => {
    expect(exp).not.toContain("EXP-2026-0388");
    expect(exp).not.toContain("Hito inventado");
    expect(exp).not.toContain("Ejemplo");
    expect(exp).not.toContain("Detalle inventado");
  });

  it("con cero pendientes, «Al día»", () => {
    const cero = inicio(CON_TODO, {
      expedientes: { estado: "ok", datos: { pendientes: 0, urgentes: 0, detalle: DETALLE } },
    });
    expect(texto(tarjeta(cero, "Expedientes"))).toContain("Al día");
  });
});

describe("las demás conservan su número de ejemplo, y se ve", () => {
  const html = inicio(CON_TODO, LEIDA);
  const hps = tarjeta(html, "HPS");

  it("la palabra «Ejemplo» al lado del número, y sus destacados", () => {
    expect(texto(hps)).toContain("11 tareas Ejemplo");
    expect(hps).toContain("HPS-2026-1187");
    expect(hps).toContain("Detalle inventado");
  });

  it("también la que se abre solo en Access", () => {
    const riesgos = tarjeta(html, "Riesgos");
    expect(riesgos).toContain("Disponible en Access");
  });

  it("Expedientes sin web es de ejemplo, no se lee", () => {
    const sinWeb = me([app("expedientes", "Expedientes", null)]);
    const exp = tarjeta(inicio(sinWeb, {}), "Expedientes");
    expect(texto(exp)).toContain("23 tareas Ejemplo");
  });
});

describe("los totales de la página solo suman datos reales", () => {
  it("la frase suma Expedientes y no el ejemplo de HPS", () => {
    const frase = texto(inicio(CON_TODO, LEIDA));
    expect(frase).toContain("Hay 33 pendientes en 1 aplicación con datos reales, 13 urgentes.");
    expect(frase).not.toContain("44 pendientes");
    expect(frase).not.toContain("16 urgentes");
  });

  it("sin dato real, sin frase ni ceros: la persona sin Expedientes", () => {
    const html = inicio(SIN_EXPEDIENTES, {});
    expect(texto(html)).not.toMatch(/Hay \d/);
    expect(texto(html)).not.toContain("pendientes en");
    expect(html).not.toContain("con datos reales");
  });

  it("si Expedientes falla, tampoco hay frase con ceros", () => {
    const html = inicio(CON_TODO, { expedientes: { estado: "error" } });
    expect(texto(html)).not.toMatch(/Hay \d/);
    expect(texto(html)).toContain("No se han podido leer los datos reales");
  });

  it("con otras aplicaciones leídas y una caída, dice cuál no cuenta", () => {
    const dos = me([
      app("expedientes", "Expedientes", "/expedientes/"),
      app("hps", "HPS", "/hps/"),
    ]);
    const html = inicio(
      dos,
      { ...LEIDA, hps: { estado: "error" } },
      { ...RESUMEN, aplicaciones: RESUMEN.aplicaciones },
    );
    expect(texto(html)).toContain("Sin contar HPS (no se ha podido leer)");
  });

  it("mientras lee, reserva el sitio de la frase sin enseñar números", () => {
    const html = inicio(CON_TODO, { expedientes: { estado: "cargando" } });
    expect(html).toContain('class="frase carga"');
    expect(html).toContain('aria-hidden="true"');
    expect(texto(html.split('class="frase carga"')[1]?.split("</p>")[0] ?? "")).not.toMatch(/\d/);
  });
});

describe("si la aplicación falla", () => {
  const html = inicio(CON_TODO, { expedientes: { estado: "error" } });
  const exp = tarjeta(html, "Expedientes");

  it("lo dice, ofrece «Reintentar» y no pone ningún número en su lugar", () => {
    expect(texto(exp)).toContain("No se ha podido leer el número.");
    expect(exp).toContain("Reintentar");
    expect(exp).toContain('aria-label="Reintentar la lectura de Expedientes"');
    expect(exp).not.toMatch(/>(23|9|33|13)</);
    expect(exp).not.toContain("Ejemplo");
    expect(exp).not.toContain("EXP-2026-0388");
  });

  it("las demás tarjetas no cambian y no tienen botón por esto", () => {
    const hps = tarjeta(html, "HPS");
    expect(hps).toBe(tarjeta(inicio(CON_TODO, LEIDA), "HPS"));
    expect(hps).not.toContain("Reintentar");
  });

  it("leyendo, ni número ni botón, y la tarjeta ocupa su sitio", () => {
    const leyendo = tarjeta(
      inicio(CON_TODO, { expedientes: { estado: "cargando" } }),
      "Expedientes",
    );
    expect(texto(leyendo)).toContain("Leyendo");
    expect(leyendo).not.toContain("Reintentar");
    expect(leyendo).toContain('aria-busy="true"');
    expect(leyendo).not.toMatch(/>(23|33)</);
  });

  it("la zona de avisos educados dice qué pasa", () => {
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    const aviso = (lecturas: Lecturas) => {
      const bruto = inicio(CON_TODO, lecturas);
      return texto(bruto.split('aria-live="polite"')[1]?.split("</p>")[0] ?? "");
    };
    expect(aviso({ expedientes: { estado: "cargando" } })).toContain(
      "Leyendo los datos reales de Expedientes",
    );
    expect(aviso({ expedientes: { estado: "error" } })).toContain(
      "No se ha podido leer el número de Expedientes",
    );
    expect(aviso(LEIDA)).toContain("Datos reales leídos");
  });
});

describe("la persona sin datos reales", () => {
  it("todas las tarjetas son de ejemplo y ninguna es una lectura", () => {
    const html = inicio(SIN_EXPEDIENTES, {});
    expect(texto(html)).toContain("11 tareas Ejemplo");
    expect(html).not.toContain("Leyendo");
    expect(html).not.toContain("Reintentar");
  });
});

describe("el aviso de demostración sigue siendo verdad", () => {
  const diseno = (entorno: Me) =>
    renderToString(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(MemoryRouter, null, createElement(Layout, { me: entorno, children: null })),
      ),
    ).replace(/<!-- -->/g, "");

  it("habla solo de las tarjetas marcadas «Ejemplo»", () => {
    const html = diseno(me([app("expedientes", "Expedientes", "/expedientes/")], true));
    expect(texto(html)).toContain(
      "Entorno de pruebas. Los datos de las tarjetas marcadas «Ejemplo» son de demostración.",
    );
    expect(texto(html)).not.toContain("Los datos de las tarjetas son de demostración");
  });

  it("el pie de la página dice lo mismo", () => {
    const pie = inicio(CON_TODO, LEIDA).split('class="foot"')[1] ?? "";
    expect(texto(pie)).toContain("Los datos marcados «Ejemplo» son de demostración");
    expect(texto(pie)).not.toContain("Datos de demostración sintéticos");
  });
});

describe("el menú lateral", () => {
  const lateral = (datos: Me, lecturas: Lecturas, resumen: Resumen | undefined = RESUMEN) =>
    renderToString(
      createElement(
        MemoryRouter,
        null,
        createElement(Lateral, {
          me: datos,
          resumen,
          lecturas,
          servicios: { tablero: false, catalogo: false },
        }),
      ),
    ).replace(/<!-- -->/g, "");
  const entrada = (html: string, nombre: string) => {
    const trozo = html.split("<li>").find((t) => t.includes(`>${nombre}<`));
    if (!trozo) throw new Error(`Sin entrada de ${nombre}`);
    return trozo.split("</li>")[0] ?? "";
  };

  it("el número de ejemplo se distingue por el texto «Ej.» y para quien lee en voz alta", () => {
    const hps = entrada(lateral(CON_TODO, LEIDA), "HPS");
    expect(hps).toContain('class="nb ej u"');
    expect(texto(hps)).toContain("Ej. 11");
    expect(hps).toContain('<span class="sr">Ejemplo: 11 pendientes, 3 urgentes</span>');
  });

  it("el número real no lleva «Ej.» y se lee como real", () => {
    const exp = entrada(lateral(CON_TODO, LEIDA), "Expedientes");
    expect(exp).toContain('class="nb u"');
    expect(texto(exp)).not.toContain("Ej.");
    expect(exp).toContain('<span class="sr">33 pendientes, 13 urgentes</span>');
    expect(exp).not.toMatch(/>(23|9)</);
  });

  it("la cifra de «Inicio» suma solo lo real", () => {
    const inicioReal = entrada(lateral(CON_TODO, LEIDA), "Inicio");
    expect(inicioReal).toContain('<span class="nb" aria-hidden="true">33</span>');
  });

  it("sin dato real, «Inicio» no lleva cifra", () => {
    for (const html of [
      lateral(SIN_EXPEDIENTES, {}),
      lateral(CON_TODO, { expedientes: { estado: "error" } }),
      lateral(CON_TODO, { expedientes: { estado: "cargando" } }),
    ]) {
      expect(entrada(html, "Inicio")).not.toContain('class="nb"');
      expect(texto(entrada(html, "Inicio"))).not.toMatch(/\d/);
    }
  });

  it("si Expedientes falla, ni número real ni el de ejemplo", () => {
    const exp = entrada(lateral(CON_TODO, { expedientes: { estado: "error" } }), "Expedientes");
    expect(exp).not.toMatch(/>(23|9|33|13)</);
    expect(exp).toContain("Contadores no disponibles");
    expect(exp).not.toContain("Ej.");
  });

  it("leyendo, un hueco sin número y dicho en voz alta", () => {
    const exp = entrada(lateral(CON_TODO, { expedientes: { estado: "cargando" } }), "Expedientes");
    expect(exp).not.toMatch(/>(23|9|33|13)</);
    expect(exp).toContain("Leyendo el número");
  });

  it("la leyenda explica el número de ejemplo", () => {
    expect(texto(lateral(CON_TODO, LEIDA))).toContain("Número de ejemplo");
  });
});

describe("con dos aplicaciones leídas de verdad", () => {
  const DETALLE_NC =
    "Lo que tiene a su cargo en proyecto y en auditorías. Son urgentes las tareas que vencen hoy o ya han vencido.";
  const CON_AMBAS = me([
    app("hps", "HPS", "/hps/"),
    app("nc", "No Conformidades", "/nc/"),
    app("expedientes", "Expedientes", "/expedientes/"),
    app("riesgos", "Riesgos", null),
  ]);
  // El servidor aún manda un ejemplo de No Conformidades: no debe verse mientras se lee de verdad.
  const CON_EJEMPLO_NC: Resumen = {
    ...RESUMEN,
    aplicaciones: [...RESUMEN.aplicaciones, ejemplo("nc", 6, 2)],
  };
  const AMBAS: Lecturas = {
    ...LEIDA,
    nc: { estado: "ok", datos: { pendientes: 7, urgentes: 3, detalle: DETALLE_NC } },
  };
  const html = inicio(CON_AMBAS, AMBAS, CON_EJEMPLO_NC);
  const titulos = (bruto: string) =>
    [...bruto.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => texto(m[1] ?? ""));

  it("la tarjeta de No Conformidades enseña su número, lo que cuenta y su frase, sin «Ejemplo»", () => {
    const nc = tarjeta(html, "No Conformidades");
    expect(texto(nc)).toContain("7 pendientes");
    expect(texto(nc)).toContain("3 urgentes");
    expect(nc).toContain(`<p class="sub det">${DETALLE_NC}</p>`);
    expect(nc).not.toContain("Ejemplo");
    expect(nc).not.toMatch(/>(6|2)</);
    expect(nc).not.toContain("NC-2026-0093");
  });

  it("la frase suma las dos y cuenta las aplicaciones", () => {
    expect(texto(html)).toContain(
      "Hay 40 pendientes en 2 aplicaciones con datos reales, 16 urgentes.",
    );
  });

  it("solo las aplicaciones sin lectura conservan el aviso de ejemplo", () => {
    const hps = tarjeta(html, "HPS");
    expect(texto(hps)).toContain("Ejemplo");
    expect(tarjeta(html, "Expedientes")).not.toContain("Ejemplo");
    expect(tarjeta(html, "Riesgos")).toContain("Disponible en Access");
  });

  it("salen primero las de más urgentes leídos; las de ejemplo y sin web conservan su sitio", () => {
    expect(titulos(html)).toEqual(["Expedientes", "No Conformidades", "HPS", "Riesgos"]);
    const masUrgenteNc: Lecturas = {
      ...AMBAS,
      nc: { estado: "ok", datos: { pendientes: 7, urgentes: 20, detalle: DETALLE_NC } },
    };
    expect(titulos(inicio(CON_AMBAS, masUrgenteNc, CON_EJEMPLO_NC))).toEqual([
      "No Conformidades",
      "Expedientes",
      "HPS",
      "Riesgos",
    ]);
  });

  it("si una falla, la otra se sigue viendo y la frase dice cuál no cuenta", () => {
    const falla = inicio(CON_AMBAS, { ...AMBAS, nc: { estado: "error" } }, CON_EJEMPLO_NC);
    expect(texto(tarjeta(falla, "Expedientes"))).toContain("33 tareas");
    expect(texto(tarjeta(falla, "No Conformidades"))).toContain("No se ha podido leer el número.");
    expect(tarjeta(falla, "No Conformidades")).not.toMatch(/>(6|7|2|3)</);
    expect(texto(falla)).toContain(
      "Hay 33 pendientes en 1 aplicación con datos reales, 13 urgentes.",
    );
    expect(texto(falla)).toContain("Sin contar No Conformidades (no se ha podido leer).");
    expect(falla.match(/Reintentar la lectura de/g)).toHaveLength(1);
    expect(falla).toContain('aria-label="Reintentar la lectura de No Conformidades"');
  });

  it("si una se está leyendo, la otra ya enseña su número", () => {
    const leyendo = inicio(CON_AMBAS, { ...AMBAS, nc: { estado: "cargando" } }, CON_EJEMPLO_NC);
    expect(texto(tarjeta(leyendo, "Expedientes"))).toContain("33 tareas");
    expect(texto(tarjeta(leyendo, "No Conformidades"))).toContain("Leyendo");
    expect(texto(leyendo)).toContain("Hay 33 pendientes en 1 aplicación con datos reales");
  });

  it("si fallan las dos, ninguna frase de números", () => {
    const todas = inicio(
      CON_AMBAS,
      { expedientes: { estado: "error" }, nc: { estado: "error" } },
      CON_EJEMPLO_NC,
    );
    expect(texto(todas)).not.toMatch(/Hay \d/);
    expect(texto(todas)).toContain("No se han podido leer los datos reales.");
    expect(todas.match(/Reintentar la lectura de/g)).toHaveLength(2);
  });

  it("la zona de avisos nombra las que se leen y las que fallan", () => {
    const aviso = (lecturas: Lecturas) =>
      texto(
        inicio(CON_AMBAS, lecturas, CON_EJEMPLO_NC)
          .split('aria-live="polite"')[1]
          ?.split("</p>")[0] ?? "",
      );
    expect(aviso({ expedientes: { estado: "cargando" }, nc: { estado: "cargando" } })).toContain(
      "Leyendo los datos reales de No Conformidades, Expedientes…",
    );
    expect(aviso({ ...AMBAS, nc: { estado: "error" } })).toContain(
      "No se ha podido leer el número de No Conformidades.",
    );
  });

  it("una aplicación que solo está en Access no se lee y sigue siendo de ejemplo", () => {
    const soloAccess = me([
      app("nc", "No Conformidades", null),
      app("expedientes", "Expedientes", "/expedientes/"),
    ]);
    const bruto = inicio(soloAccess, LEIDA, CON_EJEMPLO_NC);
    expect(texto(tarjeta(bruto, "No Conformidades"))).toContain("6 tareas Ejemplo");
    expect(texto(bruto)).toContain("Hay 33 pendientes en 1 aplicación con datos reales");
  });

  describe("el menú lateral", () => {
    const lateral = (lecturas: Lecturas) =>
      renderToString(
        createElement(
          MemoryRouter,
          null,
          createElement(Lateral, {
            me: CON_AMBAS,
            resumen: CON_EJEMPLO_NC,
            lecturas,
            servicios: { tablero: false, catalogo: false },
          }),
        ),
      ).replace(/<!-- -->/g, "");
    const entrada = (bruto: string, nombre: string) =>
      bruto
        .split("<li>")
        .find((t) => t.includes(`>${nombre}<`))
        ?.split("</li>")[0] ?? "";

    it("No Conformidades se lee como real y «Inicio» suma las dos", () => {
      const bruto = lateral(AMBAS);
      const nc = entrada(bruto, "No Conformidades");
      expect(nc).toContain('<span class="sr">7 pendientes, 3 urgentes</span>');
      expect(nc).not.toContain("Ej.");
      expect(nc).not.toMatch(/>(6|2)</);
      expect(entrada(bruto, "Inicio")).toContain('<span class="nb" aria-hidden="true">40</span>');
      expect(texto(entrada(bruto, "HPS"))).toContain("Ej. 11");
    });

    it("si falla, sin número real ni de ejemplo, y «Inicio» suma solo la otra", () => {
      const bruto = lateral({ ...AMBAS, nc: { estado: "error" } });
      const nc = entrada(bruto, "No Conformidades");
      expect(nc).toContain("Contadores no disponibles");
      expect(nc).not.toContain("Ej.");
      expect(nc).not.toMatch(/>(6|7|2|3)</);
      expect(entrada(bruto, "Inicio")).toContain('<span class="nb" aria-hidden="true">33</span>');
    });
  });
});
