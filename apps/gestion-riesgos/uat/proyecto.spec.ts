import { expect } from "@playwright/test";
import type { CambiosGlobalRespuesta, DatosProyectoRespuesta } from "../src/shared/proyecto.js";
import { captura, test, titulo } from "./ayudas.js";

const PROYECTO_UAT: DatosProyectoRespuesta = {
  puedeModificar: true,
  datosGenerales: {
    idProyecto: 1,
    idExpediente: 1,
    codExp: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
    titulo: "Expediente sintético de prueba uno para validación de riesgos",
    juridica: "Jurídica Prueba A",
    cliente: "Cliente Prueba",
    responsableCalidad: "Persona Prueba03",
    fechaInicioContrato: "2026-07-02",
    fechaFinContrato: "2027-06-27",
    fechaCierre: null,
    fechaMaxProximaPublicacion: "2027-01-13",
    paraInformeAvisos: true,
    enUte: true,
    codigoDocumento: "GR-EXP-PRUEBA-01",
    correoRac: "prueba-rac@empresa.test",
    elaborado: "Persona Prueba01",
    revisado: "Persona Prueba03",
    aprobado: "Persona Prueba04",
  },
  responsables: [
    {
      nombre: "Persona Prueba01",
      correoSiempre: true,
      esJefeProyecto: true,
      esPreventa: false,
    },
    {
      nombre: "Persona Prueba02",
      correoSiempre: false,
      esJefeProyecto: false,
      esPreventa: true,
    },
  ],
  riesgosOferta: [
    {
      idRiesgoExt: 10,
      codRiesgo: "OF-01",
      idEdicion: 2,
      edicion: 3,
      origen: "Oferta técnica",
      descripcion: "Retraso potencial en la entrega de módulos del suministrador principal.",
      causaRaiz: "Dependencia de proveedor externo con hitos ajustados.",
      fechaDetectado: "2026-09-15",
      motivoNoIntegrado: null,
      trasladar: true,
      codRiesgoBiblioteca: "BIB-001",
      idRiesgoTrasladado: 3,
      codigoRiesgoTrasladado: "R001",
    },
    {
      idRiesgoExt: 11,
      codRiesgo: "OF-02",
      idEdicion: 2,
      edicion: 3,
      origen: "Oferta económica",
      descripcion: "Posible sobrecoste en licencias de entorno auxiliar.",
      causaRaiz: "Condición comercial pendiente de cierre en fase de licitación.",
      fechaDetectado: "2026-09-20",
      motivoNoIntegrado: "Resuelto antes de la firma del contrato.",
      trasladar: false,
      codRiesgoBiblioteca: null,
      idRiesgoTrasladado: null,
      codigoRiesgoTrasladado: null,
    },
  ],
  suministradores: [
    {
      id: 1,
      idEdicion: 2,
      edicion: 3,
      idSuministrador: 1,
      nombre: "Empresa Prueba A",
      cif: "B00000001",
      idAnexo: 1,
      anexoTitulo: "Evidencia de entrega del suministrador",
      anexoArchivo: "evidencia-sum-ed3.pdf",
      evidenciaUte: false,
      evidenciaSuministrador: true,
    },
    {
      id: 2,
      idEdicion: 2,
      edicion: 3,
      idSuministrador: 2,
      nombre: "Empresa Prueba B",
      cif: "B00000002",
      idAnexo: 2,
      anexoTitulo: "Acta de seguimiento UTE",
      anexoArchivo: "acta-ute-ed3.pdf",
      evidenciaUte: true,
      evidenciaSuministrador: true,
    },
  ],
};

const CAMBIOS_GLOBAL_UAT: CambiosGlobalRespuesta = {
  total: 2,
  elementos: [
    {
      idCambio: 1,
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      edicionInicial: 2,
      edicionFinal: 3,
      riesgo: "R001",
      nombreCampo: "valoracion",
      descripcion: "Incremento de valoración de Medio a Alto tras revisión de plazos.",
      fechaRegistro: "2026-12-20 09:30",
    },
    {
      idCambio: 2,
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
      edicionInicial: 2,
      edicionFinal: 3,
      riesgo: "R003",
      nombreCampo: "plan_mitigacion",
      descripcion: "Incorporación de matriz de pruebas de integración con Calidad.",
      fechaRegistro: "2026-12-22 14:10",
    },
  ],
};

test(titulo("PR01"), async ({ page: p, abrir }) => {
  const puertaCalidad = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puertaCalidad.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/gestiones/1/proyecto")) {
      return { estado: 200, cuerpo: PROYECTO_UAT };
    }
    return undefined;
  };

  await p.goto(`${puertaCalidad.url}/riesgos/gestiones/1/proyecto`);
  await expect(p.getByRole("heading", { name: "Datos del proyecto", level: 1 })).toBeVisible();
  await expect(p.getByText("GR-EXP-PRUEBA-01")).toBeVisible();
  await expect(p.getByText("En UTE: Sí")).toBeVisible();
  await captura(p, "PR01", "-datos-proyecto");

  await p.getByRole("tab", { name: /Responsables/ }).click();
  const panelResponsables = p.getByRole("tabpanel", { name: /Responsables/ });
  await expect(panelResponsables.getByText("Persona Prueba01")).toBeVisible();
  await expect(panelResponsables.getByText("Persona Prueba02")).toBeVisible();

  // A Técnico reads the same data.
  const puertaTecnico = await abrir({ permisos: { EsUsuarioTecnico: true } });
  puertaTecnico.interceptarApi = (rutaApp) =>
    rutaApp === "/api/gestiones/1/proyecto"
      ? { estado: 200, cuerpo: { ...PROYECTO_UAT, puedeModificar: false } }
      : undefined;
  await p.goto(`${puertaTecnico.url}/riesgos/gestiones/1/proyecto`);
  await expect(p.getByText("GR-EXP-PRUEBA-01")).toBeVisible();
  await p.getByRole("tab", { name: /Responsables/ }).click();
  await expect(panelResponsables.getByText("Persona Prueba02")).toBeVisible();
});

test(titulo("PR02"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/gestiones/1/proyecto")) {
      return { estado: 200, cuerpo: PROYECTO_UAT };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/proyecto`);
  await p.getByRole("tab", { name: /Riesgos de oferta/ }).click();
  await expect(p.getByText("OF-01").first()).toBeVisible();
  await expect(p.getByText("OF-02").first()).toBeVisible();

  const enlaceTrasladado = p.getByRole("link", { name: /Ir al riesgo trasladado/ });
  await expect(enlaceTrasladado).toBeVisible();
  await expect(enlaceTrasladado).toHaveAttribute("href", "/riesgos/gestiones/1/riesgos/3");
  await captura(p, "PR02", "-riesgos-oferta");
});

test(titulo("PR03"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/gestiones/1/proyecto")) {
      return { estado: 200, cuerpo: PROYECTO_UAT };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/proyecto`);
  await p.getByRole("tab", { name: /Suministradores/ }).click();
  await expect(p.getByText("Empresa Prueba A")).toBeVisible();
  await expect(p.getByText("Empresa Prueba B")).toBeVisible();
  await expect(p.getByText("Evidencia UTE")).toBeVisible();
  await expect(p.getByText("Evidencia suministrador").first()).toBeVisible();
  await captura(p, "PR03", "-suministradores");
});

test(titulo("PR04"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/cambios")) {
      const url = new URL(`http://local${rutaApp}`);
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const elementos = q
        ? CAMBIOS_GLOBAL_UAT.elementos.filter(
            (e) =>
              e.proyecto.toLowerCase().includes(q) ||
              (e.riesgo ?? "").toLowerCase().includes(q) ||
              (e.nombreCampo ?? "").toLowerCase().includes(q) ||
              (e.descripcion ?? "").toLowerCase().includes(q),
          )
        : CAMBIOS_GLOBAL_UAT.elementos;
      return { estado: 200, cuerpo: { total: elementos.length, elementos } };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/cambios`);
  await expect(p.getByRole("heading", { name: "Control de cambios", level: 1 })).toBeVisible();
  await expect(p.getByText("EXP-PRUEBA-01").first()).toBeVisible();
  await expect(p.getByText("valoracion")).toBeVisible();
  await captura(p, "PR04", "-cambios-global");

  await p.getByLabel("Buscar").fill("plan_mitigacion");
  await p.getByRole("button", { name: "Buscar" }).click();
  await expect(p.getByText("R003")).toBeVisible();
  await expect(p.getByText("valoracion")).toHaveCount(0);
});
