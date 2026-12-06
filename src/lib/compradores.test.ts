import { describe, expect, it } from "vitest";
import { normalizarLinha } from "./analise";
import { compradoresPorParticipante } from "./participantes";

const p = (email: string, nome: string, whatsapp: string | null = null) =>
  normalizarLinha({ email, nome, whatsapp })!;
const v = (cliente: string, email: string | null, telefone: string | null) => ({ cliente, email, telefone });

describe("compradoresPorParticipante", () => {
  const base = [
    p("eudo@x.com", "Eudo Ferreira Lima", "5534991112222"),
    p("ana@x.com", "Ana Souza"),
    p("ana2@x.com", "Ana Souza"),
    p("bia@x.com", "Bia Torres", "34988887777"),
  ];
  it("casa por e-mail, telefone e nome único", () => {
    const m = compradoresPorParticipante(base, [
      v("Eudo", "outro@gmail.com", "(34) 99111-2222"), // telefone
      v("Bia", " BIA@X.COM ", null), // e-mail
      v("eudo ferreira lima", null, null), // nome
      v("Ana Souza", null, null), // nome repetido: não casa
      v("Fulano", null, null),
    ]);
    expect(m.get("eudo@x.com")?.length).toBe(2);
    expect(m.get("bia@x.com")?.length).toBe(1);
    expect(m.has("ana@x.com")).toBe(false);
    expect(m.size).toBe(2);
  });
});

import { negociacaoDe, preservarCloserManual } from "./participantes";

describe("negociação", () => {
  it("lê o status e sobrevive à troca do painel", () => {
    const neg = { status: "Em negociação", atendente: "Bruna", detalhe: "Entrada 2 mil", por: "Everton", em: null };
    expect(negociacaoDe({ extras: { negociacao: neg } })).toMatchObject({ status: "Em negociação", atendente: "Bruna", detalhe: "Entrada 2 mil" });
    expect(negociacaoDe({ extras: { negociacao: { status: "Comprou" } } })).toBeNull();
    const [n] = preservarCloserManual([{ email: "a@x", extras: { nota: 1 } }], [{ email: "a@x", extras: { negociacao: neg } }]);
    expect(n.extras).toMatchObject({ nota: 1, negociacao: neg });
  });
});
