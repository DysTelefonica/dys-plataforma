import { Fragment, type ReactNode } from "react";

/** Names and values of a record, as stored: text, with its line breaks. */
export function Campos({ campos }: { campos: [nombre: string, valor: ReactNode][] }) {
  return (
    <dl className="sol-kv sol-texto">
      {campos.map(([nombre, valor]) => (
        <Fragment key={nombre}>
          <dt>{nombre}</dt>
          <dd>{valor}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
