import { describe, expect, it } from "vitest";
import {
  aplicarClint,
  aplicarCredenciamento,
  aplicarFormulario,
  aplicarLista,
  detectarPlanilha,
  diasDaPlanilha,
  instagramValido,
  linhaVazia,
  usaRubricaCompleta,
} from "./planilha-inscritos";

const cred = (over: Record<string, unknown> = {}) => ({
  "Nome completo": "Ana Souza",
  Email: "Ana@X.com",
  Telefone: "(61) 98111-2222",
  Categoria: "ESSENCIAL",
  "Check-in feito?": "Não",
  "Data e hora do check-in": null,
  Nicho: "Clínico",
  "Criado em": "12/11/2026 07:35:21",
  "Atualizado em": "12/11/2026 07:35:21",
  ...over,
});
const clint = (over: Record<string, unknown> = {}) => ({
  Nome: "Ana Souza",
  "E-mail": "ana@x.com",
  Telefone: "5561981112222",
  CRO: "DF 1",
  Instagram: "@ana.souza",
  "Tempo de formado": "21 a 30 anos",
  "Especialização": "Periodontia",
  Faturamento: "Acima de R$ 40.000",
  "Status no formulário": "Concluído",
  Acompanhante: "Vou sozinho",
  "Quem confirmou": "Mila",
  ...over,
});

describe("detectarPlanilha", () => {
  it("reconhece pelas colunas", () => {
    expect(detectarPlanilha(["Nome completo", "Email", "Check-in feito?"])).toBe("credenciamento");
    expect(detectarPlanilha(["Nome", "E-mail", "Quem confirmou"])).toBe("clint");
    expect(detectarPlanilha(["enviado_em", "email", "faturamento", "sentimento_prevencao"])).toBe("formulario");
    expect(detectarPlanilha(["Nome", "Telefone"])).toBeNull();
  });
});

describe("credenciamento", () => {
  it("cria quem falta, marca presença por dia e não desmarca a anterior", () => {
    const dia1 = aplicarCredenciamento([], [
      cred({ "Check-in feito?": "Sim", "Data e hora do check-in": "12/11/2026 08:10:00", "Atualizado em": "12/11/2026 08:10:00" }),
      cred({ Email: "b@x.com", "Nome completo": "Bia" }),
    ]);
    expect(dia1.resumo).toMatchObject({ novos: 2, presentes: 1, dias: ["12/11/2026"] });
    const ana = dia1.linhas.find((r) => r.email === "ana@x.com")!;
    expect(ana).toMatchObject({ d1: true, d2: false, checkin_feito: true, whatsapp: "5561981112222", ja_aluno: false });
    expect(ana.extras).toMatchObject({ hora_d1: "08:10", categoria: "Essencial", area: "Clínico", inscricao: "pre" });

    // Dia 2: o export guarda o 1º check-in e a última atualização.
    const dia2 = aplicarCredenciamento(dia1.linhas, [
      cred({ "Check-in feito?": "Sim", "Data e hora do check-in": "12/11/2026 08:10:00", "Atualizado em": "13/11/2026 09:00:00" }),
      cred({ Email: "b@x.com", "Nome completo": "Bia", "Check-in feito?": "Sim", "Data e hora do check-in": "13/11/2026 09:30:00", "Atualizado em": "13/11/2026 09:30:00" }),
      cred({ Email: "porta@x.com", "Nome completo": "Caio", "Criado em": "13/11/2026 09:40:00", "Check-in feito?": "Sim", "Data e hora do check-in": "13/11/2026 09:40:00" }),
    ]);
    const por = new Map(dia2.linhas.map((r) => [r.email, r]));
    expect(por.get("ana@x.com")).toMatchObject({ d1: true, d2: true });
    expect(por.get("b@x.com")).toMatchObject({ d1: false, d2: true });
    expect(por.get("porta@x.com")!.extras.inscricao).toBe("porta");
    expect(dia2.resumo).toMatchObject({ novos: 1, atualizados: 2, presentes: 3 });
  });
  it("manhã e tarde pelo horário da leitura, sem perder a manhã ao reimportar", () => {
    const manha = aplicarCredenciamento([], [
      cred({ "Check-in feito?": "Sim", "Data e hora do check-in": "04/12/2026 08:10:00", "Atualizado em": "05/12/2026 08:30:00" }),
      cred({ Email: "b@x.com", "Nome completo": "Bia", "Check-in feito?": "Sim", "Data e hora do check-in": "04/12/2026 09:00:00", "Atualizado em": "04/12/2026 09:00:00" }),
    ]);
    const ana1 = manha.linhas.find((r) => r.email === "ana@x.com")!;
    expect(ana1.extras.sessoes).toEqual({ d1m: "Sim", d2m: "Sim" });

    // À tarde o "Atualizado em" da Ana vira 14:05; a manhã continua marcada.
    const tarde = aplicarCredenciamento(manha.linhas, [
      cred({ "Check-in feito?": "Sim", "Data e hora do check-in": "04/12/2026 08:10:00", "Atualizado em": "05/12/2026 14:05:00" }),
      cred({ Email: "b@x.com", "Nome completo": "Bia", "Check-in feito?": "Sim", "Data e hora do check-in": "04/12/2026 09:00:00", "Atualizado em": "05/12/2026 13:40:00" }),
      cred({ Email: "c@x.com", "Nome completo": "Caio", "Check-in feito?": "Sim", "Data e hora do check-in": "05/12/2026 12:30:00", "Atualizado em": "05/12/2026 12:30:00" }),
    ]);
    const por = new Map(tarde.linhas.map((r) => [r.email, r]));
    expect(por.get("ana@x.com")!.extras.sessoes).toEqual({ d1m: "Sim", d2m: "Sim", d2t: "Sim" });
    expect(por.get("b@x.com")!.extras.sessoes).toEqual({ d1m: "Sim", d2t: "Sim" });
    expect(por.get("c@x.com")!.extras.sessoes).toEqual({ d2t: "Sim" }); // novo, chegou depois do meio-dia
  });
  it("aceita colunas Check-in D2 Manhã / Tarde", () => {
    const r = aplicarCredenciamento([], [
      cred({ "Check-in feito?": "Sim", "Data e hora do check-in": "04/12/2026 08:10:00", "Check-in D2 Tarde": "Sim", "Check-in D2 Manhã": "Não" }),
    ]).linhas[0];
    expect(r.extras.sessoes).toEqual({ d1m: "Sim", d2t: "Sim" });
    expect(r.d2).toBe(true);
  });
  it("dias: ignora data solta longe do evento e aceita Date do Excel", () => {
    expect(
      diasDaPlanilha([
        { "Check-in feito?": "Sim", "Data e hora do check-in": new Date(Date.UTC(2026, 10, 12, 8, 0, 0)) },
        { "Check-in feito?": "Sim", "Data e hora do check-in": "14/11/2026 08:00:00" },
        { "Check-in feito?": "Sim", "Data e hora do check-in": "20/11/2026 08:00:00" },
        { "Check-in feito?": "Não", "Data e hora do check-in": "13/11/2026 08:00:00" },
      ])
    ).toEqual(["12/11/2026", "14/11/2026"]);
  });
  it("não mexe na nota de base com rubrica completa", () => {
    const antiga = { ...linhaVazia("ana@x.com", "Ana"), classe: "AA" as const, nota: 89.5, faturamento: "Acima de R$ 40.000" };
    antiga.extras = { sentimento_prevencao: "Sinto que posso melhorar", form_status: "Concluído" };
    expect(usaRubricaCompleta([antiga])).toBe(true);
    const r = aplicarCredenciamento([antiga], [cred()]).linhas[0];
    expect(r).toMatchObject({ classe: "AA", nota: 89.5 });
  });
});

describe("clint", () => {
  it("traz closer e respostas, pontua e classifica", () => {
    const base = aplicarCredenciamento([], [cred({ Categoria: "ALUNO" }), cred({ Email: "b@x.com", "Nome completo": "Bia" })]).linhas;
    const r = aplicarClint(base, [clint()]);
    const ana = r.linhas.find((x) => x.email === "ana@x.com")!;
    // perfil (25+20+18+10)=73 → 88 · comp (40+8+10)=58 → 89 · nota 88×0,7+89×0,3
    expect(ana).toMatchObject({ perfil: 88, comprometimento: 89, nota: 88.3, classe: "AA", tipo: "completo", contato_confirmou: "Confirmou" });
    expect(ana.extras).toMatchObject({ closer: "Mila", instagram: "ana.souza", area: "Periodontia" });
    expect(r.linhas.find((x) => x.email === "b@x.com")).toMatchObject({ classe: "X", nota: null });
    expect(r.resumo).toMatchObject({ atualizados: 1, novos: 0, comNota: 1 });
  });
  it("casa por telefone quando o e-mail difere; quem não está na base entra", () => {
    const base = aplicarCredenciamento([], [cred()]).linhas;
    const r = aplicarClint(base, [clint({ "E-mail": "outro@x.com" }), clint({ "E-mail": "novo@x.com", Telefone: "5561977776666", Nome: "Novo" })]);
    expect(r.linhas.map((x) => x.email).sort()).toEqual(["ana@x.com", "novo@x.com"]);
    expect(r.linhas.find((x) => x.email === "ana@x.com")!.extras.form_match).toBe("telefone");
    expect(r.resumo).toMatchObject({ atualizados: 1, novos: 1 });
  });
  it("Clint antes do credenciamento dá o mesmo resultado e junta o e-mail diferente", () => {
    const a = aplicarClint([], [clint({ "E-mail": "outro@x.com" })]);
    const b = aplicarCredenciamento(a.linhas, [cred({ Categoria: "ALUNO" })]);
    expect(b.removidos).toEqual(["outro@x.com"]);
    expect(b.linhas).toHaveLength(1);
    expect(b.linhas[0]).toMatchObject({ email: "ana@x.com", nota: 88.3, classe: "AA" });
  });
  it("mantém o closer cadastrado à mão", () => {
    const base = aplicarCredenciamento([], [cred({ Email: "b@x.com" })]).linhas;
    base[0].extras.closer_manual = "Gabriel";
    expect(aplicarClint(base, [clint()]).linhas.find((x) => x.email === "b@x.com")!.extras.closer_manual).toBe("Gabriel");
  });
});

describe("instagramValido", () => {
  it("aceita @perfil e recusa e-mail, site e texto solto", () => {
    expect(instagramValido("@dra.ana_1")).toBe("dra.ana_1");
    expect(instagramValido("ana\\_souza")).toBe("ana_souza");
    expect(instagramValido("ana@gmail.com")).toBeNull();
    expect(instagramValido("atmnobre.com.br")).toBeNull();
    expect(instagramValido("Dra Ana")).toBeNull();
    expect(instagramValido("N")).toBeNull();
  });
});

const form = (over: Record<string, unknown> = {}) => ({
  enviado_em: "2026-11-11T20:00:00.000Z",
  status: "Concluído",
  nome: "Ana Souza",
  email: "Ana@X.com",
  telefone: 5534981112222,
  cro: "CRO-MG 1",
  pretende_participar: "Sim",
  instagram: "@ana",
  idade: "46 - 50 anos",
  tempo_formado: "21 a 30 anos",
  area_atuacao: "Periodontia",
  ja_aluno: "Não",
  faturamento: "Acima de R$ 40.000",
  sentimento_prevencao: "Sinto que posso melhorar",
  barreira: "Paciente não volta para a manutenção",
  mais_confuso: "Como cobrar a terapia periodontal de suporte",
  compromisso: "Confirmo. Estarei lá dias 4, 5 e 6 de dezembro de 2026 às 8h.",
  acompanhante: "Vou sozinho",
  ...over,
});

describe("formulário de inscrição", () => {
  it("pontua com a rubrica completa, ignora teste e não duplica ao reimportar", () => {
    const r = aplicarFormulario([], [
      form(),
      form({ email: "b@x.com", nome: "Bia", status: "Inscrito", faturamento: null, tempo_formado: null, area_atuacao: null, compromisso: null }),
      form({ email: "t@x.com", nome: "APAGAR Teste Funil UDI" }),
    ]);
    expect(r.resumo).toMatchObject({ tipo: "formulario", novos: 2, ignoradas: 1, comNota: 1 });
    const ana = r.linhas.find((x) => x.email === "ana@x.com")!;
    // Quantitativo: idade 20 + faturamento 20 + capacidade 15 + tempo de formado 15 = 70
    // Qualitativo: completas (60+ letras) 20 + dor "cobrar" 10 = 30 · nota 70/70·70 + 30/35·30 = 95,7
    expect(ana).toMatchObject({ perfil: 70, comprometimento: 30, nota: 95.7, classe: "A", whatsapp: "5534981112222" });
    expect(ana.extras.venda_recomendada).toBe("Valor integral");
    expect(ana.extras).toMatchObject({ rubrica: "completa", form_enviado: "11/11 17:00", instagram: "ana" });
    expect(r.linhas.find((x) => x.email === "b@x.com")!.classe).toBe("X");
    expect(usaRubricaCompleta(r.linhas)).toBe(true);

    const de_novo = aplicarFormulario(r.linhas, [form()]);
    expect(de_novo.resumo).toMatchObject({ novos: 0, atualizados: 1, total: 2 });
  });

  it("credenciamento depois do formulário mantém a rubrica completa", () => {
    const base = aplicarFormulario([], [form()]).linhas;
    const c = aplicarCredenciamento(base, [
      cred({ Categoria: "ALUNO", "Check-in feito?": "Sim", "Data e hora do check-in": "04/12/2026 08:00:00", "Atualizado em": "04/12/2026 08:00:00" }),
    ]);
    const ana = c.linhas[0];
    // Ser aluna não muda a nota, e não existe mais AA.
    expect(ana).toMatchObject({ d1: true, perfil: 70, classe: "A" });
  });
});

describe("lista do credenciamento (programas do aluno)", () => {
  it("marca aluno, produto e acadêmico, e repontua com a rubrica completa", () => {
    const base = aplicarFormulario([], [form(), form({ email: "b@x.com", nome: "Bia" })]).linhas;
    expect(detectarPlanilha(["nome", "email", "Categoria", "Programas (aluno)"])).toBe("lista");
    const r = aplicarLista(
      base,
      [
        { nome: "Ana Souza", email: "ana@x.com", Categoria: "aluno", "Programas (aluno)": "Curso MDSD Online" },
        { nome: "Bia", email: "b@x.com", Categoria: "Essencial", "Programas (aluno)": null },
      ],
      [{ email: "b@x.com" }]
    );
    const ana = r.linhas.find((x) => x.email === "ana@x.com")!;
    expect(ana).toMatchObject({ tem_produto: true, produtos: "Curso MDSD Online", ja_aluno: true, perfil: 70, classe: "A" });
    const bia = r.linhas.find((x) => x.email === "b@x.com")!;
    expect(bia).toMatchObject({ tem_produto: false, ja_aluno: false });
    expect(bia.extras.academico).toBe(true);
    expect(r.resumo).toMatchObject({ tipo: "lista", novos: 0, atualizados: 2 });
  });
});

describe("lead score de 04/12/2026", () => {
  const nota = (over: Record<string, unknown>) => aplicarFormulario([], [form(over)]).linhas[0];

  it("periodontista que fatura até R$ 7.500 não ganha ponto de faturamento; outras áreas ganham 5", () => {
    const perio = nota({ faturamento: "De R$ 5.001 a R$ 7.500" });
    const clinico = nota({ faturamento: "De R$ 5.001 a R$ 7.500", area_atuacao: "Clínico" });
    expect(perio.extras.pts).toMatchObject({ perfil: expect.arrayContaining([["Faturamento", 0], ["Capacidade de pagamento", 0]]) });
    expect(nota({ ja_aluno: "Sim" }).nota).toBe(nota({ ja_aluno: "Não" }).nota);
    expect(clinico.perfil! - perio.perfil!).toBe(5);
  });

  it("estudante ou desempregada fica com no máximo 20", () => {
    expect(nota({ tempo_formado: "Estudante" }).nota).toBe(20);
    expect(nota({ faturamento: "Estou desempregado(a) no momento." }).nota).toBe(20);
  });

  it("resposta curta não pontua e insegurança soma com adesão até 15", () => {
    const curta = nota({ barreira: "nada", mais_confuso: "." });
    expect(curta.comprometimento).toBe(0);
    const ambas = nota({ barreira: "Não sei se vou conseguir tratar com segurança", mais_confuso: "A adesão do paciente à manutenção" });
    expect(ambas.extras.pts).toMatchObject({ comp: [["Respostas abertas completas", 20], ["Dor certa nas respostas", 15]] });
  });

  it("classes por posição, sem AA, cada uma com o tipo de venda", () => {
    const linhas = Array.from({ length: 20 }, (_, k) =>
      form({ email: `p${k}@x.com`, nome: `P${String(k).padStart(2, "0")}`, ja_aluno: "Sim", idade: k < 10 ? "46 - 50 anos" : "25 - 35 anos" })
    );
    const base = aplicarFormulario([], linhas).linhas;
    expect(base.some((r) => r.classe === "AA")).toBe(false);
    const c = base.find((r) => r.classe === "C")!;
    expect(c.extras.venda_recomendada).toBe("Entrada baixa no cartão + restante parcelado na recorrência");
    expect(base.filter((r) => r.classe === "A")).toHaveLength(3);
  });
});
