import { expect } from "@playwright/test";
import type { ArbolRespuesta } from "../src/shared/arbol.js";
import type { GestionResumen } from "../src/shared/gestiones.js";
import type { DatosProyectoRespuesta } from "../src/shared/proyecto.js";
import { captura, test, titulo } from "./ayudas.js";

function crearArbolBase(overrides: Partial<ArbolRespuesta["edicion"]> = {}): ArbolRespuesta {
  return {
    proyecto: {
      idProyecto: 1,
      idExpediente: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Renovación troncal fibra Norte",
      nombreParaNodo: "EXP-PRUEBA-01 — Renovación troncal fibra Norte",
      codigoDocumento: "GR-EXP-PRUEBA-01",
      juridica: "Jurídica Prueba A",
      cliente: "Organismo Prueba",
      responsableCalidad: "Persona Prueba03",
      enUte: false,
      cerrado: false,
      fechaPrevistaCierre: "2027-09-30",
      fechaCierre: null,
      fechaFirmaContrato: "2026-06-01",
    },
    ediciones: [
      {
        idEdicion: 2,
        edicion: 3,
        fechaEdicion: "2026-12-01",
        fechaPublicacion: null,
        publicada: false,
      },
      {
        idEdicion: 1,
        edicion: 2,
        fechaEdicion: "2026-10-15",
        fechaPublicacion: "2026-11-15",
        publicada: true,
      },
    ],
    edicion: {
      id: "ED|2",
      idEdicion: 2,
      edicion: 3,
      publicada: false,
      esActiva: true,
      esPrimeraEdicion: false,
      esUltimaEdicion: true,
      propuestaEsUltimaEdicion: false,
      fechaPreparadaParaPublicar: null,
      usuarioProponePublicar: null,
      propuestaRechazadaFecha: null,
      propuestaRechazadaMotivo: null,
      idDocumentoAgedo: null,
      tieneCambiosConEdicionAnterior: true,
      fechaEdicion: "2026-12-01",
      fechaPublicacion: null,
      fechaMaxProximaPublicacion: "2027-03-01",
      elaborado: "Persona Prueba01",
      revisado: "Persona Prueba03",
      aprobado: "Persona Prueba04",
      entregadoACliente: false,
      comentarios: "Edición 3 activa de seguimiento.",
      nombreArchivoInforme: null,
      incompleto: false,
      motivosIncompleto: [],
      anexos: 2,
      suministradores: 1,
      fechaUltimoCambio: "2026-12-28 16:40",
      usuarioUltimoCambio: "Persona Prueba01",
      ...overrides,
    },
    riesgos: [],
    publicabilidad: {
      publicable: true,
      totalIncompletos: 0,
      edicionIncompleta: false,
      riesgosIncompletos: 0,
      planesIncompletos: 0,
    },
    totalAnexosProyecto: 2,
    puedeModificar: true,
    firmantes: ["Persona Prueba01", "Persona Prueba02", "Persona Prueba03", "Persona Prueba04"],
  };
}

test(titulo("F205"), async ({ page: p, abrir }) => {
  const estadoArbol = crearArbolBase();
  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: estadoArbol };
    }
    if (rutaApp === "/api/gestiones/1/ediciones/2/ultima-publicacion" && metodo === "PATCH") {
      const datos = JSON.parse(cuerpo ?? "{}") as { propuestaEsUltimaEdicion: boolean };
      estadoArbol.edicion.propuestaEsUltimaEdicion = datos.propuestaEsUltimaEdicion;
      return {
        estado: 200,
        cuerpo: {
          idProyecto: 1,
          idEdicion: 2,
          edicion: 3,
          propuestaEsUltimaEdicion: datos.propuestaEsUltimaEdicion,
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();

  const selectorUltima = p.getByLabel("¿Es última publicación?");
  await expect(selectorUltima).toBeEnabled();
  await expect(selectorUltima).toHaveValue("No");
  await expect(p.getByRole("button", { name: "Eliminar edición" })).toHaveCount(0);

  await selectorUltima.selectOption("Sí");
  await expect(
    p.getByText("La edición queda marcada como última publicación (modo cierre)."),
  ).toBeVisible();
  await expect(p.getByText("Última publicación (modo cierre)", { exact: true })).toBeVisible();
  await captura(p, "F205", "-tecnico-ultima-publicacion");
});

test(titulo("F206"), async ({ page: p, abrir }) => {
  const estadoArbol = crearArbolBase();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo, cuerpo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: estadoArbol };
    }
    if (rutaApp === "/api/gestiones/1/ediciones/2" && metodo === "PATCH") {
      const datos = JSON.parse(cuerpo ?? "{}") as {
        elaborado: string;
        revisado: string;
        aprobado: string;
        entregadoACliente?: boolean;
        comentarios?: string | null;
        fechaMaxProximaPublicacion?: string | null;
      };
      estadoArbol.edicion.elaborado = datos.elaborado;
      estadoArbol.edicion.revisado = datos.revisado;
      estadoArbol.edicion.aprobado = datos.aprobado;
      estadoArbol.edicion.entregadoACliente = Boolean(datos.entregadoACliente);
      estadoArbol.edicion.comentarios = datos.comentarios ?? null;
      estadoArbol.edicion.fechaMaxProximaPublicacion = datos.fechaMaxProximaPublicacion ?? null;
      return {
        estado: 200,
        cuerpo: {
          idProyecto: 1,
          idEdicion: 2,
          edicion: 3,
          elaborado: datos.elaborado,
          revisado: datos.revisado,
          aprobado: datos.aprobado,
          entregadoACliente: Boolean(datos.entregadoACliente),
          comentarios: datos.comentarios ?? null,
          fechaMaxProximaPublicacion: datos.fechaMaxProximaPublicacion ?? null,
          propuestaEsUltimaEdicion: false,
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();

  // E04-7: Calidad sees «¿Es última publicación?» locked with explanation.
  const selectorUltima = p.getByLabel("¿Es última publicación?");
  await expect(selectorUltima).toBeDisabled();
  await expect(
    p.getByText(/Solo el técnico puede cambiar si es la última publicación/),
  ).toBeVisible();

  await p.getByRole("button", { name: "Editar edición" }).click();
  await p.getByLabel("Elaborado por").selectOption("Persona Prueba02");
  await p.getByLabel("Comentarios").fill("Comentarios actualizados por Calidad en UAT.");
  await p.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(p.getByText("Los datos de la edición se han guardado correctamente.")).toBeVisible();
  await expect(p.getByText("Comentarios actualizados por Calidad en UAT.")).toBeVisible();
  await captura(p, "F206", "-calidad-edicion-metadatos");
});

test(titulo("F207"), async ({ page: p, abrir }) => {
  // Start with a closed latest published edition 3 (GR-062), then reopen it, then delete it (GR-063).
  let estadoActual = crearArbolBase({
    publicada: true,
    esActiva: false,
    esUltimaEdicion: true,
    fechaPublicacion: "2026-12-28",
    idDocumentoAgedo: 777,
    nombreArchivoInforme: "informe-ed3.pdf",
  });
  estadoActual.proyecto.cerrado = true;
  estadoActual.proyecto.fechaCierre = "2026-12-28";
  estadoActual.ediciones[0] = {
    idEdicion: 2,
    edicion: 3,
    fechaEdicion: "2026-12-01",
    fechaPublicacion: "2026-12-28",
    publicada: true,
  };

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });

  puerta.interceptarApi = (rutaApp, metodo) => {
    if (rutaApp.startsWith("/api/gestiones/1/arbol") && metodo === "GET") {
      return { estado: 200, cuerpo: estadoActual };
    }
    if (rutaApp === "/api/gestiones/1/ediciones/2/reabrir" && metodo === "POST") {
      estadoActual = crearArbolBase({
        publicada: false,
        esActiva: true,
        esUltimaEdicion: true,
        fechaPublicacion: null,
        idDocumentoAgedo: null,
        nombreArchivoInforme: null,
      });
      return {
        estado: 200,
        cuerpo: {
          reabierta: true,
          idProyecto: 1,
          idEdicion: 2,
          edicion: 3,
          accionesPmRestauradas: 1,
          accionesPcRestauradas: 1,
          reversasPmEliminadas: 1,
          reversasPcEliminadas: 1,
          fechaCierreLimpiada: true,
          fechaMaxProximaPublicacion: "2027-03-01",
        },
      };
    }
    if (rutaApp === "/api/gestiones/1/ediciones/2" && metodo === "DELETE") {
      estadoActual = crearArbolBase({
        id: "ED|1",
        idEdicion: 1,
        edicion: 2,
        publicada: false,
        esActiva: true,
        esPrimeraEdicion: true,
        esUltimaEdicion: true,
        fechaEdicion: "2026-10-15",
        fechaPublicacion: null,
        tieneCambiosConEdicionAnterior: false,
      });
      estadoActual.ediciones = [
        {
          idEdicion: 1,
          edicion: 2,
          fechaEdicion: "2026-10-15",
          fechaPublicacion: null,
          publicada: false,
        },
      ];
      return {
        estado: 200,
        cuerpo: {
          eliminada: true,
          idProyecto: 1,
          idEdicionEliminada: 2,
          edicionEliminada: 3,
          idEdicionActivaSiguiente: 1,
          edicionActivaSiguiente: 2,
          fechaMaxProximaPublicacion: "2027-03-01",
        },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByRole("heading", { name: "Edición 3 · Publicada", level: 2 })).toBeVisible();

  // GR-062: Reopen published latest edition with explicit confirmation.
  await p.getByRole("button", { name: "Reabrir edición" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar reapertura de edición" }),
  ).toBeVisible();
  await captura(p, "F207", "-confirmar-reabrir");
  await p.getByRole("button", { name: "Confirmar reapertura" }).click();

  await expect(p.getByText("La edición 3 se ha reabierto como edición activa.")).toBeVisible();
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();

  // GR-063: Delete active edition 3 with explicit confirmation -> edition 2 becomes active.
  await p.getByRole("button", { name: "Eliminar edición" }).click();
  await expect(
    p.getByRole("alertdialog", { name: "Confirmar eliminación de edición" }),
  ).toBeVisible();
  await captura(p, "F207", "-confirmar-eliminar");
  await p.getByRole("button", { name: "Confirmar eliminación" }).click();

  await expect(
    p.getByText("La edición 3 se ha eliminado. La edición 2 queda activa."),
  ).toBeVisible();
  await expect(p.getByRole("heading", { name: "Edición 2 · Activa", level: 2 })).toBeVisible();
  await captura(p, "F207", "-tras-eliminar");
});

const meSuplantando = (modo: "ver" | "actuar", rol = "calidad") => ({
  estado: 200,
  cuerpo: {
    nombre: "Persona Prueba03",
    rol,
    tablero: rol !== "tecnico",
    suplantacion: { actor: "Persona Prueba09", modo },
  },
});

test(titulo("F208"), async ({ page: p, abrir }) => {
  const estadoArbol = crearArbolBase();
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  let actuando = true;
  /** Value of `x-confirmar-actuar` in each write received. */
  const escrituras: unknown[] = [];

  puerta.interceptarApi = (rutaApp, metodo, cuerpo, cabeceras) => {
    if (rutaApp === "/api/me" && actuando) return meSuplantando("actuar");
    if (rutaApp.startsWith("/api/gestiones/1/arbol")) return { estado: 200, cuerpo: estadoArbol };
    if (rutaApp === "/api/gestiones/1/ediciones/2" && metodo === "PATCH") {
      escrituras.push(cabeceras?.["x-confirmar-actuar"]);
      const datos = JSON.parse(cuerpo ?? "{}");
      Object.assign(estadoArbol.edicion, datos);
      return {
        estado: 200,
        cuerpo: {
          idProyecto: 1,
          idEdicion: 2,
          edicion: 3,
          propuestaEsUltimaEdicion: false,
          ...datos,
        },
      };
    }
    return undefined;
  };

  const comentarios = p.getByLabel("Comentarios");
  const guardar = p.getByRole("button", { name: "Guardar cambios" });
  const guardado = p.getByText("Los datos de la edición se han guardado correctamente.");
  const dialogo = p.getByRole("alertdialog", {
    name: "¿Confirma el cambio como Persona Prueba03?",
  });
  const editar = async (texto: string) => {
    await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
    await p.getByRole("button", { name: "Editar edición" }).click();
    await comentarios.fill(texto);
    await guardar.click();
  };

  await editar("Comentario en nombre de otra persona.");
  for (const cancelar of [
    () => dialogo.getByRole("button", { name: "Cancelar" }).click(),
    () => p.keyboard.press("Escape"),
  ]) {
    await expect(dialogo).toContainText("Persona Prueba09");
    await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await captura(p, "F208", "-a-confirmar");
    await cancelar();
    await expect(dialogo).toBeHidden();
    await expect(guardar).toBeFocused();
    await expect(comentarios).toHaveValue("Comentario en nombre de otra persona.");
    await expect(p.getByRole("alert")).toHaveCount(0);
    expect(escrituras).toEqual([]);
    await captura(p, "F208", "-b-cancelado");
    await guardar.click();
  }

  await dialogo.getByRole("button", { name: "Confirmar" }).click();
  await expect(guardado).toBeVisible();
  expect(escrituras).toEqual(["1"]);
  await captura(p, "F208", "-c-guardado");

  actuando = false;
  await editar("Comentario propio.");
  await expect(guardado).toBeVisible();
  expect(escrituras).toEqual(["1", undefined]);
});

test(titulo("F209"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp === "/api/me") return meSuplantando("ver");
    if (rutaApp.startsWith("/api/gestiones/1/arbol")) {
      return { estado: 200, cuerpo: { ...crearArbolBase(), puedeModificar: false } };
    }
    return undefined;
  };
  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();
  await expect(p.getByLabel("¿Es última publicación?")).toBeDisabled();
  await expect(p.getByRole("button", { name: /^(Editar|Eliminar|Reabrir) edición$/ })).toHaveCount(
    0,
  );
  await captura(p, "F209", "-ver-como");
});

const GESTION_AJENA: GestionResumen = {
  idProyecto: 1,
  idExpediente: 1,
  proyecto: "EXP-PRUEBA-01",
  nombreProyecto: "Renovación troncal fibra Norte",
  juridica: "Jurídica Prueba A",
  cliente: "Organismo Prueba",
  codigoDocumento: "GR-EXP-PRUEBA-01",
  responsableCalidad: "Persona Prueba03",
  elaborado: "Persona Prueba02",
  cerrado: false,
  fechaCierre: null,
  fechaPrevistaCierre: "2027-09-30",
  fechaMaxProximaPublicacion: "2027-03-01",
  edicionActual: 1,
  idEdicionActual: 2,
  edicionActivaPublicada: false,
  ultimaPublicada: null,
  totalEdiciones: 1,
  riesgosActivos: 0,
  fechaUltimoCambio: null,
  usuarioUltimoCambio: null,
};

/** Edition 1 not published: the only state in which Calidad could change the offer risks. */
const DATOS_AJENOS: DatosProyectoRespuesta = {
  puedeModificar: false,
  datosGenerales: {
    idProyecto: 1,
    idExpediente: 1,
    codExp: "EXP-PRUEBA-01",
    nombreProyecto: "Renovación troncal fibra Norte",
    titulo: "Expediente sintético de prueba uno",
    juridica: "Jurídica Prueba A",
    cliente: "Organismo Prueba",
    responsableCalidad: "Persona Prueba03",
    fechaInicioContrato: "2026-07-02",
    fechaFinContrato: "2027-06-27",
    fechaCierre: null,
    fechaMaxProximaPublicacion: "2027-03-01",
    paraInformeAvisos: true,
    enUte: false,
    codigoDocumento: "GR-EXP-PRUEBA-01",
    correoRac: "prueba-rac@empresa.test",
    elaborado: "Persona Prueba02",
    revisado: "Persona Prueba03",
    aprobado: "Persona Prueba04",
  },
  edicionActiva: { idEdicion: 2, edicion: 1, publicada: false },
  responsables: [
    { nombre: "Persona Prueba02", correoSiempre: true, esJefeProyecto: true, esPreventa: false },
  ],
  riesgosOferta: [
    {
      idRiesgoExt: 10,
      codRiesgo: "OF-01",
      idEdicion: 2,
      edicion: 1,
      origen: "Oferta",
      descripcion: "Retraso potencial del suministrador principal.",
      causaRaiz: "Hitos ajustados.",
      fechaDetectado: "2026-09-15",
      motivoNoIntegrado: null,
      trasladar: true,
      codRiesgoBiblioteca: "BIB-001",
      idRiesgoTrasladado: null,
      codigoRiesgoTrasladado: null,
    },
  ],
  suministradores: [],
};

test(titulo("F210"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });
  const escrituras: string[] = [];
  let actuando = false;
  puerta.interceptarApi = (rutaApp, metodo) => {
    const { pathname, searchParams } = new URL(rutaApp, puerta.url);
    if (metodo !== "GET" && pathname !== "/api/ultimo-proyecto") escrituras.push(pathname);
    if (pathname === "/api/me" && actuando) return meSuplantando("actuar", "tecnico");
    if (pathname === "/api/gestiones/opciones-filtro") {
      return { estado: 200, cuerpo: { responsables: ["Persona Prueba02"], calidad: [] } };
    }
    if (pathname === "/api/gestiones") {
      const gestiones = searchParams.get("responsable") ? [] : [GESTION_AJENA];
      return { estado: 200, cuerpo: { total: gestiones.length, gestiones } };
    }
    if (pathname === "/api/gestiones/1/arbol") {
      return { estado: 200, cuerpo: { ...crearArbolBase(), puedeModificar: false } };
    }
    if (pathname === "/api/gestiones/1/proyecto") return { estado: 200, cuerpo: DATOS_AJENOS };
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones`);
  await expect(p.getByText(/No se han encontrado gestiones/)).toBeVisible();
  await p.getByLabel("Responsable del expediente").selectOption("");
  await p.getByRole("button", { name: "Buscar", exact: true }).click();
  const fila = p.locator(".tabla-gestiones tbody tr");
  await expect(fila).toHaveCount(1);
  await expect(fila.getByRole("button")).toHaveCount(0);
  await expect(p.getByRole("link", { name: "Nueva gestión", exact: true })).toHaveCount(0);
  await captura(p, "F210", "-1-buscador");

  await p.getByRole("link", { name: "EXP-PRUEBA-01", exact: true }).click();
  await expect(p.getByRole("heading", { name: "Edición 3 · Activa", level: 2 })).toBeVisible();
  await expect(p.getByText("Edición 3 activa de seguimiento.")).toBeVisible();
  await expect(p.getByText("Activa · Solo lectura", { exact: true })).toBeVisible();
  const escriturasArbol = p.getByRole("button", {
    name: /Editar|Nuevo riesgo|Reabrir|Eliminar|Priorización|Publicación/,
  });
  await expect(escriturasArbol).toHaveCount(0);
  await expect(p.getByLabel("¿Es última publicación?")).toBeDisabled();
  await captura(p, "F210", "-2-arbol");

  await p.getByRole("link", { name: "Datos del proyecto" }).click();
  await expect(p.getByRole("heading", { name: "Datos del proyecto", level: 1 })).toBeVisible();
  const generales = p.getByRole("tabpanel", { name: "Datos generales" });
  await expect(generales.getByLabel("Elaborado")).toHaveValue("Persona Prueba02");
  await expect(generales.locator("input:enabled, select:enabled, textarea:enabled")).toHaveCount(0);
  await expect(generales.getByRole("button")).toHaveCount(0);
  await captura(generales, "F210", "-3-datos-principales");

  await p.getByRole("tab", { name: /Riesgos de oferta/ }).click();
  await expect(p.getByText("OF-01").first()).toBeVisible();
  await expect(
    p.getByRole("button", { name: /Nuevo riesgo de oferta|Editar|Eliminar/ }),
  ).toHaveCount(0);
  await captura(p, "F210", "-4-riesgos-oferta");

  // Acting as that person offers no more than they have.
  actuando = true;
  await p.goto(`${puerta.url}/riesgos/gestiones/1/arbol`);
  await expect(p.getByText("Activa · Solo lectura", { exact: true })).toBeVisible();
  await expect(p.getByText("Persona Prueba09").first()).toBeVisible();
  await expect(escriturasArbol).toHaveCount(0);
  await expect(p.getByLabel("¿Es última publicación?")).toBeDisabled();
  await captura(p, "F210", "-5-actuar-como");
  expect(escrituras).toEqual([]);
});
