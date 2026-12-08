import { describe, expect, it } from "vitest";
import { linhasClint, linhasDetalhesClint, tagClasse, telefoneClint } from "./exportar-clint";
import type { Inscrito } from "./analise";

const base = (p: Partial<Inscrito>): Inscrito => ({
  email: "a@x.com", nome: "A", whatsapp: null, classe: "X", nota: null, perfil: null, comprometimento: null,
  tipo: null, jaAluno: null, faturamento: null, idade: null, tempoFormado: null, areaAtuacao: null,
  categoriaTicket: null, temProduto: false, produtos: null, checkinFeito: false, d1: false, d2: false, d3: false,
  ligou: false, resultadoLigacao: null, contatoConfirmou: null, extras: {}, ...p,
});

describe("exportar-clint", () => {
  it("telefone com 55", () => {
    expect(telefoneClint("(21) 99876-5432")).toBe("5521998765432");
    expect(telefoneClint("5521998765432")).toBe("5521998765432");
    expect(telefoneClint(null)).toBe("");
  });
  it("tag da classe", () => {
    expect(tagClasse("B")).toBe("Lead Score B");
    expect(tagClasse("X")).toBe("Lead Score X - sem formulário");
  });
  it("todos os leads, ordenados por classe, com Comprou", () => {
    const l = linhasClint(
      [
        base({ email: "x@x.com", nome: "Xis" }),
        base({ email: "B@x.com", nome: "Bê", classe: "B", nota: 60, whatsapp: "21 99999-0000" }),
        base({ email: "a@x.com", nome: "Ana", classe: "A", nota: 90, extras: { telefone: "11988887777" } }),
      ],
      new Set(["b@x.com"])
    );
    expect(l.map((r) => r.Nome)).toEqual(["Ana", "Bê", "Xis"]);
    expect(l[0]).toEqual({ Nome: "Ana", "E-mail": "a@x.com", Telefone: "5511988887777", Tags: "Lead Score A" });
    expect(l[1].Tags).toBe("Lead Score B, Comprou");
    const d = linhasDetalhesClint([base({ classe: "A", d2: true })]);
    expect(d[0]["Tipo de venda"]).toBe("Valor integral");
    expect(d[0]["Foi ao evento"]).toBe("Sim");
  });
});
