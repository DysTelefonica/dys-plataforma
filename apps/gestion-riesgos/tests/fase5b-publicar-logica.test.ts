import { describe, expect, it } from "vitest";
import { construirInformePublicacionHtml } from "../src/server/publicacion-informe.js";
import {
  calcularEstadoRiesgoPublicacion,
  calcularFechaMaxProximaPublicacionSiguiente,
  construirNombreArchivoInformePublicacion,
  debeCopiarPriorizacion,
  esModoCierre,
  fechaMaximaProximaPublicacionEdicion,
  MENSAJE_EDICION_NO_PUBLICABLE,
  MENSAJE_FALTA_CODIGO_DOCUMENTO,
  MENSAJE_MARCA_ULTIMA_CAMBIADA,
  mesesAvisoEntreEdiciones,
  motivoEdicionNoRegistrable,
  priorizacionesHeredadas,
  resolverUltimaEdicionPublicada,
  tieneAlgunaFechaAccion,
  validarMarcaUltimaEdicion,
} from "../src/server/publicacion-publicar-logica.js";

describe("Fase 5B: mensajes y guardias de publicación", () => {
  it("reproduce los mensajes literales del legacy", () => {
    expect(MENSAJE_MARCA_ULTIMA_CAMBIADA).toBe(
      "La marca de última publicación de la edición ha cambiado mientras la pantalla estaba abierta. Cierre y vuelva a abrir la pantalla antes de publicar.",
    );
    expect(MENSAJE_EDICION_NO_PUBLICABLE).toBe("La Edición no es publicable");
    expect(MENSAJE_FALTA_CODIGO_DOCUMENTO).toBe(
      "No se sabe el código del documento del proyecto al que pertenece el informe",
    );
  });

  it("valida la marca de última edición cargada frente a la almacenada", () => {
    expect(validarMarcaUltimaEdicion({ marcaCargada: true, marcaActual: true })).toBeNull();
    expect(validarMarcaUltimaEdicion({ marcaCargada: false, marcaActual: false })).toBeNull();
    expect(validarMarcaUltimaEdicion({ marcaCargada: true, marcaActual: false })).toBe(
      MENSAJE_MARCA_ULTIMA_CAMBIADA,
    );
    expect(validarMarcaUltimaEdicion({ marcaCargada: false, marcaActual: true })).toBe(
      MENSAJE_MARCA_ULTIMA_CAMBIADA,
    );
    expect(esModoCierre(-1)).toBe(true);
    expect(esModoCierre(0)).toBe(false);
  });

  it("reproduce las validaciones de firmantes de Edicion.Registrar", () => {
    expect(
      motivoEdicionNoRegistrable({
        fechaEdicion: null,
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
      }),
    ).toBe("Falta Fecha Edición");
    expect(
      motivoEdicionNoRegistrable({
        fechaEdicion: "2026-12-15",
        elaborado: "   ",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
      }),
    ).toBe("Falta Elaborado");
    expect(
      motivoEdicionNoRegistrable({
        fechaEdicion: "2026-12-15",
        elaborado: "Persona Prueba01",
        revisado: null,
        aprobado: "Persona Prueba04",
      }),
    ).toBe("Falta Revisado");
    expect(
      motivoEdicionNoRegistrable({
        fechaEdicion: "2026-12-15",
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "",
      }),
    ).toBe("Falta Aprobado");
    expect(
      motivoEdicionNoRegistrable({
        fechaEdicion: "2026-12-15",
        elaborado: "Persona Prueba01",
        revisado: "persona prueba01",
        aprobado: "Persona Prueba04",
      }),
    ).toBe("El Usuario que Elabora no puede ser el mismo que revisa");
    expect(
      motivoEdicionNoRegistrable({
        fechaEdicion: "2026-12-15",
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
      }),
    ).toBeNull();
  });
});

function entradaEstado(parcial: Record<string, unknown> = {}) {
  return {
    mitigacion: "Mitigar",
    justificacionaceptacionriesgo: null,
    fechaaprobacionaceptacionporcalidad: null,
    fecharechazoaceptacionporcalidad: null,
    fecharetirado: null,
    justificacionretiroriesgo: null,
    fechaaprobacionretiroporcalidad: null,
    fecharechazoretiroporcalidad: null,
    fechamaterializado: null,
    plazo: "Alto",
    coste: "Medio",
    calidad: "Bajo",
    impactoglobal: "Alto",
    valoracion: "Alto",
    vulnerabilidad: "Medio",
    fechadetectado: "2026-11-10",
    entidaddetecta: "Jurídica Prueba A",
    detectadopor: "Persona Prueba01",
    descripcion: "Retraso en la entrega del proveedor",
    proyectoFechaCierre: null,
    idEdicion: 2,
    idUltimaEdicionPublicada: 1,
    planesPm: [] as {
      acciones: {
        fechaInicio: string | null;
        fechaFinPrevista: string | null;
        fechaFinReal: string | null;
      }[];
    }[],
    ...parcial,
  };
}

describe("Fase 5B: estado calculado del riesgo (Riesgo.cls:700-795)", () => {
  it("resuelve los estados de aceptación reproduciendo la precedencia legacy", () => {
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({ mitigacion: "Aceptar", justificacionaceptacionriesgo: "  " }),
      ),
    ).toBe("AceptadoSinJustificar");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({ mitigacion: "Aceptar", justificacionaceptacionriesgo: "Asumible" }),
      ),
    ).toBe("AceptadoSinVisar");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          mitigacion: "Aceptar",
          justificacionaceptacionriesgo: "Asumible",
          fechaaprobacionaceptacionporcalidad: "2026-12-01",
        }),
      ),
    ).toBe("Aceptado");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          mitigacion: "Aceptar",
          justificacionaceptacionriesgo: "Asumible",
          fecharechazoaceptacionporcalidad: "2026-12-01",
        }),
      ),
    ).toBe("AceptadoRechazado");
  });

  it("resuelve los estados de retirada y materializado", () => {
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({ fecharetirado: "2026-12-01", justificacionretiroriesgo: "" }),
      ),
    ).toBe("RetiradoSinJustificar");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({ fecharetirado: "2026-12-01", justificacionretiroriesgo: "Obsoleto" }),
      ),
    ).toBe("RetiradoSinVisar");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          fecharetirado: "2026-12-01",
          justificacionretiroriesgo: "Obsoleto",
          fechaaprobacionretiroporcalidad: "2026-12-02",
        }),
      ),
    ).toBe("Retirado");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          fecharetirado: "2026-12-01",
          justificacionretiroriesgo: "Obsoleto",
          fecharechazoretiroporcalidad: "2026-12-02",
        }),
      ),
    ).toBe("RetiradoRechazado");
    expect(
      calcularEstadoRiesgoPublicacion(entradaEstado({ fechamaterializado: "2026-12-03" })),
    ).toBe("Materializado");
  });

  it("marca Incompleto si falta cualquier campo obligatorio y Cerrado si el proyecto está cerrado en su última edición publicada", () => {
    expect(calcularEstadoRiesgoPublicacion(entradaEstado({ descripcion: "  " }))).toBe(
      "Incompleto",
    );
    expect(calcularEstadoRiesgoPublicacion(entradaEstado({ fechadetectado: null }))).toBe(
      "Incompleto",
    );
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          proyectoFechaCierre: "2026-12-30",
          idEdicion: 2,
          idUltimaEdicionPublicada: 2,
        }),
      ),
    ).toBe("Cerrado");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          proyectoFechaCierre: "2026-12-30",
          idEdicion: 2,
          idUltimaEdicionPublicada: 1,
        }),
      ),
    ).toBe("Detectado");
  });

  it("deriva Detectado, Activo y Planificado de los planes de mitigación", () => {
    expect(calcularEstadoRiesgoPublicacion(entradaEstado({ planesPm: [] }))).toBe("Detectado");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          planesPm: [
            {
              acciones: [
                {
                  fechaInicio: "2026-12-01",
                  fechaFinPrevista: "2026-12-20",
                  fechaFinReal: "2026-12-10",
                },
              ],
            },
          ],
        }),
      ),
    ).toBe("Detectado");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          planesPm: [
            {
              acciones: [
                {
                  fechaInicio: "2026-12-01",
                  fechaFinPrevista: "2026-12-20",
                  fechaFinReal: null,
                },
              ],
            },
          ],
        }),
      ),
    ).toBe("Activo");
    expect(
      calcularEstadoRiesgoPublicacion(
        entradaEstado({
          planesPm: [
            {
              acciones: [
                {
                  fechaInicio: null,
                  fechaFinPrevista: "2026-12-20",
                  fechaFinReal: null,
                },
              ],
            },
          ],
        }),
      ),
    ).toBe("Planificado");
  });
});

describe("Fase 5B: fechas, copia y nombre del informe", () => {
  it("resuelve la última edición publicada de mayor número", () => {
    expect(
      resolverUltimaEdicionPublicada([
        { idedicion: 1, edicion: 2, fechapublicacion: "2026-10-15" },
        { idedicion: 2, edicion: 3, fechapublicacion: null },
      ]),
    ).toBe(1);
    expect(
      resolverUltimaEdicionPublicada([{ idedicion: 2, edicion: 3, fechapublicacion: null }]),
    ).toBeNull();
    expect(
      resolverUltimaEdicionPublicada([
        { idedicion: 1, edicion: 2, fechapublicacion: "2026-10-15" },
        { idedicion: 3, edicion: 4, fechapublicacion: "2026-11-15" },
        { idedicion: 2, edicion: 3, fechapublicacion: null },
      ]),
    ).toBe(3);
  });

  it("copia la priorización solo cuando el proyecto no usa biblioteca", () => {
    expect(debeCopiarPriorizacion("Sí")).toBe(true);
    expect(debeCopiarPriorizacion("si")).toBe(true);
    expect(debeCopiarPriorizacion("No")).toBe(false);
    expect(debeCopiarPriorizacion(null)).toBe(false);
  });

  it("lee JPMesesAvisoEntreEdiciones con valor por defecto 3 y calcula fechas máximas", () => {
    expect(mesesAvisoEntreEdiciones("6")).toBe(6);
    expect(mesesAvisoEntreEdiciones(" 2 ")).toBe(2);
    expect(mesesAvisoEntreEdiciones("no-numero")).toBe(3);
    expect(mesesAvisoEntreEdiciones(null)).toBe(3);

    expect(fechaMaximaProximaPublicacionEdicion("2026-12-31", 3)).toBe("2027-03-31");
    expect(fechaMaximaProximaPublicacionEdicion("2027-01-31", 1)).toBe("2027-02-28");

    expect(
      calcularFechaMaxProximaPublicacionSiguiente({
        hoyIso: "2026-12-30",
        meses: 3,
        fechaPrevistaCierre: "2027-06-30",
      }),
    ).toBe("2027-03-30");
    expect(
      calcularFechaMaxProximaPublicacionSiguiente({
        hoyIso: "2026-12-30",
        meses: 6,
        fechaPrevistaCierre: "2027-03-31",
      }),
    ).toBe("2027-04-15");
    expect(
      calcularFechaMaxProximaPublicacionSiguiente({
        hoyIso: "2026-12-30",
        meses: 3,
        fechaPrevistaCierre: "2026-01-01",
      }),
    ).toBe("2027-03-30");
  });

  it("construye el nombre del informe con la convención legacy y rechaza código de documento vacío", () => {
    expect(
      construirNombreArchivoInformePublicacion({
        codigoDocumento: "GR-EXP-PRUEBA-01",
        juridica: "Jurídica Prueba A",
        edicion: 3,
      }),
    ).toEqual({ ok: true, nombreArchivo: "GR-EXP-PRUEBA-01-3.html", error: null });
    expect(
      construirNombreArchivoInformePublicacion({
        codigoDocumento: "GR/PRUEBA",
        juridica: "TdE",
        edicion: 3,
      }),
    ).toEqual({ ok: true, nombreArchivo: "GR_PRUEBAV03.html", error: null });
    expect(
      construirNombreArchivoInformePublicacion({
        codigoDocumento: "   ",
        juridica: "TdE",
        edicion: 3,
      }),
    ).toEqual({ ok: false, nombreArchivo: null, error: MENSAJE_FALTA_CODIGO_DOCUMENTO });
  });

  it("decide si una acción lleva reversa por tener alguna de las tres fechas", () => {
    expect(
      tieneAlgunaFechaAccion({
        fechainicio: "2026-12-01",
        fechafinprevista: null,
        fechafinreal: null,
      }),
    ).toBe(true);
    expect(
      tieneAlgunaFechaAccion({
        fechainicio: null,
        fechafinprevista: null,
        fechafinreal: "2026-12-15",
      }),
    ).toBe(true);
    expect(
      tieneAlgunaFechaAccion({ fechainicio: null, fechafinprevista: null, fechafinreal: null }),
    ).toBe(false);
  });
});

describe("Fase 5B: informe HTML autocontenido de publicación", () => {
  it("genera un HTML escapado con datos de proyecto, edición, riesgos, planes y acciones", () => {
    const html = construirInformePublicacionHtml({
      generadoEn: "2026-12-30 10:00",
      proyecto: {
        proyecto: "EXP-PRUEBA-01",
        nombreProyecto: "Proyecto Prueba Uno",
        codigoDocumento: "GR-EXP-PRUEBA-01",
        juridica: "Jurídica Prueba A",
        cliente: "Organismo Prueba",
        responsableCalidad: "Persona Prueba03",
      },
      edicion: {
        edicion: 3,
        fechaEdicion: "2026-12-15",
        fechaPublicacion: "2026-12-30",
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
        comentarios: "Comentario de prueba",
        modoCierre: true,
      },
      publicable: true,
      riesgos: [
        {
          idRiesgo: 3,
          codigo: "R001",
          descripcion: "Riesgo con <script>alert('x')</script>",
          estado: "Cerrado",
          valoracion: "Alto",
          priorizacion: 1,
          planesPm: [
            {
              codigo: "PM-01",
              acciones: [
                {
                  codigo: "AM-01",
                  accion: "Acción de prueba con & carácter",
                  fechaInicio: "2026-12-01",
                  fechaFinPrevista: "2026-12-20",
                  fechaFinReal: "2026-12-15",
                },
              ],
            },
          ],
          planesPc: [
            {
              codigo: "PC-01",
              acciones: [
                {
                  codigo: "AC-01",
                  accion: "Contingencia de prueba",
                  fechaInicio: null,
                  fechaFinPrevista: "2026-12-25",
                  fechaFinReal: null,
                },
              ],
            },
          ],
        },
      ],
    });

    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("Informe de Gestión de Riesgos");
    expect(html).toContain("EXP-PRUEBA-01");
    expect(html).toContain("GR-EXP-PRUEBA-01");
    expect(html).toContain("Edición 3");
    expect(html).toContain("R001");
    expect(html).toContain("PM-01");
    expect(html).toContain("AM-01");
    expect(html).toContain("PC-01");
    expect(html).toContain("AC-01");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
    expect(html).toContain("Acción de prueba con &amp; carácter");
    expect(html).not.toMatch(/\baccess\b/i);
  });
});

describe("Fase 5B: herencia de priorización en modo cierre (E04-6)", () => {
  it("solo hereda el riesgo sin prioridad propia cuyo código existe con prioridad en la edición anterior", () => {
    const heredadas = priorizacionesHeredadas(
      [
        { idriesgo: 1, codigoriesgo: "R001", priorizacion: null },
        { idriesgo: 2, codigoriesgo: "R002", priorizacion: 1 },
        { idriesgo: 3, codigoriesgo: "R003", priorizacion: null },
      ],
      [
        { codigoriesgo: "R001", priorizacion: 4 },
        { codigoriesgo: "R002", priorizacion: 2 },
      ],
    );
    expect(heredadas).toEqual([{ idriesgo: 1, priorizacion: 4 }]);
  });

  it("ignora filas anteriores sin prioridad, códigos vacíos y riesgos sin código", () => {
    const heredadas = priorizacionesHeredadas(
      [
        { idriesgo: 1, codigoriesgo: "R001", priorizacion: null },
        { idriesgo: 2, codigoriesgo: "", priorizacion: null },
        { idriesgo: 3, codigoriesgo: null, priorizacion: null },
      ],
      [
        { codigoriesgo: "R001", priorizacion: null },
        { codigoriesgo: "R001", priorizacion: 3 },
        { codigoriesgo: "", priorizacion: 5 },
      ],
    );
    expect(heredadas).toEqual([{ idriesgo: 1, priorizacion: 3 }]);
  });

  it("sin edición anterior o sin coincidencias no hereda nada", () => {
    expect(
      priorizacionesHeredadas([{ idriesgo: 1, codigoriesgo: "R001", priorizacion: null }], []),
    ).toEqual([]);
  });
});
