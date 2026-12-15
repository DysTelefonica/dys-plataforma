import type { ReactNode } from "react";
import type { Campo, Ficha, NodoSuministrador, Pestana } from "../shared/ficha";
import { euros } from "./etiquetas";
import { fechaNumericaLarga } from "./fechas";
import {
  contarEmpresas,
  etiquetaUte,
  nombreUte,
  nombreVisible,
  principales,
  rolDelNodo,
  textoCuenta,
} from "./ficha-suministradores";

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

const ICONOS_EMPRESA = {
  org: "M4 21V8l8-5 8 5v13M9 21v-6h6v6M9 10h.01M12 10h.01M15 10h.01",
  empresa: "M3 21V10l6 3V10l6 3V6h3l3 1v14zM7 17h2M12 17h2M17 17h2",
  propia:
    "M9 4.8a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.3c1.8.8 3 2.8 3 5.7",
  ute: "M9 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM15 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11z",
} as const;

function IconoEmpresa({ tipo, clase }: { tipo: keyof typeof ICONOS_EMPRESA; clase?: string }) {
  return (
    <span className={`fi-eic ${clase ?? ""}`.trim()}>
      <svg
        className="ic sm"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d={ICONOS_EMPRESA[tipo]} />
      </svg>
    </span>
  );
}

const CLASE_ROL = (nodo: NodoSuministrador, padre: NodoSuministrador | null) =>
  padre ? "b-gry" : nodo.principal ? "b-grn" : "b-blu";

function Nodo({
  nodo,
  padre,
  raices,
}: {
  nodo: NodoSuministrador;
  padre: NodoSuministrador | null;
  raices: NodoSuministrador[];
}) {
  const ute = padre ? null : etiquetaUte(nodo, raices);
  const nombre = nombreVisible(nodo);
  return (
    <li>
      <div className="fi-nodo">
        <IconoEmpresa
          tipo={nodo.empresaPropia ? "propia" : "empresa"}
          clase={nodo.empresaPropia ? "propia" : undefined}
        />
        <span className="fi-txt">
          <span>
            <b className="fi-nemo">{nombre}</b>
            {nombre !== nodo.nombre && ` · ${nodo.nombre}`}
          </span>
          <span className="fi-tags">
            <span className={`badge ${CLASE_ROL(nodo, padre)}`}>{rolDelNodo(nodo, padre)}</span>
            {ute && <span className="badge b-blu">{ute}</span>}
            {nodo.empresaPropia && <span className="badge b-amb">Empresa del grupo</span>}
            <span className="sub num">
              <span className="sr">CIF </span>
              {nodo.cif}
            </span>
          </span>
        </span>
      </div>
      {nodo.hijos.length > 0 && (
        <ul aria-label={`Suministradores de ${nombre}`}>
          {nodo.hijos.map((h) => (
            <Nodo key={h.id} nodo={h} padre={nodo} raices={raices} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Suministradores({ s }: { s: Ficha["suministradores"] }) {
  const ps = principales(s.nodos);
  const nombreDeUte = nombreUte(s.nodos);
  const otras = s.nodos.filter((n) => !n.principal);
  const lista = (nodos: NodoSuministrador[]) =>
    nodos.map((n) => <Nodo key={n.id} nodo={n} padre={null} raices={s.nodos} />);
  return (
    <>
      <div className="fi-barra">
        <h2>
          Empresas del expediente{" "}
          <span className="badge b-gry num">{textoCuenta(contarEmpresas(s.nodos))}</span>
        </h2>
      </div>
      <div className="fi-aviso" role="note">
        <svg
          className="ic sm"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M5 11h14v10H5z M8 11V8a4 4 0 0 1 8 0v3 M12 15v2" />
        </svg>
        <span>
          <b>Solo lectura.</b> Las empresas del expediente se consultan aquí; para modificarlas
          utilice, por ahora, la aplicación de Access.
        </span>
      </div>
      <div className="fi-arbol">
        <div className="fi-org">
          <IconoEmpresa tipo="org" clase="org" />
          <span>Órgano de contratación{s.organo ? ` (${s.organo})` : ""}</span>
        </div>
        <div className="fi-raiz">
          {s.nodos.length === 0 ? (
            <p className="nul">Este expediente aún no tiene empresas.</p>
          ) : (
            <>
              {nombreDeUte ? (
                <section
                  className="fi-ute"
                  aria-label={`Unión temporal de empresas: ${ps.map(nombreVisible).join(", ")}`}
                >
                  <div className="fi-uh">
                    <IconoEmpresa tipo="ute" clase="ute" />
                    {nombreDeUte}
                  </div>
                  <ul className="fi-nivel" aria-label="Contratistas principales">
                    {lista(ps)}
                  </ul>
                </section>
              ) : (
                <ul className="fi-nivel" aria-label="Empresas del expediente">
                  {lista(s.nodos)}
                </ul>
              )}
              {nombreDeUte && otras.length > 0 && (
                <ul className="fi-nivel" aria-label="Participaciones de Telefónica">
                  {lista(otras)}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </>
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

export function FichaPestana({ ficha, pestana }: { ficha: Ficha; pestana: Pestana }) {
  switch (pestana) {
    case "general":
      return <Campos campos={ficha.general} />;
    case "fechas":
      return <Campos campos={ficha.fechas} />;
    case "entidades":
      return <Entidades e={ficha.entidades} />;
    case "suministradores":
      return <Suministradores s={ficha.suministradores} />;
    case "hitos":
      return <Hitos hitos={ficha.hitos} />;
    case "modificados":
      return <Modificados modificados={ficha.modificados} />;
  }
}
