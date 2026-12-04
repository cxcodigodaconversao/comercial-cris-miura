// ─────────────────────────────────────────────────────────────────────────
// Lead Score SUGERIDO — refaz a pontuação a partir das vendas reais.
//
// Para cada pergunta do formulário que entra no score (faturamento, tempo de
// formado, área, idade, aluno, prevenção, cadeira, acompanhante):
//   1. conversão real de cada resposta, "puxada" para a média quando a
//      amostra é pequena (suavização: (compras + K·média) / (inscritos + K)),
//      para 2 compras em 3 pessoas não virar a melhor resposta do evento;
//   2. peso da pergunta = diferença entre a melhor e a pior resposta (a
//      pergunta que mais separa comprador de não comprador pesa mais);
//   3. pontos da resposta = peso × posição dela entre a pior (0) e a
//      melhor (peso) — a soma das melhores respostas dá 100.
// Depois reclassifica todo mundo pelos mesmos cortes de posição do painel
// (A topo 15%, B 15–30%, C 30–50%, D 50–70%, E 70–90%, F últimos 10%; X
// continua sendo quem não respondeu) e compara com a classe atual.
//
// Presença fica de fora de propósito: o score serve para priorizar ANTES
// do evento, quando ainda não se sabe quem vem.
// ─────────────────────────────────────────────────────────────────────────

import type { Classe } from "./analise";
import { CRITERIOS, NO_SCORE, type Pessoa } from "./insights-lead-score";

const SEM = "Sem resposta";
const K = 10;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Nome do item em extras.pts (rubrica atual) para cada pergunta, e se é perfil (70%) ou comprometimento (30%). */
const ITEM_ATUAL: Record<string, [string, number]> = {
  Faturamento: ["Faturamento", 0.7],
  "Tempo de formado": ["Tempo de formado", 0.7],
  "Já é aluno": ["Já é aluno", 0.7],
  Idade: ["Idade", 0.7],
  "Área de atuação": ["Área", 0.7],
  "Sentimento sobre prevenção": ["Prevenção", 0.7],
  "Confirmou a cadeira": ["Cadeira", 0.3],
  Acompanhante: ["Acompanhante", 0.3],
};

function pontoAtual(p: Pessoa, pergunta: string): number | null {
  const item = ITEM_ATUAL[pergunta];
  const pts = p.inscrito.extras.pts as { perfil?: [string, number][]; comp?: [string, number][] } | undefined;
  if (!item || !pts) return null;
  const lista = item[1] === 0.7 ? pts.perfil : pts.comp;
  const achado = lista?.find(([nome]) => nome === item[0]);
  return achado && typeof achado[1] === "number" ? achado[1] * item[1] : null;
}

export type RespostaSugerida = {
  valor: string;
  inscritos: number;
  compradores: number;
  conversao: number;
  ptsAtual: number | null;   // média dos pontos que a regra atual dá (já com o peso 70/30)
  ptsSugerido: number;
};
export type PerguntaSugerida = { pergunta: string; peso: number; pesoAtual: number | null; respostas: RespostaSugerida[] };

export type LinhaComparacao = {
  classe: Classe;
  atual: { n: number; compradores: number; conversao: number; coletado: number };
  sugerido: { n: number; compradores: number; conversao: number; coletado: number };
};

export type CompradorReclassificado = {
  nome: string;
  email: string;
  coletado: number;
  classeAtual: Classe;
  notaAtual: number | null;
  classeSugerida: Classe;
  notaSugerida: number;
  /** Respostas em que a regra atual deu poucos pontos mas a sugerida dá muitos. */
  motivos: string[];
};

export type ScoreSugerido = {
  respondentes: number;
  compradores: number;
  regras: PerguntaSugerida[];
  perfilA: string[];
  comparacao: LinhaComparacao[];
  topo: { atual: number; sugerido: number; pctCompradoresAtual: number; pctCompradoresSugerido: number };
  compradoresBaixos: CompradorReclassificado[];
  sobemParaTopo: number;
};

const CLASSES_POS: Classe[] = ["A", "B", "C", "D", "E", "F"];
const CORTES = [0.15, 0.3, 0.5, 0.7, 0.9];
const classePorPosicao = (i: number, n: number): Classe => {
  const p = i / n;
  const k = CORTES.findIndex((c) => p < c);
  return CLASSES_POS[k === -1 ? 5 : k];
};

export function calcularScoreSugerido(pessoas: Pessoa[]): ScoreSugerido | null {
  const resp = pessoas.filter((p) => p.inscrito.classe !== "X");
  const compradores = resp.filter((p) => p.comprou);
  if (resp.length < 30 || compradores.length < 5) return null;
  const media = compradores.length / resp.length;

  // 1–2. Conversão suavizada por resposta e peso de cada pergunta.
  const brutas = CRITERIOS.filter((c) => NO_SCORE.has(c.nome)).flatMap((c) => {
    const grupos = new Map<string, Pessoa[]>();
    for (const p of resp) {
      const v = c.ler(p.inscrito);
      grupos.set(v, [...(grupos.get(v) ?? []), p]);
    }
    if ([...grupos.keys()].filter((v) => v !== SEM).length < 2) return [];
    const respostas = [...grupos.entries()].map(([valor, g]) => {
      const comp = g.filter((p) => p.comprou).length;
      const atuais = g.map((p) => pontoAtual(p, c.nome)).filter((x): x is number => x != null);
      return {
        valor,
        inscritos: g.length,
        compradores: comp,
        conversao: pct(comp, g.length),
        suave: (comp + K * media) / (g.length + K),
        ptsAtual: atuais.length ? r1(atuais.reduce((a, b) => a + b, 0) / atuais.length) : null,
      };
    });
    const max = Math.max(...respostas.map((x) => x.suave));
    const min = Math.min(...respostas.map((x) => x.suave));
    return [{ pergunta: c.nome, ler: c.ler, spread: max - min, min, respostas }];
  });
  const somaSpread = brutas.reduce((a, b) => a + b.spread, 0);
  if (!brutas.length || somaSpread <= 0) return null;

  // 3. Pontos: a melhor resposta de cada pergunta vale o peso dela; soma = 100.
  const regras: (PerguntaSugerida & { ler: (i: Pessoa["inscrito"]) => string })[] = brutas
    .map((b) => {
      const peso = (100 * b.spread) / somaSpread;
      const atuais = b.respostas.map((x) => x.ptsAtual).filter((x): x is number => x != null);
      return {
        pergunta: b.pergunta,
        ler: b.ler,
        peso: r1(peso),
        pesoAtual: atuais.length ? r1(Math.max(...atuais)) : null,
        respostas: b.respostas
          .map(({ suave, ...x }) => ({ ...x, ptsSugerido: b.spread > 0 ? r1((peso * (suave - b.min)) / b.spread) : 0 }))
          .sort((a, b2) => b2.ptsSugerido - a.ptsSugerido),
      };
    })
    .sort((a, b) => b.peso - a.peso);

  const notaSugerida = (p: Pessoa) =>
    r1(regras.reduce((t, r) => t + (r.respostas.find((x) => x.valor === r.ler(p.inscrito))?.ptsSugerido ?? 0), 0));

  // Reclassificação: mesma regra de posição do painel. Empate desempata pela nota atual.
  const ordenados = resp
    .map((p) => ({ p, nota: notaSugerida(p) }))
    .sort((a, b) => b.nota - a.nota || (b.p.inscrito.nota ?? 0) - (a.p.inscrito.nota ?? 0));
  const nova = new Map<Pessoa, { classe: Classe; nota: number }>();
  ordenados.forEach(({ p, nota }, i) => nova.set(p, { classe: classePorPosicao(i, ordenados.length), nota }));

  const resumo = (l: Pessoa[]) => {
    const c = l.filter((p) => p.comprou);
    return { n: l.length, compradores: c.length, conversao: pct(c.length, l.length), coletado: c.reduce((a, p) => a + p.coletado, 0) };
  };
  const classesAtuais: Classe[] = ["AA", "A", "B", "C", "D", "E", "F"];
  const comparacao: LinhaComparacao[] = classesAtuais.map((classe) => ({
    classe,
    atual: resumo(resp.filter((p) => p.inscrito.classe === classe)),
    sugerido: resumo(resp.filter((p) => nova.get(p)!.classe === classe)),
  })).filter((l) => l.classe !== "AA" || l.atual.n > 0);

  // Topo = os 30% de cima (atual: AA+A+B; sugerido: A+B).
  const topoAtual = resp.filter((p) => ["AA", "A", "B"].includes(p.inscrito.classe));
  const topoSug = resp.filter((p) => ["A", "B"].includes(nova.get(p)!.classe));
  const topo = {
    atual: resumo(topoAtual).conversao,
    sugerido: resumo(topoSug).conversao,
    pctCompradoresAtual: pct(topoAtual.filter((p) => p.comprou).length, compradores.length),
    pctCompradoresSugerido: pct(topoSug.filter((p) => p.comprou).length, compradores.length),
  };

  const baixas: Classe[] = ["D", "E", "F"];
  const compradoresBaixos = compradores
    .filter((p) => baixas.includes(p.inscrito.classe))
    .map((p) => {
      const n = nova.get(p)!;
      const motivos = regras
        .map((r) => {
          const valor = r.ler(p.inscrito);
          const x = r.respostas.find((y) => y.valor === valor);
          const atual = pontoAtual(p, r.pergunta);
          if (!x || atual == null || r.pesoAtual == null || r.pesoAtual === 0) return null;
          const fracAtual = atual / r.pesoAtual;
          const fracSug = r.peso > 0 ? x.ptsSugerido / r.peso : 0;
          return fracSug - fracAtual >= 0.3 ? { txt: `${r.pergunta} “${valor}”`, d: fracSug - fracAtual } : null;
        })
        .filter((m): m is { txt: string; d: number } => m != null)
        .sort((a, b) => b.d - a.d)
        .slice(0, 3)
        .map((m) => m.txt);
      return {
        nome: p.inscrito.nome,
        email: p.inscrito.email,
        coletado: p.coletado,
        classeAtual: p.inscrito.classe,
        notaAtual: p.inscrito.nota,
        classeSugerida: n.classe,
        notaSugerida: n.nota,
        motivos,
      };
    })
    .sort((a, b) => b.coletado - a.coletado);

  const perfilA = regras
    .filter((r) => r.peso >= 5)
    .map((r) => {
      const boas = r.respostas.filter((x) => x.valor !== SEM && x.ptsSugerido >= r.peso * 0.7).map((x) => `“${x.valor}”`);
      return boas.length ? `${r.pergunta}: ${boas.join(" ou ")}` : null;
    })
    .filter((x): x is string => x != null);

  return {
    respondentes: resp.length,
    compradores: compradores.length,
    regras: regras.map(({ ler: _ler, ...r }) => r),
    perfilA,
    comparacao,
    topo,
    compradoresBaixos,
    sobemParaTopo: compradoresBaixos.filter((c) => c.classeSugerida === "A" || c.classeSugerida === "B").length,
  };
}
