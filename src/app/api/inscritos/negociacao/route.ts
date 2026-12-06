import { NextRequest, NextResponse } from "next/server";
import { ErroApi, autenticar, responderErro } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizarEmail } from "@/lib/analise";
import { STATUS_NEGOCIACAO } from "@/lib/participantes";

export const runtime = "nodejs";

/**
 * POST /api/inscritos/negociacao — status de negociação de um participante
 * e quem está atendendo. Corpo: { eventoId, email, status, atendente, detalhe }.
 * status vazio tira o status. Grava em `extras.negociacao`; passa pela
 * service role porque `inscritos` não tem policy de escrita.
 */
export async function POST(req: NextRequest) {
  try {
    const chamador = await autenticar(req);
    if (!["admin", "gestor", "closer"].includes(chamador.papel)) {
      throw new ErroApi(403, "Seu perfil não pode mudar o status de negociação.");
    }

    const corpo = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const eventoId = String(corpo?.eventoId ?? "");
    const email = normalizarEmail(String(corpo?.email ?? ""));
    const status = String(corpo?.status ?? "").trim();
    const atendente = String(corpo?.atendente ?? "").trim();
    const detalhe = String(corpo?.detalhe ?? "").trim();
    if (detalhe.length > 2000) throw new ErroApi(400, "Texto muito longo (máximo 2.000 caracteres).");
    if (!eventoId || !email) throw new ErroApi(400, "Evento ou participante não informado.");
    if (status && !(STATUS_NEGOCIACAO as readonly string[]).includes(status)) {
      throw new ErroApi(400, "Status de negociação inválido.");
    }
    if (atendente.length > 60) throw new ErroApi(400, "Nome de quem atende muito longo.");

    const admin = supabaseAdmin();
    const { data: linha, error } = await admin
      .from("inscritos")
      .select("extras")
      .eq("evento_id", eventoId)
      .eq("email", email)
      .maybeSingle();
    if (error) throw new ErroApi(500, "Falha ao ler o participante: " + error.message);
    if (!linha) throw new ErroApi(404, "Participante não encontrado neste evento.");

    const extras = { ...((linha.extras as Record<string, unknown> | null) ?? {}) };
    if (status) {
      extras.negociacao = { status, atendente: atendente || null, detalhe: detalhe || null, por: chamador.nome, em: new Date().toISOString() };
    } else {
      delete extras.negociacao;
    }

    const up = await admin.from("inscritos").update({ extras }).eq("evento_id", eventoId).eq("email", email);
    if (up.error) throw new ErroApi(500, "Falha ao salvar o status: " + up.error.message);

    return NextResponse.json({ extras });
  } catch (e) {
    return responderErro(e);
  }
}
