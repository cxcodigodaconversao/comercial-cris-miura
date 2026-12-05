import { describe, expect, it } from "vitest";
import { chaveTelefone, gerarHtmlRelatorio, montarRelatorio } from "./relatorio-vendas-score";
import type { InscritoDoEvento } from "./relatorio-vendas-score";
import type { Venda } from "./types";

const insc = (eventoId: string, email: string, classe: InscritoDoEvento["classe"], whatsapp: string | null = null): InscritoDoEvento =>
  ({ eventoId, email, nome: email, whatsapp, classe, nota: 80, perfil: null, comprometimento: null, tipo: null, jaAluno: null,
     faturamento: null, idade: null, tempoFormado: null, areaAtuacao: null, categoriaTicket: null, temProduto: false, produtos: null,
     checkinFeito: true, d1: true, d2: false, d3: false, ligou: false, resultadoLigacao: null, contatoConfirmou: null, extras: {} });

const venda = (id: string, eventoId: string, email: string | null, valor: number, telefone: string | null = null): Venda =>
  ({ id, eventoId, usuarioId: "u", closerNome: "Ana", emailCloser: "", cliente: "Cliente <b>", email, telefone, cpf: null, cep: null,
     leadId: null, dataVenda: "2026-11-13", produto: "Mentoria", produtoId: null, valor, recebido: valor / 2, faixa: null, faixaLabel: null,
     cadeira: false, valorCadeira: 0, completo: false, restante: 0, negociacao: null, observacao: null, pts: 0, pontosDetalhe: [],
     contrato: null, contratoEm: null, criadoEm: "2026-11-13T12:00:00Z" });

describe("relatório vendas × lead score", () => {
  it("normaliza telefone para DDD + 8 dígitos", () => {
    expect(chaveTelefone("+55 (21) 99876-5432")).toBe("2198765432");
    expect(chaveTelefone("21 9876-5432")).toBe("2198765432");
    expect(chaveTelefone("123")).toBeNull();
  });

  it("casa por e-mail, depois telefone, e calcula conversão por classe", () => {
    const eventos = [{ id: "e1", nome: "IMA BSB", dataInicio: "2026-11-12" }, { id: "e2", nome: "Sem base", dataInicio: "2026-10-01" }];
    const inscritos = [
      insc("e1", "a@x.com", "A"), insc("e1", "b@x.com", "A", "21998765432"), insc("e1", "c@x.com", "C"), insc("e1", "d@x.com", "C"),
      insc("e2", "z@x.com", "A"), // outro evento, não pode casar com venda do e1
    ];
    inscritos.pop();
    const vendas = [
      venda("1", "e1", " A@X.com ", 1000),
      venda("2", "e1", "a@x.com", 500),               // mesma pessoa, 2ª venda
      venda("3", "e1", "outro@x.com", 300, "(21) 99876-5432"), // casa pelo telefone com b
      venda("4", "e1", "ninguem@x.com", 200),
      venda("5", "e2", "q@x.com", 100),
    ];
    const rel = montarRelatorio(eventos, inscritos, vendas);
    const e1 = rel.eventos.find((r) => r.evento.id === "e1")!;
    expect(e1.totalVendas).toBe(4);
    expect(e1.vendasForaDaBase).toBe(1);
    const a = e1.porClasse.find((c) => c.classe === "A")!;
    expect(a).toMatchObject({ inscritos: 2, compradores: 2, conversao: 100, vendas: 3, volume: 1800, coletado: 900 });
    expect(e1.coletado).toBe(1000);
    expect(e1.porClasse.find((c) => c.classe === "C")!.conversao).toBe(0);
    expect(e1.vendas.find((v) => v.venda.id === "3")!.casouPor).toBe("telefone");
    // Total só soma eventos com lead score: o e2 (sem inscritos) fica de fora.
    expect(rel.total.totalVendas).toBe(4);
    expect(rel.eventos).toHaveLength(2);

    const html = gerarHtmlRelatorio(rel, new Date("2026-12-04T18:00:00Z"));
    expect(html).toContain("Cliente &lt;b&gt;");
    expect(html).not.toContain("Cliente <b>");
    expect(html).not.toContain("Maior conversão"); // classes com < 5 inscritos não viram destaque
  });
});

import { porGenero } from "./relatorio-vendas-score";
describe("homens x mulheres", () => {
  it("conta conversão e pagamento integral por gênero", () => {
    const pessoa = (genero: string | undefined, comprou: boolean, vendido = 0, coletado = 0, presente = true) => ({
      inscrito: { extras: genero ? { genero } : {}, checkinFeito: presente, d1: false, d2: false, d3: false } as never,
      comprou,
      vendido,
      coletado,
    });
    const l = porGenero([
      pessoa("Feminino", true, 35964, 35964),
      pessoa("Feminino", false),
      pessoa("Masculino", true, 35964, 2997),
      pessoa("Masculino", false, 0, 0, false),
      pessoa(undefined, false),
    ]);
    expect(l.map((x) => x.nome)).toEqual(["Mulheres", "Homens", "Sem resposta"]);
    expect(l[0]).toMatchObject({ inscritos: 2, compradores: 1, convPresentes: 50, integral: 1 });
    expect(l[1]).toMatchObject({ inscritos: 2, presentes: 1, convPresentes: 100, integral: 0, coletado: 2997 });
  });
});
