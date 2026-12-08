"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Download, ExternalLink, RefreshCw, Upload } from "lucide-react";
import { supabase } from "@/lib/supabase/cliente";
import { SELECT_ABORDAGEM, SELECT_INSCRITO } from "@/lib/consultas";
import { fmtVal } from "@/lib/config";
import { gerarHtmlRelatorio, montarRelatorio, type EventoRelatorio, type InscritoDoEvento } from "@/lib/relatorio-vendas-score";
import { SELECT_VENDA } from "@/lib/consultas";
import { calcularAnalise, type Analise as Numeros, type Classe, type Contagem, type Inscrito } from "@/lib/analise";
import { abordagensPorMembro, compradoresPorParticipante, resumoDias, resumoPorCloser } from "@/lib/participantes";
import { exportarClintExcel } from "@/lib/exportar-clint";
import type { Abordagem, Evento, Usuario, Venda } from "@/lib/types";
import { Button } from "./ui/button";
import { Card, CardContent, Empty, SectionLabel } from "./ui/card";
import { useFeedback } from "./ui/feedback";

/**
 * Aba Análise — os KPIs do painel de conversão, dentro do app, cruzados com
 * as vendas registradas. Só admin/gestor enxergam (RLS de `inscritos`).
 *
 * Gráficos são barras em CSS de propósito: o app é usado no celular, e uma
 * biblioteca de gráficos custaria mais download do que essas listas valem.
 */
export function Analise({ evento, vendas, perfil }: { evento: Evento; vendas: Venda[]; perfil: Usuario }) {
  const { toast } = useFeedback();
  const [inscritos, setInscritos] = useState<Inscrito[] | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);
  const [abordagens, setAbordagens] = useState<Abordagem[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isAdmin = perfil.papel === "admin";

  async function carregar() {
    const { data, error } = await supabase
      .from("inscritos")
      .select(SELECT_INSCRITO)
      .eq("evento_id", evento.id);
    if (error) return toast("erro", "Não foi possível carregar a análise.", error.message);
    const linhas = (data ?? []) as unknown as (Inscrito & { importadoEm?: string })[];
    setInscritos(linhas);
    setAtualizadoEm(linhas[0]?.importadoEm ?? null);
    const { data: abs } = await supabase
      .from("abordagens")
      .select(SELECT_ABORDAGEM)
      .eq("evento_id", evento.id);
    setAbordagens((abs ?? []) as unknown as Abordagem[]);
  }

  useEffect(() => {
    setInscritos(null);
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evento.id]);

  async function importar(arquivo: File) {
    setOcupado(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Sessão expirada. Entre novamente.");
      const form = new FormData();
      form.append("arquivo", arquivo);
      form.append("eventoId", evento.id);
      const planilha = /\.xlsx$/i.test(arquivo.name);
      const res = await fetch(planilha ? "/api/inscritos/planilha" : "/api/inscritos/importar", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const corpo = await res.json();
      if (!res.ok) throw new Error(corpo.error || `Erro ${res.status}.`);
      if (planilha) {
        const r = corpo.resumo as {
          tipo: "credenciamento" | "clint" | "formulario" | "lista";
          total: number;
          novos: number;
          atualizados: number;
          presentes: number;
          comNota: number;
          ignoradas: number;
        };
        toast(
          "sucesso",
          r.tipo === "clint"
            ? "Planilha de confirmados (Clint) aplicada."
            : r.tipo === "formulario"
              ? "Respostas do formulário de inscrição aplicadas."
              : r.tipo === "lista"
                ? "Lista do credenciamento aplicada (alunos e produtos)."
                : "Planilha do credenciamento aplicada.",
          `${r.atualizados} atualizados, ${r.novos} novos. Base: ${r.total} inscritos, ${r.presentes} presentes, ${r.comNota} com nota.` +
            (r.ignoradas ? ` ${r.ignoradas} linha(s) sem e-mail ignorada(s).` : "")
        );
      } else
      toast("sucesso", `${corpo.importados} inscritos importados.`, corpo.descartados ? `${corpo.descartados} linha(s) sem e-mail ignorada(s).` : undefined);
      await carregar();
    } catch (e) {
      toast("erro", "Não foi possível importar.", (e as Error).message);
    } finally {
      setOcupado(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function recalcular() {
    setOcupado(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Sessão expirada. Entre novamente.");
      const res = await fetch("/api/inscritos/recalcular", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ eventoId: evento.id }),
      });
      const corpo = await res.json();
      if (!res.ok) throw new Error(corpo.error || `Erro ${res.status}.`);
      const pc = corpo.porClasse as Record<string, number>;
      toast(
        "sucesso",
        "Lead score recalculado com a regra nova.",
        `${corpo.comNota} com nota de ${corpo.total}. ` +
          ["A", "B", "C", "D", "E", "F", "X"].filter((c) => pc[c]).map((c) => `${c} ${pc[c]}`).join(" · ")
      );
      await carregar();
    } catch (e) {
      toast("erro", "Não foi possível recalcular.", (e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const a = useMemo(() => (inscritos ? calcularAnalise(inscritos, vendas) : null), [inscritos, vendas]);
  const dias = useMemo(() => (inscritos ? resumoDias(inscritos) : null), [inscritos]);
  const closers = useMemo(() => (inscritos ? resumoPorCloser(inscritos) : []), [inscritos]);

  return (
    <>
      <CardRelatorioVendas />
      {inscritos === null ? (
        <Empty>Carregando…</Empty>
      ) : !a || a.total === 0 ? (
        <>
          <Empty>Nenhum inscrito importado para este evento ainda.</Empty>
          {isAdmin && <CardImportar />}
        </>
      ) : (
        <>
          <CardPlanilhaClint />
          {/* ── Conversão: o que só o app consegue mostrar ────────────── */}
          <Card className="mb-3 border-accent">
            <CardContent className="pt-4">
              <SectionLabel>Conversão inscritos → vendas</SectionLabel>
              <div className="mt-2 flex gap-2">
                <Kpi valor={String(a.compraram)} rotulo="Compraram" />
                <Kpi valor={`${a.conversaoGeral}%`} rotulo="Dos inscritos" />
                <Kpi valor={`${a.conversaoCheckin}%`} rotulo="Dos presentes" />
              </div>
              <div className="mt-3 flex gap-2 border-t border-border pt-3">
                <Kpi valor={fmtVal(a.volumeInscritos)} rotulo="Volume vindo da base" />
                <Kpi valor={String(a.vendasSemInscricao)} rotulo="Vendas fora da base" />
              </div>
              <p className="mt-2 text-xs text-muted">
                Junção por e-mail do cliente. "Fora da base": e-mail da venda não está entre os inscritos.
              </p>
            </CardContent>
          </Card>

          {/* ── Lead Score ───────────────────────────────────────────── */}
          <Card className="mb-3">
            <CardContent className="pt-4">
              <SectionLabel>Lead Score</SectionLabel>
              <div className="mt-2 flex gap-2">
                <Kpi valor={String(a.total)} rotulo="Inscritos" />
                <Kpi valor={String(a.comNota)} rotulo="Respondeu formulário" />
                <Kpi valor={String(a.jaAlunos)} rotulo="Já alunos" />
              </div>
              <div className="mt-3 flex gap-2 border-t border-border pt-3">
                <Kpi valor={`${a.mqlTop} · ${a.pctMqlTop}%`} rotulo={a.porClasse.some((c) => c.classe === "AA") ? "MQL top (AA+A+B)" : "MQL top (A+B)"} />
                <Kpi valor={String(a.mqlAmplo)} rotulo="MQL amplo (+C)" />
              </div>
              <div className="mt-4 space-y-1.5">
                {a.porClasse.map((c) => (
                  <BarraClasse key={c.classe} classe={c.classe} n={c.n} max={a.total} vendas={c.vendas} conversao={c.conversao} />
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">X = não respondeu o formulário de perfil. À direita: vendas e conversão da classe.</p>
            </CardContent>
          </Card>

          {/* ── Divisão por closer ───────────────────────────────────── */}
          {closers.length > 0 && (
            <Card className="mb-3">
              <CardContent className="pt-4">
                <SectionLabel>Divisão por closer</SectionLabel>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground">
                        <th className="py-1.5 pr-2 font-medium">Closer</th>
                        <th className="py-1.5 px-2 text-right font-medium">Leads</th>
                        <th className="py-1.5 px-2 text-right font-medium">Presentes</th>
                        <th className="py-1.5 px-2 text-right font-medium">MQL</th>
                        <th className="py-1.5 pl-2 text-right font-medium">MQL presentes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {closers.map((c) => (
                        <tr key={c.closer} className={c.semCloser ? "text-muted-foreground" : ""}>
                          <td className="py-2 pr-2 font-medium">{c.closer}</td>
                          <td className="num py-2 px-2 text-right">{c.leads}</td>
                          <td className="num py-2 px-2 text-right">
                            {c.presentes}
                            <span className="ml-1 text-xs text-muted">
                              {c.leads ? Math.round((100 * c.presentes) / c.leads) : 0}%
                            </span>
                          </td>
                          <td className="num py-2 px-2 text-right">{c.mql}</td>
                          <td className="num py-2 pl-2 text-right">{c.mqlPresentes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-muted">
                  Closer = quem confirmou a lead (planilha do Clint, vem no painel importado). MQL = A+B (e AA, em evento ainda na regra antiga). Para ver
                  os nomes, use o filtro “Closer” na aba Participantes.
                </p>
              </CardContent>
            </Card>
          )}

          {/* ── Presença e contato ───────────────────────────────────── */}
          <Card className="mb-3">
            <CardContent className="pt-4">
              <SectionLabel>Presença</SectionLabel>
              <div className="mt-2 flex gap-2">
                <Kpi valor={`${a.checkin.feito} · ${a.checkin.pctFeito}%`} rotulo="Check-in" />
                <Kpi valor={String(a.checkin.d1)} rotulo="Dia 1" />
                <Kpi valor={String(a.checkin.d2)} rotulo="Dia 2" />
                <Kpi valor={String(a.checkin.d3)} rotulo="Dia 3" />
              </div>

              {/* Presentes abertos em aluno / não aluno: é a pergunta que o
                  time faz no salão ("quanto de gente nova tem aqui hoje?"). */}
              <SectionLabel className="mt-4">Presentes · alunos e não alunos</SectionLabel>
              <div className="mt-2 flex gap-2">
                <Kpi valor={String(a.presenca.presentes)} rotulo="Presentes" />
                <Kpi valor={String(a.presenca.alunos)} rotulo="Alunos" />
                <Kpi valor={String(a.presenca.naoAlunos)} rotulo="Não alunos" />
                <Kpi valor={String(a.presenca.semResposta)} rotulo="Sem resposta" />
              </div>
              <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                {a.presenca.porDia.map((d) => (
                  <BarraAlunos key={d.dia} rotulo={`Dia ${d.dia}`} {...d} />
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">
                Aluno / não aluno só para quem respondeu no formulário. Os dias vêm do painel importado.
              </p>

              {/* Frequência: % por dia (um presente conta em vários dias) e
                  por combinação exata (cada um conta uma vez, soma 100%). */}
              {dias && dias.comDia > 0 && (
                <>
                  <SectionLabel className="mt-4">Frequência por dia</SectionLabel>
                  <div className="mt-2 flex gap-2">
                    {dias.porDia.map((d) => (
                      <Kpi key={d.dia} valor={`${d.pct}%`} rotulo={`Dia ${d.dia} · ${d.n}`} />
                    ))}
                  </div>
                  <div className="mt-3 space-y-1.5 border-t border-border pt-3">
                    {dias.combinacoes.map((c) => (
                      <BarraPct key={c.chave} rotulo={c.label} n={c.n} pct={c.pct} />
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    % sobre {dias.comDia} presente{dias.comDia === 1 ? "" : "s"} com dia marcado. Por dia, quem veio
                    em mais de um conta em cada; por combinação, cada pessoa conta uma vez (soma 100%).
                    {dias.semDia > 0 &&
                      ` ${dias.semDia} com check-in sem dia informado ficam de fora.`}
                  </p>
                </>
              )}
              <SectionLabel className="mt-4">Funil de contato</SectionLabel>
              <div className="mt-2 flex gap-2">
                <Kpi valor={String(a.funil.ligou)} rotulo="Ligou" />
                <Kpi valor={String(a.funil.atendeu)} rotulo="Atendeu" />
                <Kpi valor={String(a.funil.confirmou)} rotulo="Confirmou" />
                <Kpi valor={String(a.funil.desconfirmou)} rotulo="Desconfirmou" />
              </div>
            </CardContent>
          </Card>

          {/* ── Perfil declarado ─────────────────────────────────────── */}
          <Bloco titulo="Faturamento mensal declarado" itens={a.faturamento} />
          <Bloco titulo="Tempo de formado(a)" itens={a.tempoFormado} />
          <Bloco titulo="Área de atuação" itens={a.area} limite={8} />
          <Bloco titulo="Faixa etária" itens={a.idade} />
          <PlacarAbordagens abordagens={abordagens} inscritos={inscritos} />
          {isAdmin && <CardImportar />}
        </>
      )}
    </>
  );

  /** Baixa a planilha com TODOS os inscritos do evento e a tag do lead score (src/lib/exportar-clint.ts). */
  function CardPlanilhaClint() {
    const [gerando, setGerando] = useState(false);
    async function baixar() {
      if (!inscritos?.length) return;
      setGerando(true);
      try {
        const compradores = new Set(
          [...compradoresPorParticipante(inscritos, vendas).keys()].map((e) => e.trim().toLowerCase())
        );
        await exportarClintExcel(inscritos, compradores, evento.nome);
        toast("sucesso", "Planilha baixada.", `${inscritos.length} leads com a tag do lead score.`);
      } catch (e) {
        toast("erro", "Não foi possível gerar a planilha.", (e as Error).message);
      } finally {
        setGerando(false);
      }
    }
    return (
      <Card className="mb-3">
        <CardContent className="pt-4">
          <SectionLabel>Planilha para a Clint</SectionLabel>
          <p className="mt-1 text-sm text-muted">
            Todos os {inscritos?.length ?? 0} leads deste evento (foram ou não), com nome, e-mail, telefone e a tag
            do lead score (ex.: &quot;Lead Score A&quot;). Quem comprou leva também a tag &quot;Comprou&quot;.
          </p>
          <Button variant="outline" full className="mt-3" disabled={gerando} onClick={() => void baixar()}>
            <Download className="h-4 w-4" />
            {gerando ? "Gerando..." : "Baixar planilha para a Clint (.xlsx)"}
          </Button>
          <p className="mt-1 text-xs text-muted">
            Na Clint, importe a 1ª aba (&quot;Importar na Clint&quot;) e ligue a coluna Tags ao campo de tags. A aba
            &quot;Detalhes&quot; traz nota, tipo de venda, faturamento, presença e closer para conferência.
          </p>
        </CardContent>
      </Card>
    );
  }

  /**
   * Fica no FIM da tela de propósito: atualizar a base é tarefa ocasional do
   * admin, e quem abre a aba quer ver os números primeiro. Quando ainda não
   * há base, o card sobe para o topo — aí é a única coisa a fazer aqui.
   */
  function CardImportar() {
    return (
      <Card className="mb-3">
        <CardContent className="pt-4">
          <SectionLabel>Atualizar base de inscritos</SectionLabel>
          <p className="mt-1 text-sm text-muted">
            Suba a <span className="font-medium">planilha (.xlsx)</span> ou o <span className="num">index.html</span>{" "}
            do painel. Os números acima recalculam sozinhos.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
            <li>
              <span className="font-medium">Respostas do formulário de inscrição</span> (planilha da página): traz
              todas as respostas e calcula nota e classe com a pontuação completa.
            </li>
            <li>
              <span className="font-medium">Lista do credenciamento com Programas (aluno)</span>: marca quem é aluno
              e qual produto já tem.
            </li>
            <li>
              <span className="font-medium">Planilha do credenciamento</span> (export de participantes): atualiza a
              presença de cada dia e inclui quem se inscreveu na porta.
            </li>
            <li>
              <span className="font-medium">Planilha de confirmados do Clint</span>: atualiza closer, faturamento,
              tempo de formado e especialização, e recalcula nota e classe.
            </li>
            <li>
              <span className="font-medium">index.html</span>: substitui a base inteira do evento.
            </li>
          </ul>
          {atualizadoEm && (
            <p className="num mt-2 text-xs text-muted">
              Última atualização: {new Date(atualizadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
            </p>
          )}
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.html,.htm,.json"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && importar(e.target.files[0])}
          />
          <Button variant="outline" full className="mt-3" disabled={ocupado} onClick={() => inputRef.current?.click()}>
            <Upload className="h-4 w-4" />
            {ocupado ? "Importando..." : inscritos?.length ? "Subir planilha ou HTML" : "Importar planilha ou painel"}
          </Button>
          {!!inscritos?.length && (
            <>
              <Button variant="outline" full className="mt-2" disabled={ocupado} onClick={() => void recalcular()}>
                <RefreshCw className="h-4 w-4" />
                {ocupado ? "Recalculando..." : "Recalcular lead score (regra nova)"}
              </Button>
              <p className="mt-1 text-xs text-muted">
                Refaz nota e classe de todos os inscritos deste evento com o lead score de 04/12/2026 (A integral, B
                entrada grande, C entrada baixa, D para baixo recorrência). Não precisa subir planilha de novo.
              </p>
            </>
          )}
        </CardContent>
      </Card>
    );
  }
}

// ── Peças ──────────────────────────────────────────────────────────────

function Kpi({ valor, rotulo }: { valor: string; rotulo: string }) {
  return (
    <div className="flex-1 text-center">
      <div className="num text-base font-semibold text-accent">{valor}</div>
      <div className="eyebrow mt-0.5">{rotulo}</div>
    </div>
  );
}

const COR_CLASSE: Record<Classe, string> = {
  AA: "bg-accent", A: "bg-accent/80", B: "bg-accent/60", C: "bg-accent/45",
  D: "bg-accent/35", E: "bg-accent/25", F: "bg-accent/18", X: "bg-border",
};

function BarraClasse({ classe, n, max, vendas, conversao }: { classe: Classe; n: number; max: number; vendas: number; conversao: number }) {
  const largura = max > 0 ? Math.max(2, Math.round((n / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="num w-7 font-semibold">{classe}</span>
      <div className="h-4 flex-1 overflow-hidden rounded bg-border/40">
        <div className={`h-full rounded ${COR_CLASSE[classe]}`} style={{ width: `${largura}%` }} />
      </div>
      <span className="num w-9 text-right">{n}</span>
      <span className="num w-20 text-right text-xs text-muted">
        {vendas > 0 ? `${vendas} v · ${conversao}%` : "—"}
      </span>
    </div>
  );
}

/** Barra de um dia: aluno (cheio), não aluno (claro), sem resposta (fundo). */
function BarraAlunos({ rotulo, n, alunos, naoAlunos, semResposta }: { rotulo: string; n: number; alunos: number; naoAlunos: number; semResposta: number }) {
  const w = (parte: number) => (n > 0 ? `${Math.round((parte / n) * 100)}%` : "0%");
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-12 shrink-0">{rotulo}</span>
      <div className="flex h-4 flex-1 overflow-hidden rounded bg-border/40">
        <div className="h-full bg-accent" style={{ width: w(alunos) }} title={`${alunos} alunos`} />
        <div className="h-full bg-accent/35" style={{ width: w(naoAlunos) }} title={`${naoAlunos} não alunos`} />
      </div>
      <span className="num w-32 text-right text-xs">
        {n > 0 ? (
          <>
            {n} <span className="text-muted">· {alunos} al · {naoAlunos} não{semResposta ? ` · ${semResposta} s/r` : ""}</span>
          </>
        ) : (
          "—"
        )}
      </span>
    </div>
  );
}

function Bloco({ titulo, itens, limite }: { titulo: string; itens: Contagem[]; limite?: number }) {
  if (!itens.length) return null;
  const lista = limite ? itens.slice(0, limite) : itens;
  const max = Math.max(...lista.map((i) => i.n));
  const total = itens.reduce((a, i) => a + i.n, 0);
  return (
    <Card className="mb-3">
      <CardContent className="pt-4">
        <SectionLabel>{titulo}</SectionLabel>
        <div className="mt-2 space-y-1.5">
          {lista.map((i) => (
            <div key={i.label} className="flex items-center gap-2 text-sm">
              <span className="w-[46%] truncate" title={i.label}>{i.label}</span>
              <div className="h-3 flex-1 overflow-hidden rounded bg-border/40">
                <div className="h-full rounded bg-accent/60" style={{ width: `${Math.max(2, Math.round((i.n / max) * 100))}%` }} />
              </div>
              <span className="num w-14 text-right text-xs">
                {i.n} <span className="text-muted">· {Math.round((i.n / total) * 100)}%</span>
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** Barra de uma combinação de dias: largura = % dos presentes com dia. */
function BarraPct({ rotulo, n, pct }: { rotulo: string; n: number; pct: number }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-20 shrink-0">{rotulo}</span>
      <div className="h-3 flex-1 overflow-hidden rounded bg-border/40">
        <div className="h-full rounded bg-accent/60" style={{ width: `${n > 0 ? Math.max(2, pct) : 0}%` }} />
      </div>
      <span className="num w-20 text-right text-xs">
        {n} <span className="text-muted">· {pct}%</span>
      </span>
    </div>
  );
}

/**
 * Quem abordou quem, e o que foi conversado. Cada pessoa da equipe é uma
 * linha que abre a lista das leads que ela abordou, com cada registro
 * (data/hora e texto). A contagem é de PESSOAS distintas, não de registros:
 * três conversas com a mesma lead são um trabalho de abordagem.
 */
function PlacarAbordagens({ abordagens, inscritos }: { abordagens: Abordagem[]; inscritos: Inscrito[] }) {
  const membros = abordagensPorMembro(abordagens, inscritos);
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  if (!membros.length) return null;
  const max = membros[0].pessoas;
  const totalPessoas = new Set(abordagens.map((a) => a.email)).size;
  const todosAbertos = abertos.size === membros.length;

  function alternar(nome: string) {
    setAbertos((atual) => {
      const n = new Set(atual);
      if (n.has(nome)) n.delete(nome);
      else n.add(nome);
      return n;
    });
  }

  return (
    <Card className="mb-3">
      <CardContent className="pt-4">
        <div className="flex items-center justify-between gap-2">
          <SectionLabel>Abordagens por pessoa</SectionLabel>
          <button
            type="button"
            onClick={() => setAbertos(todosAbertos ? new Set() : new Set(membros.map((m) => m.nome)))}
            className="text-xs text-muted-foreground underline underline-offset-2"
          >
            {todosAbertos ? "Fechar todos" : "Abrir todos"}
          </button>
        </div>
        <div className="mt-2 divide-y divide-border">
          {membros.map((m) => {
            const aberto = abertos.has(m.nome);
            return (
              <div key={m.nome} className="py-2">
                <button
                  type="button"
                  aria-expanded={aberto}
                  onClick={() => alternar(m.nome)}
                  className="flex w-full items-center gap-2 text-left text-sm"
                >
                  <span className="w-[32%] truncate font-medium" title={m.nome}>{m.nome}</span>
                  <div className="h-3 flex-1 overflow-hidden rounded bg-border/40">
                    <div className="h-full rounded bg-accent/60" style={{ width: `${Math.max(2, Math.round((m.pessoas / max) * 100))}%` }} />
                  </div>
                  <span className="num w-24 text-right text-xs">
                    {m.pessoas} pessoa{m.pessoas === 1 ? "" : "s"}
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${aberto ? "rotate-180" : ""}`} />
                </button>
                {aberto && (
                  <div className="mt-2 space-y-2">
                    {m.leads.map((l) => (
                      <div key={l.email} className="rounded-md border border-border bg-background/60 p-2.5">
                        <p className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate font-medium">{l.nome}</span>
                          {l.classe && <span className="num shrink-0 text-xs text-muted">{l.classe}</span>}
                        </p>
                        {l.nome !== l.email && <p className="num truncate text-[11px] text-muted">{l.email}</p>}
                        <div className="mt-1.5 space-y-1.5">
                          {l.registros.map((r) => (
                            <div key={r.id} className="border-l-2 border-accent/50 pl-2">
                              <p className="num text-[11px] text-muted">
                                {new Date(r.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                              </p>
                              <p className="whitespace-pre-wrap text-sm">{r.observacao || "(sem texto)"}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted">
          {totalPessoas} participante{totalPessoas === 1 ? "" : "s"} abordado{totalPessoas === 1 ? "" : "s"} ·{" "}
          {abordagens.length} registro{abordagens.length === 1 ? "" : "s"}. Toque no nome para ver as leads e as
          conversas. Repetir a mesma lead conta uma vez.
        </p>
      </CardContent>
    </Card>
  );
}

/** Busca todas as linhas de uma consulta, de 1000 em 1000 (limite do Supabase). */
async function buscarTudo<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const todas: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await consulta(de, de + 999);
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as T[];
    todas.push(...linhas);
    if (linhas.length < 1000) return todas;
  }
}

/**
 * Baixa um HTML com TODAS as vendas de TODOS os eventos, cada uma com a classe
 * de Lead Score do comprador, e a conversão por classe (src/lib/relatorio-vendas-score.ts).
 * Lê com o login de quem clica: só admin/gestor veem esta aba, e o RLS deixa
 * os dois lerem vendas e inscritos de todos os eventos.
 */
function CardRelatorioVendas() {
  const { toast } = useFeedback();
  const [ocupado, setOcupado] = useState(false);

  /**
   * "abrir": abre o relatório numa aba nova do próprio navegador (funciona no
   * celular, onde o arquivo .html baixado não abre). A aba é aberta JÁ no
   * toque — o celular bloqueia aba aberta depois de esperar o banco — e o
   * relatório é escrito nela quando fica pronto.
   */
  async function gerar(modo: "abrir" | "baixar") {
    const aba = modo === "abrir" ? window.open("", "_blank") : null;
    if (aba) {
      aba.document.title = "Vendas por Lead Score";
      aba.document.body.innerHTML =
        '<p style="font-family:sans-serif;padding:24px;color:#555">Gerando o relatório de vendas por lead score…</p>';
    }
    setOcupado(true);
    try {
      const { data: evs, error } = await supabase.from("eventos").select("id, nome, dataInicio:data_inicio");
      if (error) throw new Error(error.message);
      const vendas = await buscarTudo<Venda>((de, ate) =>
        supabase.from("vendas").select(SELECT_VENDA).order("criado_em").order("id").range(de, ate)
      );
      const inscritos = await buscarTudo<InscritoDoEvento>((de, ate) =>
        supabase.from("inscritos").select(`eventoId:evento_id, ${SELECT_INSCRITO}`).order("evento_id").order("email").range(de, ate)
      );
      const html = gerarHtmlRelatorio(montarRelatorio((evs ?? []) as EventoRelatorio[], inscritos, vendas));
      if (aba && !aba.closed) {
        aba.document.open();
        aba.document.write(html);
        aba.document.close();
        toast("sucesso", "Relatório aberto numa aba nova.", `${vendas.length} vendas de ${(evs ?? []).length} eventos.`);
        return;
      }
      const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `vendas-por-lead-score-${new Date().toISOString().slice(0, 10)}.html`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast(
        "sucesso",
        modo === "abrir" ? "O navegador bloqueou a aba nova, então o relatório foi baixado." : "Relatório baixado.",
        `${vendas.length} vendas de ${(evs ?? []).length} eventos.`
      );
    } catch (e) {
      if (aba && !aba.closed) aba.close();
      toast("erro", "Não foi possível gerar o relatório.", (e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Card className="mb-3">
      <CardContent className="pt-4">
        <SectionLabel>Vendas por Lead Score</SectionLabel>
        <p className="mt-1 text-sm text-muted">
          Um arquivo HTML com todas as vendas de todos os eventos, cada uma com a classe do comprador, e quanto
          cada classe converte.
        </p>
        <Button variant="accent" full className="mt-3" disabled={ocupado} onClick={() => void gerar("abrir")}>
          <ExternalLink className="h-4 w-4" /> {ocupado ? "Gerando…" : "Abrir relatório de vendas por lead score"}
        </Button>
        <Button variant="outline" full className="mt-2" disabled={ocupado} onClick={() => void gerar("baixar")}>
          <Download className="h-4 w-4" /> Baixar como arquivo HTML (computador)
        </Button>
      </CardContent>
    </Card>
  );
}
