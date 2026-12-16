import type { ReactNode } from "react";
import type { Campo, Ficha, Pestana } from "../shared/ficha";
import { euros } from "./etiquetas";
import { EdicionFechas, EdicionGeneral } from "./FichaEdicion";
import { BarraRegistrar, type Registrar, useRegistrar } from "./FichaRegistrar";
import { Suministradores } from "./FichaSuministradores";
import { fechaNumericaLarga } from "./fechas";

const Vacio = () => <span className="nul">—</span>;

const importe = (valor: number | null) => (valor === null ? <Vacio /> : euros(valor));
const fecha = (dia: string | null) => (dia ? fechaNumericaLarga(dia) : <Vacio />);
const texto = (valor: string | null) => (valor ? valor : <Vacio />);

function valorDe(campo: Campo): ReactNode {
  const { valor } = campo;
  if (valor === null || valor === "") return <Vacio />;
  if (campo.tipo === "euros") return euros(Number(valor));
  if (campo.tipo === "fecha") return fechaNumericaLarga(String(valor));
  if (campo.clave === "accesosharepoint" && /^https?:\/\//i.test(String(valor))) {
    return (
      <a className="code" href={String(valor)} target="_blank" rel="noopener noreferrer">
        {valor}
      </a>
    );
  }
  return valor;
}

/** Campos de solo lectura en rejilla densa: etiqueta pequeña sobre el valor. */
function Campos({ campos }: { campos: Campo[] }) {
  return (
    <dl className="fi-campos">
      {campos.map((c) => (
        <div key={c.clave} className={`fi-campo${c.tipo === "largo" ? " ancho" : ""}`}>
          <dt>{c.etiqueta}</dt>
          <dd className={c.tipo === "euros" ? "num" : undefined}>{valorDe(c)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Lista({
  titulo,
  items,
}: {
  titulo: string;
  items: { clave: string; texto: ReactNode }[];
}) {
  return (
    <section className="fi-grupo">
      <h2>
        {titulo} <span className="num fi-n">{items.length}</span>
      </h2>
      {items.length === 0 ? (
        <p className="nul">Ninguno</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.clave}>{item.texto}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

const simples = (valores: string[]) => valores.map((v, i) => ({ clave: `${i}-${v}`, texto: v }));

function Entidades({ e }: { e: Ficha["entidades"] }) {
  return (
    <div className="fi-entidades">
      <Lista titulo="PECAL" items={simples(e.pecal)} />
      <Lista titulo="CPV" items={simples(e.cpvs)} />
      <Lista titulo="Lugares de ejecución" items={simples(e.lugares)} />
      <Lista titulo="Comerciales" items={simples(e.comerciales)} />
      <Lista
        titulo="RAC"
        items={e.racs.map((r, i) => ({
          clave: `${i}-${r.nombre}`,
          texto: (
            <>
              {r.nombre}
              {r.correo && <span className="sub"> · {r.correo}</span>}
            </>
          ),
        }))}
      />
      <section className="fi-grupo ancho">
        <h2>
          Responsables <span className="num fi-n">{e.responsables.length}</span>
        </h2>
        {e.responsables.length === 0 ? (
          <p className="nul">Ninguno</p>
        ) : (
          <table className="fi-tabla">
            <thead>
              <tr>
                <th scope="col">Nombre</th>
                <th scope="col">Jefe de proyecto</th>
                <th scope="col">Avisos por correo</th>
              </tr>
            </thead>
            <tbody>
              {e.responsables.map((r) => (
                <tr key={r.id}>
                  <td>{r.nombre}</td>
                  <td>{r.jefeProyecto ? "Sí" : "No"}</td>
                  <td>{r.avisos ? "Sí" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="fi-grupo ancho">
        <h2>
          Anualidades <span className="num fi-n">{e.anualidades.length}</span>
        </h2>
        {e.anualidades.length === 0 ? (
          <p className="nul">Ninguna</p>
        ) : (
          <table className="fi-tabla">
            <thead>
              <tr>
                <th scope="col">Año</th>
                <th scope="col" className="r">
                  BI IVA
                </th>
                <th scope="col" className="r">
                  BI IPSI
                </th>
                <th scope="col" className="r">
                  BI IGIC
                </th>
                <th scope="col" className="r">
                  BI exenta
                </th>
                <th scope="col" className="r">
                  Presupuesto
                </th>
              </tr>
            </thead>
            <tbody>
              {e.anualidades.map((a, i) => (
                // El año puede repetirse o faltar en el legacy: la posición es la única clave segura.
                // biome-ignore lint/suspicious/noArrayIndexKey: lista fija de solo lectura
                <tr key={i}>
                  <td className="num">{a.anio ?? <Vacio />}</td>
                  <td className="r num">{importe(a.biiva)}</td>
                  <td className="r num">{importe(a.biipsi)}</td>
                  <td className="r num">{importe(a.biigic)}</td>
                  <td className="r num">{importe(a.biexenta)}</td>
                  <td className="r num">
                    <b>{euros(a.presupuesto)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Hitos({ hitos }: { hitos: Ficha["hitos"] }) {
  if (hitos.length === 0) return <p className="nul">Este expediente no tiene hitos.</p>;
  return (
    <table className="fi-tabla">
      <thead>
        <tr>
          <th scope="col">Descripción</th>
          <th scope="col">Fecha</th>
          <th scope="col">Fin de garantía</th>
          <th scope="col" className="r">
            Importe
          </th>
        </tr>
      </thead>
      <tbody>
        {hitos.map((h) => (
          <tr key={h.id}>
            <td>{texto(h.descripcion)}</td>
            <td className="num">{fecha(h.fecha)}</td>
            <td className="num">{fecha(h.finGarantia)}</td>
            <td className="r num">{importe(h.importe)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Modificados({ modificados }: { modificados: Ficha["modificados"] }) {
  if (modificados.length === 0) return <p className="nul">Este expediente no tiene modificados.</p>;
  return (
    <table className="fi-tabla">
      <thead>
        <tr>
          <th scope="col">N.º</th>
          <th scope="col">Firma</th>
          <th scope="col">Fin</th>
          <th scope="col">Descripción</th>
        </tr>
      </thead>
      <tbody>
        {modificados.map((m) => (
          <tr key={m.id}>
            <td className="num">{texto(m.numero)}</td>
            <td className="num">{fecha(m.firma)}</td>
            <td className="num">{fecha(m.fin)}</td>
            <td>{texto(m.descripcion)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** General y Fechas en edición: los controles del formulario; sin datos de edición aún, un aviso de carga. */
function Edicion({ reg, pestana }: { reg: Registrar; pestana: "general" | "fechas" }) {
  const { sesion, datos } = reg;
  if (!sesion) return null;
  if (!datos.data) return datos.isError ? null : <p className="cargando">Cargando…</p>;
  const props = {
    form: sesion.form,
    inicial: sesion.inicial,
    finGuardado: sesion.finGuardado,
    datos: datos.data,
    cambiar: reg.cambiar,
    reemplazar: reg.reemplazar,
    ocupado: reg.ocupado,
  };
  return pestana === "general" ? <EdicionGeneral {...props} /> : <EdicionFechas {...props} />;
}

export function FichaPestana({ ficha, pestana }: { ficha: Ficha; pestana: Pestana }) {
  const reg = useRegistrar(ficha);
  const cabecera = pestana === "general" || pestana === "fechas";
  return (
    <>
      <BarraRegistrar reg={reg} cabecera={cabecera} />
      {reg.sesion && cabecera ? (
        <Edicion reg={reg} pestana={pestana} />
      ) : (
        <Contenido ficha={ficha} pestana={pestana} />
      )}
    </>
  );
}

function Contenido({ ficha, pestana }: { ficha: Ficha; pestana: Pestana }) {
  switch (pestana) {
    case "general":
      return <Campos campos={ficha.general} />;
    case "fechas":
      return <Campos campos={ficha.fechas} />;
    case "entidades":
      return <Entidades e={ficha.entidades} />;
    case "suministradores":
      return <Suministradores ficha={ficha} />;
    case "hitos":
      return <Hitos hitos={ficha.hitos} />;
    case "modificados":
      return <Modificados modificados={ficha.modificados} />;
  }
}
