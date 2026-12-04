import { NextRequest, NextResponse } from "next/server";
import { ErroApi, autenticar, responderErro } from "@/lib/api-auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  pontuarBaseCompleta,
  temRubricaCompletaDoFormulario,
  usaRubricaCompleta,
  type LinhaBase,
} from "@/lib/planilha-inscritos";

export const runtime = "nodejs";
export const maxDuration = 60;

const COLUNAS =
  "email, nome, whatsapp, classe, nota, perfil, comprometimento, tipo, ja_aluno, faturamento, idade, " +
  "tempo_formado, area_atuacao, categoria_ticket, tem_produto, produtos, checkin_feito, d1, d2, d3, ligou, " +
  "resultado_ligacao, contato_confirmou, extras";

/**
 * POST /api/inscritos/recalcular { eventoId } — refaz nota e classe de todos
 * os inscritos do evento com o lead score atual (rubrica de 04/12/2026), sem
 * precisar subir planilha de novo. Só para eventos com as respostas do
 * formulário de inscrição (idade e respostas abertas); a base só do Clint não
 * tem esses dados.
 */
export async function POST(req: NextRequest) {
  try {
    const chamador = await autenticar(req);
    if (chamador.papel !== "admin" && chamador.papel !== "gestor") {
      throw new ErroApi(403, "Só admin ou gestor recalcula o lead score.");
    }
    const { eventoId } = (await req.json().catch(() => ({}))) as { eventoId?: string };
    if (!eventoId) throw new ErroApi(400, "Evento não informado.");

    const admin = supabaseAdmin();
    const base: LinhaBase[] = [];
    for (let de = 0; ; de += 1000) {
      const { data: lote, error } = await admin
        .from("inscritos")
        .select(COLUNAS)
        .eq("evento_id", eventoId)
        .order("email")
        .range(de, de + 999);
      if (error) throw new ErroApi(500, "Falha ao ler a base atual: " + error.message);
      base.push(...((lote ?? []) as unknown as LinhaBase[]));
      if (!lote || lote.length < 1000) break;
    }
    if (!base.length) throw new ErroApi(404, "Este evento não tem inscritos.");
    for (const r of base) r.extras = r.extras ?? {};
    if (!temRubricaCompletaDoFormulario(base) && !usaRubricaCompleta(base)) {
      throw new ErroApi(
        409,
        "Este evento só tem os dados do Clint (sem idade e sem respostas abertas). Suba as respostas do formulário de inscrição para usar o lead score novo."
      );
    }

    pontuarBaseCompleta(base);

    const agora = new Date().toISOString();
    const gravar = base.map((r) => ({ ...r, evento_id: eventoId, importado_em: agora }));
    for (let i = 0; i < gravar.length; i += 200) {
      const { error } = await admin.from("inscritos").upsert(gravar.slice(i, i + 200), { onConflict: "evento_id,email" });
      if (error) throw new ErroApi(500, "Falha ao gravar: " + error.message);
    }
    const porClasse: Record<string, number> = {};
    for (const r of base) porClasse[r.classe] = (porClasse[r.classe] ?? 0) + 1;
    return NextResponse.json({ total: base.length, comNota: base.filter((r) => r.nota !== null).length, porClasse });
  } catch (e) {
    return responderErro(e);
  }
}
