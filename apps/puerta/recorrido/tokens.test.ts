import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ADMIN, type Entorno, levantar, type Peticion, type Respuesta } from "./entorno.js";

/** Los tokens personales de punta a punta: la puerta, la Lanzadera y el tablero, con sus imágenes y sus bases. */
const NOMBRE = "Asistente de prueba";
const AMBITOS = ["tablero.tareas:cambiar", "tablero.vinculos:leer"];
const TAREA = {
  aplicacion: "expedientes",
  titulo: "Tarea del asistente",
  descripcion: "Una prueba.",
};
const SIN_ESTAR_EN_LA_LISTA = "999999";
/** `dys_` y los cuatro primeros caracteres son lo único público de un token. */
const PUBLICO = 8;

let e: Entorno;
let sesion = "";
let asistente = "";
let tarea = 0;
const valores: string[] = [];

/** Como la CLI: ni `Origin` ni `Sec-Fetch-Site`, ni cookies. */
const con = (valor: string, ruta: string, { cabeceras, ...resto }: Peticion = {}) =>
  e.ir(ruta, {
    ...resto,
    cabeceras: { Authorization: `Bearer ${valor}`, "Sec-Fetch-Site": undefined, ...cabeceras },
  });
const comoPersona = (ruta: string, resto: Peticion = {}) =>
  e.ir(ruta, { ...resto, cabeceras: { Cookie: sesion, ...resto.cabeceras } });
const json = (r: Respuesta) => JSON.parse(r.texto);
const rechazo = (r: Respuesta, estado: number, codigo: string) => {
  expect(r.estado, r.texto).toBe(estado);
  expect(r.cabeceras["content-type"]).toContain("application/json");
  expect(r.cabeceras.location).toBeUndefined();
  expect(json(r)).toMatchObject({ codigo });
};
const cuenta = (tabla: string) =>
  Number(e.psql(`SELECT count(*) FROM desarrollo.${tabla}`, "aplicacion"));
const tablero = (): [number, number] => [cuenta("tareas"), cuenta("movimientos")];
type Orden = {
  nombre: string;
  parte: string;
  nivel: string;
  confirmacionFuerte: boolean;
  metodo: string;
  ruta: string;
  ejemplo: { ruta: Record<string, string>; consulta: Record<string, string> };
};

/** Lo que hace una persona en la web de la Lanzadera: crea un token con su contraseña. */
async function crear(nombre: string, ambitos: string[]) {
  const r = await comoPersona("/api/tokens", {
    metodo: "POST",
    cuerpo: { nombre, dias: 30, ambitos, contrasena: ADMIN.clave },
  });
  expect(r.estado, `crear «${nombre}»`).toBe(201);
  const { id, valor } = json(r) as { id: number; valor: string };
  valores.push(valor);
  return { id, valor };
}

beforeAll(async () => {
  e = await levantar("servicios-comunes", { conTokens: true });
  const entrada = await e.ir("/api/auth/login", {
    metodo: "POST",
    cuerpo: { email: ADMIN.correo, password: ADMIN.clave },
  });
  sesion = (entrada.cabeceras["set-cookie"]?.[0] ?? "").split(";")[0] ?? "";
  expect(sesion).not.toBe("");
  asistente = (await crear(NOMBRE, AMBITOS)).valor;
});
afterAll(() => e?.parar());

it("/api/token/yo dice quién es, con la forma que pide la CLI, sin guardar y solo del tablero", async () => {
  const r = await con(asistente, "/api/token/yo");
  expect(r.estado).toBe(200);
  expect(r.cabeceras["cache-control"]).toBe("no-store");
  const yo = json(r);
  expect(yo).toEqual({
    version: 1,
    persona: { nombre: "Administrador de pruebas" },
    token: { nombre: NOMBRE, caduca: expect.any(String), ambitos: AMBITOS },
    aplicaciones: [{ clave: "tablero", nombre: "Desarrollo", base: "/desarrollo/" }],
    versionMinima: "0.0.0",
  });
  expect(Number.isNaN(Date.parse(yo.token.caduca))).toBe(false);
  for (const ambito of yo.token.ambitos) {
    expect(ambito).toMatch(/^tablero\.(tareas|vinculos|aprobar|catalogo|informes):(leer|cambiar)$/);
  }
});

it("las órdenes son solo las que puede el token (incluidas las delicadas con su ámbito) y las de lectura responden", async () => {
  const r = await con(asistente, "/desarrollo/api/ordenes");
  expect(r.estado).toBe(200);
  const { ordenes } = json(r) as { ordenes: Orden[] };
  const nombres = ordenes.map((o) => o.nombre);
  expect(nombres).toEqual(
    expect.arrayContaining([
      "listar-tareas",
      "ver-tarea",
      "crear-tarea",
      "comentar-tarea",
      "retirar-pantallazo",
    ]),
  );
  expect(nombres).toEqual(expect.arrayContaining(["buscar-vinculos"]));
  for (const nombre of [
    "vincular",
    "ver-informe",
    "listar-catalogos",
    "enviar-ficha",
    "recolocar-a-resolucion",
  ]) {
    expect(nombres).not.toContain(nombre);
  }
  for (const o of ordenes) {
    expect(o.confirmacionFuerte, o.nombre).toBe(o.nombre === "retirar-pantallazo");
    const permitida = o.parte === "tareas" || (o.parte === "vinculos" && o.nivel === "leer");
    expect(permitida, o.nombre).toBe(true);
  }
  for (const o of ordenes.filter((x) => x.metodo === "GET")) {
    const ruta = o.ruta.replace(/:(\w+)/g, (_: string, dato: string) => o.ejemplo.ruta[dato] ?? "");
    const consulta = new URLSearchParams(o.ejemplo.consulta).toString();
    const leida = await con(asistente, `/desarrollo${ruta}${consulta ? `?${consulta}` : ""}`);
    // Con los números de ejemplo, una tarea o un pantallazo que no existen son un 404 legítimo.
    const bien =
      (leida.estado >= 200 && leida.estado < 300) || (leida.estado === 404 && ruta !== o.ruta);
    expect(bien, `${o.nombre}: ${leida.estado}`).toBe(true);
  }
});

it("sin Origin ni Sec-Fetch-Site crea una tarea y comenta, y el historial dice el nombre del asistente", async () => {
  const antes = tablero();
  const alta = await con(asistente, "/desarrollo/api/tareas", { metodo: "POST", cuerpo: TAREA });
  expect(alta.estado, alta.texto).toBe(201);
  tarea = json(alta).id;
  const comentario = await con(asistente, `/desarrollo/api/tareas/${tarea}/comentarios`, {
    metodo: "POST",
    cuerpo: { texto: "Un comentario del asistente." },
  });
  expect(comentario.estado, comentario.texto).toBe(201);
  expect(tablero()[0]).toBe(antes[0] + 1);

  const detalle = json(await con(asistente, `/desarrollo/api/tareas/${tarea}`));
  const hechos = detalle.movimientos.filter((m: { asistente?: string }) => m.asistente);
  expect(detalle.movimientos.length).toBeGreaterThanOrEqual(2);
  expect(hechos.map((m: { tipo: string }) => m.tipo)).toContain("comentario");
  for (const m of detalle.movimientos) expect(m).toMatchObject({ asistente: NOMBRE });

  // La misma persona, desde la web, no deja asistente.
  const web = await comoPersona("/desarrollo/api/tareas", { metodo: "POST", cuerpo: TAREA });
  expect(web.estado, web.texto).toBe(201);
  for (const m of json(web).movimientos) expect(m).not.toHaveProperty("asistente");
});

it("sin el ámbito, 403 token_sin_ambito; lo delicado con ámbito queda pendiente (202), el token no puede confirmar y la persona sí", async () => {
  const { valor: lector } = await crear("Solo lectura", ["tablero.tareas:leer"]);
  const antes = tablero();
  const alta = await con(lector, "/desarrollo/api/tareas", { metodo: "POST", cuerpo: TAREA });
  rechazo(alta, 403, "token_sin_ambito");
  expect(json(alta).ambito).toBe("tablero.tareas:cambiar");
  const informe = await con(lector, "/desarrollo/api/informe");
  rechazo(informe, 403, "token_sin_ambito");
  expect(json(informe).ambito).toBe("tablero.informes:leer");
  expect((await con(lector, "/desarrollo/api/tareas")).estado).toBe(200);

  // Sin `tablero.aprobar:cambiar`, las delicadas de aprobación se niegan por ámbito.
  rechazo(
    await con(asistente, `/desarrollo/api/tareas/${tarea}/ficha`, {
      metodo: "POST",
      cuerpo: { ronda: 1, resultado: "aprobada", probado: "Bien." },
    }),
    403,
    "token_sin_ambito",
  );
  rechazo(
    await con(asistente, `/desarrollo/api/tareas/${tarea}/recolocar`, {
      metodo: "POST",
      cuerpo: { de: "backlog", a: "aprobada" },
    }),
    403,
    "token_sin_ambito",
  );
  expect(tablero()).toEqual(antes);

  // Con `tablero.aprobar:cambiar`, queda pendiente (202) sin mover la tarea; solo la persona en web confirma.
  const { valor: aprobador } = await crear("Aprobador", ["tablero.aprobar:cambiar"]);
  const pedida = await con(aprobador, `/desarrollo/api/tareas/${tarea}/recolocar`, {
    metodo: "POST",
    cuerpo: { de: "backlog", a: "rechazada", motivo: "No procede." },
  });
  expect(pedida.estado, pedida.texto).toBe(202);
  const { codigo, confirmacion } = json(pedida) as {
    codigo: string;
    confirmacion: { id: number; estado: string; texto: string };
  };
  expect(codigo).toBe("confirmacion_pendiente");
  expect(confirmacion.estado).toBe("pendiente");

  // La IA no puede confirmar ni listar confirmaciones con el token; sí consultar el estado de esa solicitud.
  expect(
    (
      await con(aprobador, `/desarrollo/api/confirmaciones/${confirmacion.id}/confirmar`, {
        metodo: "POST",
      })
    ).estado,
  ).toBe(403);
  expect((await con(aprobador, "/desarrollo/api/confirmaciones")).estado).toBe(403);
  const estado = await con(aprobador, `/desarrollo/api/confirmaciones/${confirmacion.id}`);
  expect(estado.estado, estado.texto).toBe(200);
  expect(json(estado).estado).toBe("pendiente");

  // La persona, con su sesión web, la ve en la campana y la confirma una sola vez.
  const lista = await comoPersona("/desarrollo/api/confirmaciones");
  expect(lista.estado, lista.texto).toBe(200);
  expect((json(lista).confirmaciones as { id: number }[]).map((c) => c.id)).toContain(
    confirmacion.id,
  );

  const confirmada = await comoPersona(
    `/desarrollo/api/confirmaciones/${confirmacion.id}/confirmar`,
    { metodo: "POST" },
  );
  expect(confirmada.estado, confirmada.texto).toBe(200);
  expect(json(confirmada).estado).toBe("confirmada");
  expect(json(confirmada).tarea.columna).toBe("rechazada");
  expect(
    (
      await comoPersona(`/desarrollo/api/confirmaciones/${confirmacion.id}/confirmar`, {
        metodo: "POST",
      })
    ).estado,
  ).toBe(409);
  expect(
    json(await comoPersona("/desarrollo/api/confirmaciones")).confirmaciones as unknown[],
  ).toEqual([]);
});

it("personas y permisos de la Lanzadera: lectura, escritura en 202, puerta bloquea confirmar con token y la web aplica el cambio", async () => {
  const { valor: tokenAdmin } = await crear("Asistente personas", [
    "personas.datos:cambiar",
    "personas.registro:leer",
    "permisos.aplicaciones:cambiar",
  ]);

  const yo = await con(tokenAdmin, "/api/token/yo");
  expect(yo.estado, yo.texto).toBe(200);
  expect(json(yo).aplicaciones).toEqual([
    { clave: "personas", nombre: "Personas", base: "/" },
    { clave: "permisos", nombre: "Permisos", base: "/" },
  ]);

  const ordenesRes = await con(tokenAdmin, "/api/ordenes");
  expect(ordenesRes.estado, ordenesRes.texto).toBe(200);
  const { ordenes } = json(ordenesRes) as { ordenes: Orden[] };
  expect(ordenes.map((o) => o.nombre)).toEqual(
    expect.arrayContaining([
      "listar-personas",
      "ver-ficha-persona",
      "ver-datos-persona",
      "ver-permisos-persona",
      "ver-opciones-alta",
      "editar-datos-persona",
      "cambiar-permisos-persona",
      "quitar-permisos-persona",
    ]),
  );
  expect(ordenes.map((o) => o.nombre)).not.toContain("alta-persona");
  for (const o of ordenes.filter((x) => x.metodo !== "GET")) {
    expect(o.confirmacionFuerte, o.nombre).toBe(true);
  }

  const listaPersonas = await con(tokenAdmin, "/api/personas");
  expect(listaPersonas.estado, listaPersonas.texto).toBe(200);
  const personas = json(listaPersonas).personas as { id: number; email: string }[];
  const adminPersona = personas.find((p) => p.email === ADMIN.correo);
  if (!adminPersona) throw new Error("No se encontró la persona administradora.");
  const id = adminPersona.id;

  const datosAntes = await con(tokenAdmin, `/api/admin/personas/${id}/datos`);
  expect(datosAntes.estado, datosAntes.texto).toBe(200);
  const anterior = json(datosAntes).datos;
  // La orden que da de alta a la administradora no pide estos dos datos, y sin ellos no se guarda ningún cambio.
  const nuevo = {
    ...anterior,
    telefono: "910 555 001",
    matricula: "M-0001",
    usuarioRed: "uprueba01",
  };

  // La escritura con token nunca aplica directamente: queda pendiente (202).
  const pedida = await con(tokenAdmin, `/api/admin/personas/${id}/datos`, {
    metodo: "PUT",
    cuerpo: { anterior, nuevo },
  });
  expect(pedida.estado, pedida.texto).toBe(202);
  const { codigo, confirmacionId } = json(pedida) as { codigo: string; confirmacionId: number };
  expect(codigo).toBe("confirmacion_pendiente");
  expect(json(await con(tokenAdmin, `/api/admin/personas/${id}/datos`)).datos.telefono).toBe(
    anterior.telefono,
  );

  // La puerta rechaza listar, confirmar y rechazar confirmaciones con un token (403 token_no_admitido).
  rechazo(await con(tokenAdmin, "/api/confirmaciones"), 403, "token_no_admitido");
  rechazo(
    await con(tokenAdmin, `/api/confirmaciones/${confirmacionId}/confirmar`, { metodo: "POST" }),
    403,
    "token_no_admitido",
  );
  rechazo(
    await con(tokenAdmin, `/api/confirmaciones/${confirmacionId}/rechazar`, { metodo: "POST" }),
    403,
    "token_no_admitido",
  );

  // El token puede consultar el estado de su confirmación.
  const consulta = await con(tokenAdmin, `/api/confirmaciones/${confirmacionId}`);
  expect(consulta.estado, consulta.texto).toBe(200);
  expect(json(consulta).estado).toBe("pendiente");

  // La persona administradora confirma desde la web y el cambio se aplica.
  const pendientes = await comoPersona("/api/confirmaciones");
  expect(pendientes.estado, pendientes.texto).toBe(200);
  expect((json(pendientes).confirmaciones as { id: number }[]).map((c) => c.id)).toContain(
    confirmacionId,
  );
  const confirmada = await comoPersona(`/api/confirmaciones/${confirmacionId}/confirmar`, {
    metodo: "POST",
  });
  expect(confirmada.estado, confirmada.texto).toBe(200);
  expect(json(confirmada).estado).toBe("confirmada");
  expect(json(await con(tokenAdmin, `/api/admin/personas/${id}/datos`)).datos.telefono).toBe(
    "910 555 001",
  );
  expect(json(await con(tokenAdmin, `/api/confirmaciones/${confirmacionId}`)).estado).toBe(
    "confirmada",
  );
});

it("retirado en la web, la siguiente petición es 401 token_retirado; caducado, 401 token_caducado", async () => {
  const { id, valor } = await crear("Se retira", ["tablero.tareas:leer"]);
  expect((await con(valor, "/desarrollo/api/tareas")).estado).toBe(200);
  expect(
    (await comoPersona(`/api/tokens/${id}/retirar`, { metodo: "POST", cuerpo: {} })).estado,
  ).toBe(204);
  for (const ruta of ["/api/token/yo", "/desarrollo/api/tareas"]) {
    rechazo(await con(valor, ruta), 401, "token_retirado");
  }

  const caducable = await crear("Caduca", ["tablero.tareas:leer"]);
  expect((await con(caducable.valor, "/api/token/yo")).estado).toBe(200);
  e.psql(
    `UPDATE lanzadera.tokens_personales SET caduca_en = now() - interval '1 day' WHERE id = ${caducable.id}`,
  );
  for (const ruta of ["/api/token/yo", "/desarrollo/api/tareas"]) {
    rechazo(await con(caducable.valor, ruta), 401, "token_caducado");
  }
});

it("desconocido y mal formado: 401 con su código, en la Lanzadera y en el tablero", async () => {
  const inventado = `dys_${"Z".repeat(43)}`;
  valores.push(inventado);
  for (const ruta of ["/api/token/yo", "/desarrollo/api/tareas"]) {
    rechazo(await con(inventado, ruta), 401, "token_desconocido");
    rechazo(await con(inventado.slice(0, 20), ruta), 401, "token_mal_formado");
  }
});

it("una persona fuera de la lista deja de poder usarlos, y al volver vuelven a valer", async () => {
  await e.personasConToken(SIN_ESTAR_EN_LA_LISTA);
  for (const ruta of ["/api/token/yo", "/desarrollo/api/tareas"]) {
    rechazo(await con(asistente, ruta), 403, "token_persona_no_admitida");
  }
  await e.personasConToken(e.idAdmin());
  expect((await con(asistente, "/api/token/yo")).estado).toBe(200);
});

it("cookie y token juntos, 400 token_con_sesion y nada cambia; otra aplicación, rechazado", async () => {
  const antes = tablero();
  for (const Cookie of [sesion, "lanzadera_sid=basura"]) {
    for (const ruta of ["/api/token/yo", "/desarrollo/api/ordenes"]) {
      rechazo(await con(asistente, ruta, { cabeceras: { Cookie } }), 400, "token_con_sesion");
    }
  }
  const alta = await con(asistente, "/desarrollo/api/tareas", {
    metodo: "POST",
    cuerpo: TAREA,
    cabeceras: { Cookie: sesion },
  });
  rechazo(alta, 400, "token_con_sesion");
  expect(tablero()).toEqual(antes);

  for (const ruta of ["/nc/api/x", "/expedientes/api/x"]) {
    const otra = await con(asistente, ruta);
    expect([401, 403, 404, 503], `${ruta}: ${otra.estado}`).toContain(otra.estado);
    expect(otra.texto).not.toContain("tablero");
  }
});

it("el pase interno o uno falso, enviado desde fuera, no cambia nada", async () => {
  const falsas = {
    "x-lanzadera-pase": "a.b.c",
    "x-puerta-token": "1",
    "x-puerta-aplicacion": "nc",
  };
  const normal = await con(asistente, "/desarrollo/api/ordenes");
  const falsa = await con(asistente, "/desarrollo/api/ordenes", { cabeceras: falsas });
  expect([falsa.estado, falsa.texto]).toEqual([normal.estado, normal.texto]);

  const antes = tablero();
  const sinCredencial = await e.ir("/desarrollo/api/tareas", {
    metodo: "POST",
    cuerpo: TAREA,
    cabeceras: { ...falsas, Authorization: undefined },
  });
  expect(sinCredencial.estado).toBe(401);
  const web = await comoPersona("/desarrollo/api/me", { cabeceras: falsas });
  expect([web.estado, web.texto]).toEqual([200, (await comoPersona("/desarrollo/api/me")).texto]);
  expect(tablero()).toEqual(antes);
});

it("las dos descargas de la CLI se piden sin sesión, con GET y con HEAD; lo demás sigue pidiéndola", async () => {
  const DESCARGAS = "/desarrollo/descargas/dys";
  const version = await e.ir(`${DESCARGAS}/version.json`);
  expect(version.estado).toBe(200);
  const cabecera = await e.ir(`${DESCARGAS}/version.json`, { metodo: "HEAD" });
  expect([cabecera.estado, cabecera.texto]).toEqual([200, ""]);
  expect(cabecera.cabeceras["content-length"]).toBe(String(version.octetos.length));

  const programa = await e.ir(`${DESCARGAS}/dys.cjs`);
  expect(programa.estado).toBe(200);
  expect(programa.cabeceras["content-disposition"]).toContain("dys.cjs");
  expect(createHash("sha256").update(programa.octetos).digest("hex")).toBe(json(version).sha256);
  expect((await e.ir(`${DESCARGAS}/dys.cjs`, { metodo: "HEAD" })).estado).toBe(200);

  // Otro nombre llega al tablero, que solo publica esos dos; con un carácter que no vale, no llega.
  expect((await e.ir(`${DESCARGAS}/otro.txt`)).estado).toBe(404);
  for (const ruta of [
    `${DESCARGAS}/dys.cjs;x`,
    `${DESCARGAS}/a%20b`,
    `${DESCARGAS}/`,
    "/desarrollo/api/ordenes",
  ]) {
    expect((await e.ir(ruta)).estado, ruta).toBe(401);
  }
  for (const ruta of [`${DESCARGAS}/../api/ordenes`, `${DESCARGAS}/%2e%2e/api/ordenes`]) {
    expect((await e.ir(ruta)).estado, ruta).toBe(400);
  }
  expect((await e.ir(`${DESCARGAS}/version.json`, { metodo: "POST", cuerpo: {} })).estado).toBe(
    401,
  );
});

it("el valor de ningún token está en los registros de las tres piezas ni en las bases, salvo su huella", async () => {
  const registros = e.registros();
  expect(registros).toContain("token_retirado");
  const volcados = [e.volcar("lanzadera"), e.volcar("aplicacion")];
  expect(volcados[0]).toContain("tokens_personales");
  // Lo único que guarda la Lanzadera es el SHA-256.
  expect(volcados[0]).toContain(createHash("sha256").update(asistente).digest("hex"));
  for (const [donde, texto] of [
    ["registros", registros],
    ["Lanzadera", volcados[0]],
    ["tablero", volcados[1]],
  ]) {
    const vistos = valores.flatMap((v, i) =>
      Array.from({ length: v.length - PUBLICO }, (_, desde) => v.slice(desde, desde + PUBLICO + 1))
        .filter((trozo) => texto?.includes(trozo))
        .map(() => `token ${i}`),
    );
    expect(vistos, donde).toEqual([]);
  }
});
