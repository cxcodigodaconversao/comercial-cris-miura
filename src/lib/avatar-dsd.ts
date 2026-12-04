// ─────────────────────────────────────────────────────────────────────────
// Avatar da Mentoria DSD — quem REALMENTE comprou a mentoria (168 alunas
// matriculadas; texto completo em /mnt/project-files/mentoria-dsd/avatar-mentoria-dsd.md):
//   mulher, mais de 45 anos, fatura mais de R$ 7.500/mês, consultório próprio
//   ou dividido, fatura menos de R$ 5.000 com perio, não atende convênio.
//   Dor principal: cobrar alto e fechar o tratamento. Desejo: multiplicar
//   o faturamento.
//
// Compara os inscritos e compradores de cada evento com esse avatar, nos
// critérios que o formulário do evento pergunta. Os que o formulário NÃO
// pergunta aparecem como "não perguntado" — são o que falta coletar.
// ─────────────────────────────────────────────────────────────────────────

import { CLASSES, type Classe, type Inscrito } from "./analise";
import type { Pessoa } from "./insights-lead-score";
import { respostaUtil, temasDe } from "./respostas-abertas";

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** true / false / null (sem dado). */
type Teste = (i: Inscrito) => boolean | null;

export function ehMulher(i: Inscrito): boolean | null {
  const g = i.extras.genero ?? i.extras.genero_inferido;
  if (typeof g !== "string" || !g.trim()) return null;
  const s = semAcento(g);
  if (s.startsWith("f") || s.includes("mulher")) return true;
  if (s.startsWith("m") || s.includes("homem")) return false;
  return null;
}

export function maisDe45(i: Inscrito): boolean | null {
  if (!i.idade) return null;
  const s = semAcento(i.idade);
  const n = s.match(/\d+/g)?.map(Number) ?? [];
  if (!n.length) return null;
  if (s.includes("acima") || s.includes("mais de")) return n[0] >= 45;
  if (s.includes("menos") || s.includes("ate")) return false;
  return n[0] >= 46;
}

export function faturaMaisDe7500(i: Inscrito): boolean | null {
  if (!i.faturamento) return null;
  const s = semAcento(i.faturamento);
  if (s.includes("desempreg")) return false;
  const n = (s.replace(/\./g, "").match(/\d+/g) ?? []).map(Number);
  if (!n.length) return null;
  if (s.startsWith("menos") || s.includes("ate ")) return n[0] > 7500 && !s.startsWith("menos");
  if (s.includes("acima") || s.includes("mais de")) return n[0] >= 7500;
  return n[0] >= 7501;
}

const TEMAS_AVATAR = new Set(["cobrar", "captar", "gestao", "convenio"]);
export function dorDeNegocio(i: Inscrito): boolean | null {
  const textos = ["barreira", "mais_confuso"].map((k) => respostaUtil(i.extras[k])).filter((t): t is string => !!t);
  if (!textos.length) return null;
  return textos.some((t) => temasDe(t).some((id) => TEMAS_AVATAR.has(id)));
}

export const CRITERIOS_AVATAR: { nome: string; alunas: string; teste: Teste }[] = [
  { nome: "Mulher", alunas: "83%", teste: ehMulher },
  { nome: "Mais de 45 anos", alunas: "76%", teste: maisDe45 },
  { nome: "Fatura mais de R$ 7.500/mês", alunas: "70%", teste: faturaMaisDe7500 },
  { nome: "Dor de negócio (cobrar, captar, gestão, convênio) nas respostas abertas", alunas: "≈49% cobrar/fechar", teste: dorDeNegocio },
];

export const NAO_PERGUNTADOS = [
  "Consultório próprio ou dividido (83% das alunas)",
  "Faturamento só com perio abaixo de R$ 5.000 (71%)",
  "Não atende convênio (71%)",
  "Disposição para mudar o atendimento, nota 10 (78%)",
  "Desejo / sonho (80% querem multiplicar o faturamento)",
  "O que limita o crescimento: autoconfiança para cobrar (43%) x captação (42%)",
];

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export type LinhaAvatar = {
  nome: string;
  alunas: string;
  comDado: number;
  pctBase: number;        // dos inscritos com dado, quantos batem
  pctCompradores: number; // dos compradores com dado, quantos batem
  convBate: number;
  convNaoBate: number;
  coletadoBate: number;
};

export type Avatar = {
  criterios: LinhaAvatar[];
  /** Quantos dos 3 critérios do perfil (mulher, 45+, fatura >7.500) a pessoa bate. */
  porAderencia: { bate: string; pessoas: number; compradores: number; conversao: number; coletado: number }[];
  /** Quem bate os 3: em que classe do score atual está. */
  avatarCompletoPorClasse: { classe: Classe; n: number; compradores: number }[];
  avatarCompleto: { pessoas: number; compradores: number; conversao: number; emClasseBaixa: number };
  conversaoMedia: number;
};

export function compararComAvatar(pessoas: Pessoa[]): Avatar | null {
  if (pessoas.length < 20) return null;
  const media = pct(pessoas.filter((p) => p.comprou).length, pessoas.length);
  const criterios = CRITERIOS_AVATAR.map((c) => {
    const comDado = pessoas.filter((p) => c.teste(p.inscrito) != null);
    const bate = comDado.filter((p) => c.teste(p.inscrito));
    const nao = comDado.filter((p) => !c.teste(p.inscrito));
    const comp = comDado.filter((p) => p.comprou);
    const conv = (l: Pessoa[]) => pct(l.filter((p) => p.comprou).length, l.length);
    return {
      nome: c.nome,
      alunas: c.alunas,
      comDado: comDado.length,
      pctBase: pct(bate.length, comDado.length),
      pctCompradores: pct(comp.filter((p) => c.teste(p.inscrito)).length, comp.length),
      convBate: conv(bate),
      convNaoBate: conv(nao),
      coletadoBate: bate.filter((p) => p.comprou).reduce((a, p) => a + p.coletado, 0),
    };
  }).filter((c) => c.comDado > 0);

  const perfil = CRITERIOS_AVATAR.slice(0, 3);
  const comPerfil = pessoas.filter((p) => perfil.every((c) => c.teste(p.inscrito) != null));
  const nota = (p: Pessoa) => perfil.filter((c) => c.teste(p.inscrito)).length;
  const porAderencia = [3, 2, 1, 0].map((k) => {
    const g = comPerfil.filter((p) => nota(p) === k);
    const c = g.filter((p) => p.comprou);
    return {
      bate: k === 3 ? "Os 3 (avatar completo)" : `${k} de 3`,
      pessoas: g.length,
      compradores: c.length,
      conversao: pct(c.length, g.length),
      coletado: c.reduce((a, p) => a + p.coletado, 0),
    };
  });
  const completo = comPerfil.filter((p) => nota(p) === 3);
  return {
    criterios,
    porAderencia,
    avatarCompletoPorClasse: CLASSES.map((classe) => {
      const g = completo.filter((p) => p.inscrito.classe === classe);
      return { classe, n: g.length, compradores: g.filter((p) => p.comprou).length };
    }).filter((x) => x.n),
    avatarCompleto: {
      pessoas: completo.length,
      compradores: completo.filter((p) => p.comprou).length,
      conversao: pct(completo.filter((p) => p.comprou).length, completo.length),
      emClasseBaixa: completo.filter((p) => ["D", "E", "F"].includes(p.inscrito.classe)).length,
    },
    conversaoMedia: media,
  };
}
