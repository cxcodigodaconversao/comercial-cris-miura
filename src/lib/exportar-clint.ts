// ─────────────────────────────────────────────────────────────────────────
// Planilha para subir na Clint: TODOS os inscritos do evento (presentes ou
// não), cada um com a tag do lead score.
//
// Aba 1 "Importar na Clint": só o que a importação da Clint precisa —
//   Nome · E-mail · Telefone (55 + DDD + número) · Tags.
//   Tags = "Lead Score A" (ou B, C...), mais "Comprou" quando há venda casada.
//   Quem não respondeu o formulário sai como "Lead Score X - sem formulário".
// Aba 2 "Detalhes": a mesma pessoa com nota, tipo de venda, faturamento,
//   presença e closer, para conferência do time.
//
// As linhas são função pura (testável); só a escrita usa o exceljs, importado
// dinamicamente na tela.
// ─────────────────────────────────────────────────────────────────────────

import type { Inscrito } from "./analise";
import { closerDe } from "./participantes";
import { VENDA_POR_CLASSE } from "./planilha-inscritos";

const ORDEM = ["AA", "A", "B", "C", "D", "E", "F", "X"];

/** Telefone no formato que a Clint entende: só dígitos, com 55 na frente. */
export function telefoneClint(tel: string | null | undefined): string {
  let d = String(tel ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!d) return "";
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d;
}

export function tagClasse(classe: string | null | undefined): string {
  const c = (classe || "X").toUpperCase();
  return c === "X" ? "Lead Score X - sem formulário" : `Lead Score ${c}`;
}

const telDe = (i: Inscrito) =>
  telefoneClint(i.whatsapp || (typeof i.extras.telefone === "string" ? i.extras.telefone : ""));

const ordenar = (inscritos: Inscrito[]) =>
  [...inscritos].sort(
    (a, b) =>
      ORDEM.indexOf(a.classe || "X") - ORDEM.indexOf(b.classe || "X") ||
      (b.nota ?? -1) - (a.nota ?? -1) ||
      a.nome.localeCompare(b.nome, "pt-BR")
  );

/** compradores: e-mails (minúsculos) de quem tem venda casada no evento. */
export function linhasClint(inscritos: Inscrito[], compradores: Set<string> = new Set()) {
  return ordenar(inscritos).map((i) => {
    const tags = [tagClasse(i.classe)];
    if (compradores.has(i.email.trim().toLowerCase())) tags.push("Comprou");
    return {
      Nome: i.nome,
      "E-mail": i.email,
      Telefone: telDe(i),
      Tags: tags.join(", "),
    };
  });
}

export function linhasDetalhesClint(inscritos: Inscrito[], compradores: Set<string> = new Set()) {
  const sim = (b: boolean) => (b ? "Sim" : "");
  return ordenar(inscritos).map((i) => {
    const classe = i.classe || "X";
    return {
      Nome: i.nome,
      "E-mail": i.email,
      Telefone: telDe(i),
      Classe: classe,
      Nota: i.nota ?? "",
      "Tipo de venda": VENDA_POR_CLASSE[classe] ?? "",
      Faturamento: i.faturamento ?? "",
      Idade: i.idade ?? "",
      "Tempo de formado": i.tempoFormado ?? "",
      "Área": i.areaAtuacao ?? "",
      "Já é aluna": i.jaAluno === null ? "" : i.jaAluno ? "Sim" : "Não",
      "Foi ao evento": sim(i.checkinFeito || i.d1 || i.d2 || i.d3),
      Closer: closerDe(i) ?? "",
      Comprou: sim(compradores.has(i.email.trim().toLowerCase())),
    };
  });
}

/** Gera o .xlsx e dispara o download. Chamar só no navegador. */
export async function exportarClintExcel(inscritos: Inscrito[], compradores: Set<string>, nomeEvento: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const addAba = (titulo: string, linhas: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(titulo);
    const chaves = Object.keys(linhas[0] ?? { Nome: "", "E-mail": "", Telefone: "", Tags: "" });
    ws.columns = chaves.map((k) => ({
      header: k,
      key: k,
      width: k === "Tipo de venda" ? 50 : k === "E-mail" || k === "Nome" ? 32 : k === "Tags" ? 34 : 16,
    }));
    // Telefone como texto, para o Excel não virar notação científica.
    ws.getColumn("Telefone").numFmt = "@";
    for (const l of linhas) ws.addRow(l);
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
  };
  addAba("Importar na Clint", linhasClint(inscritos, compradores));
  addAba("Detalhes", linhasDetalhesClint(inscritos, compradores));

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const limpo = nomeEvento.replace(/[\\/:*?"<>|]+/g, "").trim() || "Evento";
  a.download = `Clint_Lead_Score_${limpo}_${new Date().toLocaleDateString("pt-BR").replace(/\//g, "-")}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}
