// ─────────────────────────────────────────────────────────────────────────
// Aba Participantes — busca e apresentação de UM inscrito.
//
// Funções puras, testadas: a tela só monta o que sai daqui.
//
// Duas coisas merecem atenção:
//   · A busca ignora acento e caixa. "jose" acha "José"; sem isso o time
//     digita o nome certo e não encontra ninguém.
//   · O WhatsApp da base vem em vários formatos ("5531987818683",
//     "(31) 98781-8683"). `linkWhatsapp` normaliza para o formato do wa.me,
//     acrescentando o 55 quando falta — link errado abre conversa com
//     número inexistente, e quem opera só descobre na hora da abordagem.
// ─────────────────────────────────────────────────────────────────────────

import type { Abordagem } from "./types";
import { CLASSES, type Classe, type Inscrito } from "./analise";

/** Minúsculo e sem acento, para comparar texto digitado com texto da base. */
export function semAcento(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/**
 * Filtra por nome, e-mail, WhatsApp ou @instagram. Cada palavra do termo
 * precisa aparecer em algum campo (busca "E", não "OU"): "ana silva" não
 * traz todas as Anas nem todos os Silvas.
 */
export function filtrarParticipantes(lista: Inscrito[], termo: string): Inscrito[] {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  if (!palavras.length) return lista;
  return lista.filter((i) => {
    const alvo = semAcento(
      [i.nome, i.email, i.whatsapp ?? "", String(i.extras.instagram ?? ""), digitos(i.whatsapp)].join(" ")
    );
    return palavras.every((p) => alvo.includes(p));
  });
}

const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

// ── Presença e aluno ────────────────────────────────────────────────────
//
// Os dias vêm do painel (d1/d2/d3 + checkin_feito) a cada importação do
// index.html — nada aqui é digitado no app. Subiu a base nova, a lista e os
// filtros refletem na hora.

/** Presente = passou no check-in OU tem algum dia marcado (o painel às vezes
 *  marca o dia sem o flag geral; na dúvida, quem tem dia é presente). */
export function estaPresente(i: Inscrito): boolean {
  return i.checkinFeito || i.d1 || i.d2 || i.d3;
}

/** Os dias em que a pessoa esteve, como números 1..3. */
export function diasPresentes(i: Inscrito): number[] {
  return [i.d1 && 1, i.d2 && 2, i.d3 && 3].filter((d): d is number => typeof d === "number");
}

const ORDINAL = ["", "1º", "2º", "3º"];

/**
 * Selos que vão à direita do nome na lista. Um por dia presente
 * ("Presente 1º dia", …). Se fez check-in mas o painel não trouxe o dia,
 * sai um "Presente" genérico — melhor do que esconder a presença.
 */
export function rotulosPresenca(i: Inscrito): string[] {
  const dias = diasPresentes(i);
  if (dias.length) return dias.map((d) => `Presente ${ORDINAL[d]} dia`);
  return i.checkinFeito ? ["Presente"] : [];
}

export type FiltroPresenca = "todos" | "presentes";
export type FiltroAluno = "todos" | "alunos" | "nao_alunos";

/**
 * Aluno só quando respondeu "Sim"; não aluno só quando respondeu "Não".
 * Quem não respondeu (null) não entra em nenhum dos dois: na lista fica
 * sem selo, e os filtros "Alunos" / "Não alunos" não o trazem.
 */
export function ehAluno(i: Inscrito): boolean {
  return i.jaAluno === true;
}
export function ehNaoAluno(i: Inscrito): boolean {
  return i.jaAluno === false;
}

export function filtrarPresenca(lista: Inscrito[], filtro: FiltroPresenca): Inscrito[] {
  return filtro === "presentes" ? lista.filter(estaPresente) : lista;
}

export function filtrarAluno(lista: Inscrito[], filtro: FiltroAluno): Inscrito[] {
  if (filtro === "alunos") return lista.filter(ehAluno);
  if (filtro === "nao_alunos") return lista.filter(ehNaoAluno);
  return lista;
}

/**
 * Filtro por classe de Lead Score. Conjunto vazio = todas. Multi-seleção
 * de propósito: "AA + A + B" (MQL top) é o recorte mais pedido no salão.
 */
export function filtrarClasse(lista: Inscrito[], classes: ReadonlySet<Classe>): Inscrito[] {
  return classes.size ? lista.filter((i) => classes.has(i.classe)) : lista;
}

/** Quantos inscritos por classe, para o número nos chips. */
export function contarPorClasse(lista: Inscrito[]): Record<Classe, number> {
  const c = Object.fromEntries(CLASSES.map((k) => [k, 0])) as Record<Classe, number>;
  for (const i of lista) c[i.classe]++;
  return c;
}

export type ResumoPresenca = {
  presentes: number;
  alunos: number;
  naoAlunos: number;
  /** Presentes que não responderam se já são alunos. */
  semResposta: number;
  porDia: { dia: number; n: number; alunos: number; naoAlunos: number; semResposta: number }[];
};

/** Presentes totais e por dia, abertos em aluno / não aluno / sem resposta. */
export function resumoPresenca(lista: Inscrito[]): ResumoPresenca {
  const abrir = (grupo: Inscrito[]) => {
    const alunos = grupo.filter(ehAluno).length;
    const naoAlunos = grupo.filter(ehNaoAluno).length;
    return { alunos, naoAlunos, semResposta: grupo.length - alunos - naoAlunos };
  };
  const presentes = lista.filter(estaPresente);
  const porDia = [1, 2, 3].map((dia) => {
    const noDia = lista.filter((i) => diasPresentes(i).includes(dia));
    return { dia, n: noDia.length, ...abrir(noDia) };
  });
  return { presentes: presentes.length, ...abrir(presentes), porDia };
}

// ── Filtro e resumo por dia ─────────────────────────────────────────────
//
// Dois jeitos de olhar o mesmo dado, e o time pede os dois:
//   · "esteve no 1º dia" (d1, d2, d3) — quem passou naquele dia, tenha ido
//     ou não aos outros;
//   · a combinação EXATA de dias ("só 1º", "1º e 2º", "os 3") — cada
//     presente cai em uma e só uma, então as porcentagens somam 100%.

export type FiltroDia = "todos" | "d1" | "d2" | "d3" | CombinacaoDias;
export type CombinacaoDias = "so1" | "so2" | "so3" | "d12" | "d23" | "d13" | "d123";

export const COMBINACOES: { chave: CombinacaoDias; label: string; dias: number[] }[] = [
  { chave: "so1", label: "Só 1º dia", dias: [1] },
  { chave: "so2", label: "Só 2º dia", dias: [2] },
  { chave: "so3", label: "Só 3º dia", dias: [3] },
  { chave: "d12", label: "1º e 2º", dias: [1, 2] },
  { chave: "d23", label: "2º e 3º", dias: [2, 3] },
  { chave: "d13", label: "1º e 3º", dias: [1, 3] },
  { chave: "d123", label: "Os 3 dias", dias: [1, 2, 3] },
];

/** A combinação exata de dias da pessoa, ou null se não tem dia marcado. */
export function combinacaoDias(i: Inscrito): CombinacaoDias | null {
  const dias = diasPresentes(i).join(",");
  return COMBINACOES.find((c) => c.dias.join(",") === dias)?.chave ?? null;
}

export function filtrarDia(lista: Inscrito[], filtro: FiltroDia): Inscrito[] {
  if (filtro === "todos") return lista;
  if (filtro === "d1" || filtro === "d2" || filtro === "d3") {
    const dia = Number(filtro[1]);
    return lista.filter((i) => diasPresentes(i).includes(dia));
  }
  return lista.filter((i) => combinacaoDias(i) === filtro);
}

/** Quantos passam em cada filtro de dia — o número que vai no chip. */
export function contarPorDia(lista: Inscrito[]): Record<FiltroDia, number> {
  const c = { todos: lista.length, d1: 0, d2: 0, d3: 0 } as Record<FiltroDia, number>;
  for (const k of COMBINACOES) c[k.chave] = 0;
  for (const i of lista) {
    for (const d of diasPresentes(i)) c[`d${d}` as "d1" | "d2" | "d3"]++;
    const k = combinacaoDias(i);
    if (k) c[k]++;
  }
  return c;
}

export type LinhaCombinacao = { chave: CombinacaoDias; label: string; n: number; pct: number };

export type ResumoDias = {
  /** Presentes com pelo menos um dia marcado — a base das porcentagens. */
  comDia: number;
  /** Fez check-in mas o painel não trouxe o dia: fora das porcentagens. */
  semDia: number;
  porDia: { dia: number; n: number; pct: number }[];
  combinacoes: LinhaCombinacao[];
};

/**
 * Porcentagens de presença por dia e por combinação de dias, sobre os
 * presentes com dia marcado. Por dia, um mesmo presente conta em vários
 * (não soma 100%); por combinação, cada um conta uma vez (soma 100%).
 */
export function resumoDias(lista: Inscrito[]): ResumoDias {
  const c = contarPorDia(lista);
  const comDia = lista.filter((i) => diasPresentes(i).length > 0).length;
  const semDia = lista.filter((i) => i.checkinFeito && diasPresentes(i).length === 0).length;
  const pct = (n: number) => (comDia ? Math.round((n / comDia) * 1000) / 10 : 0);
  return {
    comDia,
    semDia,
    porDia: [1, 2, 3].map((dia) => {
      const n = c[`d${dia}` as "d1" | "d2" | "d3"];
      return { dia, n, pct: pct(n) };
    }),
    combinacoes: COMBINACOES.map(({ chave, label }) => ({ chave, label, n: c[chave], pct: pct(c[chave]) })),
  };
}
/** `https://wa.me/55...` ou null se o número não for utilizável. */
export function linkWhatsapp(whatsapp: string | null): string | null {
  let d = digitos(whatsapp);
  if (!d) return null;
  // Sem DDI: números brasileiros têm 10 (fixo) ou 11 (celular) dígitos.
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (d.length < 12 || d.length > 13) return null;
  return `https://wa.me/${d}`;
}

/** `https://instagram.com/perfil`, aceitando "@perfil" ou a URL inteira. */
export function linkInstagram(valor: unknown): string | null {
  const bruto = String(valor ?? "").trim();
  if (!bruto) return null;
  const usuario = bruto
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?].*$/, "")
    .trim();
  if (!usuario || !/^[A-Za-z0-9._]+$/.test(usuario)) return null;
  return `https://instagram.com/${usuario}`;
}

/** Ordenação da lista: melhor classe primeiro, depois maior nota, depois nome. */
const PESO: Record<string, number> = { AA: 0, A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, X: 7 };
export function ordenarParticipantes(lista: Inscrito[]): Inscrito[] {
  return [...lista].sort(
    (a, b) =>
      (PESO[a.classe] ?? 9) - (PESO[b.classe] ?? 9) ||
      (b.nota ?? -1) - (a.nota ?? -1) ||
      a.nome.localeCompare(b.nome, "pt-BR")
  );
}

// ── Closer responsável ──────────────────────────────────────────────────
//
// O painel traz o closer de cada lead em `extras.closer` (no IMA Brasília
// vem da coluna "Quem confirmou" da planilha de confirmados do Clint).
// Painéis mais antigos não têm o campo: aí o filtro nem aparece.

/** Nome do closer responsável pela lead, ou null se o painel não trouxe. */
export function closerDe(i: Inscrito): string | null {
  return closerDoPainel(i) ?? closerManual(i);
}

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "") || null;

/** Closer que veio do painel importado (planilha do Clint). */
export function closerDoPainel(i: Pick<Inscrito, "extras">): string | null {
  return texto(i.extras.closer) ?? texto(i.extras.quem_confirmou);
}

/** Closer cadastrado à mão no app, para lead que o painel trouxe sem closer. */
export function closerManual(i: Pick<Inscrito, "extras">): string | null {
  return texto(i.extras.closer_manual);
}

/**
 * Importar um painel novo apaga e regrava a base. Esta função leva para as
 * linhas novas o closer cadastrado à mão nas antigas (por e-mail), para a
 * atribuição do time não se perder a cada atualização do painel.
 */
export function preservarCloserManual<T extends { email: string; extras: Record<string, unknown> }>(
  novos: T[],
  antigos: { email: string; extras: Record<string, unknown> | null }[]
): T[] {
  // O que o time digita no app (closer e status de negociação) sobrevive à troca do painel.
  const manual = new Map<string, Record<string, unknown>>();
  for (const a of antigos) {
    const guardar: Record<string, unknown> = {};
    const c = texto(a.extras?.closer_manual);
    if (c) guardar.closer_manual = c;
    if (a.extras?.negociacao && typeof a.extras.negociacao === "object") guardar.negociacao = a.extras.negociacao;
    if (Object.keys(guardar).length) manual.set(a.email, guardar);
  }
  if (!manual.size) return novos;
  return novos.map((n) => {
    const g = manual.get(n.email);
    return g ? { ...n, extras: { ...n.extras, ...g } } : n;
  });
}

// ── Status de negociação ────────────────────────────────────────────────
//
// Digitado na ficha (rota /api/inscritos/negociacao), fica em
// extras.negociacao = { status, atendente, por, em }. Serve para o gestor
// ver na lista quem está "em cima do muro" e quem está cuidando.

// "Comprou" não é status: vem do registro da venda (selo COMPROU).
export const STATUS_NEGOCIACAO = ["Em negociação", "Não vai fechar"] as const;
export type StatusNegociacao = (typeof STATUS_NEGOCIACAO)[number];

export type Negociacao = {
  status: StatusNegociacao;
  atendente: string | null;
  /** O que está negociando (Em negociação) ou a justificativa (Não vai fechar). */
  detalhe: string | null;
  por: string | null;
  em: string | null;
};

export function negociacaoDe(i: { extras: Record<string, unknown> }): Negociacao | null {
  const n = i.extras.negociacao as Record<string, unknown> | undefined;
  if (!n || typeof n !== "object") return null;
  const status = texto(n.status);
  if (!status || !(STATUS_NEGOCIACAO as readonly string[]).includes(status)) return null;
  return {
    status: status as StatusNegociacao,
    atendente: texto(n.atendente),
    detalhe: texto(n.detalhe),
    por: texto(n.por),
    em: texto(n.em),
  };
}

/**
 * Nomes que podem ser escolhidos como closer de uma lead: os que já existem
 * na base + os usuários closers ativos que ainda não aparecem nela (pelo
 * primeiro nome, para "Mila Pinheiro" não duplicar a "Mila" da planilha).
 */
export function opcoesDeCloser(lista: Inscrito[], nomesDeUsuarios: string[]): string[] {
  const base = contarPorCloser(lista).map((c) => c.closer);
  const extras = nomesDeUsuarios
    .map((n) => n.trim())
    .filter((n) => n && !closerDoUsuario(n, base));
  return [...base, ...[...new Set(extras)].sort((a, b) => a.localeCompare(b, "pt-BR"))];
}

/** "todos", "sem" (leads sem closer) ou o nome de um closer. */
export type FiltroCloser = string;
export const SEM_CLOSER = "__sem__";

export function filtrarCloser(lista: Inscrito[], filtro: FiltroCloser): Inscrito[] {
  if (!filtro || filtro === "todos") return lista;
  if (filtro === SEM_CLOSER) return lista.filter((i) => !closerDe(i));
  return lista.filter((i) => closerDe(i) === filtro);
}

/** Closers presentes na lista, com quantas leads cada um tem (maior primeiro). */
export function contarPorCloser(lista: Inscrito[]): { closer: string; n: number }[] {
  const m = new Map<string, number>();
  for (const i of lista) {
    const c = closerDe(i);
    if (c) m.set(c, (m.get(c) ?? 0) + 1);
  }
  return [...m.entries()]
    .map(([closer, n]) => ({ closer, n }))
    .sort((a, b) => b.n - a.n || a.closer.localeCompare(b.closer, "pt-BR"));
}

/**
 * O closer da base que corresponde ao usuário logado, pelo primeiro nome
 * (sem acento/caixa): "Mila Pinheiro" → "Mila". Null se não bater com
 * nenhum — aí a pessoa começa vendo todos.
 */
export function closerDoUsuario(nomeUsuario: string, closers: string[]): string | null {
  const primeiro = (s: string) => semAcento(s).split(/\s+/)[0] ?? "";
  const meu = primeiro(nomeUsuario);
  if (!meu) return null;
  return closers.find((c) => semAcento(c) === semAcento(nomeUsuario)) ?? closers.find((c) => primeiro(c) === meu) ?? null;
}

export type LinhaCloser = {
  closer: string;
  semCloser: boolean;
  leads: number;
  presentes: number;
  mql: number;
  mqlPresentes: number;
};

/**
 * Divisão da base por closer para a aba Análise: leads, presentes, MQL
 * (AA+A+B) e MQL presentes de cada um, com "Sem closer" por último.
 * Painel sem closer nenhum → lista vazia (o card não aparece).
 */
export function resumoPorCloser(lista: Inscrito[]): LinhaCloser[] {
  if (!lista.some((i) => closerDe(i))) return [];
  const linha = (closer: string, semCloser: boolean, g: Inscrito[]): LinhaCloser => {
    const mql = g.filter((i) => i.classe === "AA" || i.classe === "A" || i.classe === "B");
    return {
      closer,
      semCloser,
      leads: g.length,
      presentes: g.filter(estaPresente).length,
      mql: mql.length,
      mqlPresentes: mql.filter(estaPresente).length,
    };
  };
  const saida = contarPorCloser(lista).map((c) => linha(c.closer, false, filtrarCloser(lista, c.closer)));
  const sem = filtrarCloser(lista, SEM_CLOSER);
  if (sem.length) saida.push(linha("Sem closer", true, sem));
  return saida;
}

// ── Detalhe: os campos "soltos" que vieram do painel ────────────────────

/**
 * Rótulos legíveis para o que mora em `extras`. A ordem aqui é a ordem da
 * tela. Campo que não estiver nesta lista simplesmente não é exibido —
 * assim o painel pode ganhar colunas novas sem poluir o app.
 */
export const CAMPOS_EXTRAS: { chave: string; label: string }[] = [
  { chave: "cro", label: "CRO" },
  { chave: "genero", label: "Gênero" },
  { chave: "profissao", label: "Profissão" },
  { chave: "setor", label: "Setor" },
  { chave: "categoria", label: "Categoria" },
  { chave: "qual_curso", label: "Curso que já fez" },
  { chave: "sentimento_prevencao", label: "Sentimento sobre prevenção" },
  { chave: "pretende_participar", label: "Pretende participar" },
  { chave: "compromisso", label: "Compromisso declarado" },
  { chave: "acompanhante", label: "Vai levar acompanhante" },
  { chave: "nome_acompanhante", label: "Nome do acompanhante" },
  { chave: "telefone_acompanhante", label: "Telefone do acompanhante" },
  { chave: "form_status", label: "Status no formulário" },
  { chave: "form_enviado", label: "Inscrição enviada em" },
  { chave: "comentario", label: "Comentário da equipe" },
  { chave: "primeiro_scan", label: "1º check-in" },
  { chave: "ultimo_scan", label: "Último check-in" },
  { chave: "utm_source", label: "Origem (UTM)" },
  { chave: "utm_campaign", label: "Campanha (UTM)" },
];

/**
 * Respostas ABERTAS do formulário, com o texto inteiro, num cartão próprio
 * no alto da ficha: é nas palavras da pessoa que o closer acha a dor.
 */
export const RESPOSTAS_ABERTAS: { chave: string; label: string }[] = [
  { chave: "barreira", label: "Maior barreira hoje" },
  { chave: "mais_confuso", label: "O que mais confunde" },
  { chave: "necessidade_descricao", label: "Necessidade de acessibilidade" },
];

export type CampoDetalhe = { label: string; valor: string };

/** As respostas abertas preenchidas, na ordem de RESPOSTAS_ABERTAS. */
export function respostasAbertasDe(i: Inscrito): CampoDetalhe[] {
  return RESPOSTAS_ABERTAS.flatMap(({ chave, label }) => {
    const v = i.extras[chave];
    const valor = typeof v === "string" ? v.trim() : "";
    return valor ? [{ label, valor }] : [];
  });
}

/** Os extras preenchidos, na ordem de CAMPOS_EXTRAS, já como texto. */
export function detalhesDe(i: Inscrito): CampoDetalhe[] {
  const saida: CampoDetalhe[] = [];
  for (const { chave, label } of CAMPOS_EXTRAS) {
    const v = i.extras[chave];
    if (v === null || v === undefined || v === "" || v === false) continue;
    const valor = Array.isArray(v) ? v.join(", ") : v === true ? "Sim" : String(v);
    if (valor.trim()) saida.push({ label, valor: valor.trim() });
  }
  return saida;
}

// ── Abordagens ──────────────────────────────────────────────────────────

export type PlacarAbordagem = { nome: string; pessoas: number; registros: number };

/**
 * Quantas PESSOAS distintas cada um abordou (e quantos registros fez).
 * A contagem é por pessoa, não por registro: três conversas com a mesma
 * lead são um trabalho de abordagem, não três — senão quem anota muito
 * aparece na frente de quem fala com mais gente.
 */
export function placarDeAbordagens(abordagens: Abordagem[]): PlacarAbordagem[] {
  const porPessoa = new Map<string, { emails: Set<string>; registros: number }>();
  for (const a of abordagens) {
    const nome = a.porNome?.trim() || "(sem nome)";
    const atual = porPessoa.get(nome) ?? { emails: new Set<string>(), registros: 0 };
    atual.emails.add(a.email);
    atual.registros += 1;
    porPessoa.set(nome, atual);
  }
  return [...porPessoa.entries()]
    .map(([nome, v]) => ({ nome, pessoas: v.emails.size, registros: v.registros }))
    .sort((a, b) => b.pessoas - a.pessoas || a.nome.localeCompare(b.nome, "pt-BR"));
}

export type LeadAbordada = {
  email: string;
  /** Nome do inscrito na base; cai para o e-mail se não estiver lá. */
  nome: string;
  classe: Classe | null;
  /** Registros dessa pessoa da equipe com essa lead, mais recente primeiro. */
  registros: Abordagem[];
};

export type AbordagensDaPessoa = PlacarAbordagem & { leads: LeadAbordada[] };

/**
 * O placar aberto: para cada pessoa da equipe, as leads que ela abordou e
 * o que foi conversado em cada registro. Leads com conversa mais recente
 * primeiro, para quem abre ver o que acabou de acontecer no salão.
 */
export function abordagensPorMembro(abordagens: Abordagem[], inscritos: Inscrito[]): AbordagensDaPessoa[] {
  const base = new Map(inscritos.map((i) => [i.email, i]));
  const porMembro = new Map<string, Map<string, Abordagem[]>>();
  for (const a of [...abordagens].sort((x, y) => y.em.localeCompare(x.em))) {
    const nome = a.porNome?.trim() || "(sem nome)";
    const leads = porMembro.get(nome) ?? new Map<string, Abordagem[]>();
    leads.set(a.email, [...(leads.get(a.email) ?? []), a]);
    porMembro.set(nome, leads);
  }
  return placarDeAbordagens(abordagens).map((p) => ({
    ...p,
    leads: [...(porMembro.get(p.nome) ?? new Map<string, Abordagem[]>()).entries()].map(([email, registros]) => {
      const i = base.get(email);
      return { email, nome: i?.nome || email, classe: i?.classe ?? null, registros };
    }),
  }));
}

/** Agrupa por e-mail do inscrito, mais recente primeiro. */
export function abordagensPorEmail(abordagens: Abordagem[]): Map<string, Abordagem[]> {
  const m = new Map<string, Abordagem[]>();
  for (const a of [...abordagens].sort((x, y) => y.em.localeCompare(x.em))) {
    m.set(a.email, [...(m.get(a.email) ?? []), a]);
  }
  return m;
}

// ── Compradores ─────────────────────────────────────────────────────────
//
// A venda é digitada na aba Registrar e muitas vezes o e-mail não bate com
// o do credenciamento (e-mail pessoal x do consultório, venda sem e-mail).
// Casa a venda com o participante nesta ordem: e-mail, telefone (DDD + 8
// últimos dígitos) e, por último, nome completo idêntico (sem acento e
// caixa) quando só um participante tem aquele nome.

const chaveTel = (tel: string | null | undefined): string | null => {
  let d = digitos(tel);
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  d = d.replace(/^0+/, "");
  return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : null;
};
const chaveNome = (s: string | null | undefined) => semAcento(String(s ?? "")).replace(/\s+/g, " ");

/** Vendas de cada participante, pela chave `email` do participante. */
export function compradoresPorParticipante<V extends { email: string | null; telefone: string | null; cliente: string }>(
  inscritos: Inscrito[],
  vendas: V[]
): Map<string, V[]> {
  const porEmail = new Map<string, Inscrito>();
  const porTel = new Map<string, Inscrito>();
  const porNome = new Map<string, Inscrito | null>();
  for (const i of inscritos) {
    porEmail.set(i.email.trim().toLowerCase(), i);
    for (const t of [i.whatsapp, i.extras.telefone as string | undefined]) {
      const k = chaveTel(t);
      if (k && !porTel.has(k)) porTel.set(k, i);
    }
    const n = chaveNome(i.nome);
    if (n.includes(" ")) porNome.set(n, porNome.has(n) ? null : i);
  }
  const m = new Map<string, V[]>();
  for (const v of vendas) {
    const e = String(v.email ?? "").trim().toLowerCase();
    const k = chaveTel(v.telefone);
    const i =
      (e && porEmail.get(e)) || (k && porTel.get(k)) || porNome.get(chaveNome(v.cliente)) || null;
    if (i) m.set(i.email, [...(m.get(i.email) ?? []), v]);
  }
  return m;
}
