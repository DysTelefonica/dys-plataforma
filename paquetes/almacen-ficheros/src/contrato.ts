import { PassThrough, Readable } from "node:stream";
import { expect, it } from "vitest";
import { ErrorAlmacenAnexos, type PuertoAlmacenAnexos } from "./puerto.js";

/**
 * Contrato del puerto de almacenamiento de anexos: lo debe pasar cualquier adaptador (hoy, el de carpeta;
 * mañana, si se pide, uno de almacenamiento de objetos). `crear` devuelve un almacén vacío y limpio y una
 * función que lo retira.
 */
export type FabricaAlmacen = () => Promise<{
  almacen: PuertoAlmacenAnexos;
  limpiar: () => Promise<void>;
}>;

export const leerTodo = async (flujo: Readable): Promise<Buffer> => {
  const trozos: Buffer[] = [];
  for await (const trozo of flujo) trozos.push(Buffer.from(trozo));
  return Buffer.concat(trozos);
};

/** Un flujo que entrega `antes` y falla, como una conexión cortada a mitad de la subida. */
export const flujoQueFalla = (antes: Buffer): Readable =>
  new Readable({
    read() {
      this.push(antes);
      this.destroy(new Error("conexión cortada"));
    },
  });

const CLAVE = "ANEXOS/00042/informe.pdf";
const bytes = (texto: string) => Readable.from([Buffer.from(texto)]);

async function causaDe(promesa: Promise<unknown>): Promise<string | undefined> {
  try {
    await promesa;
  } catch (error) {
    return error instanceof ErrorAlmacenAnexos ? error.causa : `otro: ${String(error)}`;
  }
  return undefined;
}

export function contratoAlmacenAnexos(nombre: string, crear: FabricaAlmacen): void {
  const conAlmacen = (prueba: (almacen: PuertoAlmacenAnexos) => Promise<void>) => async () => {
    const { almacen, limpiar } = await crear();
    try {
      await prueba(almacen);
    } finally {
      await limpiar();
    }
  };

  it(
    `${nombre}: guardar, existe y leer devuelven los mismos bytes y su tamaño`,
    conAlmacen(async (a) => {
      expect(await a.existe(CLAVE)).toBe(false);
      const binario = Buffer.from([0, 1, 2, 255, 254, 0, 10, 13]);
      expect(await a.guardar(CLAVE, Readable.from([binario]))).toEqual({ bytes: 8 });
      expect(await a.existe(CLAVE)).toBe(true);
      const leido = await a.leer(CLAVE);
      expect(leido.bytes).toBe(8);
      expect((await leerTodo(leido.flujo)).equals(binario)).toBe(true);
    }),
  );

  it(
    `${nombre}: un fichero vacío se guarda y se lee (límite)`,
    conAlmacen(async (a) => {
      expect(await a.guardar(CLAVE, Readable.from([]))).toEqual({ bytes: 0 });
      const leido = await a.leer(CLAVE);
      expect(leido.bytes).toBe(0);
      expect((await leerTodo(leido.flujo)).length).toBe(0);
    }),
  );

  it(
    `${nombre}: un fichero grande se lee entero aunque se empiece a leer más tarde`,
    conAlmacen(async (a) => {
      const grande = Buffer.alloc(5_000_000, "datos inventados ");
      await a.guardar(CLAVE, Readable.from([grande]));
      const leido = await a.leer(CLAVE);
      await new Promise((seguir) => setTimeout(seguir, 50));
      expect(leido.bytes).toBe(grande.length);
      expect((await leerTodo(leido.flujo)).equals(grande)).toBe(true);
    }),
  );

  it(
    `${nombre}: un nombre con tildes, eñes y espacios vuelve igual`,
    conAlmacen(async (a) => {
      const clave = "ANEXOS/00042/Informe año ñandú (v2).pdf".normalize("NFC");
      await a.guardar(clave, bytes("contenido ñ"));
      expect(await a.existe(clave)).toBe(true);
      expect((await leerTodo((await a.leer(clave)).flujo)).toString()).toBe("contenido ñ");
    }),
  );

  it(
    `${nombre}: leer lo que no existe falla con «no-existe»; existe da false`,
    conAlmacen(async (a) => {
      expect(await causaDe(a.leer("ANEXOS/00042/nada.pdf"))).toBe("no-existe");
      expect(await a.existe("ANEXOS/00042/nada.pdf")).toBe(false);
      expect(await a.existe("ANEXOS/00099/nada.pdf")).toBe(false);
    }),
  );

  it(
    `${nombre}: sin sobrescribir, una clave ocupada falla con «ya-existe» y deja intacto lo guardado`,
    conAlmacen(async (a) => {
      await a.guardar(CLAVE, bytes("uno"));
      expect(await causaDe(a.guardar(CLAVE, bytes("dos")))).toBe("ya-existe");
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("uno");
    }),
  );

  it(
    `${nombre}: con sobrescribir sustituye el contenido`,
    conAlmacen(async (a) => {
      await a.guardar(CLAVE, bytes("uno"));
      await a.guardar(CLAVE, bytes("dos"), { sobrescribir: true });
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("dos");
    }),
  );

  it(
    `${nombre}: borrar quita el fichero y borrar lo que no existe no falla`,
    conAlmacen(async (a) => {
      await a.guardar(CLAVE, bytes("uno"));
      await a.borrar(CLAVE);
      expect(await a.existe(CLAVE)).toBe(false);
      await expect(a.borrar(CLAVE)).resolves.toBeUndefined();
    }),
  );

  it(
    `${nombre}: borrar un anexo no toca los demás del expediente ni los de otro`,
    conAlmacen(async (a) => {
      await a.guardar("ANEXOS/00042/a.pdf", bytes("a"));
      await a.guardar("ANEXOS/00042/b.pdf", bytes("b"));
      await a.guardar("ANEXOS/00043/a.pdf", bytes("c"));
      await a.borrar("ANEXOS/00042/a.pdf");
      expect(await a.existe("ANEXOS/00042/b.pdf")).toBe(true);
      expect(await a.existe("ANEXOS/00043/a.pdf")).toBe(true);
    }),
  );

  it(
    `${nombre}: si la subida se corta no queda nada visible con esa clave`,
    conAlmacen(async (a) => {
      expect(await causaDe(a.guardar(CLAVE, flujoQueFalla(Buffer.from("medio"))))).toBe(
        "error-escritura",
      );
      expect(await a.existe(CLAVE)).toBe(false);
    }),
  );

  it(
    `${nombre}: si la subida se corta al sobrescribir, el contenido anterior sigue entero`,
    conAlmacen(async (a) => {
      await a.guardar(CLAVE, bytes("original"));
      expect(
        await causaDe(
          a.guardar(CLAVE, flujoQueFalla(Buffer.from("medio")), { sobrescribir: true }),
        ),
      ).toBe("error-escritura");
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("original");
    }),
  );

  it(
    `${nombre}: el límite de tamaño: justo el máximo se guarda; un byte más falla con «demasiado-grande» y no deja nada`,
    conAlmacen(async (a) => {
      await a.guardar(CLAVE, bytes("12345"), { maxBytes: 5 });
      expect(await a.existe(CLAVE)).toBe(true);
      const otra = "ANEXOS/00042/grande.pdf";
      expect(await causaDe(a.guardar(otra, bytes("123456"), { maxBytes: 5 }))).toBe(
        "demasiado-grande",
      );
      expect(await a.existe(otra)).toBe(false);
    }),
  );

  it(
    `${nombre}: recibir no publica nada hasta confirmar; confirmar lo deja entero y descartar después no lo toca`,
    conAlmacen(async (a) => {
      const recepcion = await a.recibir(CLAVE, Readable.from([Buffer.from([0, 255, 7])]));
      expect(recepcion.bytes).toBe(3);
      expect(await a.existe(CLAVE)).toBe(false);
      await recepcion.confirmar();
      expect(await a.existe(CLAVE)).toBe(true);
      await recepcion.descartar();
      const leido = await a.leer(CLAVE);
      expect(leido.bytes).toBe(3);
      expect((await leerTodo(leido.flujo)).equals(Buffer.from([0, 255, 7]))).toBe(true);
    }),
  );

  it(
    `${nombre}: descartar lo recibido no deja nada, se puede repetir y no toca el contenido anterior`,
    conAlmacen(async (a) => {
      const nueva = await a.recibir(CLAVE, bytes("uno"));
      await nueva.descartar();
      await expect(nueva.descartar()).resolves.toBeUndefined();
      expect(await a.existe(CLAVE)).toBe(false);
      await a.guardar(CLAVE, bytes("original"));
      const otra = await a.recibir(CLAVE, bytes("otro"), { sobrescribir: true });
      await otra.descartar();
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("original");
    }),
  );

  it(
    `${nombre}: recibir sin sobrescribir falla con «ya-existe» si la clave está ocupada, y confirmar también si se ocupa mientras tanto`,
    conAlmacen(async (a) => {
      await a.guardar(CLAVE, bytes("uno"));
      expect(await causaDe(a.recibir(CLAVE, bytes("dos")))).toBe("ya-existe");
      const libre = "ANEXOS/00042/libre.pdf";
      const recepcion = await a.recibir(libre, bytes("mío"));
      await a.guardar(libre, bytes("de otro"));
      expect(await causaDe(recepcion.confirmar())).toBe("ya-existe");
      expect((await leerTodo((await a.leer(libre)).flujo)).toString()).toBe("de otro");
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("uno");
    }),
  );

  it(
    `${nombre}: confirmar con sobrescribir sustituye el contenido de golpe`,
    conAlmacen(async (a) => {
      await a.guardar(CLAVE, bytes("uno"));
      const recepcion = await a.recibir(CLAVE, bytes("dos"), { sobrescribir: true });
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("uno");
      await recepcion.confirmar();
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("dos");
    }),
  );

  it(
    `${nombre}: recibir respeta el límite y, si la subida se corta, falla sin dejar nada ni tocar lo anterior`,
    conAlmacen(async (a) => {
      expect(await causaDe(a.recibir(CLAVE, bytes("123456"), { maxBytes: 5 }))).toBe(
        "demasiado-grande",
      );
      expect(await a.existe(CLAVE)).toBe(false);
      await a.guardar(CLAVE, bytes("original"));
      expect(
        await causaDe(
          a.recibir(CLAVE, flujoQueFalla(Buffer.from("medio")), { sobrescribir: true }),
        ),
      ).toBe("error-escritura");
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("original");
    }),
  );

  it(
    `${nombre}: si no llega ningún dato en «sinDatosMs» falla con «sin-datos»; una subida lenta pero continua no se corta`,
    conAlmacen(async (a) => {
      const parada = new PassThrough();
      parada.write("algo");
      expect(await causaDe(a.recibir(CLAVE, parada, { sinDatosMs: 150 }))).toBe("sin-datos");
      expect(await a.existe(CLAVE)).toBe(false);
      const lenta = new PassThrough();
      const recibida = a.recibir(CLAVE, lenta, { sinDatosMs: 400 });
      for (const trozo of ["a", "b", "c", "d", "e"]) {
        lenta.write(trozo);
        await new Promise((r) => setTimeout(r, 150));
      }
      lenta.end();
      const recepcion = await recibida;
      expect(recepcion.bytes).toBe(5);
      await recepcion.descartar();
    }),
  );

  it(
    `${nombre}: rechaza las claves que salen de la raíz o no son una ruta relativa simple`,
    conAlmacen(async (a) => {
      const malas = [
        "",
        "../fuera.pdf",
        "ANEXOS/../../fuera.pdf",
        "ANEXOS/00042/..",
        "ANEXOS/00042/.",
        "/ANEXOS/00042/a.pdf",
        "ANEXOS//00042/a.pdf",
        "ANEXOS/00042/",
        "ANEXOS\\00042\\a.pdf",
        "C:/a.pdf",
        "ANEXOS/00042/a\u0000.pdf",
        // En Windows son el mismo fichero que «a.pdf»: el segundo pisaría al primero.
        "ANEXOS/00042/a.pdf.",
        "ANEXOS/00042/a.pdf ",
        "ANEXOS /00042/a.pdf",
      ];
      for (const mala of malas) {
        expect(await causaDe(a.guardar(mala, bytes("x"))), `guardar ${JSON.stringify(mala)}`).toBe(
          "clave-invalida",
        );
        expect(await causaDe(a.recibir(mala, bytes("x"))), `recibir ${JSON.stringify(mala)}`).toBe(
          "clave-invalida",
        );
        expect(await causaDe(a.leer(mala)), `leer ${JSON.stringify(mala)}`).toBe("clave-invalida");
        expect(await causaDe(a.borrar(mala)), `borrar ${JSON.stringify(mala)}`).toBe(
          "clave-invalida",
        );
        expect(await causaDe(a.existe(mala)), `existe ${JSON.stringify(mala)}`).toBe(
          "clave-invalida",
        );
      }
    }),
  );
}
