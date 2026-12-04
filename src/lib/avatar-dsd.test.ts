import { describe, expect, it } from "vitest";
import { compararComAvatar, ehMulher, faturaMaisDe7500, maisDe45 } from "./avatar-dsd";
import type { Pessoa } from "./insights-lead-score";
import type { Inscrito } from "./analise";

const i = (genero: string | null, idade: string | null, faturamento: string | null, classe = "C") =>
  ({ classe, idade, faturamento, extras: genero ? { genero } : {} }) as unknown as Inscrito;

describe("avatar da Mentoria DSD", () => {
  it("lê as respostas dos formulários", () => {
    expect(ehMulher(i("Feminino", null, null))).toBe(true);
    expect(ehMulher(i("Masculino", null, null))).toBe(false);
    expect(maisDe45(i(null, "46 - 50 anos", null))).toBe(true);
    expect(maisDe45(i(null, "41 - 45 anos", null))).toBe(false);
    expect(maisDe45(i(null, "Acima de 61 anos", null))).toBe(true);
    expect(faturaMaisDe7500(i(null, null, "De R$ 7.501 a R$ 10.000"))).toBe(true);
    expect(faturaMaisDe7500(i(null, null, "De R$ 5.001 a R$ 7.500"))).toBe(false);
    expect(faturaMaisDe7500(i(null, null, "Menos de R$ 5.000,01"))).toBe(false);
    expect(faturaMaisDe7500(i(null, null, "Acima de R$ 40.000"))).toBe(true);
    expect(faturaMaisDe7500(i(null, null, "Estou desempregado(a) no momento."))).toBe(false);
  });
  it("mostra que o avatar completo compra mais e quantos estão em classe baixa", () => {
    const pessoas: Pessoa[] = [
      ...Array.from({ length: 20 }, (_, n) => ({ inscrito: i("Feminino", "51 - 55 anos", "De R$ 10.001 a R$ 20.000", n < 10 ? "E" : "A"), comprou: n < 8, vendido: 0, coletado: 0 })),
      ...Array.from({ length: 30 }, (_, n) => ({ inscrito: i("Masculino", "25 - 35 anos", "Menos de R$ 5.000,01"), comprou: n < 1, vendido: 0, coletado: 0 })),
    ];
    const av = compararComAvatar(pessoas)!;
    expect(av.avatarCompleto).toMatchObject({ pessoas: 20, compradores: 8, conversao: 40, emClasseBaixa: 10 });
    expect(av.porAderencia.find((x) => x.bate.startsWith("0"))!.conversao).toBeCloseTo(3.3, 1);
    expect(av.criterios[0]).toMatchObject({ nome: "Mulher", pctCompradores: 88.9 });
  });
});
