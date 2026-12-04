import { describe, expect, it } from "vitest";
import { calcularInsights, type Pessoa } from "./insights-lead-score";
import type { Classe, Inscrito } from "./analise";

const pessoa = (n: number, classe: Classe, fat: string, veio: boolean, comprou: boolean): Pessoa => ({
  inscrito: { email: `p${n}@x.com`, nome: "P", whatsapp: null, classe, nota: 70, perfil: 70, comprometimento: 50, tipo: null,
    jaAluno: null, faturamento: fat, idade: null, tempoFormado: null, areaAtuacao: null, categoriaTicket: null, temProduto: false,
    produtos: null, checkinFeito: veio, d1: veio, d2: false, d3: false, ligou: false, resultadoLigacao: null, contatoConfirmou: null, extras: {} } as Inscrito,
  comprou, vendido: comprou ? 10000 : 0, coletado: comprou ? 4000 : 0,
});

describe("insights do lead score", () => {
  // 40 pessoas classe A (faturamento alto, 2 compram) e 40 classe D (faturamento baixo mas presentes, 10 compram).
  const pessoas = [
    ...Array.from({ length: 40 }, (_, n) => pessoa(n, "A", "Acima de R$ 40.000", false, n < 2)),
    ...Array.from({ length: 40 }, (_, n) => pessoa(100 + n, "D", "Menos de R$ 5.000,01", true, n < 10)),
  ];
  const ins = calcularInsights(pessoas);

  it("aponta o critério que separa compradores e o 80/20", () => {
    expect(ins.compradores).toBe(12);
    expect(ins.criterios[0].forca).toBe(20); // 25% x 5%
    expect(ins.criterios.map((c) => c.nome)).toContain("Presença no evento");
    const fat = ins.criterios.find((c) => c.nome === "Faturamento")!;
    expect(fat.melhor!.valor).toBe("Menos de R$ 5.000,01");
    expect(fat.oitentaVinte!.pctCompradores).toBeGreaterThanOrEqual(80);
  });

  it("acusa a inversão do score e os compradores de classe baixa", () => {
    expect(ins.inversoes[0]).toMatchObject({ melhor: "A", pior: "D" });
    expect(ins.classesBaixas.compradores).toBe(10);
    expect(ins.classesBaixas.pctColetado).toBeCloseTo(83.3, 1);
    expect(ins.frases.join(" ")).toContain("fora de ordem");
  });

  it("recomenda pontuar mais o faturamento baixo (compra muito com nota baixa) e menos o alto", () => {
    // A (faturamento alto) tem nota 80; D (baixo) nota 50; D compra 5× mais.
    const comNotas = pessoas.map((p) => ({ ...p, inscrito: { ...p.inscrito, nota: p.inscrito.classe === "A" ? 80 : 50 } }));
    const r = calcularInsights(comNotas).recomendacoes;
    expect(r.pontuarMais.map((x) => x.valor)).toContain("Menos de R$ 5.000,01");
    expect(r.pontuarMenos.map((x) => x.valor)).toContain("Acima de R$ 40.000");
    expect(r.criteriosFortes).toContain("Faturamento");
    expect(r.foraDoScore).toContain("Presença no evento");
    const ins2 = calcularInsights(comNotas);
    expect(ins2.emComum.find((c) => c.criterio === "Faturamento")!.valor).toBe("Menos de R$ 5.000,01");
    expect(ins2.maioresColetas.pessoas).toBe(3);
  });

  it("com poucos compradores avisa em vez de concluir", () => {
    const poucos = calcularInsights(pessoas.map((p, i) => ({ ...p, comprou: i === 0 })));
    expect(poucos.frases[0]).toContain("pouco para tirar conclusão");
  });
});
