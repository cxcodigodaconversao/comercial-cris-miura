// ─────────────────────────────────────────────────────────────────────────
// Respostas abertas do formulário (as dores reais que a pessoa escreveu):
//   · "Qual a maior barreira…"  → extras.barreira
//   · "O que mais te confunde…" → extras.mais_confuso
//
// Classifica cada resposta INTEIRA em temas de sentido (não palavra solta):
// cada tema é um conjunto de expressões que indicam aquela dor, pensado a
// partir do avatar da Mentoria DSD (dores de negócio) e das respostas reais
// dos eventos (dores clínicas). Uma resposta pode cair em mais de um tema.
// A tela sempre mostra a FRASE COMPLETA, para a leitura humana conferir.
//
// É regra por expressão, sem IA: serve de mapa. A leitura fina, frase por
// frase, é feita fora do app (o HTML leva as respostas embutidas).
// ─────────────────────────────────────────────────────────────────────────

import type { Pessoa } from "./insights-lead-score";

export const PERGUNTAS_ABERTAS: { chave: string; titulo: string }[] = [
  { chave: "barreira", titulo: "Maior barreira / dificuldade" },
  { chave: "mais_confuso", titulo: "O que mais confunde" },
];

export type DefTema = { id: string; nome: string; grupo: "Negócio (dores do avatar)" | "Clínica"; re: RegExp };

// Os padrões rodam no texto SEM acento e em minúsculas.
export const TEMAS: DefTema[] = [
  { id: "cobrar", grupo: "Negócio (dores do avatar)", nome: "Cobrar alto e fechar o tratamento",
    re: /\b(cobr\w*|valor\w*|preco\w*|precific\w*|orcament\w*|fech\w*|vend\w*|ticket|caro|custo\w*|pag(ar|amento|am|a)\b|investimento|aceit\w* (o |do )?(tratamento|plano)|financeir\w*)/ },
  { id: "captar", grupo: "Negócio (dores do avatar)", nome: "Falta de pacientes / captação",
    re: /(captac|captar|indicac(ao|oes) de paciente|receber indicac|poucos pacientes|falta de paciente|atrair|marketing|divulg|redes sociais|instagram|agenda (vazia|fraca)|novos pacientes|pacientes particulares)/ },
  { id: "gestao", grupo: "Negócio (dores do avatar)", nome: "Gestão, tempo e consultório",
    re: /(gestao|administrar (o |a |meu |minha )?(consultorio|clinica|tempo|agenda)|falta de tempo|pouco tempo|organizac|secretari|funcionari|clinica propria|lucr)/ },
  { id: "convenio", grupo: "Negócio (dores do avatar)", nome: "Depender de convênio",
    re: /(convenio|plano odontologico|planos odontologicos)/ },
  { id: "adesao", grupo: "Clínica", nome: "Adesão e colaboração do paciente / manutenção",
    re: /(colabor|cooper|adesa|aderi|ades[aã]o|manutenc|retorn|voltar|volte|compromet|disciplin|higien|motiv|conscientiz|entender|entenda|cuidados continuos|controle|fideliz|envolv|acredit|depende\w* (muito )?(dele|dela|da|do) paciente|dependem do paciente|(reacao|resposta) do paciente|^o paciente$|paciente (nao|que nao) (faz|volta|liga|cuida|segue))/ },
  { id: "graves", grupo: "Clínica", nome: "Casos graves, perda óssea e cirurgia",
    re: /(grave|sever|complex|furca|mobilidade|peri ?-?implant|periimplant|cirurg|regenera|enxert|perda ossea|perda de osso|ossea|osso|bolsa|salvar (o |os )?dente|manter (o |os )?dente|perd\w* (o |os )?dente|recuperar (o |os )?dente|salvar|manter o elemento|preserva|conservar|exodont|extra(ir|cao)|tecido osse|osse)/ },
  { id: "diagnostico", grupo: "Clínica", nome: "Diagnóstico, sondagem e plano de tratamento",
    re: /(diagnost|prognost|sondag|sondar|periograma|periodontograma|planejamento|etapas|conduta|por onde|periodicidade|radiograf|identific|classific|plano de tratamento|protocolo|sistemic|estadiamento|avaliac|oclus|fisiolog|infecc)/ },
  { id: "medicacao", grupo: "Clínica", nome: "Medicação e prescrição",
    re: /(medica|antibiot|prescr|farmac|antissept|clorexid|remedio)/ },
  { id: "inseguranca", grupo: "Clínica", nome: "Falta de conhecimento / insegurança",
    re: /(conhecimento|insegur|seguranca|segura\b|seguro\b|confianc|medo|nao sei|atualiz|aprender|estud|como tratar|forma certa|assust|duvida|capacit|pratica)/ },
  { id: "resultado", grupo: "Clínica", nome: "Previsibilidade e resultado do tratamento",
    re: /(previsib|avanc|evolu|ineficien|enxugando gelo|bem sucedid|nao e satisfatoria|recorr|recidiv|proserva|pos tratamento|pos-tratamento|resultado|sucesso|estabiliz|interromper|conduc|conduzir|escolha (de|do) tratamento|frentes de tratamento|quando indicar|limite)/ },
  { id: "dor", grupo: "Clínica", nome: "Dor, raspagem e instrumentação",
    re: /(doloros|\bdor\b|\bdores\b|anestes|sensibil|raspag|ultrassom|instrument|curet)/ },
];

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Respostas como ".", "não", "nenhuma", "nada" não dizem nada. */
export function respostaUtil(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  const so = semAcento(t.toLowerCase()).replace(/[^a-z ]/g, "").trim();
  if (so.replace(/ /g, "").length < 3) return null;
  if (/^(nao vejo|nao acho|nao tenho dificuldade|nao tenho duvida)/.test(so)) return null;
  if (/^(nao|nenhum|nenhuma|nada|nao sei|nao tenho|nao penso|sem duvida|sem duvidas|tudo|ok)$/.test(so)) return null;
  return t;
}

export function temasDe(texto: string): string[] {
  const t = semAcento(texto.toLowerCase());
  return TEMAS.filter((x) => x.re.test(t)).map((x) => x.id);
}

export type Frase = { texto: string; pergunta: string; comprou: boolean; classe: string; coletado: number };

export type TemaAnalisado = {
  id: string;
  nome: string;
  grupo: string;
  pessoas: number;
  compradores: number;
  conversao: number;
  lift: number;
  coletado: number;
  frasesCompradores: Frase[];
  frasesOutros: Frase[]; // amostra de quem não comprou, para comparar o tom
};

export type Abertas = {
  responderam: number;
  compradores: number;
  conversaoMedia: number;
  temas: TemaAnalisado[];
  semTema: { pessoas: number; compradores: number; conversao: number; frases: Frase[] };
  detalhadas: { pessoas: number; conversao: number };
  curtas: { pessoas: number; conversao: number };
  /** Frases completas de cada comprador, do maior coletado ao menor. */
  porComprador: { classe: string; coletado: number; respostas: Record<string, string>; temas: string[] }[];
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export function analisarAbertas(pessoas: Pessoa[]): Abertas | null {
  const comResposta = pessoas
    .map((p) => {
      const respostas = PERGUNTAS_ABERTAS.map((q) => ({ q, texto: respostaUtil(p.inscrito.extras[q.chave]) })).filter(
        (x): x is { q: (typeof PERGUNTAS_ABERTAS)[number]; texto: string } => x.texto != null
      );
      const temas = [...new Set(respostas.flatMap((r) => temasDe(r.texto)))];
      return { p, respostas, temas };
    })
    .filter((x) => x.respostas.length);
  if (comResposta.length < 20) return null;

  const compradores = comResposta.filter((x) => x.p.comprou);
  const media = pct(compradores.length, comResposta.length);
  const frase = (x: (typeof comResposta)[number], filtro?: string): Frase[] =>
    x.respostas
      .filter((r) => !filtro || temasDe(r.texto).includes(filtro))
      .map((r) => ({ texto: r.texto, pergunta: r.q.titulo, comprou: x.p.comprou, classe: x.p.inscrito.classe, coletado: x.p.coletado }));

  const temas: TemaAnalisado[] = TEMAS.map((t) => {
    const g = comResposta.filter((x) => x.temas.includes(t.id));
    const c = g.filter((x) => x.p.comprou);
    const conversao = pct(c.length, g.length);
    return {
      id: t.id,
      nome: t.nome,
      grupo: t.grupo,
      pessoas: g.length,
      compradores: c.length,
      conversao,
      lift: media > 0 ? Math.round((conversao / media) * 10) / 10 : 0,
      coletado: c.reduce((a, x) => a + x.p.coletado, 0),
      frasesCompradores: [...c].sort((a, b) => b.p.coletado - a.p.coletado).flatMap((x) => frase(x, t.id)),
      frasesOutros: g.filter((x) => !x.p.comprou).slice(0, 8).flatMap((x) => frase(x, t.id)),
    };
  })
    .filter((t) => t.pessoas > 0)
    .sort((a, b) => b.conversao - a.conversao);

  const sem = comResposta.filter((x) => !x.temas.length);
  const letras = (v: unknown) => (typeof v === "string" ? v.replace(/[^\p{L}]/gu, "").length : 0);
  const det = comResposta.filter((x) => PERGUNTAS_ABERTAS.every((q) => letras(x.p.inscrito.extras[q.chave]) >= 25));
  const cur = comResposta.filter((x) => !det.includes(x));
  const conv = (l: typeof comResposta) => ({ pessoas: l.length, conversao: pct(l.filter((x) => x.p.comprou).length, l.length) });
  const nomeTema = new Map(TEMAS.map((t) => [t.id, t.nome]));

  return {
    responderam: comResposta.length,
    compradores: compradores.length,
    conversaoMedia: media,
    temas,
    semTema: {
      ...conv(sem),
      compradores: sem.filter((x) => x.p.comprou).length,
      frases: sem.filter((x) => x.p.comprou).flatMap((x) => frase(x)),
    },
    detalhadas: conv(det),
    curtas: conv(cur),
    porComprador: [...compradores]
      .sort((a, b) => b.p.coletado - a.p.coletado)
      .map((x) => ({
        classe: x.p.inscrito.classe,
        coletado: x.p.coletado,
        respostas: Object.fromEntries(x.respostas.map((r) => [r.q.titulo, r.texto])),
        temas: x.temas.map((id) => nomeTema.get(id)!),
      })),
  };
}
