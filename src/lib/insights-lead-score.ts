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
  frases: string[];
};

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
function tracosMarcantes(comp: Pessoa[], nao: Pessoa[], limite = 3) {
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
      if (pc >= 40 && pc - pn >= 10) out.push({ criterio: c.nome, valor, pctCompradores: pc, pctNaoCompradores: pn, dif: pc - pn });
    }
  }
  return out
    .sort((a, b) => b.dif - a.dif)
    .filter((t, i, l) => l.findIndex((x) => x.criterio === t.criterio) === i) // um traço por critério
    .slice(0, limite)
    .map(({ dif: _dif, ...t }) => t);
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
    frases: [],
  };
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
      `${i.classesAltasSemCompra.inscritos} leads AA/A/B não compraram, ${i.classesAltasSemCompra.presentes} deles estavam no evento: é aí que o score promete e a venda não vem.`
    );
  return f;
}
