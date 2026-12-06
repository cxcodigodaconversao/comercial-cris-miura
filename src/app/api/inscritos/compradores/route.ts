import { NextRequest, NextResponse } from "next/server";
import { ErroApi, autenticar, responderErro } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * GET /api/inscritos/compradores?eventoId=… — quem já comprou no evento,
 * para o selo COMPROU da aba Participantes.
 *
 * O RLS de `vendas` deixa o closer ver só as vendas dele; sem esta rota,
 * cada closer veria como "não comprou" quem outro closer já fechou e iria
 * abordar de novo. Devolve só o necessário para casar a venda com o
 * participante e dizer quem vendeu; valor só para admin e gestor.
 */
export async function GET(req: NextRequest) {
  try {
    const chamador = await autenticar(req);
    const eventoId = req.nextUrl.searchParams.get("eventoId") ?? "";
    if (!eventoId) throw new ErroApi(400, "Evento não informado.");
    const veValor = chamador.papel === "admin" || chamador.papel === "gestor";

    const { data, error } = await supabaseAdmin()
      .from("vendas")
      .select("id, cliente, email, telefone, closer_nome, produto, valor, data_venda")
      .eq("evento_id", eventoId);
    if (error) throw new ErroApi(500, "Falha ao ler as vendas: " + error.message);

    const compradores = (data ?? []).map((v) => ({
      id: v.id as string,
      cliente: (v.cliente as string) ?? "",
      email: (v.email as string | null) ?? null,
      telefone: (v.telefone as string | null) ?? null,
      closerNome: (v.closer_nome as string) ?? "",
      produto: (v.produto as string | null) ?? null,
      dataVenda: (v.data_venda as string | null) ?? null,
      valor: veValor ? Number(v.valor) || 0 : null,
    }));
    return NextResponse.json({ compradores });
  } catch (e) {
    return responderErro(e);
  }
}
