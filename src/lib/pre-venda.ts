import type { Inscrito } from "./analise";

/**
 * Dados que a ficha do participante manda para a tela de Registrar quando
 * alguém toca em "Registrar compra". Puxa tudo que a base tem da pessoa:
 * o vendedor só completa valor, faixa e recebimento.
 */
export type DadosCompra = {
  /** Muda a cada clique: a tela de Registrar aplica de novo mesmo se for a mesma pessoa. */
  token: string;
  nome: string;
  email: string;
  telefone: string;
  cpf: string;
  cep: string;
  /** Linha de contexto mostrada no topo do formulário. */
  resumo: string;
};

const txt = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");

/** Primeiro valor preenchido entre as chaves de extras (painéis usam nomes diferentes). */
function extra(i: Inscrito, ...chaves: string[]): string {
  for (const k of chaves) {
    const v = txt(i.extras[k]);
    if (v) return v;
  }
  return "";
}

/** Resposta da pesquisa cuja pergunta contém o trecho. */
function daPesquisa(i: Inscrito, trecho: string): string {
  const p = i.extras.pesquisa;
  if (!Array.isArray(p)) return "";
  const r = p.find(
    (x) => x && typeof x.pergunta === "string" && x.pergunta.toLowerCase().includes(trecho.toLowerCase())
  );
  return r ? txt(r.resposta) : "";
}

export function dadosDaCompra(i: Inscrito): DadosCompra {
  const digitos = (s: string) => s.replace(/\D/g, "");
  // Telefone: o que a pessoa digitou; senão o WhatsApp sem o 55 do país.
  let telefone = extra(i, "telefone", "celular");
  if (!telefone && i.whatsapp) {
    const d = digitos(i.whatsapp);
    telefone = d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
  }
  const email = i.email.endsWith(".local") ? "" : i.email;
  const cidade = daPesquisa(i, "cidade") || extra(i, "cidade", "regiao");
  const partes = [
    i.classe !== "X" ? `Lead Score ${i.classe}${i.nota !== null ? ` (${i.nota})` : ""}` : "",
    cidade,
  ].filter(Boolean);
  return {
    token: `${i.email}:${Date.now()}`,
    nome: i.nome,
    email,
    telefone,
    cpf: extra(i, "cpf", "documento", "CPF"),
    cep: extra(i, "cep", "CEP"),
    resumo: partes.join(" · "),
  };
}
