// ─────────────────────────────────────────────────────────────────────────
// Insights do Lead Score — o que os COMPRADORES têm em comum.
//
// Para cada critério do perfil (faturamento, tempo de formado, área, idade,
// aluno, presença, cadeira…) compara quem comprou com quem não comprou e
// responde, em português simples:
//   · qual critério mais separa comprador de não comprador (o que manda);
//   · o 80/20 de cada critério: poucas respostas concentram os compradores;
//   · por que cada classe converte (o que os compradores dela têm);
//   · onde o Lead Score erra: classe pior convertendo mais que classe melhor,
//     compradores vindos de classes baixas e o que eles tinham.
//
// Função pura: recebe as pessoas já cruzadas com as vendas.
// ─────────────────────────────────────────────────────────────────────────

import { CLASSES, type Classe, type Inscrito } from "./analise";

export type Pessoa = { inscrito: Inscrito; vendido: number; coletado: number; comprou: boolean };

export type Grupo = {
  valor: string;
  inscritos: number;
  compradores: number;
  conversao: number;
  coletado: number;
  pctCompradores: number; // fatia dos compradores
  pctBase: number;        // fatia da base
  lift: number;           // conversão do grupo ÷ conversão geral
};

export type Criterio = {
  nome: string;
  grupos: Grupo[];
  /** Diferença em pontos percentuais entre o melhor e o pior grupo com amostra. */
  forca: number;
  melhor: Grupo | null;
  pior: Grupo | null;
  /** Menor conjunto de respostas que soma 80% dos compradores. */
  oitentaVinte: { valores: string[]; pctCompradores: number; pctBase: number } | null;
};

export type PorQueClasse = {
  classe: Classe;
  inscritos: number;
  compradores: number;
  conversao: number;
  tracos: { criterio: string; valor: string; pctCompradores: number; pctNaoCompradores: number }[];
};

export type Insights = {
  totalPessoas: number;
  compradores: number;
  conversaoGeral: number;
  amostraMinima: number;
  criterios: Criterio[]; // do que mais separa ao que menos separa
  porClasse: PorQueClasse[];
  inversoes: { melhor: Classe; pior: Classe; convMelhor: number; convPior: number }[];
  classesBaixas: {
    compradores: number;
    pctCompradores: number;
    coletado: number;
    pctColetado: number;
    tracos: { criterio: string; valor: string; pctCompradores: number; pctNaoCompradores: number }[];
  };
  classesAltasSemCompra: { inscritos: number; presentes: number };
  /** Em cada pergunta, a resposta que mais aparece entre os compradores. */
  emComum: EmComum[];
  /** Os compradores que mais pagaram no evento, de qualquer classe. */
  maioresColetas: {
    pessoas: number;
    corte: number; // coletado mínimo para entrar no grupo
    coletado: number;
    pctColetado: number;
    porClasse: { classe: Classe; n: number }[];
    tracos: { criterio: string; valor: string; pctCompradores: number; pctNaoCompradores: number }[];
  };
  recomendacoes: Recomendacoes;
  frases: string[];
};

export type EmComum = {
  criterio: string;
  valor: string;
  pctCompradores: number;     // entre todos os compradores
  pctTopColeta: number;       // entre os que mais coletaram
  pctNaoCompradores: number;  // entre quem não comprou
};

export type Sinal = {
  criterio: string;
  valor: string;
  inscritos: number;
  conversao: number;
  lift: number;
  notaMedia: number;  // nota média que o score deu a quem respondeu isso
  notaGeral: number;
};

export type Recomendacoes = {
  /** Converte acima da média, mas o score dá nota igual ou abaixo da média (até +1 ponto). */
  pontuarMais: Sinal[];
  /** Converte abaixo da média, mas o score dá nota igual ou acima da média (até −1 ponto). */
  pontuarMenos: Sinal[];
  /** Respostas em que score e venda concordam (converte bem e tem nota alta). */
  certos: Sinal[];
  /** Perguntas do score que separam bem comprador de não comprador. */
  criteriosFortes: string[];
  /** Perguntas do score que quase não mudam a chance de compra. */
  criteriosFracos: string[];
  /** Critério fora do score que separa muito (ex.: presença). */
  foraDoScore: string[];
};

/** Perguntas que entram na nota do Lead Score (rubrica Cris Miura). */
export const NO_SCORE = new Set([
  "Faturamento", "Tempo de formado", "Área de atuação", "Idade", "Já é aluno",
  "Sentimento sobre prevenção", "Confirmou a cadeira", "Acompanhante",
]);

const SEM = "Sem resposta";
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

const faixa = (n: number | null, cortes: [number, string][], abaixo: string) => {
  if (n == null) return SEM;
  for (const [corte, rot] of cortes) if (n >= corte) return rot;
  return abaixo;
};

/** Os critérios lidos de cada inscrito. A ordem é a da tela. */
export const CRITERIOS: { nome: string; ler: (i: Inscrito) => string }[] = [
  { nome: "Faturamento", ler: (i) => i.faturamento ?? SEM },
  { nome: "Tempo de formado", ler: (i) => i.tempoFormado ?? SEM },
  { nome: "Área de atuação", ler: (i) => i.areaAtuacao ?? txt(i.extras.area) ?? SEM },
  { nome: "Idade", ler: (i) => i.idade ?? SEM },
  { nome: "Já é aluno", ler: (i) => (i.jaAluno === true ? "Sim" : i.jaAluno === false ? "Não" : SEM) },
  {
    nome: "Presença no evento",
    ler: (i) => {
      const dias = [i.d1, i.d2, i.d3].filter(Boolean).length;
      if (dias) return dias === 1 ? "1 dia" : `${dias} dias`;
      return i.checkinFeito ? "Fez check-in" : "Não veio";
    },
  },
  { nome: "Sentimento sobre prevenção", ler: (i) => txt(i.extras.sentimento_prevencao) ?? SEM },
  {
    nome: "Confirmou a cadeira",
    ler: (i) => {
      const c = txt(i.extras.compromisso);
      return c ? (c.startsWith("Confirmo") ? "Sim" : "Não") : SEM;
    },
  },
  { nome: "Acompanhante", ler: (i) => txt(i.extras.acompanhante) ?? SEM },
  { nome: "Tipo do lead", ler: (i) => i.tipo ?? SEM },
  { nome: "Nota de perfil (70% da nota)", ler: (i) => faixa(i.perfil, [[80, "80 ou mais"], [60, "60 a 79"], [40, "40 a 59"]], "Abaixo de 40") },
  { nome: "Nota de comprometimento (30%)", ler: (i) => faixa(i.comprometimento, [[80, "80 ou mais"], [60, "60 a 79"], [40, "40 a 59"]], "Abaixo de 40") },
  { nome: "Closer", ler: (i) => txt(i.extras.closer) ?? txt(i.extras.quem_confirmou) ?? txt(i.extras.closer_manual) ?? "Sem closer" },
];

const ALTAS: Classe[] = ["AA", "A", "B"];
const BAIXAS: Classe[] = ["D", "E", "F", "X"];

function agrupar(pessoas: Pessoa[], ler: (i: Inscrito) => string, convGeral: number): Grupo[] {
  const totalComp = pessoas.filter((p) => p.comprou).length;
  const mapa = new Map<string, Pessoa[]>();
  for (const p of pessoas) {
    const v = ler(p.inscrito);
    mapa.set(v, [...(mapa.get(v) ?? []), p]);
  }
  return [...mapa.entries()]
    .map(([valor, g]) => {
      const comp = g.filter((p) => p.comprou);
      const conversao = pct(comp.length, g.length);
      return {
        valor,
        inscritos: g.length,
        compradores: comp.length,
        conversao,
        coletado: comp.reduce((a, p) => a + p.coletado, 0),
        pctCompradores: pct(comp.length, totalComp),
        pctBase: pct(g.length, pessoas.length),
        lift: convGeral > 0 ? Math.round((conversao / convGeral) * 10) / 10 : 0,
      };
    })
    .sort((a, b) => b.compradores - a.compradores || b.conversao - a.conversao);
}

/** Respostas que aparecem bem mais entre os compradores do que entre os que não compraram. */
function tracosMarcantes(comp: Pessoa[], nao: Pessoa[], limite = 3, minPct = 40) {
  if (!comp.length) return [];
  const out: { criterio: string; valor: string; pctCompradores: number; pctNaoCompradores: number; dif: number }[] = [];
  for (const c of CRITERIOS) {
    if (c.nome === "Closer" || c.nome.startsWith("Nota")) continue;
    const conta = (l: Pessoa[]) => {
      const m = new Map<string, number>();
      for (const p of l) {
        const v = c.ler(p.inscrito);
        if (v !== SEM) m.set(v, (m.get(v) ?? 0) + 1);
      }
      return m;
    };
    const mc = conta(comp);
    const mn = conta(nao);
    for (const [valor, n] of mc) {
      const pc = pct(n, comp.length);
      const pn = pct(mn.get(valor) ?? 0, nao.length);
      if (pc >= minPct && pc - pn >= 10) out.push({ criterio: c.nome, valor, pctCompradores: pc, pctNaoCompradores: pn, dif: pc - pn });
    }
  }
  return out
    .sort((a, b) => b.dif - a.dif)
    .filter((t, i, l) => l.findIndex((x) => x.criterio === t.criterio) === i) // um traço por critério
    .slice(0, limite)
    .map(({ dif: _dif, ...t }) => t);
}

const PERGUNTAS = CRITERIOS.filter((c) => c.nome !== "Closer" && !c.nome.startsWith("Nota") && c.nome !== "Tipo do lead");

function respostaMaisComum(l: Pessoa[], ler: (i: Inscrito) => string): string | null {
  const m = new Map<string, number>();
  for (const p of l) {
    const v = ler(p.inscrito);
    if (v !== SEM) m.set(v, (m.get(v) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
const fatia = (l: Pessoa[], ler: (i: Inscrito) => string, valor: string) => pct(l.filter((p) => ler(p.inscrito) === valor).length, l.length);

function calcularEmComum(comp: Pessoa[], top: Pessoa[], nao: Pessoa[]): EmComum[] {
  if (!comp.length) return [];
  return PERGUNTAS.flatMap((c) => {
    const valor = respostaMaisComum(comp, c.ler);
    if (!valor) return [];
    return [{
      criterio: c.nome,
      valor,
      pctCompradores: fatia(comp, c.ler, valor),
      pctTopColeta: fatia(top, c.ler, valor),
      pctNaoCompradores: fatia(nao, c.ler, valor),
    }];
  }).sort((a, b) => (b.pctCompradores - b.pctNaoCompradores) - (a.pctCompradores - a.pctNaoCompradores));
}

function calcularRecomendacoes(pessoas: Pessoa[], criterios: Criterio[], convGeral: number, amostra: number): Recomendacoes {
  const comNota = pessoas.filter((p) => p.inscrito.nota != null);
  const media = (l: Pessoa[]) => (l.length ? Math.round((l.reduce((a, p) => a + (p.inscrito.nota ?? 0), 0) / l.length) * 10) / 10 : 0);
  const notaGeral = media(comNota);
  const sinais: Sinal[] = [];
  for (const c of CRITERIOS.filter((x) => NO_SCORE.has(x.nome))) {
    const grupos = new Map<string, Pessoa[]>();
    for (const p of comNota) {
      const v = c.ler(p.inscrito);
      if (v !== SEM) grupos.set(v, [...(grupos.get(v) ?? []), p]);
    }
    for (const [valor, g] of grupos) {
      if (g.length < amostra) continue;
      const conversao = pct(g.filter((p) => p.comprou).length, g.length);
      sinais.push({
        criterio: c.nome, valor, inscritos: g.length, conversao,
        lift: convGeral > 0 ? Math.round((conversao / convGeral) * 10) / 10 : 0,
        notaMedia: media(g), notaGeral,
      });
    }
  }
  const forte = Math.max(5, convGeral * 0.5);
  const fraco = Math.max(2, convGeral * 0.3);
  return {
    pontuarMais: sinais.filter((x) => x.lift >= 1.3 && x.notaMedia <= notaGeral + 1).sort((a, b) => b.lift - a.lift),
    pontuarMenos: sinais.filter((x) => x.lift <= 0.7 && x.notaMedia >= notaGeral - 1).sort((a, b) => a.lift - b.lift),
    certos: sinais.filter((x) => x.lift >= 1.3 && x.notaMedia > notaGeral + 1).sort((a, b) => b.lift - a.lift),
    criteriosFortes: criterios.filter((c) => NO_SCORE.has(c.nome) && c.forca >= forte).map((c) => c.nome),
    criteriosFracos: criterios.filter((c) => NO_SCORE.has(c.nome) && c.pior && c.forca <= fraco).map((c) => c.nome),
    foraDoScore: criterios
      .filter((c) => !NO_SCORE.has(c.nome) && c.nome !== "Closer" && !c.nome.startsWith("Nota") && c.nome !== "Tipo do lead" && c.forca >= forte)
      .map((c) => c.nome),
  };
}

export function calcularInsights(pessoas: Pessoa[]): Insights {
  const compradores = pessoas.filter((p) => p.comprou);
  const conversaoGeral = pct(compradores.length, pessoas.length);
  // Grupo pequeno demais engana: 1 compra em 2 pessoas vira "50% de conversão".
  const amostraMinima = Math.max(5, Math.round(pessoas.length * 0.02));

  const criterios: Criterio[] = CRITERIOS.map((c) => {
    const grupos = agrupar(pessoas, c.ler, conversaoGeral);
    const comAmostra = grupos.filter((g) => g.valor !== SEM && g.inscritos >= amostraMinima);
    const ord = [...comAmostra].sort((a, b) => b.conversao - a.conversao);
    let oitentaVinte: Criterio["oitentaVinte"] = null;
    if (compradores.length >= 3) {
      const porConcentracao = grupos.filter((g) => g.compradores > 0).sort((a, b) => b.conversao - a.conversao);
      let soma = 0, base = 0;
      const valores: string[] = [];
      for (const g of porConcentracao) {
        valores.push(g.valor);
        soma += g.compradores;
        base += g.inscritos;
        if (soma / compradores.length >= 0.8) break;
      }
      oitentaVinte = { valores, pctCompradores: pct(soma, compradores.length), pctBase: pct(base, pessoas.length) };
    }
    return {
      nome: c.nome,
      grupos,
      forca: ord.length >= 2 ? Math.round((ord[0].conversao - ord[ord.length - 1].conversao) * 10) / 10 : 0,
      melhor: ord[0] ?? null,
      pior: ord.length >= 2 ? ord[ord.length - 1] : null,
      oitentaVinte,
    };
  })
    // Critério sem variação (todo mundo "Sem resposta", ou um valor só) não diz nada.
    .filter((c) => c.grupos.filter((g) => g.valor !== SEM).length >= 2)
    .sort((a, b) => b.forca - a.forca);

  const daClasse = (cl: Classe) => pessoas.filter((p) => p.inscrito.classe === cl);
  const porClasse: PorQueClasse[] = CLASSES.map((classe) => {
    const g = daClasse(classe);
    const comp = g.filter((p) => p.comprou);
    return {
      classe,
      inscritos: g.length,
      compradores: comp.length,
      conversao: pct(comp.length, g.length),
      tracos: tracosMarcantes(comp, g.filter((p) => !p.comprou)),
    };
  }).filter((c) => c.inscritos > 0);

  // Inversões: classe melhor convertendo MENOS que uma pior (só com amostra).
  const ordem = porClasse.filter((c) => c.classe !== "X" && c.inscritos >= amostraMinima);
  const inversoes: Insights["inversoes"] = [];
  for (let a = 0; a < ordem.length; a++)
    for (let b = a + 1; b < ordem.length; b++)
      if (ordem[b].conversao > ordem[a].conversao + 2)
        inversoes.push({ melhor: ordem[a].classe, pior: ordem[b].classe, convMelhor: ordem[a].conversao, convPior: ordem[b].conversao });

  const baixas = pessoas.filter((p) => BAIXAS.includes(p.inscrito.classe));
  const baixasComp = baixas.filter((p) => p.comprou);
  const coletadoTotal = compradores.reduce((a, p) => a + p.coletado, 0);
  const coletadoBaixas = baixasComp.reduce((a, p) => a + p.coletado, 0);
  const altasSem = pessoas.filter((p) => ALTAS.includes(p.inscrito.classe) && !p.comprou);

  const ins: Insights = {
    totalPessoas: pessoas.length,
    compradores: compradores.length,
    conversaoGeral,
    amostraMinima,
    criterios,
    porClasse,
    inversoes,
    classesBaixas: {
      compradores: baixasComp.length,
      pctCompradores: pct(baixasComp.length, compradores.length),
      coletado: coletadoBaixas,
      pctColetado: pct(coletadoBaixas, coletadoTotal),
      tracos: tracosMarcantes(baixasComp, baixas.filter((p) => !p.comprou)),
    },
    classesAltasSemCompra: {
      inscritos: altasSem.length,
      presentes: altasSem.filter((p) => p.inscrito.checkinFeito || p.inscrito.d1 || p.inscrito.d2 || p.inscrito.d3).length,
    },
    emComum: [],
    maioresColetas: { pessoas: 0, corte: 0, coletado: 0, pctColetado: 0, porClasse: [], tracos: [] },
    recomendacoes: calcularRecomendacoes(pessoas, criterios, conversaoGeral, amostraMinima),
    frases: [],
  };
  // Maiores coletas: o quinto de cima dos compradores pelo valor recebido (mínimo 3).
  const porColeta = [...compradores].sort((a, b) => b.coletado - a.coletado);
  const top = porColeta.slice(0, Math.min(porColeta.length, Math.max(3, Math.ceil(porColeta.length * 0.2))));
  const naoCompradores = pessoas.filter((p) => !p.comprou);
  const coletadoTop = top.reduce((a, p) => a + p.coletado, 0);
  ins.maioresColetas = {
    pessoas: top.length,
    corte: top.length ? top[top.length - 1].coletado : 0,
    coletado: coletadoTop,
    pctColetado: pct(coletadoTop, coletadoTotal),
    porClasse: CLASSES.map((classe) => ({ classe, n: top.filter((p) => p.inscrito.classe === classe).length })).filter((c) => c.n),
    tracos: tracosMarcantes(top, naoCompradores, 4, 35),
  };
  ins.emComum = calcularEmComum(compradores, top, naoCompradores);
  ins.frases = frasesPrincipais(ins);
  return ins;
}

const pctTxt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";

function frasesPrincipais(i: Insights): string[] {
  const f: string[] = [];
  if (i.compradores < 3) {
    f.push(`Só ${i.compradores} comprador(es) achado(s) na base: pouco para tirar conclusão. Os números abaixo são só indicação.`);
    return f;
  }
  const fortes = i.criterios.filter((c) => c.melhor && c.pior && c.forca > 0).slice(0, 3);
  if (fortes.length) {
    f.push(
      "O que mais separa quem compra de quem não compra: " +
        fortes
          .map((c) => `<b>${c.nome}</b> (“${c.melhor!.valor}” converte ${pctTxt(c.melhor!.conversao)}, “${c.pior!.valor}” converte ${pctTxt(c.pior!.conversao)})`)
          .join("; ") +
        "."
    );
  }
  const ov = i.criterios
    .filter((c) => c.oitentaVinte && c.oitentaVinte.pctBase < 60)
    .sort((a, b) => a.oitentaVinte!.pctBase - b.oitentaVinte!.pctBase)[0];
  if (ov) {
    const o = ov.oitentaVinte!;
    f.push(
      `80/20 mais forte: <b>${pctTxt(o.pctCompradores)} dos compradores</b> estão em só <b>${pctTxt(o.pctBase)} da base</b>, em ${ov.nome}: ${o.valores.map((v) => `“${v}”`).join(", ")}.`
    );
  }
  const fracos = i.criterios.filter((c) => c.pior && c.forca <= Math.max(2, i.conversaoGeral * 0.3));
  if (fracos.length)
    f.push(`Pouca diferença entre as respostas (pesa pouco na compra): ${fracos.map((c) => c.nome).join(", ")}.`);
  if (i.inversoes.length) {
    const v = i.inversoes[0];
    f.push(
      `O score está fora de ordem: a classe <b>${v.pior}</b> converteu ${pctTxt(v.convPior)}, mais que a classe <b>${v.melhor}</b> (${pctTxt(v.convMelhor)}).` +
        (i.inversoes.length > 1 ? ` Há ${i.inversoes.length} inversões no total (lista abaixo).` : "")
    );
  } else {
    f.push("A ordem das classes bate com as vendas: classe melhor converte mais (nenhuma inversão com amostra suficiente).");
  }
  if (i.classesBaixas.compradores)
    f.push(
      `${i.classesBaixas.compradores} compradores (${pctTxt(i.classesBaixas.pctCompradores)}) vieram das classes D, E, F ou X e trouxeram ${pctTxt(i.classesBaixas.pctColetado)} do coletado.` +
        (i.classesBaixas.tracos.length
          ? ` O que eles tinham: ${i.classesBaixas.tracos.map((t) => `${t.criterio} “${t.valor}” (${pctTxt(t.pctCompradores)} deles, contra ${pctTxt(t.pctNaoCompradores)} de quem não comprou)`).join("; ")}. Se isso se repetir, vale pontuar mais esse critério.`
          : "")
    );
  if (i.classesAltasSemCompra.inscritos)
    f.push(
      `${i.classesAltasSemCompra.inscritos} leads do topo (A/B) não compraram, ${i.classesAltasSemCompra.presentes} deles estavam no evento: é aí que o score promete e a venda não vem.`
    );
  const r = i.recomendacoes;
  const sinal = (x: Sinal) => `${x.criterio} “${x.valor}” (${x.lift.toLocaleString("pt-BR")}× a média)`;
  if (r.pontuarMais.length) f.push(`<b>Pontuar mais:</b> ${r.pontuarMais.slice(0, 4).map(sinal).join("; ")}.`);
  if (r.pontuarMenos.length) f.push(`<b>Pontuar menos:</b> ${r.pontuarMenos.slice(0, 4).map(sinal).join("; ")}.`);
  return f;
}
