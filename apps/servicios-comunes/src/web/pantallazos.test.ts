import { describe, expect, it } from "vitest";
import {
  AVISO_DATOS_REALES,
  AVISO_DATOS_REALES_NOMBRES,
  avisoDatosReales,
  disponibles,
  evaluarFichero,
  formatearTamano,
  nombreVisible,
  pieRetirado,
  tipoPorFirma,
  vecino,
} from "./pantallazos";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const TXT = new TextEncoder().encode("hola mundo");

describe("pantallazos", () => {
  it("el tipo sale del contenido, no del nombre", () => {
    expect(tipoPorFirma(PNG)).toBe("image/png");
    expect(tipoPorFirma(JPG)).toBe("image/jpeg");
    expect(tipoPorFirma(TXT)).toBeNull();
  });

  it("acepta un PNG o JPEG de tamaño permitido con cupo", () => {
    expect(evaluarFichero({ nombre: "a.png", bytes: 1000, cabecera: PNG }, 0, 10)).toEqual({
      ok: true,
      tipo: "image/png",
    });
  });

  it("dice que no es PNG ni JPEG aunque se llame .png", () => {
    expect(evaluarFichero({ nombre: "falso.png", bytes: 10, cabecera: TXT }, 0, 10)).toEqual({
      ok: false,
      mensaje:
        "«falso.png» no es una imagen PNG ni JPEG. Se comprueba el contenido del fichero, no su nombre.",
    });
  });

  it("dice cuánto pesa cuando pasa de 5 MB, y 5 MB justos caben", () => {
    const grande = evaluarFichero({ nombre: "g.png", bytes: 6 * 1048576, cabecera: PNG }, 0, 10);
    expect(grande).toEqual({
      ok: false,
      mensaje:
        "«g.png» pesa 6,0 MB y el máximo es 5 MB. Recórtela o reduzca su tamaño y vuelva a añadirla.",
    });
    expect(evaluarFichero({ nombre: "j.png", bytes: 5 * 1048576, cabecera: PNG }, 0, 10).ok).toBe(
      true,
    );
  });

  it("el límite de 10 se aplica al ya preparado", () => {
    const e = evaluarFichero({ nombre: "z.png", bytes: 1, cabecera: PNG }, 10, 10);
    expect(e.ok).toBe(false);
    expect(e.ok ? "" : e.mensaje).toContain("Solo caben 10 pantallazos aquí");
    expect(evaluarFichero({ nombre: "z.png", bytes: 1, cabecera: PNG }, 9, 10).ok).toBe(true);
  });

  it("da nombre a las capturas pegadas y respeta el de los ficheros", () => {
    expect(nombreVisible("image.png", "image/png", 3)).toBe("captura-pegada-3.png");
    expect(nombreVisible("", "image/jpeg", 1)).toBe("captura-pegada-1.jpg");
    expect(nombreVisible("cabecera.png", "image/png", 1)).toBe("cabecera.png");
  });

  it("el aviso de datos reales tiene el texto acordado", () => {
    expect(AVISO_DATOS_REALES).toBe(
      "Solo datos ficticios. Valen los pantallazos de las aplicaciones web de este entorno; los de Access en uso no, ni siquiera tapando los datos.",
    );
  });

  it("el aviso solo se muestra si el entorno no admite datos reales (falta = no admite)", () => {
    expect(avisoDatosReales(false)).toBe(AVISO_DATOS_REALES);
    expect(avisoDatosReales(undefined)).toBe(AVISO_DATOS_REALES);
    expect(avisoDatosReales(true)).toBeNull();
    expect(avisoDatosReales(true, true)).toBeNull();
  });

  it("en el alta el aviso cubre también los nombres de personas", () => {
    expect(avisoDatosReales(false, true)).toBe(
      "Solo datos ficticios. Valen los pantallazos de las aplicaciones web de este entorno; los de Access en uso no, ni siquiera tapando los datos. En nombres y textos, use nombres inventados o el papel («Tramitadora 1»).",
    );
    expect(AVISO_DATOS_REALES_NOMBRES).toBe(avisoDatosReales(false, true));
  });

  it("formatea el tamaño con coma", () => {
    expect(formatearTamano(1_572_864)).toBe("1,5 MB");
    expect(formatearTamano(20_480)).toBe("20 KB");
  });

  describe("los retirados", () => {
    const p = (id: number, retiradoEn: string | null = null) => ({ id, retiradoEn });
    const lista = [p(1), p(2, "2026-12-16T09:30:00.000Z"), p(3), p(4, "2026-12-16T09:30:00.000Z")];

    it("no cuentan: solo se cuentan los que se sirven", () => {
      expect(disponibles(lista).map((x) => x.id)).toEqual([1, 3]);
      expect(disponibles([])).toEqual([]);
    });

    it("Anterior y Siguiente los saltan, dan la vuelta y no cambian los números de la lista", () => {
      expect(vecino(lista, 1, 1)?.id).toBe(3);
      expect(vecino(lista, 3, 1)?.id).toBe(1);
      expect(vecino(lista, 1, -1)?.id).toBe(3);
      expect(vecino(lista, 3, -1)?.id).toBe(1);
      // El número del pantallazo 3 en la lista sigue siendo 3, aunque el 2 esté retirado.
      expect(lista.findIndex((x) => x.id === 3) + 1).toBe(3);
    });

    it("sin otro que ver, no hay a dónde ir", () => {
      expect(vecino([p(1), p(2, "2026-12-16T09:30:00.000Z")], 1, 1)).toBeNull();
      expect(vecino([p(1)], 1, -1)).toBeNull();
    });

    it("el pie dice su número y la fecha en que se retiró", () => {
      expect(pieRetirado(2, "2026-12-16T09:30:00.000Z")).toBe("Pantallazo 2 · 16 dic 2026");
    });
  });
});
