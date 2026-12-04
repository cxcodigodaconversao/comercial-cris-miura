import { describe, expect, it } from "vitest";
import { calcularScoreSugerido } from "./score-sugerido";
import type { Pessoa } from "./insights-lead-score";
import type { Classe, Inscrito } from "./analise";

// Regra atual dá 25 pts a quem fatura alto e 0 a quem fatura baixo; tempo de formado não importa pra venda.
// Nas vendas reais quem fatura BAIXO e é formado há mais de 10 anos compra.
const p = (n: number, classe: Classe, fat: string, tempo: string, comprou: boolean): Pessoa => ({
  inscrito: { email: `p${n}@x.com`, nome: "P" + n, whatsapp: null, classe, nota: classe === "A" ? 85 : 40, perfil: null, comprometimento: null,
    tipo: null, jaAluno: null, faturamento: fat, idade: null, tempoFormado: tempo, areaAtuacao: null, categoriaTicket: null, temProduto: false,
    produtos: null, checkinFeito: false, d1: false, d2: false, d3: false, ligou: false, resultadoLigacao: null, contatoConfirmou: null,
    extras: { pts: { perfil: [["Faturamento", fat === "Alto" ? 25 : 0], ["Tempo de formado", tempo === "+10" ? 20 : 3]], comp: [] } } } as Inscrito,
  comprou, vendido: comprou ? 10000 : 0, coletado: comprou ? 5000 : 0,
});

describe("lead score sugerido", () => {
  const pessoas = [
    ...Array.from({ length: 50 }, (_, n) => p(n, "A", "Alto", n % 2 ? "+10" : "2", n < 2)),
    ...Array.from({ length: 50 }, (_, n) => p(100 + n, "E", "Baixo", n % 2 ? "+10" : "2", n % 2 === 1 && n < 30)),
  ];
  const sg = calcularScoreSugerido(pessoas)!;

  it("inverte os pontos do faturamento e dá peso ao tempo de formado", () => {
    const fat = sg.regras.find((r) => r.pergunta === "Faturamento")!;
    expect(fat.respostas[0].valor).toBe("Baixo");
    expect(fat.respostas.find((x) => x.valor === "Alto")!.ptsAtual).toBe(17.5); // 25 × 0,7
    const tempo = sg.regras.find((r) => r.pergunta === "Tempo de formado")!;
    expect(tempo.respostas[0].valor).toBe("+10");
    expect(Math.round(sg.regras.reduce((t, r) => t + r.peso, 0))).toBe(100);
  });

  it("sobe os compradores de classe baixa e melhora a conversão do topo", () => {
    expect(sg.compradoresBaixos).toHaveLength(15);
    expect(sg.compradoresBaixos[0].classeSugerida).toBe("A");
    expect(sg.compradoresBaixos[0].motivos[0]).toContain("Faturamento");
    expect(sg.sobemParaTopo).toBe(15);
    expect(sg.topo.sugerido).toBeGreaterThan(sg.topo.atual);
  });

  it("não sugere nada com poucos compradores", () => {
    expect(calcularScoreSugerido(pessoas.map((x) => ({ ...x, comprou: false })))).toBeNull();
  });
});
