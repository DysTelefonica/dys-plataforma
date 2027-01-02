import { expect } from "@playwright/test";
import type {
  AnexosRespuesta,
  BibliotecaRespuesta,
  CambiosRespuesta,
} from "../src/shared/biblioteca.js";
import type { FichaRiesgoRespuesta } from "../src/shared/ficha-riesgo.js";
import { captura, test, titulo } from "./ayudas.js";

const BIBLIOTECA_UAT: BibliotecaRespuesta = {
  total: 3,
  familias: ["Alcance", "Suministro", "Verificación"],
  elementos: [
    {
      idRiesgoTipo: 1,
      codigo: "BIB-001",
      tipo: "Técnico",
      familia: "Suministro",
      descripcion: "Retraso en la entrega de componentes de terceros",
      usuario: "Persona Prueba03",
      fechaAlta: "2026-08-31",
      fechaModificacion: null,
      activo: true,
    },
    {
      idRiesgoTipo: 2,
      codigo: "BIB-002",
      tipo: "Planificación",
      familia: "Alcance",
      descripcion: "Desviación de esfuerzo por cambios de alcance no contemplados",
      usuario: "Persona Prueba03",
      fechaAlta: "2026-08-31",
      fechaModificacion: "2026-11-12",
      activo: true,
    },
    {
      idRiesgoTipo: 3,
      codigo: "BIB-003",
      tipo: "Calidad",
      familia: "Verificación",
      descripcion: "Insuficiencia de cobertura en pruebas de integración previas al pase",
      usuario: "Persona Prueba03",
      fechaAlta: "2026-09-30",
      fechaModificacion: null,
      activo: true,
    },
  ],
};

const FICHA_UAT: FichaRiesgoRespuesta = {
  proyecto: {
    idProyecto: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
    codigoDocumento: "GR-EXP-PRUEBA-01",
    cerrado: false,
  },
  edicion: {
    idEdicion: 2,
    edicion: 3,
    publicada: false,
    fechaEdicion: "2026-12-14",
    fechaPublicacion: null,
  },
  riesgo: {
    idRiesgo: 3,
    idEdicion: 2,
    codigo: "R001",
    codigoUnico: "EXP-PRUEBA-01-R001",
    priorizacion: 1,
    origen: "Biblioteca",
    codigoBiblioteca: "BIB-001",
    requiereRiesgoBiblioteca: true,
    descripcion: "Retraso en la entrega de módulos del suministrador principal.",
    causaRaiz: "Dependencia de proveedor externo con hitos ajustados.",
    plazo: "Alto",
    calidad: "Medio",
    coste: "Bajo",
    impactoGlobal: "Alto",
    vulnerabilidad: "Medio",
    valoracion: "Alto",
    mitigacion: "Reducir",
    contingencia: "Definida",
    requierePlanContingencia: true,
    estado: "Detectado",
    fechaEstado: "2026-12-15",
    fechaDetectado: "2026-09-30",
    detectadoPor: "Persona Prueba01",
    entidadDetecta: "Jurídica Prueba A",
    fechaMaterializado: "2026-12-20",
    fechaRetirado: null,
    fechaCerrado: null,
    fechaMitigacionAceptar: null,
    justificacionAceptacion: null,
    fechaJustificacionAceptacion: null,
    fechaAprobacionAceptacion: null,
    fechaRechazoAceptacion: null,
    justificacionRetiro: null,
    fechaJustificacionRetiro: null,
    fechaAprobacionRetiro: null,
    fechaRechazoRetiro: null,
    esPrincipal: true,
    esAlto: true,
    retirado: false,
    retiradoSinVisar: false,
    incompleto: false,
    motivoIncompleto: null,
  },
  planes: [
    {
      id: "PM|1",
      idPlan: 1,
      tipo: "PM",
      codigo: "PM-01",
      disparador: "Seguimiento quincenal con el suministrador principal",
      estado: "Activo",
      fechaActivacion: "2026-10-15",
      fechaDesactivacion: null,
      incompleto: false,
      motivoIncompleto: null,
      anexos: 1,
      acciones: [
        {
          id: "PMA|1",
          idAccion: 1,
          tipoPlan: "PM",
          codigo: "AM-01",
          descripcion: "Establecer hitos intermedios quincenales con Empresa Prueba A.",
          responsable: "Persona Prueba01",
          fechaInicio: "2026-11-29",
          fechaFinPrevista: "2026-12-19",
          fechaFinReal: "2026-12-17",
          esUltimaAccion: false,
          estado: "Finalizada",
          vencida: false,
          incompleto: false,
          anexos: 1,
        },
      ],
    },
    {
      id: "PC|1",
      idPlan: 1,
      tipo: "PC",
      codigo: "PC-01",
      disparador: "Desviación superior a diez días en la entrega parcial del suministrador.",
      estado: "Definido",
      fechaActivacion: null,
      fechaDesactivacion: null,
      incompleto: false,
      motivoIncompleto: null,
      anexos: 0,
      acciones: [
        {
          id: "PCA|1",
          idAccion: 1,
          tipoPlan: "PC",
          codigo: "AC-01",
          descripcion: "Activar módulo simulado para no bloquear las pruebas del núcleo.",
          responsable: "Persona Prueba02",
          fechaInicio: null,
          fechaFinPrevista: "2027-01-18",
          fechaFinReal: null,
          esUltimaAccion: true,
          estado: "Planificada",
          vencida: false,
          incompleto: false,
          anexos: 0,
        },
      ],
    },
  ],
  materializaciones: [
    {
      id: 1,
      idEdicion: 2,
      edicion: 3,
      codigoRiesgo: "R001",
      fecha: "2026-12-20",
      esMaterializacion: true,
      idNc: 42,
      paraNc: true,
      fechaDecision: "2026-12-21",
      estado: "En seguimiento",
      idPlanContingencia: 1,
    },
  ],
  ncsVinculadas: [
    {
      id: 1,
      idRiesgo: 3,
      idNc: 42,
      fechaRegistro: "2026-12-21",
      paraNc: true,
      fechaDecision: "2026-12-22",
    },
  ],
  anexos: [
    {
      idAnexo: 2,
      idProyecto: 1,
      idEdicion: 2,
      edicion: 3,
      idRiesgo: 3,
      codigoRiesgo: "R001",
      idAccionMitigacion: null,
      idAccionContingencia: null,
      ambito: "riesgo",
      fechaAnexo: "2026-12-19",
      titulo: "Acta de seguimiento de hitos R001",
      nombreArchivo: "acta-r001.pdf",
      evidenciaUte: true,
      evidenciaSuministrador: false,
    },
  ],
  historico: [
    { edicion: 2, fecha: "2026-10-30", estado: "Detectado", valoracion: "Medio" },
    { edicion: 3, fecha: "2026-12-15", estado: "Detectado", valoracion: "Alto" },
  ],
};

const ANEXOS_UAT: AnexosRespuesta = {
  proyecto: {
    idProyecto: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
  },
  total: 2,
  anexos: [
    {
      idAnexo: 1,
      idProyecto: 1,
      idEdicion: 2,
      edicion: 3,
      idRiesgo: null,
      codigoRiesgo: null,
      idAccionMitigacion: null,
      idAccionContingencia: null,
      ambito: "edicion",
      fechaAnexo: "2026-12-18",
      titulo: "Evidencia de entrega del suministrador",
      nombreArchivo: "evidencia-suministrador.pdf",
      evidenciaUte: false,
      evidenciaSuministrador: true,
    },
    {
      idAnexo: 2,
      idProyecto: 1,
      idEdicion: 2,
      edicion: 3,
      idRiesgo: 3,
      codigoRiesgo: "R001",
      idAccionMitigacion: null,
      idAccionContingencia: null,
      ambito: "riesgo",
      fechaAnexo: "2026-12-19",
      titulo: "Acta de seguimiento UTE",
      nombreArchivo: "acta-ute-r001.pdf",
      evidenciaUte: true,
      evidenciaSuministrador: false,
    },
  ],
};

const CAMBIOS_UAT: CambiosRespuesta = {
  proyecto: {
    idProyecto: 1,
    proyecto: "EXP-PRUEBA-01",
    nombreProyecto: "Proyecto Prueba Uno",
  },
  total: 2,
  cambios: [
    {
      idCambio: 1,
      idProyecto: 1,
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
      edicionInicial: 2,
      edicionFinal: 3,
      riesgo: "R003",
      nombreCampo: "plan_mitigacion",
      descripcion: "Incorporación de matriz de pruebas de integración con Calidad.",
      fechaRegistro: "2026-12-22 14:10",
    },
  ],
};

test(`${titulo("FB01")} [GR-100/consultar-y-filtrar]`, async ({ page: p, abrir }) => {
  const puertaCalidad = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puertaCalidad.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/biblioteca")) {
      const url = new URL(`http://local${rutaApp}`);
      const familia = url.searchParams.get("familia") ?? "";
      const elementos = familia
        ? BIBLIOTECA_UAT.elementos.filter((e) => e.familia === familia)
        : BIBLIOTECA_UAT.elementos;
      return {
        estado: 200,
        cuerpo: { ...BIBLIOTECA_UAT, total: elementos.length, elementos },
      };
    }
    return undefined;
  };

  await p.goto(`${puertaCalidad.url}/riesgos/biblioteca`);
  await expect(p.getByRole("heading", { name: "Biblioteca de riesgos", level: 1 })).toBeVisible();
  await expect(p.getByText("BIB-001")).toBeVisible();
  await expect(p.getByText("BIB-002")).toBeVisible();
  await captura(p, "FB01", "-biblioteca");

  await p.getByLabel("Familia").selectOption("Alcance");
  await p.getByRole("button", { name: "Buscar" }).click();
  await expect(p.getByText("BIB-002")).toBeVisible();
  await expect(p.getByText("BIB-001")).toHaveCount(0);

  // Técnico must be blocked from /biblioteca.
  const puertaTecnico = await abrir({ permisos: { EsUsuarioTecnico: true } });
  await p.goto(`${puertaTecnico.url}/riesgos/biblioteca`);
  await expect(p.getByRole("alert")).toContainText(
    "No tiene permisos para consultar la biblioteca",
  );
});

test(`${titulo("FB02")} [GR-070/consultar-la-ficha]`, async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/gestiones/1/riesgos/3")) {
      return { estado: 200, cuerpo: FICHA_UAT };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/riesgos/3`);
  await expect(p.getByRole("heading", { name: /R001/, level: 1 })).toBeVisible();
  await expect(
    p.getByRole("heading", { name: "2. Planes de mitigación y contingencia" }),
  ).toBeVisible();
  await expect(p.getByText("PM-01 · Plan de Mitigación")).toBeVisible();
  await expect(p.getByText("PC-01 · Plan de Contingencia")).toBeVisible();
  await expect(p.getByText("NC #42").first()).toBeVisible();
  await expect(p.getByRole("heading", { name: "5. Histórico de estados" })).toBeVisible();
  await captura(p, "FB02", "-ficha-riesgo");
});

test(`${titulo("FB03")} [GR-093/listar-los-anexos]`, async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/gestiones/1/anexos")) {
      const url = new URL(`http://local${rutaApp}`);
      const ambito = url.searchParams.get("ambito") ?? "todos";
      const anexos =
        ambito === "todos"
          ? ANEXOS_UAT.anexos
          : ANEXOS_UAT.anexos.filter((a) => a.ambito === ambito);
      return {
        estado: 200,
        cuerpo: { ...ANEXOS_UAT, total: anexos.length, anexos },
      };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/anexos`);
  await expect(
    p.getByRole("heading", { name: "Anexos de la gestión de riesgo", level: 1 }),
  ).toBeVisible();
  await expect(p.getByText("Evidencia UTE")).toBeVisible();
  await expect(p.getByText("Evidencia suministrador")).toBeVisible();
  await captura(p, "FB03", "-anexos");

  await p.getByLabel("Ámbito").selectOption("riesgo");
  await expect(p.getByText("Acta de seguimiento UTE")).toBeVisible();
  await expect(p.getByText("Evidencia de entrega del suministrador")).toHaveCount(0);
});

test(titulo("FB04"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/gestiones/1/cambios")) {
      return { estado: 200, cuerpo: CAMBIOS_UAT };
    }
    return undefined;
  };

  await p.goto(`${puerta.url}/riesgos/gestiones/1/cambios`);
  await expect(p.getByRole("heading", { name: "Control de cambios", level: 1 })).toBeVisible();
  await expect(p.getByText("Ed. 2 → Ed. 3").first()).toBeVisible();
  await expect(p.getByText("valoracion")).toBeVisible();
  await captura(p, "FB04", "-cambios");
});
