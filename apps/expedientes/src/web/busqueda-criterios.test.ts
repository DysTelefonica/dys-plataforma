import { describe, expect, it } from "vitest";
import { criteriosPermitidos } from "../shared/busqueda";
import {
  criteriosActivos,
  DEFECTOS,
  escribirApi,
  escribirUrl,
  leerCriterios,
  limpiar,
  TODOS,
} from "./busqueda-criterios";

const leer = (url: string) => leerCriterios(new URLSearchParams(url));

describe("criterios ⇄ dirección", () => {
  it("la primera entrada (sin query) abre con Ámbito = DEFENSA y Post-AGEDO = Sólo, activos", () => {
    const c = leer("");
    expect(c).toEqual({ ambito: "DEFENSA", postagedo: "solo" });
    expect(criteriosActivos(c, true).map((a) => [a.clave, a.valor])).toEqual([
      ["ambito", "DEFENSA"],
      ["postagedo", "Sólo"],
    ]);
  });

  it("los valores por defecto no se escriben en la dirección", () => {
    expect(escribirUrl(DEFECTOS).toString()).toBe("");
  });

  it("«Todos» en Ámbito y Post-AGEDO se escribe vacío y vuelve a leerse como Todos", () => {
    const url = escribirUrl(TODOS);
    expect(url.toString()).toBe("ambito=&postagedo=");
    expect(leerCriterios(url)).toEqual({});
  });

  it("ida y vuelta de los 15 criterios", () => {
    const c = {
      q: "radar costero",
      estado: "Ejecución",
      contratista: "Radares y Control Aéreo Albacete, S.A.",
      pecal: "con",
      seguridad: "Reservado",
      ambito: "HPS",
      codigo: "EXP-2025-0088",
      idexp: 408,
      tecnico: "Técnico 01",
      calidad: "Calidad 01",
      comercial: "Comercial 01",
      jp: "Jefatura 01",
      rac: "RAC 01",
      postagedo: "no",
      e2e: "si",
    } as const;
    const url = escribirUrl(c);
    expect(leerCriterios(new URLSearchParams(url.toString()))).toEqual(c);
    expect(escribirApi(c).toString()).toBe(url.toString());
  });

  it("E2E (Todos/Sí/No): «Todos» es el valor por defecto y no se escribe; Sí y No van en la dirección y en la API", () => {
    expect(leer("").e2e).toBeUndefined();
    expect(leer("e2e=quizas").e2e).toBeUndefined();
    for (const valor of ["si", "no"] as const) {
      const c = { ...DEFECTOS, e2e: valor };
      expect(escribirUrl(c).toString()).toBe(`e2e=${valor}`);
      expect(leer(`e2e=${valor}`).e2e).toBe(valor);
      expect(escribirApi(c).toString()).toBe(`ambito=DEFENSA&postagedo=solo&e2e=${valor}`);
    }
    expect(criteriosActivos({ e2e: "si" }, true).map((a) => [a.etiqueta, a.valor])).toEqual([
      ["Enlazado a E2E", "Sí"],
    ]);
    expect(criteriosActivos({ e2e: "no" }, true).map((a) => a.valor)).toEqual(["No"]);
  });

  it("la API recibe solo lo que filtra: sin Todos ni valores vacíos", () => {
    expect(escribirApi(TODOS).toString()).toBe("");
    expect(escribirApi({ ...DEFECTOS, q: "" }).toString()).toBe("ambito=DEFENSA&postagedo=solo");
  });

  it("ignora valores no válidos: idexp no numérico, PECAL desconocido", () => {
    expect(leer("idexp=abc&pecal=quizas")).toEqual(DEFECTOS);
    expect(leer("idexp=0")).toEqual(DEFECTOS);
    expect(leer("postagedo=quizas").postagedo).toBe("solo");
  });

  it("«No» explícito se escribe en la dirección y se distingue del valor por defecto y de «Todos»", () => {
    const c = { ...DEFECTOS, postagedo: "no" } as const;
    expect(escribirUrl(c).toString()).toBe("postagedo=no");
    expect(leer("postagedo=no").postagedo).toBe("no");
    expect(leer("postagedo=").postagedo).toBeUndefined();
    expect(leer("").postagedo).toBe("solo");
  });

  it("Limpiar restaura los valores por defecto y quita el resto", () => {
    const sucio = leer("q=radar&estado=Oferta&ambito=&postagedo=solo&pecal=sin");
    expect(sucio.ambito).toBeUndefined();
    expect(limpiar().postagedo).toBe("solo");
    expect(escribirUrl(limpiar()).toString()).toBe("");
    expect(leerCriterios(escribirUrl(limpiar()))).toEqual(DEFECTOS);
  });

  it("los chips muestran el texto del estado y de los grupos de opciones", () => {
    const activos = criteriosActivos(
      leer("estado=Ejecuci%C3%B3n&pecal=sin&postagedo=solo&q=radar"),
      true,
    );
    expect(activos.map((a) => `${a.etiqueta}: ${a.valor}`)).toEqual([
      "Palabra clave: «radar»",
      "Estado: En ejecución",
      "PECAL: Sin PECAL",
      "Ámbito: DEFENSA",
      "Post-AGEDO: Sólo",
    ]);
  });
});

describe("«Post AGEDO» solo lo elige la persona administradora", () => {
  it.each(["postagedo=no", "postagedo=", "postagedo=solo", ""])(
    "con «%s» en la dirección, quien no administra busca entre los posteriores",
    (url) => {
      expect(criteriosPermitidos(leer(url), false).postagedo).toBe("solo");
    },
  );

  it("quien administra conserva lo que elige", () => {
    expect(criteriosPermitidos(leer("postagedo=no"), true).postagedo).toBe("no");
    expect(criteriosPermitidos(leer("postagedo="), true).postagedo).toBeUndefined();
  });

  it("no toca los demás criterios", () => {
    expect(criteriosPermitidos({ q: "radar", ambito: "DEFENSA" }, false)).toEqual({
      q: "radar",
      ambito: "DEFENSA",
      postagedo: "solo",
    });
  });

  it("solo aparece en el resumen de quien puede elegirlo", () => {
    expect(criteriosActivos(DEFECTOS, false).map((a) => a.clave)).toEqual(["ambito"]);
    expect(criteriosActivos(DEFECTOS, true).map((a) => a.clave)).toEqual(["ambito", "postagedo"]);
  });
});
