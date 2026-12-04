// ─────────────────────────────────────────────────────────────────────────
// Respostas abertas do formulário (as dores reais que a pessoa escreveu):
//   · "Qual a maior barreira…"  → extras.barreira
//   · "O que mais te confunde…" → extras.mais_confuso
//
// Não há IA aqui: conta as palavras e pares de palavras que cada pessoa usou
// e compara quem comprou com quem não comprou. Um tema que aparece muito
// mais entre compradores é uma dor que a oferta resolve — e um sinal para o
// score. Também lista o texto literal dos compradores, para leitura.
// ─────────────────────────────────────────────────────────────────────────

import type { Pessoa } from "./insights-lead-score";

export const PERGUNTAS_ABERTAS: { chave: string; titulo: string }[] = [
  { chave: "barreira", titulo: "Maior barreira / dificuldade" },
  { chave: "mais_confuso", titulo: "O que mais confunde" },
];

const STOP = new Set(
  ("a o e é de da do das dos em no na nos nas um uma uns umas para pra pro por com sem que se ao aos à às " +
    "meu minha meus minhas seu sua seus suas eu me mim ele ela eles elas isso isto esse essa este esta " +
    "como mais muito muita muitos muitas ter tem tenho ser sou está estou estar ou mas também quando " +
    "qual quais onde sobre entre até ainda já não sim nada tudo pouco bem vez vezes forma coisa coisas " +
    "the of fazer faço").split(" ")
);

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

export function termos(texto: string): string[] {
  const pal = semAcento(texto.toLowerCase())
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((p) => p.length >= 3 && !STOP.has(p));
  // Plural simples → singular (pacientes → paciente), para juntar as variações.
  const norm = pal.map((p) => (p.length > 4 && p.endsWith("s") ? p.slice(0, -1) : p));
  const pares = norm.slice(1).map((p, i) => `${norm[i]} ${p}`);
  return [...new Set([...norm, ...pares])];
}

const respostaUtil = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.replace(/[^\p{L}]/gu, "").length >= 3 ? t : null;
};

export type Tema = { termo: string; pessoas: number; compradores: number; conversao: number; lift: number; coletado: number };

export type AnaliseAberta = {
  titulo: string;
  responderam: number;
  compradoresQueResponderam: number;
  temasCompradores: Tema[]; // mais citados por quem comprou
  temasQueVendem: Tema[];   // convertem bem acima da média
  temasQueNaoVendem: Tema[]; // muito citados e convertem abaixo
};

export type Abertas = {
  perguntas: AnaliseAberta[];
  detalhadas: { pessoas: number; conversao: number }; // as duas respostas com 25+ letras
  curtas: { pessoas: number; conversao: number };
  /** Texto literal de quem comprou, do maior coletado ao menor. */
  compradores: { classe: string; coletado: number; respostas: Record<string, string> }[];
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export function analisarAbertas(pessoas: Pessoa[]): Abertas | null {
  const comAlguma = pessoas.filter((p) => PERGUNTAS_ABERTAS.some((q) => respostaUtil(p.inscrito.extras[q.chave])));
  if (comAlguma.length < 20) return null;

  const perguntas = PERGUNTAS_ABERTAS.map((q) => {
    const resp = pessoas.filter((p) => respostaUtil(p.inscrito.extras[q.chave]));
    const comp = resp.filter((p) => p.comprou);
    const media = pct(comp.length, resp.length);
    const mapa = new Map<string, Pessoa[]>();
    // Grafia para mostrar: a forma com acento mais usada de cada palavra.
    const grafias = new Map<string, Map<string, number>>();
    for (const p of resp) {
      const texto = String(p.inscrito.extras[q.chave]);
      for (const t of termos(texto)) mapa.set(t, [...(mapa.get(t) ?? []), p]);
      for (const w of texto.toLowerCase().split(/[^\p{L}0-9]+/u)) {
        if (w.length < 3) continue;
        const sing = w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w;
        const k = semAcento(sing);
        const g = grafias.get(k) ?? new Map<string, number>();
        g.set(sing, (g.get(sing) ?? 0) + 1);
        grafias.set(k, g);
      }
    }
    const mostrar = (termo: string) =>
      termo
        .split(" ")
        .map((k) => [...(grafias.get(k) ?? new Map([[k, 1]])).entries()].sort((a, b) => b[1] - a[1])[0][0])
        .join(" ");
    const minimo = Math.max(5, Math.round(resp.length * 0.02));
    const temas: Tema[] = [...mapa.entries()]
      .filter(([, g]) => g.length >= minimo)
      .map(([termo, g]) => {
        const c = g.filter((p) => p.comprou);
        const conversao = pct(c.length, g.length);
        return {
          termo: mostrar(termo),
          pessoas: g.length,
          compradores: c.length,
          conversao,
          lift: media > 0 ? Math.round((conversao / media) * 10) / 10 : 0,
          coletado: c.reduce((a, p) => a + p.coletado, 0),
        };
      });
    // Par de palavras que repete a mesma gente da palavra solta não acrescenta: fica só um.
    const unicos = temas.filter((t) => !t.termo.includes(" ") || !temas.some((u) => !u.termo.includes(" ") && t.termo.includes(u.termo) && u.pessoas === t.pessoas));
    return {
      titulo: q.titulo,
      responderam: resp.length,
      compradoresQueResponderam: comp.length,
      temasCompradores: [...unicos].filter((t) => t.compradores > 0).sort((a, b) => b.compradores - a.compradores || b.lift - a.lift).slice(0, 12),
      temasQueVendem: unicos.filter((t) => t.lift >= 1.4 && t.compradores >= 2).sort((a, b) => b.lift - a.lift).slice(0, 10),
      temasQueNaoVendem: unicos.filter((t) => t.lift <= 0.6).sort((a, b) => b.pessoas - a.pessoas).slice(0, 10),
    };
  });

  const letras = (v: unknown) => (typeof v === "string" ? v.replace(/[^\p{L}]/gu, "").length : 0);
  const det = pessoas.filter((p) => PERGUNTAS_ABERTAS.every((q) => letras(p.inscrito.extras[q.chave]) >= 25));
  const cur = comAlguma.filter((p) => !det.includes(p));
  const conv = (l: Pessoa[]) => ({ pessoas: l.length, conversao: pct(l.filter((p) => p.comprou).length, l.length) });

  return {
    perguntas,
    detalhadas: conv(det),
    curtas: conv(cur),
    compradores: comAlguma
      .filter((p) => p.comprou)
      .sort((a, b) => b.coletado - a.coletado)
      .map((p) => ({
        classe: p.inscrito.classe,
        coletado: p.coletado,
        respostas: Object.fromEntries(
          PERGUNTAS_ABERTAS.map((q) => [q.titulo, respostaUtil(p.inscrito.extras[q.chave]) ?? ""]).filter(([, v]) => v)
        ),
      })),
  };
}
