import { describe, expect, it } from "vitest";
import { dadosDaCompra } from "./pre-venda";

const base = {
  email: "ana@x.com",
  nome: "Ana Souza",
  whatsapp: "5531999998888",
  classe: "AA",
  nota: 92,
  extras: {
    pesquisa: [{ pergunta: "Região - Cidade/Estado", resposta: "Belo Horizonte - MG" }],
  },
} as never;

describe("dados da compra a partir da ficha", () => {
  it("puxa nome, e-mail, telefone sem 55 e resumo", () => {
    const d = dadosDaCompra(base);
    expect(d.nome).toBe("Ana Souza");
    expect(d.email).toBe("ana@x.com");
    expect(d.telefone).toBe("31999998888");
    expect(d.resumo).toBe("Lead Score AA (92) · Belo Horizonte - MG");
  });
  it("não leva e-mail provisório e prefere telefone digitado, CPF e CEP dos extras", () => {
    const d = dadosDaCompra({
      email: "sem-email.ana@mentorialegacy.local",
      nome: "Ana",
      whatsapp: null,
      classe: "X",
      nota: null,
      extras: { telefone: "(31) 9999-8888", cpf: "123.456.789-00", cep: "30000-000" },
    } as never);
    expect(d.email).toBe("");
    expect(d.telefone).toBe("(31) 9999-8888");
    expect(d.cpf).toBe("123.456.789-00");
    expect(d.cep).toBe("30000-000");
    expect(d.resumo).toBe("");
  });
});
