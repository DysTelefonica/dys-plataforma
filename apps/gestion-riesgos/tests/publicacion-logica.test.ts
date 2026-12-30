import { describe, expect, it } from "vitest";
import {
  calcularDiferenciaSuministradores,
  clasificarEventoLogPublicacion,
  construirNombreArchivoAnexo,
  type EntradaRiesgoPublicabilidad,
  esTituloAnexoDuplicado,
  evaluarInformePublicabilidad,
  resolverEstadoPropuesta,
  resolverFirmantesEdicion,
  tituloEvidenciaSuministrador,
  tituloEvidenciaUte,
  validarAmbitoAltaAnexo,
  validarNombreArchivoSubida,
} from "../src/server/publicacion-logica.js";

function crearRiesgoBase(
  parcial: Partial<EntradaRiesgoPublicabilidad> = {},
): EntradaRiesgoPublicabilidad {
  return {
    idRiesgo: 10,
    codigo: "R001",
    descripcion: "Retraso en la entrega del proveedor",
    estado: "Activo",
    fecharetirado: null,
    fechacerrado: null,
    entidaddetecta: "Jurídica Prueba A",
    fechadetectado: "2026-11-10",
    plazo: "Alto",
    coste: "Medio",
    calidad: "Bajo",
    impactoglobal: "Alto",
    vulnerabilidad: "Medio",
    valoracion: "Alto",
    mitigacion: "Mitigar",
    requiereplancontingencia: "Sí",
    priorizacion: 1,
    hayerrorenriesgo: "No",
    codriesgobiblioteca: "BIB-001",
    riesgopendienteretipificacion: "No",
    fechariesgoretipificado: null,
    planesPm: [{ totalAcciones: 1 }],
    planesPc: [{ totalAcciones: 1 }],
    ...parcial,
  };
}

describe("CAP-12: ámbito, nombrado, unicidad y títulos automáticos de anexos", () => {
  it("rechaza el ámbito «plan» (PermiteAltaAnexo = False) y admite edición, riesgo y acción", () => {
    expect(validarAmbitoAltaAnexo("plan")).toMatchObject({ ok: false, ambito: null });
    expect(validarAmbitoAltaAnexo("PLAN")).toMatchObject({ ok: false, ambito: null });
    expect(validarAmbitoAltaAnexo("edicion")).toEqual({ ok: true, ambito: "edicion", error: null });
    expect(validarAmbitoAltaAnexo("riesgo")).toEqual({ ok: true, ambito: "riesgo", error: null });
    expect(validarAmbitoAltaAnexo("accion")).toEqual({ ok: true, ambito: "accion", error: null });
    expect(validarAmbitoAltaAnexo("desconocido").ok).toBe(false);
  });

  it("valida nombres de fichero, extensiones permitidas y rechaza nombres reservados o rutas", () => {
    expect(validarNombreArchivoSubida("acuerdo.PDF")).toEqual({
      ok: true,
      extension: "pdf",
      error: null,
    });
    expect(validarNombreArchivoSubida("../secreto.pdf").ok).toBe(false);
    expect(validarNombreArchivoSubida("CON.pdf").ok).toBe(false);
    expect(validarNombreArchivoSubida("script.exe").ok).toBe(false);
    expect(validarNombreArchivoSubida("sin_extension").ok).toBe(false);
  });

  it("genera nombres <PPP>E<EEE>_<XX>.<ext> para edición y <CodigoUnico>_<XX>.<ext> para riesgo/acción sin colisiones", () => {
    expect(
      construirNombreArchivoAnexo({
        ambito: "edicion",
        idProyecto: 7,
        edicion: 3,
        extension: "PDF",
        nombresExistentes: [],
      }),
    ).toBe("007E003_01.pdf");

    expect(
      construirNombreArchivoAnexo({
        ambito: "edicion",
        idProyecto: 7,
        edicion: 3,
        extension: "docx",
        nombresExistentes: ["007E003_01.pdf", "007e003_02.xlsx"],
      }),
    ).toBe("007E003_03.docx");

    expect(
      construirNombreArchivoAnexo({
        ambito: "riesgo",
        idProyecto: 7,
        edicion: 3,
        codigoUnico: "EXP-PRUEBA-01-R001",
        extension: "png",
        nombresExistentes: ["EXP-PRUEBA-01-R001_01.pdf"],
      }),
    ).toBe("EXP-PRUEBA-01-R001_02.png");

    expect(
      construirNombreArchivoAnexo({
        ambito: "accion",
        idProyecto: 7,
        edicion: 3,
        codigoUnico: "001/R002",
        extension: "txt",
        nombresExistentes: [],
      }),
    ).toBe("001_R002_01.txt");
  });

  it("detecta títulos duplicados sin distinguir mayúsculas/minúsculas excluyendo el propio anexo", () => {
    const existentes = [
      { idAnexo: 1, titulo: "Acta de seguimiento" },
      { idAnexo: 2, titulo: "Informe técnico" },
    ];
    expect(esTituloAnexoDuplicado("  ACTA DE SEGUIMIENTO  ", existentes)).toBe(true);
    expect(esTituloAnexoDuplicado("ACTA DE SEGUIMIENTO", existentes, 1)).toBe(false);
    expect(esTituloAnexoDuplicado("Otro documento", existentes)).toBe(false);
  });

  it("genera los títulos automáticos de evidencia UTE y de suministrador", () => {
    expect(tituloEvidenciaUte(3)).toBe("ED 3 Acuerdo tratamiento Riesgos con miembros de UTE");
    expect(tituloEvidenciaSuministrador(3, "Empresa Prueba A")).toBe(
      "ED 3 Acuerdo tratamiento Riesgos con Suministrador Empresa Prueba A",
    );
  });

  it("calcula correctamente la diferencia de sincronización de suministradores", () => {
    const diff = calcularDiferenciaSuministradores(
      [
        { id: 10, idSuministrador: 1 },
        { id: 11, idSuministrador: 2 },
      ],
      [2, 3, 4],
    );
    expect(diff.aInsertar).toEqual([3, 4]);
    expect(diff.aEliminarIds).toEqual([10]);
  });
});

describe("CAP-14: informe de publicabilidad en vivo (E04-6 modo cierre) y utilidades de publicación", () => {
  it("marca la edición como publicable cuando todas las comprobaciones son válidas", () => {
    const informe = evaluarInformePublicabilidad({
      publicada: false,
      modoCierre: false,
      enUte: true,
      tieneEvidenciaUte: true,
      suministradores: [{ nombre: "Empresa Prueba A", tieneEvidencia: true }],
      riesgos: [crearRiesgoBase()],
    });

    expect(informe.publicable).toBe(true);
    expect(informe.totalBloqueos).toBe(0);
    expect(informe.errores).toEqual([]);
    expect(informe.riesgosBloqueantes).toHaveLength(0);
  });

  it("detecta bloqueos de edición (UTE y suministradores) y bloqueos por riesgo en modo normal", () => {
    const informe = evaluarInformePublicabilidad({
      publicada: false,
      modoCierre: false,
      enUte: true,
      tieneEvidenciaUte: false,
      suministradores: [{ nombre: "Empresa Prueba A", tieneEvidencia: false }],
      riesgos: [
        crearRiesgoBase({
          idRiesgo: 11,
          codigo: "R001",
          priorizacion: null,
          planesPm: [],
          planesPc: [{ totalAcciones: 0 }],
        }),
        crearRiesgoBase({
          idRiesgo: 12,
          codigo: "R002",
          estado: "AceptadoSinVisar",
          codriesgobiblioteca: "R-PR-30",
          riesgopendienteretipificacion: "Sí",
          priorizacion: 1,
        }),
      ],
    });

    expect(informe.publicable).toBe(false);
    expect(informe.bloqueosEdicion.map((b) => b.clave)).toEqual([
      "ute_evidence",
      "supplier_evidence",
    ]);
    expect(informe.riesgosBloqueantes).toHaveLength(2);
    expect(informe.riesgosBloqueantes[0]?.errores).toEqual([
      "El riesgo no tiene priorización asignada.",
      "El riesgo requiere al menos un plan de mitigación con acciones.",
      "Existe un plan de contingencia sin ninguna acción asociada.",
    ]);
    expect(informe.riesgosBloqueantes[1]?.errores).toEqual(
      expect.arrayContaining([
        expect.stringContaining("R-PR-30"),
        expect.stringContaining("AceptadoSinVisar"),
      ]),
    );
  });

  it("aplica la dispensa E04-6 en modo última edición (propuestaesultimaedicion = -1): dispensa priorización y planes, pero mantiene evidencia UTE/suministrador y valoración", () => {
    const riesgoSinPlanesNiPrio = crearRiesgoBase({
      idRiesgo: 20,
      codigo: "R010",
      priorizacion: null,
      planesPm: [],
      planesPc: [],
    });

    // Without closing mode -> blocked.
    const normal = evaluarInformePublicabilidad({
      publicada: false,
      modoCierre: false,
      enUte: false,
      tieneEvidenciaUte: false,
      suministradores: [],
      riesgos: [riesgoSinPlanesNiPrio],
    });
    expect(normal.publicable).toBe(false);
    expect(normal.riesgosBloqueantes).toHaveLength(1);

    // With closing mode -> dispensed and publishable!
    const cierre = evaluarInformePublicabilidad({
      publicada: false,
      modoCierre: true,
      enUte: false,
      tieneEvidenciaUte: false,
      suministradores: [],
      riesgos: [riesgoSinPlanesNiPrio],
    });
    expect(cierre.publicable).toBe(true);
    expect(cierre.modoCierre).toBe(true);
    expect(
      cierre.riesgosEvaluados[0]?.checks.filter((c) => c.dispensadoPorCierre).map((c) => c.clave),
    ).toEqual(["priorizacion", "plan_mitigacion", "plan_contingencia"]);

    // Closing mode does NOT dispense UTE evidence or missing risk valuation!
    const cierreBloqueado = evaluarInformePublicabilidad({
      publicada: false,
      modoCierre: true,
      enUte: true,
      tieneEvidenciaUte: false,
      suministradores: [],
      riesgos: [crearRiesgoBase({ valoracion: null, priorizacion: null, planesPm: [] })],
    });
    expect(cierreBloqueado.publicable).toBe(false);
    expect(cierreBloqueado.bloqueosEdicion.map((b) => b.clave)).toEqual(["ute_evidence"]);
    expect(cierreBloqueado.riesgosBloqueantes).toHaveLength(1);
  });

  it("resuelve firmantes según GR-116 (edición si publicada, proyecto si activa) y clasifica estados/log", () => {
    const firmantesActiva = resolverFirmantesEdicion({
      publicada: false,
      edicion: { elaborado: "Antiguo", revisado: "Antiguo", aprobado: "Antiguo" },
      proyecto: {
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
      },
    });
    expect(firmantesActiva).toEqual({
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
    });

    const firmantesPublicada = resolverFirmantesEdicion({
      publicada: true,
      edicion: {
        elaborado: "Persona Prueba02",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba05",
      },
      proyecto: {
        elaborado: "Persona Prueba01",
        revisado: "Persona Prueba03",
        aprobado: "Persona Prueba04",
      },
    });
    expect(firmantesPublicada).toEqual({
      elaborado: "Persona Prueba02",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba05",
    });

    expect(
      resolverEstadoPropuesta({
        publicada: false,
        fechaPreparadaParaPublicar: "2026-12-30",
        propuestaRechazadaFecha: null,
      }),
    ).toBe("propuesta");
    expect(
      resolverEstadoPropuesta({
        publicada: false,
        fechaPreparadaParaPublicar: null,
        propuestaRechazadaFecha: "2026-12-30",
      }),
    ).toBe("rechazada");
    expect(
      clasificarEventoLogPublicacion({
        fechapublicacion: null,
        propuestarechazadaporcalidadfecha: "2026-12-30",
        fechapreparadaparapublicarquitar: null,
        fechapreparadaparapublicar: null,
      }),
    ).toBe("rechazo");
  });
});
