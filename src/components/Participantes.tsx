"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Instagram, MessageCircle, Search, Send, ShoppingCart, Trash2 } from "lucide-react";
import { dadosDaCompra, type DadosCompra } from "@/lib/pre-venda";
import { supabase } from "@/lib/supabase/cliente";
import { SELECT_ABORDAGEM, SELECT_INSCRITO } from "@/lib/consultas";
import { fmtVal } from "@/lib/config";
import { CLASSES, normalizarEmail, type Classe, type Inscrito } from "@/lib/analise";
import {
  abordagensPorEmail,
  closerDe,
  closerDoPainel,
  closerDoUsuario,
  closerManual,
  COMBINACOES,
  negociacaoDe,
  STATUS_NEGOCIACAO,
  compradoresPorParticipante,
  contarPorCloser,
  contarPorClasse,
  contarPorDia,
  detalhesDe,
  respostasAbertasDe,
  ehAluno,
  ehNaoAluno,
  filtrarAluno,
  filtrarClasse,
  filtrarCloser,
  filtrarDia,
  filtrarParticipantes,
  filtrarPresenca,
  linkInstagram,
  linkWhatsapp,
  opcoesDeCloser,
  ordenarParticipantes,
  resumoPresenca,
  rotulosPresenca,
  SEM_CLOSER,
  type FiltroAluno,
  type FiltroDia,
  type FiltroPresenca,
} from "@/lib/participantes";
import { filtrarRecorte, RECORTES, temTurnos } from "@/lib/periodos";
import type { Abordagem, Evento, Usuario, Venda } from "@/lib/types";

/** O que a lista precisa de uma venda (a rota de compradores traz só isso). */
type Comprador = Pick<Venda, "id" | "cliente" | "email" | "telefone" | "closerNome" | "produto" | "dataVenda"> & {
  valor: number | null;
};
import { useUsuarios } from "@/lib/useUsuarios";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, Empty, SectionLabel } from "./ui/card";
import { Field, Input, Select, Textarea } from "./ui/field";
import { useFeedback } from "./ui/feedback";

/**
 * Aba Participantes — a lista de inscritos do painel, pesquisável, com a
 * ficha completa de cada um e os atalhos de contato.
 *
 * É a tela que o closer abre antes de abordar alguém: quem é, que classe
 * de Lead Score tem, o que respondeu no formulário, se já comprou. Por isso
 * a lista é ordenada por classe (melhor primeiro) e não alfabeticamente.
 *
 * A busca roda toda no cliente: são ~500 registros já carregados, e ir ao
 * banco a cada tecla deixaria a digitação travada no celular do salão.
 */
export function Participantes({
  evento,
  vendas,
  perfil,
  onRegistrarCompra,
}: {
  evento: Evento;
  vendas: Venda[];
  perfil: Usuario;
  /** Abre a tela de Registrar já preenchida com os dados da pessoa. */
  onRegistrarCompra?: (dados: DadosCompra) => void;
}) {
  const { toast, confirmar } = useFeedback();
  const [inscritos, setInscritos] = useState<Inscrito[] | null>(null);
  const [termo, setTermo] = useState("");
  const [presenca, setPresenca] = useState<FiltroPresenca>("todos");
  const [aluno, setAluno] = useState<FiltroAluno>("todos");
  const [dia, setDia] = useState<FiltroDia>("todos");
  const [recorte, setRecorte] = useState("");
  const [compra, setCompra] = useState<"todos" | "compraram" | "nao">("todos");
  const [filtroNeg, setFiltroNeg] = useState<string>("todos");
  const [classes, setClasses] = useState<Set<Classe>>(new Set());
  const [closer, setCloser] = useState<string>("todos");
  const [aberto, setAberto] = useState<Inscrito | null>(null);
  const [abordagens, setAbordagens] = useState<Abordagem[]>([]);

  useEffect(() => {
    setInscritos(null);
    setAberto(null);
    setTermo("");
    setPresenca("todos");
    setAluno("todos");
    setDia("todos");
    setRecorte("");
    setCompra("todos");
    setFiltroNeg("todos");
    setClasses(new Set());
    setCloser("todos");
    (async () => {
      const { data, error } = await supabase
        .from("inscritos")
        .select(SELECT_INSCRITO)
        .eq("evento_id", evento.id);
      if (error) return toast("erro", "Não foi possível carregar os participantes.", error.message);
      const lista = (data ?? []) as unknown as Inscrito[];
      setInscritos(lista);
      // Closer logado já abre vendo só os leads dele (pode trocar no chip).
      if (perfil.papel === "closer") {
        const nomes = [...new Set(lista.map(closerDe).filter((c): c is string => Boolean(c)))];
        const meu = closerDoUsuario(perfil.nome, nomes);
        if (meu) setCloser(meu);
      }
      const { data: abs } = await supabase
        .from("abordagens")
        .select(SELECT_ABORDAGEM)
        .eq("evento_id", evento.id);
      setAbordagens((abs ?? []) as unknown as Abordagem[]);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evento.id]);

  /** Vendas de TODOS os closers do evento (a rota passa por cima do RLS,
   *  que só mostra ao closer as vendas dele). Enquanto não chega, ou se
   *  falhar, vale o que o app já tem carregado. */
  const [todasVendas, setTodasVendas] = useState<Comprador[] | null>(null);
  useEffect(() => {
    setTodasVendas(null);
    let ativo = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) return;
        const res = await fetch(`/api/inscritos/compradores?eventoId=${encodeURIComponent(evento.id)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const corpo = (await res.json()) as { compradores: Comprador[] };
        if (ativo) setTodasVendas(corpo.compradores);
      } catch {
        /* fica com as vendas carregadas */
      }
    })();
    return () => {
      ativo = false;
    };
    // Venda nova (vendas muda pelo Realtime) também atualiza a lista.
  }, [evento.id, vendas.length]);

  /** Quem já comprou, pelo e-mail do participante — o selo COMPROU sai daqui.
   *  Casa por e-mail, telefone ou nome (ver compradoresPorParticipante). */
  const compradores = useMemo(() => {
    const fonte: Comprador[] = [...(todasVendas ?? [])];
    const ids = new Set(fonte.map((v) => v.id));
    for (const v of vendas) if (!ids.has(v.id)) fonte.push(v);
    return compradoresPorParticipante(inscritos ?? [], fonte);
  }, [todasVendas, vendas, inscritos]);

  const porEmail = useMemo(() => abordagensPorEmail(abordagens), [abordagens]);

  async function registrarAbordagem(email: string, observacao: string) {
    const { data, error } = await supabase
      .from("abordagens")
      .insert({
        evento_id: evento.id,
        email,
        usuario_id: perfil.id,
        por_nome: perfil.nome,
        observacao: observacao.trim(),
      })
      .select(SELECT_ABORDAGEM)
      .single();
    if (error) {
      toast("erro", "Não foi possível salvar a observação.", error.message);
      return false;
    }
    setAbordagens((a) => [...a, data as unknown as Abordagem]);
    toast("sucesso", "Abordagem registrada.");
    return true;
  }

  /** Cadastra o closer de uma lead que o painel trouxe sem closer. Vai pela
   *  API (a tabela não aceita escrita direta) e atualiza a tela na hora. */
  async function definirCloser(email: string, nome: string) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Sessão expirada. Entre novamente.");
      const res = await fetch("/api/inscritos/closer", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ eventoId: evento.id, email, closer: nome }),
      });
      const corpo = await res.json();
      if (!res.ok) throw new Error(corpo.error || `Erro ${res.status}.`);
      const extras = corpo.extras as Inscrito["extras"];
      setInscritos((l) => (l ? l.map((i) => (i.email === email ? { ...i, extras } : i)) : l));
      setAberto((a) => (a && a.email === email ? { ...a, extras } : a));
      toast("sucesso", nome ? `Closer definido: ${nome}.` : "Closer removido.");
      return true;
    } catch (e) {
      toast("erro", "Não foi possível salvar o closer.", (e as Error).message);
      return false;
    }
  }

  /** Status de negociação + quem atende. Mesma rota/fluxo do closer. */
  async function definirNegociacao(email: string, status: string, atendente: string, detalhe: string) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Sessão expirada. Entre novamente.");
      const res = await fetch("/api/inscritos/negociacao", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ eventoId: evento.id, email, status, atendente, detalhe }),
      });
      const corpo = await res.json();
      if (!res.ok) throw new Error(corpo.error || `Erro ${res.status}.`);
      const extras = corpo.extras as Inscrito["extras"];
      setInscritos((l) => (l ? l.map((i) => (i.email === email ? { ...i, extras } : i)) : l));
      setAberto((a) => (a && a.email === email ? { ...a, extras } : a));
      toast("sucesso", status ? `Status salvo: ${status}${atendente ? ` · ${atendente}` : ""}.` : "Status removido.");
      return true;
    } catch (e) {
      toast("erro", "Não foi possível salvar o status.", (e as Error).message);
      return false;
    }
  }

  const { usuarios } = useUsuarios();
  const opcoesCloser = useMemo(
    () =>
      opcoesDeCloser(
        inscritos ?? [],
        usuarios.filter((u) => u.ativo && u.papel === "closer").map((u) => u.nome)
      ),
    [inscritos, usuarios]
  );
  /** Quem pode estar atendendo: equipe ativa (menos promotor) + closers da base. */
  const opcoesAtendente = useMemo(() => {
    const nomes = usuarios.filter((u) => u.ativo && u.papel !== "promotor").map((u) => u.nome.trim());
    for (const c of opcoesCloser) if (!nomes.some((n) => n.toLowerCase() === c.toLowerCase())) nomes.push(c);
    return nomes.filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [usuarios, opcoesCloser]);


  const lista = useMemo(
    () =>
      inscritos
        ? ordenarParticipantes(
            filtrarCloser(
              filtrarClasse(
                filtrarRecorte(filtrarDia(filtrarAluno(filtrarPresenca(filtrarParticipantes(inscritos, termo), presenca), aluno), dia), recorte),
                classes
              ),
              closer
            )
          )
            .filter((i) => compra === "todos" || compradores.has(i.email) === (compra === "compraram"))
            .filter((i) => filtroNeg === "todos" || (negociacaoDe(i)?.status === filtroNeg && !compradores.has(i.email)))
        : [],
    [inscritos, termo, presenca, aluno, dia, recorte, classes, closer, compra, compradores, filtroNeg]
  );

  /** Contagem por classe respeitando os OUTROS filtros (busca, presença,
   *  aluno) — assim o número no chip é "quantos dessa classe eu veria". */
  // AA saiu do lead score de 04/12/2026: só aparece em evento ainda não recalculado.
  const temAA = useMemo(() => !!inscritos?.some((i) => i.classe === "AA"), [inscritos]);
  const porClasse = useMemo(
    () =>
      contarPorClasse(
        inscritos
          ? filtrarCloser(
              filtrarRecorte(filtrarDia(filtrarAluno(filtrarPresenca(filtrarParticipantes(inscritos, termo), presenca), aluno), dia), recorte),
              closer
            )
          : []
      ),
    [inscritos, termo, presenca, aluno, dia, recorte, closer]
  );

  /** Mesma ideia para os chips de dia: respeitam busca, aluno e classe. */
  const porDia = useMemo(
    () =>
      contarPorDia(
        inscritos
          ? filtrarCloser(filtrarClasse(filtrarAluno(filtrarParticipantes(inscritos, termo), aluno), classes), closer)
          : []
      ),
    [inscritos, termo, aluno, classes, closer]
  );
  /** Closers do painel, contados com os OUTROS filtros (busca, presença,
   *  aluno, dia, classe). Lista vazia = painel sem closer → filtro some. */
  const porCloser = useMemo(
    () =>
      contarPorCloser(
        inscritos
          ? filtrarClasse(
              filtrarRecorte(filtrarDia(filtrarAluno(filtrarPresenca(filtrarParticipantes(inscritos, termo), presenca), aluno), dia), recorte),
              classes
            )
          : []
      ),
    [inscritos, termo, presenca, aluno, dia, recorte, classes]
  );
  const temCloser = useMemo(() => (inscritos ?? []).some((i) => closerDe(i)), [inscritos]);
  const semCloser = useMemo(
    () =>
      inscritos
        ? filtrarCloser(
            filtrarClasse(
              filtrarRecorte(filtrarDia(filtrarAluno(filtrarPresenca(filtrarParticipantes(inscritos, termo), presenca), aluno), dia), recorte),
              classes
            ),
            SEM_CLOSER
          ).length
        : 0,
    [inscritos, termo, presenca, aluno, dia, recorte, classes]
  );

  /** Chips de período (manhã/tarde): mesma base dos chips de dia. Só
   *  aparecem quando a planilha do credenciamento trouxe check-in por turno. */
  const temPeriodos = useMemo(() => (inscritos ? temTurnos(inscritos) : false), [inscritos]);
  /** Evento de 2 dias (ou 3º dia ainda não aconteceu): sem chips do 3º dia. */
  const chipsPeriodo = useMemo(
    () => CHIPS_PERIODO.filter((c) => !c.valor.includes("d3") || (inscritos ?? []).some((i) => i.d3)),
    [inscritos]
  );
  const porPeriodo = useMemo(() => {
    const base = inscritos
      ? filtrarCloser(filtrarClasse(filtrarAluno(filtrarParticipantes(inscritos, termo), aluno), classes), closer)
      : [];
    return Object.fromEntries(CHIPS_PERIODO.map((c) => [c.valor, filtrarRecorte(base, c.valor).length]));
  }, [inscritos, termo, aluno, classes, closer]);

  /** Base das porcentagens dos chips: presentes com dia marcado. */
  const comDia = COMBINACOES.reduce((s, c) => s + porDia[c.chave], 0);

  function escolherDia(v: FiltroDia) {
    setDia(v);
    setRecorte("");
  }

  function alternarClasse(c: Classe) {
    setClasses((atual) => {
      const n = new Set(atual);
      if (n.has(c)) n.delete(c);
      else n.add(c);
      return n;
    });
  }

  /** Contadores dos chips: presentes vêm do painel importado, não do app. */
  const resumo = useMemo(() => (inscritos ? resumoPresenca(inscritos) : null), [inscritos]);
  /**
   * Só admin apaga (a política `abordagens_exclusao` do banco já permite).
   * Serve para o comentário lançado na pessoa errada: sai da ficha, da
   * contagem por closer e da próxima análise da IA.
   */
  async function excluirAbordagem(a: Abordagem) {
    const ok = await confirmar({
      titulo: "Excluir este comentário?",
      descricao: (
        <>
          O comentário de <strong>{a.porNome}</strong> sai da ficha, da contagem de abordagens e da análise da
          IA (na próxima vez que ela for gerada). A ação não pode ser desfeita.
        </>
      ),
      confirmar: "Excluir",
      perigo: true,
    });
    if (!ok) return;
    const { data, error } = await supabase.from("abordagens").delete().eq("id", a.id).select("id");
    if (error || !data?.length) {
      toast("erro", "Não foi possível excluir o comentário.", error?.message ?? "Sem permissão para excluir.");
      return;
    }
    setAbordagens((lista) => lista.filter((x) => x.id !== a.id));
    toast("sucesso", "Comentário excluído.");
  }

  const filtrando = Boolean(termo) || presenca !== "todos" || aluno !== "todos" || dia !== "todos" || Boolean(recorte) || compra !== "todos" || filtroNeg !== "todos" || classes.size > 0 || closer !== "todos";

  if (inscritos === null) return <Empty>Carregando…</Empty>;
  if (!inscritos.length) {
    return <Empty>Nenhum participante importado. Um admin pode subir o painel na aba Análise.</Empty>;
  }

  if (aberto) {
    return (
      <Ficha
        inscrito={aberto}
        vendas={compradores.get(aberto.email) ?? []}
        abordagens={porEmail.get(aberto.email) ?? []}
        onRegistrar={(obs) => registrarAbordagem(aberto.email, obs)}
        onExcluir={perfil.papel === "admin" ? excluirAbordagem : undefined}
        opcoesCloser={opcoesCloser}
        podeDefinirCloser={perfil.papel !== "promotor"}
        onDefinirCloser={(nome) => definirCloser(aberto.email, nome)}
        opcoesAtendente={opcoesAtendente}
        atendentePadrao={perfil.nome}
        onDefinirNegociacao={
          perfil.papel !== "promotor" ? (st, at, det) => definirNegociacao(aberto.email, st, at, det) : undefined
        }
        onRegistrarCompra={onRegistrarCompra ? () => onRegistrarCompra(dadosDaCompra(aberto)) : undefined}
        onVoltar={() => setAberto(null)}
      />
    );
  }

  return (
    <>
      <Card className="mb-3">
        <CardContent className="pt-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              placeholder="Nome, e-mail, telefone ou @instagram"
              className="pl-9"
              autoComplete="off"
            />
          </div>
          {/* Filtros rápidos: o time quer olhar "só quem está no salão" sem
              abrir ficha por ficha. Presença e aluno combinam entre si. */}
          <div className="mt-3 flex flex-wrap gap-2">
            <Chips<FiltroPresenca>
              valor={presenca}
              onChange={setPresenca}
              opcoes={[
                { valor: "todos", label: "Todos" },
                { valor: "presentes", label: `Presentes · ${resumo?.presentes ?? 0}` },
              ]}
            />
            <Chips<FiltroAluno>
              valor={aluno}
              onChange={setAluno}
              opcoes={[
                { valor: "todos", label: "Alunos e não alunos" },
                { valor: "alunos", label: "Alunos" },
                { valor: "nao_alunos", label: "Não alunos" },
              ]}
            />
            <Chips<"todos" | "compraram" | "nao">
              valor={compra}
              onChange={setCompra}
              opcoes={[
                { valor: "todos", label: "Compraram ou não" },
                { valor: "compraram", label: `Compraram · ${compradores.size}` },
                { valor: "nao", label: "Ainda não compraram" },
              ]}
            />
            <Chips<string>
              valor={filtroNeg}
              onChange={setFiltroNeg}
              opcoes={[
                { valor: "todos", label: "Qualquer status" },
                ...STATUS_NEGOCIACAO.map((st) => ({
                  valor: st,
                  label: `${st} · ${(inscritos ?? []).filter((i) => negociacaoDe(i)?.status === st && !compradores.has(i.email)).length}`,
                })),
              ]}
            />
          </div>
          {/* Dias: "esteve no dia" (qualquer combinação) na primeira linha,
              combinação EXATA na segunda. Um só filtro ativo por vez; tocar
              de novo no ativo volta para todos. % = dos presentes com dia. */}
          <div className="mt-3 space-y-1.5">
            <DiaChips
              valor={dia}
              onChange={escolherDia}
              opcoes={[
                { valor: "d1", label: "1º dia" },
                { valor: "d2", label: "2º dia" },
                { valor: "d3", label: "3º dia" },
              ]}
              contagem={porDia}
              base={comDia}
            />
            <DiaChips
              valor={dia}
              onChange={escolherDia}
              opcoes={COMBINACOES.map((c) => ({ valor: c.chave, label: c.label }))}
              contagem={porDia}
              base={comDia}
            />
            {/* Manhã e tarde (check-in por turno, pelo horário do check-in no
                credenciamento). Exclusivo com os de cima: tocar num período
                desliga o dia, e vice-versa. */}
            {temPeriodos && (
              <>
                <DiaChips
                  valor={recorte || "todos"}
                  onChange={(v) => {
                    setRecorte(v === "todos" ? "" : v);
                    setDia("todos");
                  }}
                  opcoes={chipsPeriodo}
                  contagem={porPeriodo}
                  base={comDia}
                />
                {recorte && (
                  <p className="text-xs text-muted">{RECORTES.find((r) => r.chave === recorte)?.descricao}</p>
                )}
              </>
            )}
          </div>
          {/* Closer responsável pela lead (vem do painel). Só aparece quando o
              painel importado traz o closer de cada lead. */}
          {!temCloser && (
            <p className="mt-3 rounded-md border border-dashed border-border-strong px-3 py-2 text-xs text-muted-foreground">
              <span className="font-medium">Closer:</span> o painel importado neste evento ainda não traz o closer de
              cada lead. Um admin precisa subir o index.html novo na aba Análise.
            </p>
          )}
          {temCloser && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-muted-foreground">Closer</span>
              {[
                { valor: "todos", label: "Todos" },
                ...porCloser.map((c) => ({ valor: c.closer, label: `${c.closer} · ${c.n}` })),
                { valor: SEM_CLOSER, label: `Sem closer · ${semCloser}` },
              ].map((o) => {
                const ativo = closer === o.valor;
                return (
                  <button
                    key={o.valor}
                    type="button"
                    aria-pressed={ativo}
                    onClick={() => setCloser(ativo ? "todos" : o.valor)}
                    className={`h-7 rounded-full border border-border-strong px-2.5 text-xs font-medium transition-colors ${
                      ativo ? "bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
          )}
          {/* Lead Score: filtro e legenda ao mesmo tempo. Cores do painel;
              toque liga/desliga a classe, pode marcar várias. */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {CLASSES.filter((c) => c !== "AA" || temAA).map((c) => {
              const ativo = classes.has(c);
              const apagado = classes.size > 0 && !ativo;
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={ativo}
                  onClick={() => alternarClasse(c)}
                  title={LEGENDA[c]}
                  className={`num inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-opacity ${
                    apagado ? "opacity-35" : ""
                  } ${ativo ? "ring-2 ring-foreground ring-offset-1 ring-offset-card" : ""}`}
                  style={{ backgroundColor: COR[c].fundo, color: COR[c].texto }}
                >
                  {c}
                  <span className="font-normal opacity-80">{porClasse[c]}</span>
                </button>
              );
            })}
            {classes.size > 0 && (
              <button
                type="button"
                onClick={() => setClasses(new Set())}
                className="h-7 rounded-full px-2.5 text-xs text-muted-foreground underline underline-offset-2"
              >
                limpar
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-muted">
            {CLASSES.filter((c) => c !== "AA" || temAA).map((c, k) => (
              <span key={c}>
                {k > 0 && " · "}
                <span className="font-semibold">{c}</span> {LEGENDA_CURTA[c]}
              </span>
            ))}
          </p>
          <p className="mt-2 text-xs text-muted">
            {lista.length} de {inscritos.length} participante{inscritos.length === 1 ? "" : "s"}
            {filtrando ? " (filtrado)" : ""}
            {presenca === "presentes" && resumo && (
              <>
                {" "}· {resumo.alunos} aluno{resumo.alunos === 1 ? "" : "s"}, {resumo.naoAlunos} não
                {resumo.semResposta > 0 ? `, ${resumo.semResposta} sem resposta` : ""}
              </>
            )}
          </p>
        </CardContent>
      </Card>

      {lista.length === 0 ? (
        <Empty>{termo ? <>Ninguém encontrado com “{termo}”.</> : "Ninguém nesse filtro ainda."}</Empty>
      ) : (
        <Card>
          <CardContent className="divide-y divide-border pt-0">
            {lista.map((i) => (
              <div
                key={i.email}
                className={`flex items-center gap-3 ${
                  compradores.has(i.email) ? "-mx-4 border-l-8 border-l-success bg-success-weak px-4" : ""
                }`}
              >
              {/* Instagram a um toque, sem abrir a ficha: é como o time
                  reconhece a pessoa no salão. Fica fora do botão da linha
                  (link dentro de botão não é HTML válido). */}
              {linkInstagram(i.extras.instagram) ? (
                <a
                  href={linkInstagram(i.extras.instagram)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Instagram de ${i.nome}`}
                  title="Abrir Instagram"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white"
                  style={{ background: "linear-gradient(45deg,#f09433,#dc2743 50%,#bc1888)" }}
                >
                  <Instagram className="h-5 w-5" />
                </a>
              ) : (
                <span
                  aria-hidden
                  title="Sem Instagram na base"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-dashed border-border-strong text-muted opacity-50"
                >
                  <Instagram className="h-5 w-5" />
                </span>
              )}
              <button
                onClick={() => setAberto(i)}
                className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left"
              >
                <span className="min-w-0 flex-1">
                  {compradores.has(i.email) && (
                    <span className="mb-1 inline-block rounded-md bg-success px-2.5 py-1 text-base font-extrabold uppercase tracking-wider text-white">
                      ✓ COMPROU
                    </span>
                  )}
                  <span className="block truncate text-sm font-medium">{i.nome}</span>
                  {negociacaoDe(i) && !compradores.has(i.email) && (
                    <>
                      <span
                        className={`my-0.5 inline-block max-w-full truncate rounded-md border px-2 py-0.5 text-xs font-bold ${
                          negociacaoDe(i)!.status === "Não vai fechar"
                            ? "border-destructive bg-danger-weak text-destructive"
                            : "border-warning bg-warning-weak text-warning"
                        }`}
                      >
                        {negociacaoDe(i)!.status}
                        {negociacaoDe(i)!.atendente ? ` · ${negociacaoDe(i)!.atendente}` : ""}
                      </span>
                      {negociacaoDe(i)!.detalhe && (
                        <span className="block truncate text-xs italic text-muted-foreground">{negociacaoDe(i)!.detalhe}</span>
                      )}
                    </>
                  )}
                  <span className="block truncate text-xs text-muted-foreground">
                    {rotulosPresenca(i).length ? "Presente" : "Sem check-in"}
                    {i.contatoConfirmou === "Confirmou" ? " · Confirmou" : ""}
                    {closerDe(i) ? ` · Closer: ${closerDe(i)}` : ""}
                  </span>
                  {/* Produto que a pessoa já tem: o closer precisa saber antes
                      de abordar (não oferecer o que ela já comprou). */}
                  {i.temProduto && i.produtos && (
                    <span className="block truncate text-xs font-medium text-accent">Já tem: {i.produtos}</span>
                  )}
                  {/* Quem fechou aparece embaixo do nome: na lista cheia é o que
                      o time pergunta primeiro ("quem já pegou essa?"). */}
                  {!compradores.has(i.email) && porEmail.has(i.email) && (
                    <span className="block truncate text-xs text-muted-foreground">
                      Abordado por {porEmail.get(i.email)![0].porNome}
                    </span>
                  )}
                  {compradores.get(i.email)?.[0] && (
                    <span className="block truncate text-xs font-semibold text-success">
                      Vendido por {compradores.get(i.email)![0].closerNome}
                    </span>
                  )}
                </span>
                {/* Coluna da direita: o que o time precisa ver de relance,
                    sem abrir a ficha — em que dia(s) a pessoa esteve e se já
                    é aluna. Os dias chegam prontos do painel importado. */}
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {/* Lead Score primeiro, na cor da classe do painel: é o que
                      define a ordem de abordagem, então tem que bater o olho. */}
                  <ClasseSelo classe={i.classe} nota={i.nota} />
                  {rotulosPresenca(i).map((r) => (
                    <Badge key={r} tone="success" className="whitespace-nowrap">
                      {r}
                    </Badge>
                  ))}
                  {/* Sem resposta no formulário = sem selo, de propósito. */}
                  {ehAluno(i) && <Badge tone="accent">Aluno</Badge>}
                  {ehNaoAluno(i) && (
                    <Badge tone="outline" className="whitespace-nowrap">
                      Não aluno
                    </Badge>
                  )}
                  {i.temProduto && (
                    <Badge tone="accent" className="whitespace-nowrap">
                      Tem produto
                    </Badge>
                  )}
                  {i.extras.academico === true && (
                    <Badge tone="outline" className="whitespace-nowrap">
                      Acadêmico
                    </Badge>
                  )}
                </span>
              </button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
}

// ── Ficha individual ───────────────────────────────────────────────────

function Ficha({
  inscrito: i,
  vendas,
  abordagens,
  onRegistrar,
  onExcluir,
  opcoesCloser,
  podeDefinirCloser,
  onDefinirCloser,
  opcoesAtendente,
  atendentePadrao,
  onDefinirNegociacao,
  onRegistrarCompra,
  onVoltar,
}: {
  inscrito: Inscrito;
  vendas: Comprador[];
  abordagens: Abordagem[];
  onRegistrar: (observacao: string) => Promise<boolean>;
  /** Só vem para admin. */
  onExcluir?: (a: Abordagem) => void;
  opcoesCloser: string[];
  podeDefinirCloser: boolean;
  onDefinirCloser: (nome: string) => Promise<boolean>;
  opcoesAtendente: string[];
  atendentePadrao: string;
  onDefinirNegociacao?: (status: string, atendente: string, detalhe: string) => Promise<boolean>;
  onRegistrarCompra?: () => void;
  onVoltar: () => void;
}) {
  const doPainel = closerDoPainel(i);
  const manual = closerManual(i);
  const [escolha, setEscolha] = useState(manual ?? "");
  const [salvandoCloser, setSalvandoCloser] = useState(false);
  useEffect(() => setEscolha(manual ?? ""), [manual, i.email]);
  // Se o nome salvo não está mais entre as opções, continua selecionável.
  const opcoes = manual && !opcoesCloser.includes(manual) ? [...opcoesCloser, manual] : opcoesCloser;

  const neg = negociacaoDe(i);
  const [stNeg, setStNeg] = useState(neg?.status ?? "");
  const [atNeg, setAtNeg] = useState(neg?.atendente ?? "");
  const [detNeg, setDetNeg] = useState(neg?.detalhe ?? "");
  const [salvandoNeg, setSalvandoNeg] = useState(false);
  useEffect(() => {
    setStNeg(neg?.status ?? "");
    setAtNeg(neg?.atendente ?? "");
    setDetNeg(neg?.detalhe ?? "");
  }, [neg?.status, neg?.atendente, neg?.detalhe, i.email]);
  const opcoesAt = atNeg && !opcoesAtendente.includes(atNeg) ? [...opcoesAtendente, atNeg] : opcoesAtendente;
  async function salvarNegociacao(status: string, atendente: string, detalhe: string) {
    if (!onDefinirNegociacao) return;
    setSalvandoNeg(true);
    await onDefinirNegociacao(status, atendente, detalhe);
    setSalvandoNeg(false);
  }

  async function salvarCloser() {
    setSalvandoCloser(true);
    await onDefinirCloser(escolha);
    setSalvandoCloser(false);
  }

  const wa = linkWhatsapp(i.whatsapp);
  const ig = linkInstagram(i.extras.instagram);
  const detalhes = detalhesDe(i);
  const abertas = respostasAbertasDe(i);
  const [texto, setTexto] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    if (!texto.trim()) return;
    setSalvando(true);
    if (await onRegistrar(texto)) setTexto("");
    setSalvando(false);
  }

  return (
    <>
      <Button variant="ghost" size="sm" className="mb-2" onClick={onVoltar}>
        <ArrowLeft className="h-4 w-4" /> Todos os participantes
      </Button>

      {vendas.length > 0 && (
        <div className="mb-3 rounded-xl bg-success px-4 py-4 text-center text-white">
          <p className="text-3xl font-extrabold uppercase tracking-widest">✓ COMPROU</p>
          <p className="mt-1 text-sm">
            {vendas
              .map((v) => [v.produto, v.valor !== null ? fmtVal(v.valor) : null, `vendido por ${v.closerNome}`].filter(Boolean).join(" · "))
              .join(" | ")}
          </p>
        </div>
      )}

      <Card className="mb-3">
        <CardContent className="pt-4">
          <div className="flex items-start gap-3">
            <ClasseSelo classe={i.classe} nota={i.nota} grande />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-medium leading-tight">{i.nome}</h2>
              <p className="num mt-1 break-all text-xs text-muted">{i.email}</p>
              {i.whatsapp && <p className="num text-xs text-muted">{i.whatsapp}</p>}
            </div>
          </div>
          {typeof i.extras.venda_recomendada === "string" && (
            <p className="mt-3 rounded-md border border-accent px-3 py-2 text-sm">
              <span className="eyebrow block">Tipo de venda</span>
              {i.extras.venda_recomendada}
            </p>
          )}

          {(wa || ig) && (
            <div className="mt-3 flex gap-2">
              {wa && (
                <Button variant="accent" full onClick={() => window.open(wa, "_blank", "noopener,noreferrer")}>
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </Button>
              )}
              {ig && (
                <Button variant="outline" full onClick={() => window.open(ig, "_blank", "noopener,noreferrer")}>
                  <Instagram className="h-4 w-4" /> Instagram
                </Button>
              )}
            </div>
          )}

          {onRegistrarCompra && (
            <Button variant="primary" full size="lg" className="mt-3" onClick={onRegistrarCompra}>
              <ShoppingCart className="h-5 w-5" /> Registrar compra
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Status de negociação: toca no status, escolhe quem atende e salva.
          Aparece na lista de participantes em laranja. */}
      <Card className={`mb-3 ${neg ? "border-2 border-warning bg-warning-weak" : ""}`}>
        <CardContent className="pt-4">
          <SectionLabel>Status de negociação</SectionLabel>
          {onDefinirNegociacao ? (
            <>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {["", ...STATUS_NEGOCIACAO].map((st) => {
                  const ativo = stNeg === st;
                  return (
                    <button
                      key={st || "nenhum"}
                      type="button"
                      aria-pressed={ativo}
                      onClick={() => {
                        setStNeg(st);
                        if (st && !atNeg) setAtNeg(atendentePadrao);
                      }}
                      className={`h-9 rounded-full border px-3 text-sm font-medium transition-colors ${
                        ativo
                          ? "border-warning bg-warning text-white"
                          : "border-border-strong bg-card text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {st || "Sem status"}
                    </button>
                  );
                })}
              </div>
              {stNeg && (
                <Field label="Quem está atendendo" className="mb-0 mt-3">
                  <Select value={atNeg} onChange={(e) => setAtNeg(e.target.value)} aria-label="Quem está atendendo">
                    <option value="">Ninguém definido</option>
                    {opcoesAt.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {stNeg && (
                <Field
                  label={stNeg === "Não vai fechar" ? "Justificativa: por que não vai fechar?" : "O que está negociando?"}
                  className="mb-0 mt-3"
                >
                  <Textarea
                    rows={3}
                    value={detNeg}
                    onChange={(e) => setDetNeg(e.target.value)}
                    placeholder={
                      stNeg === "Não vai fechar"
                        ? "Ex.: sem dinheiro agora, sócio não aprovou..."
                        : "Ex.: quer entrada de R$ 2 mil e o resto em 12x, vai falar com o marido..."
                    }
                  />
                </Field>
              )}
              <Button
                variant="accent"
                full
                className="mt-3"
                disabled={
                  salvandoNeg ||
                  (stNeg === (neg?.status ?? "") && atNeg === (neg?.atendente ?? "") && detNeg === (neg?.detalhe ?? ""))
                }
                onClick={() => salvarNegociacao(stNeg, stNeg ? atNeg : "", stNeg ? detNeg : "")}
              >
                {salvandoNeg ? "Salvando..." : "Salvar status"}
              </Button>
              {neg?.por && (
                <p className="mt-1.5 text-xs text-muted">
                  Atualizado por {neg.por}
                  {neg.em ? ` em ${new Date(neg.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : ""}.
                </p>
              )}
            </>
          ) : (
            <p className="mt-1 text-sm">
              {neg ? `${neg.status}${neg.atendente ? ` · ${neg.atendente}` : ""}` : "Sem status"}
              {neg?.detalhe && <span className="mt-1 block whitespace-pre-wrap text-muted-foreground">{neg.detalhe}</span>}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Closer responsável: o que veio da planilha só é mostrado; lead sem
          closer pode ganhar um aqui, e a escolha vale para o time todo. */}
      <Card className="mb-3">
        <CardContent className="pt-4">
          <SectionLabel>Closer responsável</SectionLabel>
          {doPainel ? (
            <p className="mt-1 text-sm">
              <span className="font-medium">{doPainel}</span>
              <span className="text-xs text-muted"> · definido na planilha de confirmados</span>
            </p>
          ) : podeDefinirCloser ? (
            <>
              <div className="mt-2 flex gap-2">
                <Select value={escolha} onChange={(e) => setEscolha(e.target.value)} aria-label="Closer responsável">
                  <option value="">Sem closer</option>
                  {opcoes.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="accent"
                  disabled={salvandoCloser || escolha === (manual ?? "")}
                  onClick={salvarCloser}
                >
                  {salvandoCloser ? "Salvando..." : "Salvar"}
                </Button>
              </div>
              <p className="mt-1.5 text-xs text-muted">
                {manual
                  ? `Cadastrado no app${i.extras.closer_manual_por ? ` por ${String(i.extras.closer_manual_por)}` : ""}. Vale para o time todo e continua valendo quando o painel for atualizado.`
                  : "Esta lead veio sem closer. Escolha um nome e toque em Salvar."}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">{manual ?? "Sem closer"}</p>
          )}
        </CardContent>
      </Card>

      <Card className="mb-3">
        <CardContent className="pt-4">
          <SectionLabel>Abordagem</SectionLabel>
          <Field label="O que foi conversado" hint="Fica registrado no seu nome, visível para o time.">
            <Textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={3}
              placeholder="Resumo da conversa, objeções, próximo passo…"
            />
          </Field>
          <Button variant="accent" full className="mt-2" disabled={salvando || !texto.trim()} onClick={salvar}>
            <Send className="h-4 w-4" /> {salvando ? "Salvando..." : "Registrar abordagem"}
          </Button>

          {abordagens.length > 0 && (
            <div className="mt-4 space-y-3 border-t border-border pt-3">
              {abordagens.map((a) => (
                <div key={a.id}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{a.porNome}</span>
                      {" · "}
                      {new Date(a.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                    </p>
                    {onExcluir && (
                      <Button
                        variant="danger-outline"
                        size="icon-sm"
                        aria-label="Excluir comentário"
                        title="Excluir comentário"
                        onClick={() => onExcluir(a)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  <p className="mt-0.5 whitespace-pre-wrap text-sm">{a.observacao}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {vendas.length > 0 && (
        <Card className="mb-3 border-accent">
          <CardContent className="pt-4">
            <SectionLabel>Já comprou</SectionLabel>
            {vendas.map((v) => (
              <p key={v.id} className="mt-1 text-sm">
                <span className="num font-medium">{v.valor !== null ? fmtVal(v.valor) : v.produto ?? "Venda"}</span>
                <span className="text-muted"> · {v.closerNome}</span>
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {abertas.length > 0 && (
        <Card className="mb-3 border-accent">
          <CardContent className="pt-4">
            <SectionLabel>Respostas abertas (nas palavras da pessoa)</SectionLabel>
            {abertas.map((a) => (
              <div key={a.label} className="mt-2">
                <p className="text-xs text-muted">{a.label}</p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed">“{a.valor}”</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="mb-3">
        <CardContent className="pt-4">
          <SectionLabel>Lead Score</SectionLabel>
          <div className="mt-2 flex gap-2">
            <Num valor={i.nota !== null ? String(i.nota) : "—"} rotulo="Nota" />
            <Num valor={i.perfil !== null ? String(i.perfil) : "—"} rotulo="Perfil" />
            <Num valor={i.comprometimento !== null ? String(i.comprometimento) : "—"} rotulo="Compromet." />
          </div>
          {i.classe === "X" && (
            <p className="mt-2 text-xs text-muted">Não respondeu o formulário de perfil — sem nota.</p>
          )}
        </CardContent>
      </Card>

      <Card className="mb-3">
        <CardContent className="pt-4">
          <SectionLabel>Perfil</SectionLabel>
          <Linha label="Faturamento" valor={i.faturamento} />
          <Linha label="Tempo de formado(a)" valor={i.tempoFormado} />
          <Linha label="Área de atuação" valor={i.areaAtuacao} />
          <Linha label="Faixa etária" valor={i.idade} />
          <Linha label="Já é aluno(a)" valor={i.jaAluno === null ? null : i.jaAluno ? "Sim" : "Não"} />
          <Linha label="Ingresso" valor={i.categoriaTicket} />
          <Linha label="Produto que já tem" valor={i.produtos} />
        </CardContent>
      </Card>

      <Card className="mb-3">
        <CardContent className="pt-4">
          <SectionLabel>Presença e contato</SectionLabel>
          <Linha label="Check-in" valor={i.checkinFeito ? "Sim" : "Não"} />
          <Linha
            label="Dias"
            valor={[i.d1 && "Dia 1", i.d2 && "Dia 2", i.d3 && "Dia 3"].filter(Boolean).join(", ") || "Nenhum"}
          />
          <Linha label="Ligação" valor={i.resultadoLigacao ?? (i.ligou ? "Ligou" : null)} />
          <Linha label="Confirmação" valor={i.contatoConfirmou} />
        </CardContent>
      </Card>

      {detalhes.length > 0 && (
        <Card className="mb-3">
          <CardContent className="pt-4">
            <SectionLabel>Respostas e origem</SectionLabel>
            {detalhes.map((d) => (
              <Linha key={d.label} label={d.label} valor={d.valor} />
            ))}
          </CardContent>
        </Card>
      )}
    </>
  );
}

// ── Peças ──────────────────────────────────────────────────────────────

/** Chips de período, na ordem da tela (chaves de RECORTES em lib/periodos). */
const CHIPS_PERIODO: { valor: string; label: string }[] = [
  { valor: "p_d2m", label: "2º dia manhã" },
  { valor: "p_d2t", label: "2º dia tarde" },
  { valor: "p_d3m", label: "3º dia manhã" },
  { valor: "p_d3t", label: "3º dia tarde" },
  { valor: "c_d2t", label: "Só tarde (2º)" },
  { valor: "n_d2t", label: "Novos à tarde (2º)" },
];

/** Chips de dia: número e % no próprio chip; tocar no ativo desliga. */
function DiaChips<T extends string>({
  valor,
  onChange,
  opcoes,
  contagem,
  base,
}: {
  valor: T;
  onChange: (v: T) => void;
  opcoes: { valor: T; label: string }[];
  contagem: Record<string, number>;
  base: number;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {opcoes.map((o) => {
        const ativo = o.valor === valor;
        const n = contagem[o.valor] ?? 0;
        return (
          <button
            key={o.valor}
            type="button"
            aria-pressed={ativo}
            onClick={() => onChange(ativo ? ("todos" as T) : o.valor)}
            className={`h-7 rounded-full border px-2.5 text-xs font-medium transition-colors ${
              ativo
                ? "border-foreground bg-foreground text-background"
                : "border-border-strong bg-card text-muted-foreground hover:bg-muted"
            }`}
          >
            {o.label}
            <span className="num ml-1 font-normal opacity-80">
              {n}
              {base > 0 ? ` · ${Math.round((n / base) * 100)}%` : ""}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Grupo de chips exclusivos (um selecionado por vez), tamanho de toque. */
function Chips<T extends string>({
  valor,
  onChange,
  opcoes,
}: {
  valor: T;
  onChange: (v: T) => void;
  opcoes: { valor: T; label: string }[];
}) {
  return (
    <span className="inline-flex overflow-hidden rounded-full border border-border-strong">
      {opcoes.map((o) => {
        const ativo = o.valor === valor;
        return (
          <button
            key={o.valor}
            type="button"
            aria-pressed={ativo}
            onClick={() => onChange(o.valor)}
            className={`px-3 py-1.5 text-xs font-medium transition-colors ${
              ativo ? "bg-foreground text-background" : "bg-card text-muted-foreground hover:bg-muted"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </span>
  );
}

/**
 * Cores por classe — as MESMAS do painel de conversão (variáveis --AA…--X
 * do index.html), para o time reconhecer a classe de um sistema no outro.
 * Texto escuro nas cores claras, claro nas escuras.
 */
const COR: Record<Classe, { fundo: string; texto: string }> = {
  AA: { fundo: "#c9a35a", texto: "#1C1D18" },
  A: { fundo: "#e2c27e", texto: "#1C1D18" },
  B: { fundo: "#6fa8dc", texto: "#1C1D18" },
  C: { fundo: "#8fb7a3", texto: "#1C1D18" },
  D: { fundo: "#8d9bb3", texto: "#1C1D18" },
  E: { fundo: "#a58f6f", texto: "#FFFFFF" },
  F: { fundo: "#8d6b6b", texto: "#FFFFFF" },
  X: { fundo: "#5c6b78", texto: "#FFFFFF" },
};

/** Mesma legenda do painel ("ordem de ligação, não corte de qualidade"). */
const LEGENDA: Record<Classe, string> = {
  AA: "AA · Aluno no topo",
  A: "A · Topo 15%",
  B: "B · Alto 15–30%",
  C: "C · Médio-alto 30–50%",
  D: "D · Médio 50–70%",
  E: "E · Baixo 70–90%",
  F: "F · Últimos 10%",
  X: "X · Sem formulário",
};
const LEGENDA_CURTA: Record<Classe, string> = {
  AA: "aluno no topo",
  A: "topo 15% · integral",
  B: "15–30% · entrada grande",
  C: "30–50% · entrada baixa",
  D: "50–70% · recorrência",
  E: "70–90% · recorrência",
  F: "últimos 10% · recorrência",
  X: "sem formulário · recorrência",
};

function ClasseSelo({ classe, nota, grande }: { classe: Classe; nota: number | null; grande?: boolean }) {
  const cor = COR[classe];
  return (
    <span
      className={`flex shrink-0 items-center justify-center gap-1 rounded-full font-semibold ${
        grande ? "h-10 px-4 text-base" : "h-6 px-2.5 text-xs"
      }`}
      style={{ backgroundColor: cor.fundo, color: cor.texto }}
      title={`Lead Score ${classe}${nota !== null ? ` · ${nota}` : ""}`}
    >
      <span className="num leading-none">{classe}</span>
      {nota !== null && <span className="num leading-none opacity-80">{nota}</span>}
    </span>
  );
}

function Num({ valor, rotulo }: { valor: string; rotulo: string }) {
  return (
    <div className="flex-1 text-center">
      <div className="num text-base font-semibold text-accent">{valor}</div>
      <div className="eyebrow mt-0.5">{rotulo}</div>
    </div>
  );
}

function Linha({ label, valor }: { label: string; valor: string | null }) {
  if (!valor) return null;
  return (
    <div className="flex gap-3 border-b border-border py-1.5 last:border-0">
      <span className="w-[42%] shrink-0 text-xs text-muted">{label}</span>
      <span className="flex-1 text-sm">{valor}</span>
    </div>
  );
}
