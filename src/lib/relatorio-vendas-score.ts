// ─────────────────────────────────────────────────────────────────────────
// Relatório "Vendas × Lead Score" — um HTML que se abre sozinho no navegador.
//
// Junta, para TODOS os eventos, cada venda registrada com a classe de Lead
// Score do comprador (tabela `inscritos`) e mostra a conversão por classe:
// quantos inscritos de cada classe compraram. É a pergunta "quais classes
// estão convertendo mais?", evento a evento e no total.
//
// Junção venda ↔ inscrito, dentro do MESMO evento:
//   1. e-mail normalizado (o caminho de sempre, igual à aba Análise);
//   2. se o e-mail não casar, telefone (DDD + 8 últimos dígitos) — muita
//      venda é lançada com o e-mail digitado diferente do da inscrição.
//
// Tudo aqui é função pura e testada; a tela só busca os dados e baixa o arquivo.
// ─────────────────────────────────────────────────────────────────────────

import { CLASSES, normalizarEmail, semAAVazio, type Classe, type Inscrito } from "./analise";
import type { Venda } from "./types";
import { calcularInsights, type Insights, type Pessoa, type Sinal } from "./insights-lead-score";
import { calcularScoreSugerido, type ScoreSugerido } from "./score-sugerido";
import { analisarAbertas, type Abertas, type Frase } from "./respostas-abertas";
import { compararComAvatar, NAO_PERGUNTADOS, type Avatar } from "./avatar-dsd";
import { CRITERIOS } from "./insights-lead-score";

export type EventoRelatorio = { id: string; nome: string; dataInicio: string | null };
export type InscritoDoEvento = Inscrito & { eventoId: string };

export type VendaComScore = {
  venda: Venda;
  inscrito: Inscrito | null;
  casouPor: "e-mail" | "telefone" | null;
  classe: Classe | "Fora da base";
};

export type LinhaClasse = {
  classe: Classe;
  inscritos: number;
  compradores: number;
  conversao: number; // % de inscritos da classe que compraram
  vendas: number;
  volume: number; // vendido (valor da venda)
  coletado: number; // recebido no evento
  pctDasVendas: number; // % das vendas casadas que vieram desta classe
};

export type ResumoEvento = {
  evento: EventoRelatorio;
  totalInscritos: number;
  totalVendas: number;
  volume: number;
  coletado: number;
  vendasCasadas: number;
  vendasForaDaBase: number;
  compradores: number;
  conversaoGeral: number;
  porClasse: LinhaClasse[];
  vendas: VendaComScore[];
  /** Inscritos cruzados com o que compraram (base dos insights). */
  pessoas: Pessoa[];
  insights: Insights | null;
  sugerido: ScoreSugerido | null;
  abertas: Abertas | null;
  avatar: Avatar | null;
};

const pct = (parte: number, todo: number) => (todo > 0 ? Math.round((parte / todo) * 1000) / 10 : 0);

/** DDD + 8 últimos dígitos. Tira o 55 do país. Devolve null se curto demais. */
export function chaveTelefone(tel: string | null | undefined): string | null {
  let d = (tel ?? "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  d = d.replace(/^0+/, "");
  if (d.length < 10) return null;
  return d.slice(0, 2) + d.slice(-8);
}

function montarClasses(inscritos: Inscrito[], casadas: VendaComScore[]): LinhaClasse[] {
  const totalCasadas = casadas.length;
  return CLASSES.map((classe) => {
    const grupo = inscritos.filter((i) => i.classe === classe);
    const vendasDaClasse = casadas.filter((v) => v.classe === classe);
    const compradores = new Set(vendasDaClasse.map((v) => v.inscrito!.email)).size;
    return {
      classe,
      inscritos: grupo.length,
      compradores,
      conversao: pct(compradores, grupo.length),
      vendas: vendasDaClasse.length,
      volume: vendasDaClasse.reduce((a, v) => a + (v.venda.valor || 0), 0),
      coletado: vendasDaClasse.reduce((a, v) => a + (v.venda.recebido || 0), 0),
      pctDasVendas: pct(vendasDaClasse.length, totalCasadas),
    };
  });
}

export function resumirEvento(evento: EventoRelatorio, inscritos: Inscrito[], vendas: Venda[]): ResumoEvento {
  const porEmail = new Map<string, Inscrito>();
  const porTel = new Map<string, Inscrito>();
  for (const i of inscritos) {
    porEmail.set(normalizarEmail(i.email), i);
    const t = chaveTelefone(i.whatsapp);
    if (t && !porTel.has(t)) porTel.set(t, i);
  }

  const lista: VendaComScore[] = vendas.map((venda) => {
    const e = normalizarEmail(venda.email);
    let inscrito = e ? porEmail.get(e) ?? null : null;
    let casouPor: VendaComScore["casouPor"] = inscrito ? "e-mail" : null;
    if (!inscrito) {
      const t = chaveTelefone(venda.telefone);
      inscrito = t ? porTel.get(t) ?? null : null;
      if (inscrito) casouPor = "telefone";
    }
    return { venda, inscrito, casouPor, classe: inscrito ? inscrito.classe : "Fora da base" };
  });
  lista.sort((a, b) => (b.venda.criadoEm || "").localeCompare(a.venda.criadoEm || ""));

  const casadas = lista.filter((v) => v.inscrito);
  const compradores = new Set(casadas.map((v) => v.inscrito!.email)).size;
  const doInscrito = new Map<string, VendaComScore[]>();
  for (const v of casadas) doInscrito.set(v.inscrito!.email, [...(doInscrito.get(v.inscrito!.email) ?? []), v]);
  const pessoas: Pessoa[] = inscritos.map((inscrito) => {
    const vs = doInscrito.get(inscrito.email) ?? [];
    return {
      inscrito,
      comprou: vs.length > 0,
      vendido: vs.reduce((a, v) => a + (v.venda.valor || 0), 0),
      coletado: vs.reduce((a, v) => a + (v.venda.recebido || 0), 0),
    };
  });
  return {
    evento,
    totalInscritos: inscritos.length,
    totalVendas: lista.length,
    volume: lista.reduce((a, v) => a + (v.venda.valor || 0), 0),
    coletado: lista.reduce((a, v) => a + (v.venda.recebido || 0), 0),
    vendasCasadas: casadas.length,
    vendasForaDaBase: lista.length - casadas.length,
    compradores,
    conversaoGeral: pct(compradores, inscritos.length),
    porClasse: montarClasses(inscritos, casadas),
    vendas: lista,
    pessoas,
    insights: inscritos.length ? calcularInsights(pessoas) : null,
    sugerido: inscritos.length ? calcularScoreSugerido(pessoas) : null,
    abertas: inscritos.length ? analisarAbertas(pessoas) : null,
    avatar: inscritos.length ? compararComAvatar(pessoas) : null,
  };
}

/** Um resumo por evento (só os que têm venda ou inscrito), mais recente primeiro. */
export function montarRelatorio(
  eventos: EventoRelatorio[],
  inscritos: InscritoDoEvento[],
  vendas: Venda[]
): { eventos: ResumoEvento[]; total: ResumoEvento } {
  const resumos = eventos
    .map((ev) =>
      resumirEvento(
        ev,
        inscritos.filter((i) => i.eventoId === ev.id),
        vendas.filter((v) => v.eventoId === ev.id)
      )
    )
    .filter((r) => r.totalVendas > 0 || r.totalInscritos > 0)
    .sort((a, b) => (b.evento.dataInicio || "").localeCompare(a.evento.dataInicio || ""));

  // Total: soma dos eventos. Só entram eventos COM lead score importado, senão
  // as vendas deles inflariam "fora da base" sem ser culpa da junção.
  const comBase = resumos.filter((r) => r.totalInscritos > 0);
  const todasCasadas = comBase.flatMap((r) => r.vendas.filter((v) => v.inscrito));
  const porClasse: LinhaClasse[] = CLASSES.map((classe) => {
    const linhas = comBase.map((r) => r.porClasse.find((c) => c.classe === classe)!);
    const inscr = linhas.reduce((a, l) => a + l.inscritos, 0);
    const comp = linhas.reduce((a, l) => a + l.compradores, 0);
    const vds = linhas.reduce((a, l) => a + l.vendas, 0);
    return {
      classe,
      inscritos: inscr,
      compradores: comp,
      conversao: pct(comp, inscr),
      vendas: vds,
      volume: linhas.reduce((a, l) => a + l.volume, 0),
      coletado: linhas.reduce((a, l) => a + l.coletado, 0),
      pctDasVendas: pct(vds, todasCasadas.length),
    };
  });
  const totalInscritos = comBase.reduce((a, r) => a + r.totalInscritos, 0);
  const compradores = comBase.reduce((a, r) => a + r.compradores, 0);
  const todasVendas = comBase.flatMap((r) => r.vendas);
  const total: ResumoEvento = {
    evento: { id: "total", nome: "Todos os eventos com lead score", dataInicio: null },
    totalInscritos,
    totalVendas: todasVendas.length,
    volume: todasVendas.reduce((a, v) => a + (v.venda.valor || 0), 0),
    coletado: todasVendas.reduce((a, v) => a + (v.venda.recebido || 0), 0),
    vendasCasadas: todasCasadas.length,
    vendasForaDaBase: todasVendas.length - todasCasadas.length,
    compradores,
    conversaoGeral: pct(compradores, totalInscritos),
    porClasse,
    vendas: [],
    pessoas: comBase.flatMap((r) => r.pessoas),
    insights: comBase.length ? calcularInsights(comBase.flatMap((r) => r.pessoas)) : null,
    sugerido: comBase.length ? calcularScoreSugerido(comBase.flatMap((r) => r.pessoas)) : null,
    abertas: comBase.length ? analisarAbertas(comBase.flatMap((r) => r.pessoas)) : null,
    avatar: comBase.length ? compararComAvatar(comBase.flatMap((r) => r.pessoas)) : null,
  };
  // AA saiu do lead score novo: some das tabelas quando não tem ninguém.
  for (const r of [...resumos, total]) r.porClasse = r.porClasse.filter(semAAVazio);
  return { eventos: resumos, total };
}

// ── HTML ────────────────────────────────────────────────────────────────

const COR: Record<string, string> = {
  AA: "#c9a35a", A: "#e2c27e", B: "#6fa8dc", C: "#8fb7a3",
  D: "#8d9bb3", E: "#a58f6f", F: "#8d6b6b", X: "#5c6b78", "Fora da base": "#3a3a3a",
};
const TEXTO_CLARO = new Set(["E", "F", "X", "Fora da base"]);
const LEGENDA: Record<string, string> = {
  AA: "Aluno no topo", A: "Topo 15%", B: "15–30%", C: "30–50%",
  D: "50–70%", E: "70–90%", F: "Últimos 10%", X: "Sem formulário",
};

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const reais = (v: number) => "R$ " + (v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const pctTxt = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
const data = (iso: string | null) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "");

function selo(classe: string) {
  const cor = COR[classe] ?? "#777";
  const txt = TEXTO_CLARO.has(classe) ? "#fff" : "#1c1d18";
  return `<span class="selo" style="background:${cor};color:${txt}">${esc(classe === "Fora da base" ? "—" : classe)}</span>`;
}

function presenca(i: Inscrito | null) {
  if (!i) return "";
  const dias = [i.d1 && "D1", i.d2 && "D2", i.d3 && "D3"].filter(Boolean).join(" ");
  return dias || (i.checkinFeito ? "Sim" : "Não");
}

/** Homens x mulheres: conversão sobre inscritos e sobre presentes, e quanto cada grupo pagou. */
export function porGenero(pessoas: Pessoa[]) {
  const grupo = (p: Pessoa) => {
    const g = p.inscrito.extras.genero ?? p.inscrito.extras.genero_inferido;
    const t = typeof g === "string" ? g.trim().toLowerCase() : "";
    return t.startsWith("f") ? "Mulheres" : t.startsWith("m") ? "Homens" : "Sem resposta";
  };
  const presente = (p: Pessoa) => p.inscrito.checkinFeito || p.inscrito.d1 || p.inscrito.d2 || p.inscrito.d3;
  return ["Mulheres", "Homens", "Sem resposta"]
    .map((nome) => {
      const g = pessoas.filter((p) => grupo(p) === nome);
      const pres = g.filter(presente);
      const comp = g.filter((p) => p.comprou);
      const vendido = comp.reduce((a, p) => a + p.vendido, 0);
      const coletado = comp.reduce((a, p) => a + p.coletado, 0);
      return {
        nome,
        inscritos: g.length,
        presentes: pres.length,
        compradores: comp.length,
        convInscritos: pct(comp.length, g.length),
        convPresentes: pct(pres.filter((p) => p.comprou).length, pres.length),
        integral: comp.filter((p) => p.vendido > 0 && p.coletado >= 0.9 * p.vendido).length,
        vendido,
        coletado,
      };
    })
    .filter((l) => l.inscritos > 0);
}

function tabelaGenero(r: ResumoEvento) {
  const l = porGenero(r.pessoas);
  if (!l.length || l.every((x) => x.nome === "Sem resposta")) return "";
  const linhas = l
    .map(
      (x) => `<tr><td>${x.nome}</td><td class="n">${x.inscritos}</td><td class="n">${x.presentes}</td><td class="n">${x.compradores}</td><td class="n">${pctTxt(x.convInscritos)}</td><td class="n"><b>${pctTxt(x.convPresentes)}</b></td><td class="n">${x.integral}</td><td class="n">${reais(x.vendido)}</td><td class="n">${reais(x.coletado)}</td><td class="n">${pctTxt(pct(x.coletado, x.vendido))}</td></tr>`
    )
    .join("");
  return `<h3>Homens x mulheres</h3><div class="rolar"><table class="classes"><thead><tr><th>Gênero</th><th class="n">Inscritos</th><th class="n">Presentes</th><th class="n">Compraram</th><th class="n">Conversão (inscritos)</th><th class="n">Conversão (presentes)</th><th class="n">Pagaram integral</th><th class="n">Vendido</th><th class="n">Coletado</th><th class="n">% coletado</th></tr></thead><tbody>${linhas}</tbody></table></div>
<p class="nota">Gênero respondido no formulário de inscrição (ou deduzido pelo nome quando o painel fez isso). “Pagaram integral” = coletou 90% ou mais do vendido no evento.</p>`;
}

function tabelaClasses(r: ResumoEvento) {
  const maxConv = Math.max(1, ...r.porClasse.map((c) => c.conversao));
  const melhor = [...r.porClasse].filter((c) => c.inscritos >= 5 && c.compradores > 0).sort((a, b) => b.conversao - a.conversao)[0];
  const linhas = r.porClasse
    .filter((c) => c.inscritos > 0 || c.vendas > 0)
    .map(
      (c) => `<tr${melhor && c.classe === melhor.classe ? ' class="melhor"' : ""}>
<td>${selo(c.classe)} <span class="leg">${esc(LEGENDA[c.classe])}</span></td>
<td class="n">${c.inscritos}</td><td class="n">${c.compradores}</td>
<td class="barra"><div><i style="width:${(100 * c.conversao) / maxConv}%;background:${COR[c.classe]}"></i></div><b>${pctTxt(c.conversao)}</b></td>
<td class="n">${c.vendas}</td><td class="n">${pctTxt(c.pctDasVendas)}</td><td class="n">${reais(c.volume)}</td><td class="n">${reais(c.coletado)}</td><td class="n">${pctTxt(pct(c.coletado, c.volume))}</td><td class="n">${c.vendas ? reais(c.coletado / c.vendas) : "—"}</td></tr>`
    )
    .join("");
  return `<div class="rolar"><table class="classes"><thead><tr><th>Classe</th><th class="n">Inscritos</th><th class="n">Compraram</th><th>Conversão</th><th class="n">Vendas</th><th class="n">% das vendas</th><th class="n">Vendido</th><th class="n">Coletado</th><th class="n">% coletado</th><th class="n">Coletado por venda</th></tr></thead><tbody>${linhas}</tbody></table></div>
${melhor ? `<p class="nota">Maior conversão: <b>classe ${esc(melhor.classe)}</b> (${pctTxt(melhor.conversao)} dos inscritos compraram). Classes com menos de 5 inscritos não entram no destaque.</p>` : ""}`;
}

function kpis(r: ResumoEvento) {
  const k = (v: string, l: string) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
  return `<div class="kpis">${k(String(r.totalVendas), "Vendas")}${k(reais(r.volume), "Vendido")}${k(reais(r.coletado), "Coletado no evento")}${k(pctTxt(pct(r.coletado, r.volume)), "% coletado")}${k(String(r.totalInscritos), "Inscritos com score")}${k(String(r.compradores), "Inscritos que compraram")}${k(pctTxt(r.conversaoGeral), "Conversão geral")}${k(String(r.vendasForaDaBase), "Vendas fora da base")}</div>`;
}

function tabelaVendas(r: ResumoEvento) {
  if (!r.vendas.length) return `<p class="vazio">Nenhuma venda registrada neste evento.</p>`;
  const linhas = r.vendas
    .map(({ venda: v, inscrito: i, casouPor, classe }) => `<tr data-classe="${esc(classe)}">
<td>${selo(classe)}</td><td class="n">${i?.nota != null ? Math.round(i.nota) : ""}</td>
<td>${esc(v.cliente)}<small>${esc(v.email ?? "")}</small></td>
<td>${esc(v.closerNome)}</td><td>${esc(v.produto ?? "")}</td>
<td class="n">${reais(v.valor)}</td><td class="n">${reais(v.recebido)}</td>
<td>${data(v.dataVenda ?? v.criadoEm?.slice(0, 10) ?? null)}</td>
<td>${esc(presenca(i))}</td><td>${i?.jaAluno === true ? "Sim" : i?.jaAluno === false ? "Não" : ""}</td>
<td>${esc(i?.faturamento ?? "")}</td><td>${esc(casouPor ?? "não achado")}</td></tr>`)
    .join("");
  const filtros = ["Todas", ...CLASSES, "Fora da base"]
    .filter((c) => c === "Todas" || r.vendas.some((v) => v.classe === c))
    .map((c) => `<button type="button" data-filtro="${esc(c)}"${c === "Todas" ? ' class="ativo"' : ""}>${esc(c)}</button>`)
    .join("");
  return `<div class="filtros">${filtros}</div><div class="rolar"><table class="vendas"><thead><tr><th>Classe</th><th class="n">Nota</th><th>Cliente</th><th>Closer</th><th>Produto</th><th class="n">Vendido</th><th class="n">Coletado</th><th>Data</th><th>Presença</th><th>Aluno</th><th>Faturamento</th><th>Achado por</th></tr></thead><tbody>${linhas}</tbody></table></div>`;
}


function blocoSugerido(sg: ScoreSugerido | null) {
  if (!sg)
    return `<p class="nota">Ainda não dá para sugerir um score novo: são precisos pelo menos 30 pessoas que responderam o formulário e 5 compradores entre elas.</p>`;
  const n1 = (n: number | null) => (n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
  const linhasComp = sg.comparacao
    .filter((c) => c.atual.n || c.sugerido.n)
    .map((c) => `<tr><td>${selo(c.classe)}</td>
<td class="n">${c.atual.n}</td><td class="n">${c.atual.compradores}</td><td class="n"><b>${c.atual.n ? pctTxt(c.atual.conversao) : "—"}</b></td><td class="n">${reais(c.atual.coletado)}</td>
<td class="n sep">${c.sugerido.n}</td><td class="n">${c.sugerido.compradores}</td><td class="n"><b>${c.sugerido.n ? pctTxt(c.sugerido.conversao) : "—"}</b></td><td class="n">${reais(c.sugerido.coletado)}</td></tr>`)
    .join("");
  const regras = sg.regras
    .map((r) => `<details${r.peso >= 10 ? " open" : ""}><summary><b>${esc(r.pergunta)}</b> <span class="leg">peso sugerido ${n1(r.peso)} pts · hoje ${n1(r.pesoAtual)} pts</span></summary>
<div class="rolar"><table><thead><tr><th>Resposta</th><th class="n">Inscritos</th><th class="n">Compraram</th><th class="n">Conversão</th><th class="n">Pontos hoje</th><th class="n">Pontos sugeridos</th></tr></thead><tbody>${r.respostas
      .map((x) => {
        const sobe = x.ptsAtual != null && r.pesoAtual ? x.ptsSugerido / (r.peso || 1) - x.ptsAtual / r.pesoAtual : 0;
        return `<tr${x.inscritos < 10 ? ' class="pouca"' : ""}><td>${esc(x.valor)}</td><td class="n">${x.inscritos}</td><td class="n">${x.compradores}</td><td class="n">${pctTxt(x.conversao)}</td><td class="n">${n1(x.ptsAtual)}</td><td class="n"><b>${n1(x.ptsSugerido)}</b> ${sobe >= 0.25 ? '<span class="sobe">▲</span>' : sobe <= -0.25 ? '<span class="desce">▼</span>' : ""}</td></tr>`;
      })
      .join("")}</tbody></table></div></details>`)
    .join("");
  const baixos = sg.compradoresBaixos.length
    ? `<h4>Compradores que o score atual colocou em D, E ou F (${sg.compradoresBaixos.length})</h4>
<p class="nota">Ordenados pelo que pagaram. “Por que estava baixo” = respostas que hoje valem pouco e que, nas vendas reais, compram bem.</p>
<div class="rolar"><table><thead><tr><th>Comprador</th><th class="n">Coletado</th><th>Hoje</th><th>Sugerido</th><th>Por que estava baixo</th></tr></thead><tbody>${sg.compradoresBaixos
        .map((c) => `<tr><td>${esc(c.nome)}<small>${esc(c.email)}</small></td><td class="n">${reais(c.coletado)}</td><td>${selo(c.classeAtual)} <small>nota ${n1(c.notaAtual)}</small></td><td>${selo(c.classeSugerida)} <small>nota ${n1(c.notaSugerida)}</small></td><td>${c.motivos.length ? esc(c.motivos.join("; ")) : '<span class="leg">nenhuma resposta explica: comprou por outro motivo (presença, closer, relação)</span>'}</td></tr>`)
        .join("")}</tbody></table></div>`
    : "";
  const sobeDesce = (a: number, b: number) => (b > a ? `subiria de ${pctTxt(a)} para <b>${pctTxt(b)}</b>` : `ficaria em ${pctTxt(b)} (hoje ${pctTxt(a)})`);
  return `<div class="caixa ok"><p><b>Resumo:</b> com o score sugerido, a conversão do topo (os 30% melhores, A+B) ${sobeDesce(sg.topo.atual, sg.topo.sugerido)}, e o topo passaria a ter <b>${pctTxt(sg.topo.pctCompradoresSugerido)} dos compradores</b> (hoje ${pctTxt(sg.topo.pctCompradoresAtual)}).${sg.compradoresBaixos.length ? ` Dos ${sg.compradoresBaixos.length} compradores que hoje estão em D/E/F, <b>${sg.sobemParaTopo}</b> subiriam para A ou B.` : ""}</p>
${sg.perfilA.length ? `<p><b>Perfil do lead A pelas vendas reais:</b></p><ul>${sg.perfilA.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</div>
<h4>Conversão por classe: score de hoje x score sugerido</h4>
<div class="rolar"><table><thead><tr><th></th><th class="n" colspan="4">Hoje</th><th class="n sep" colspan="4">Sugerido</th></tr><tr><th>Classe</th><th class="n">Pessoas</th><th class="n">Compraram</th><th class="n">Conversão</th><th class="n">Coletado</th><th class="n sep">Pessoas</th><th class="n">Compraram</th><th class="n">Conversão</th><th class="n">Coletado</th></tr></thead><tbody>${linhasComp}</tbody></table></div>
<p class="nota">O score sugerido não tem AA: aluno passa a ser só uma das perguntas. Classes pelos mesmos cortes de posição de hoje (A = 15% de cima, B = 15–30%, C = 30–50%, D = 50–70%, E = 70–90%, F = últimos 10%). Só entram as ${sg.respondentes} pessoas que responderam o formulário.</p>
<h4>Nova pontuação, pergunta por pergunta</h4>
<p class="nota">A pergunta que mais separa comprador de não comprador ganha mais peso; as melhores respostas somam 100. ▲ = resposta que deve ganhar pontos; ▼ = que deve perder. Linhas apagadas têm menos de 10 pessoas (os pontos delas foram puxados para a média). Presença fica fora porque o score é para priorizar antes do evento.</p>
${regras}
${baixos}
<p class="nota"><b>Atenção:</b> esta pontuação foi tirada destas mesmas vendas, então tende a parecer melhor aqui do que vai ser no próximo evento. Valide aplicando no próximo evento antes de trocar a regra de vez.</p>`;
}

function frasesHtml(l: Frase[], limite = 40) {
  if (!l.length) return `<p class="nota">—</p>`;
  return `<ul class="frasesc">${l
    .slice(0, limite)
    .map((f) => `<li>“${esc(f.texto)}” <span class="leg">${selo(f.classe)}${f.comprou ? ` comprou · ${reais(f.coletado)}` : ""} · ${esc(f.pergunta)}</span></li>`)
    .join("")}</ul>${l.length > limite ? `<p class="nota">+ ${l.length - limite} frases (estão nos dados do arquivo).</p>` : ""}`;
}

function blocoAbertas(ab: Abertas | null) {
  if (!ab)
    return `<h3>Dores reais (respostas abertas)</h3><p class="nota">Este grupo não tem respostas abertas suficientes (o formulário do evento não perguntou, ou menos de 20 pessoas responderam).</p>`;
  const linhas = ab.temas
    .map((t) => `<tr${t.lift >= 1.3 && t.compradores >= 2 ? ' class="destaque"' : ""}><td>${esc(t.nome)}<small>${esc(t.grupo)}</small></td><td class="n">${t.pessoas}</td><td class="n">${t.compradores}</td><td class="n"><b>${pctTxt(t.conversao)}</b></td><td class="n">${t.lift.toLocaleString("pt-BR")}×</td><td class="n">${reais(t.coletado)}</td></tr>`)
    .join("");
  const frases = ab.temas
    .map((t) => `<details><summary><b>${esc(t.nome)}</b> <span class="leg">${t.compradores} compradores de ${t.pessoas} · ${pctTxt(t.conversao)}</span></summary>
<h4>O que escreveram os que compraram</h4>${frasesHtml(t.frasesCompradores)}
<h4>Exemplos de quem não comprou</h4>${frasesHtml(t.frasesOutros, 8)}</details>`)
    .join("");
  const porComprador = ab.porComprador
    .map((c) => `<tr><td>${selo(c.classe)}</td><td class="n">${reais(c.coletado)}</td>${PERGUNTAS_TITULOS.map((t) => `<td>${esc(c.respostas[t] ?? "")}</td>`).join("")}<td><small>${esc(c.temas.join(" · ") || "sem tema")}</small></td></tr>`)
    .join("");
  return `<h3>Dores reais (respostas abertas)</h3>
<p>Cada resposta é lida <b>inteira</b> e entra nos temas de sentido que ela expressa (uma frase pode ter mais de um). Os temas de negócio são as dores do avatar da mentoria; os clínicos vêm das respostas dos eventos. ${ab.responderam} pessoas responderam com conteúdo; ${ab.compradores} compraram (média ${pctTxt(ab.conversaoMedia)}).</p>
<div class="rolar"><table><thead><tr><th>Tema</th><th class="n">Pessoas</th><th class="n">Compraram</th><th class="n">Conversão</th><th class="n">× média</th><th class="n">Coletado</th></tr></thead><tbody>${linhas}
<tr class="pouca"><td>Sem tema reconhecido</td><td class="n">${ab.semTema.pessoas}</td><td class="n">${ab.semTema.compradores}</td><td class="n">${pctTxt(ab.semTema.conversao)}</td><td></td><td></td></tr></tbody></table></div>
<p class="nota">Linhas destacadas: tema que converte 1,3× a média ou mais. Quem respondeu as duas perguntas com detalhe converteu ${pctTxt(ab.detalhadas.conversao)} (${ab.detalhadas.pessoas}); quem respondeu curto, ${pctTxt(ab.curtas.conversao)} (${ab.curtas.pessoas}).</p>
<h4>As frases completas, tema por tema</h4>${frases}
${ab.semTema.frases.length ? `<details><summary><b>Compradores cuja resposta não caiu em nenhum tema</b> (${ab.semTema.frases.length} frases)</summary>${frasesHtml(ab.semTema.frases)}</details>` : ""}
<details><summary><b>O que cada comprador escreveu</b> (${ab.porComprador.length}, do que mais pagou ao que menos pagou)</summary>
<div class="rolar"><table><thead><tr><th>Classe</th><th class="n">Coletado</th>${PERGUNTAS_TITULOS.map((t) => `<th>${esc(t)}</th>`).join("")}<th>Temas</th></tr></thead><tbody>${porComprador}</tbody></table></div></details>
<p class="nota">A classificação aqui é feita por expressões (sem IA), para ser instantânea no app. A leitura fina, frase por frase e pelo contexto, é feita pelo Claude a partir do arquivo: ele leva todas as respostas embutidas.</p>`;
}
const PERGUNTAS_TITULOS = ["Maior barreira / dificuldade", "O que mais confunde"];

function blocoAvatar(av: Avatar | null) {
  if (!av) return "";
  const crit = av.criterios
    .map((c) => `<tr><td>${esc(c.nome)}</td><td class="n">${esc(c.alunas)}</td><td class="n">${pctTxt(c.pctBase)}</td><td class="n"><b>${pctTxt(c.pctCompradores)}</b></td><td class="n">${pctTxt(c.convBate)}</td><td class="n">${pctTxt(c.convNaoBate)}</td><td class="n">${c.comDado}</td></tr>`)
    .join("");
  const ader = av.porAderencia
    .filter((x) => x.pessoas)
    .map((x) => `<tr><td>${esc(x.bate)}</td><td class="n">${x.pessoas}</td><td class="n">${x.compradores}</td><td class="n"><b>${pctTxt(x.conversao)}</b></td><td class="n">${reais(x.coletado)}</td></tr>`)
    .join("");
  const ac = av.avatarCompleto;
  return `<h3>Comparação com o avatar da Mentoria DSD</h3>
<p class="nota">Avatar tirado das 168 alunas que compraram a mentoria: mulher, mais de 45 anos, fatura mais de R$ 7.500/mês, consultório próprio, fatura menos de R$ 5.000 com perio, sem convênio; dor principal é cobrar alto e fechar o tratamento.</p>
<div class="rolar"><table><thead><tr><th>Critério do avatar</th><th class="n">Nas alunas</th><th class="n">Nos inscritos</th><th class="n">Nos compradores</th><th class="n">Conversão de quem bate</th><th class="n">De quem não bate</th><th class="n">Pessoas com dado</th></tr></thead><tbody>${crit}</tbody></table></div>
<h4>Quanto mais perto do avatar, mais compra?</h4>
<div class="rolar"><table><thead><tr><th>Bate com mulher + 45+ + fatura acima de R$ 7.500</th><th class="n">Pessoas</th><th class="n">Compraram</th><th class="n">Conversão</th><th class="n">Coletado</th></tr></thead><tbody>${ader}</tbody></table></div>
${ac.pessoas ? `<p>Das <b>${ac.pessoas}</b> pessoas que são o avatar completo, <b>${ac.emClasseBaixa}</b> estão hoje em D, E ou F no score. Classes delas: ${av.avatarCompletoPorClasse.map((x) => `${selo(x.classe)} ${x.n}${x.compradores ? ` (${x.compradores} compraram)` : ""}`).join(" ")}.</p>` : ""}
<p class="nota"><b>Não perguntado no formulário do evento</b> (falta coletar para comparar com o avatar): ${NAO_PERGUNTADOS.map(esc).join("; ")}.</p>`;
}

/**
 * Dados por pessoa, sem nome/e-mail/telefone, embutidos no HTML para análise
 * posterior (o arquivo pode ser enviado para o Claude ler os números reais).
 */
function dadosEmbutidos(rel: { eventos: ResumoEvento[] }) {
  const linhas = rel.eventos.flatMap((r) =>
    r.pessoas.map((p) => {
      const i = p.inscrito;
      const o: Record<string, unknown> = {
        evento: r.evento.nome, classe: i.classe, nota: i.nota, perfil: i.perfil, comprometimento: i.comprometimento,
        comprou: p.comprou, vendido: p.vendido, coletado: p.coletado,
      };
      for (const c of CRITERIOS) o[c.nome] = c.ler(i);
      for (const k of ["barreira", "mais_confuso", "comentario", "pretende_participar", "genero", "utm_campaign", "utm_content"])
        if (typeof i.extras[k] === "string") o[k] = i.extras[k];
      return o;
    })
  );
  return JSON.stringify(linhas).replace(/</g, "\\u003c");
}

function blocoInsights(ins: Insights | null, sg: ScoreSugerido | null, ab: Abertas | null, av: Avatar | null) {
  if (!ins) return "";
  const frases = ins.frases.map((f) => `<li>${f}</li>`).join("");
  const r = ins.recomendacoes;
  const tabSinais = (l: Sinal[], vazio: string) =>
    l.length
      ? `<div class="rolar"><table><thead><tr><th>Pergunta</th><th>Resposta</th><th class="n">Inscritos</th><th class="n">Conversão</th><th class="n">× média</th><th class="n">Nota média que o score dá</th></tr></thead><tbody>${l
          .map((x) => `<tr><td>${esc(x.criterio)}</td><td>${esc(x.valor)}</td><td class="n">${x.inscritos}</td><td class="n">${pctTxt(x.conversao)}</td><td class="n">${x.lift.toLocaleString("pt-BR")}×</td><td class="n">${x.notaMedia.toLocaleString("pt-BR")} <small>(média geral ${x.notaGeral.toLocaleString("pt-BR")})</small></td></tr>`)
          .join("")}</tbody></table></div>`
      : `<p class="nota">${vazio}</p>`;
  const lista = (l: string[]) => (l.length ? l.join(", ") : "nenhuma");
  const padroes = `<h4>Padrões: o que pontuar mais e o que pontuar menos</h4>
<div class="caixa mais"><b>Pontuar MAIS</b> — respostas que compram acima da média, mas o score dá a elas nota média ou menor (não reconhece):${tabSinais(r.pontuarMais, "Nenhuma resposta com amostra suficiente está sendo subvalorizada pelo score.")}</div>
<div class="caixa menos"><b>Pontuar MENOS</b> — compram abaixo da média, mas o score dá a elas nota média ou maior (valoriza demais):${tabSinais(r.pontuarMenos, "Nenhuma resposta com amostra suficiente está sendo supervalorizada pelo score.")}</div>
<div class="caixa ok"><b>Score acertando</b> — compram acima da média e já recebem nota acima da média:${tabSinais(r.certos.slice(0, 8), "Nenhuma resposta se destacou ao mesmo tempo em nota e em compra.")}</div>
<ul><li>Perguntas do score que mais separam quem compra (merecem peso maior): <b>${esc(lista(r.criteriosFortes))}</b>.</li>
<li>Perguntas do score que quase não mudam a chance de compra (peso pode cair): <b>${esc(lista(r.criteriosFracos))}</b>.</li>
${r.foraDoScore.length ? `<li>Fora do score, mas separa muito: <b>${esc(r.foraDoScore.join(", "))}</b>. Vale usar na priorização durante o evento.</li>` : ""}</ul>`;
  const comum = ins.emComum.length
    ? `<h4>O que os compradores têm em comum (todas as classes)</h4>
<p class="nota">Em cada pergunta da pesquisa, a resposta mais comum entre quem comprou, comparada com quem não comprou. As primeiras linhas são as que mais diferenciam.</p>
<div class="rolar"><table><thead><tr><th>Pergunta</th><th>Resposta mais comum de quem comprou</th><th class="n">% dos compradores</th><th class="n">% dos que mais coletaram</th><th class="n">% de quem não comprou</th></tr></thead><tbody>${ins.emComum
        .map((c) => `<tr${c.pctCompradores - c.pctNaoCompradores >= 10 ? ' class="destaque"' : ""}><td>${esc(c.criterio)}</td><td>${esc(c.valor)}</td><td class="n">${pctTxt(c.pctCompradores)}</td><td class="n">${pctTxt(c.pctTopColeta)}</td><td class="n">${pctTxt(c.pctNaoCompradores)}</td></tr>`)
        .join("")}</tbody></table></div>`
    : "";
  const mc = ins.maioresColetas;
  const coletas = mc.pessoas
    ? `<h4>Quem mais coletou: o que tem em comum</h4>
<p>Os <b>${mc.pessoas}</b> compradores que mais pagaram no evento (a partir de ${reais(mc.corte)} cada) trouxeram <b>${pctTxt(mc.pctColetado)}</b> do coletado. Classes deles: ${mc.porClasse.map((c) => `${selo(c.classe)} ${c.n}`).join(" ")}.</p>
${mc.tracos.length ? `<ul>${mc.tracos.map((t) => `<li>${esc(t.criterio)} “${esc(t.valor)}”: ${pctTxt(t.pctCompradores)} deles, contra ${pctTxt(t.pctNaoCompradores)} de quem não comprou.</li>`).join("")}</ul>` : `<p class="nota">Nenhuma resposta se destaca nesse grupo em relação a quem não comprou.</p>`}`
    : "";
  const crit = ins.criterios
    .map((c) => {
      const maxC = Math.max(1, ...c.grupos.map((g) => g.conversao));
      const linhas = c.grupos
        .map((g) => {
          const pouca = g.inscritos < ins.amostraMinima;
          return `<tr${pouca ? ' class="pouca"' : ""}><td>${esc(g.valor)}</td><td class="n">${g.inscritos}</td><td class="n">${g.compradores}</td>
<td class="barra"><div><i style="width:${(100 * g.conversao) / maxC}%;background:var(--ac)"></i></div><b>${pctTxt(g.conversao)}</b></td>
<td class="n">${pctTxt(g.pctCompradores)}</td><td class="n">${pctTxt(g.pctBase)}</td><td class="n">${reais(g.coletado)}</td><td class="n">${g.compradores ? g.lift.toLocaleString("pt-BR") + "×" : "—"}</td></tr>`;
        })
        .join("");
      const ov = c.oitentaVinte
        ? `<p class="nota">80/20: ${pctTxt(c.oitentaVinte.pctCompradores)} dos compradores estão em ${pctTxt(c.oitentaVinte.pctBase)} da base (${c.oitentaVinte.valores.map((v) => "“" + esc(v) + "”").join(", ")}).</p>`
        : "";
      return `<details><summary><b>${esc(c.nome)}</b> <span class="leg">diferença entre a melhor e a pior resposta: ${c.forca.toLocaleString("pt-BR")} pontos</span></summary>
<div class="rolar"><table><thead><tr><th>Resposta</th><th class="n">Inscritos</th><th class="n">Compraram</th><th>Conversão</th><th class="n">% dos compradores</th><th class="n">% da base</th><th class="n">Coletado</th><th class="n">× média</th></tr></thead><tbody>${linhas}</tbody></table></div>${ov}</details>`;
    })
    .join("");
  const classes = ins.porClasse
    .map((c) => {
      const tr = c.tracos.length
        ? c.tracos.map((t) => `${esc(t.criterio)} “${esc(t.valor)}” (${pctTxt(t.pctCompradores)} dos compradores, ${pctTxt(t.pctNaoCompradores)} dos que não compraram)`).join("; ")
        : c.compradores
          ? "os compradores não se diferenciam dos outros da classe em nenhum critério"
          : "ninguém comprou";
      return `<li>${selo(c.classe)} <b>${pctTxt(c.conversao)}</b> (${c.compradores} de ${c.inscritos}): ${tr}.</li>`;
    })
    .join("");
  const inv = ins.inversoes.length
    ? `<h4>Classes fora de ordem</h4><ul>${ins.inversoes.map((v) => `<li>Classe ${esc(v.pior)} converteu ${pctTxt(v.convPior)}, mais que a ${esc(v.melhor)} (${pctTxt(v.convMelhor)}).</li>`).join("")}</ul>`
    : "";
  return `<div class="insights">${blocoAvatar(av)}<h3>Lead score sugerido pelas vendas reais</h3>${blocoSugerido(sg)}${blocoAbertas(ab)}<details class="descr"><summary><b>Análise descritiva</b> <span class="leg">o que os compradores têm em comum, quem mais coletou, cada pergunta em detalhe</span></summary><h4>Resumo</h4><ul class="frases">${frases}</ul>
${padroes}
${comum}
${coletas}
<h4>Por que cada classe converte</h4><p class="nota">O que os compradores de cada classe têm a mais que os não compradores da mesma classe.</p><ul class="porclasse">${classes}</ul>${inv}
<h4>Cada pergunta em detalhe, da que mais separa à que menos separa</h4>
<p class="nota">“× média” = quantas vezes essa resposta converte mais (ou menos) que a média de ${pctTxt(ins.conversaoGeral)}. Linhas apagadas têm menos de ${ins.amostraMinima} inscritos: amostra pequena, não tire conclusão delas.</p>
${crit}</details></div>`;
}

export function gerarHtmlRelatorio(
  rel: { eventos: ResumoEvento[]; total: ResumoEvento },
  geradoEm: Date = new Date()
): string {
  const quando = geradoEm.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const opcoes = rel.eventos.map((r, n) => `<option value="ev${n}">${esc(r.evento.nome)}</option>`).join("");
  const secoes = rel.eventos
    .map(
      (r, n) => `<section class="evento" id="ev${n}">
<h2>${esc(r.evento.nome)} <small>${data(r.evento.dataInicio)}</small></h2>
${kpis(r)}
${r.totalInscritos ? `<h3>Conversão por classe</h3>${tabelaClasses(r)}${tabelaGenero(r)}` : `<p class="vazio">Este evento não tem lead score importado na aba Análise, então as vendas aparecem sem classe.</p>`}
<h3>Todas as vendas (${r.totalVendas})</h3>
${tabelaVendas(r)}
</section>`
    )
    .join("");

  const comInsights = rel.eventos.filter((r) => r.insights);
  const insightsFinais = rel.total.insights
    ? `<section id="insights"><h2>Insights: qual lead score potencializar</h2>
<p class="sub">Todos os eventos com lead score juntos. Cada evento separado está logo abaixo, para conferir se o padrão se repete.</p>
${blocoInsights(rel.total.insights, rel.total.sugerido, rel.total.abertas, rel.total.avatar)}
${comInsights.length > 1 ? comInsights.map((r) => `<details class="evins"><summary><b>Insights só de ${esc(r.evento.nome)}</b></summary>${blocoInsights(r.insights, r.sugerido, r.abertas, r.avatar)}</details>`).join("") : ""}</section>`
    : "";
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vendas por Lead Score</title>
<style>
:root{--bg:#f6f4ef;--card:#fff;--tx:#1c1d18;--mut:#6b6a63;--bd:#e4e0d6;--ac:#9a7b3c}
@media (prefers-color-scheme:dark){:root{--bg:#141412;--card:#1e1e1b;--tx:#ecebe6;--mut:#a3a199;--bd:#33322d;--ac:#d4b16a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:1200px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:20px;margin:0 0 12px}h2 small{color:var(--mut);font-weight:400;font-size:14px}
h3{font-size:15px;margin:22px 0 8px;color:var(--ac);text-transform:uppercase;letter-spacing:.04em}
.sub{color:var(--mut);margin:0 0 16px}
section{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:18px;margin:16px 0}
.topo{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:12px 0}
select{font:inherit;padding:8px 10px;border-radius:10px;border:1px solid var(--bd);background:var(--card);color:var(--tx);max-width:100%}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px}
.kpi{border:1px solid var(--bd);border-radius:10px;padding:10px}.kpi b{display:block;font-size:20px;font-variant-numeric:tabular-nums}.kpi span{color:var(--mut);font-size:12px}
.rolar{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}
th{text-align:left;font-size:12px;color:var(--mut);font-weight:600;padding:8px 6px;border-bottom:1px solid var(--bd);white-space:nowrap}
td{padding:8px 6px;border-bottom:1px solid var(--bd);vertical-align:top}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
td small{display:block;color:var(--mut);font-size:12px}
.selo{display:inline-block;min-width:30px;text-align:center;font-weight:700;font-size:12px;border-radius:6px;padding:2px 6px}
.leg{color:var(--mut);font-size:12px}
.barra{min-width:170px}.barra div{display:inline-block;width:110px;height:10px;background:var(--bd);border-radius:5px;overflow:hidden;vertical-align:middle;margin-right:8px}.barra i{display:block;height:100%}
tr.melhor td{background:color-mix(in srgb,var(--ac) 12%,transparent)}
h4{font-size:14px;margin:18px 0 6px}.insights ul{padding-left:18px;margin:6px 0}.insights li{margin:6px 0}
.frases li{font-size:15px}details{border:1px solid var(--bd);border-radius:10px;padding:8px 10px;margin:8px 0}summary{cursor:pointer}
details.evins{margin-top:14px}.caixa{border-left:4px solid var(--bd);padding:6px 0 6px 12px;margin:10px 0}.caixa.mais{border-color:#3f9a5a}.caixa.menos{border-color:#c0564b}.caixa.ok{border-color:var(--ac)}td.sep,th.sep{border-left:2px solid var(--bd)}.sobe{color:#3f9a5a}.desce{color:#c0564b}details.descr{margin-top:22px}
.frasesc{padding-left:18px}.frasesc li{margin:6px 0}
tr.destaque td{background:color-mix(in srgb,var(--ac) 12%,transparent)}
tr.pouca td{opacity:.5}
.nota,.vazio{color:var(--mut);font-size:13px}
.filtros{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
.filtros button{font:inherit;font-size:13px;padding:5px 10px;border-radius:999px;border:1px solid var(--bd);background:transparent;color:var(--tx);cursor:pointer}
.filtros button.ativo{background:var(--ac);border-color:var(--ac);color:#fff}
@media print{.topo,.filtros{display:none}details{display:block}section{break-inside:avoid-page}}
</style></head><body><main>
<h1>Vendas por Lead Score</h1>
<p class="sub">Comercial Cristina Miura · gerado em ${esc(quando)} · venda ligada ao inscrito do mesmo evento pelo e-mail ou, se não achar, pelo telefone.</p>
<section id="total"><h2>Resumo de todos os eventos</h2>${kpis(rel.total)}<h3>Conversão por classe (soma dos eventos com lead score)</h3>${tabelaClasses(rel.total)}${tabelaGenero(rel.total)}
<p class="nota">Conversão = inscritos da classe que compraram ÷ inscritos da classe. “% das vendas” = quanto das vendas achadas na base veio de cada classe. “Vendido” = valor da venda; “Coletado” = o que foi recebido no evento; “% coletado” = coletado ÷ vendido. “Fora da base” = venda cujo comprador não foi achado entre os inscritos do evento.</p></section>
<div class="topo"><label for="ev">Evento:</label><select id="ev"><option value="">Todos os eventos</option>${opcoes}</select></div>
${secoes}
${insightsFinais}
</main>
<script id="dados-analise" type="application/json">${dadosEmbutidos(rel)}</script>
<script>
document.getElementById('ev').addEventListener('change',function(){var v=this.value;document.querySelectorAll('section.evento').forEach(function(s){s.style.display=!v||s.id===v?'':'none'});});
document.querySelectorAll('.filtros').forEach(function(f){f.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;f.querySelectorAll('button').forEach(function(x){x.classList.toggle('ativo',x===b)});var c=b.dataset.filtro;f.nextElementSibling.querySelectorAll('tbody tr').forEach(function(tr){tr.style.display=c==='Todas'||tr.dataset.classe===c?'':'none'});});});
</script>
</body></html>`;
}
