import { describe, expect, it } from "vitest";
import { analisarAbertas, respostaUtil, temasDe } from "./respostas-abertas";
import type { Pessoa } from "./insights-lead-score";
import type { Inscrito } from "./analise";

const p = (n: number, barreira: string, comprou: boolean): Pessoa => ({
  inscrito: { email: `p${n}@x.com`, nome: "P", classe: "C", nota: 50, extras: { barreira } } as unknown as Inscrito,
  comprou, vendido: comprou ? 1000 : 0, coletado: comprou ? 500 + n : 0,
});

describe("respostas abertas por sentido", () => {
  it("classifica a frase inteira, não a palavra solta", () => {
    expect(temasDe("Falta de colaboração do paciente")).toEqual(["adesao"]);
    expect(temasDe("Como controlar a perda óssea")).toContain("graves");
    expect(temasDe("Momento certo para prescrever antibióticos")).toEqual(["medicacao"]);
    expect(temasDe("Valor a ser cobrado")).toEqual(["cobrar"]);
    // "indicação" clínica não é captação de paciente; "administrar" remédio não é gestão.
    expect(temasDe("Quando indicar exodontia")).not.toContain("captar");
    expect(temasDe("Quando administrar antibiótico")).not.toContain("gestao");
  });
  it("ignora respostas vazias", () => {
    for (const t of [".", "Nada", "Não", "Não vejo confusão", "nenhuma"]) expect(respostaUtil(t)).toBeNull();
  });
  it("mostra a frase completa e a conversão por tema", () => {
    const pessoas = [
      ...Array.from({ length: 20 }, (_, n) => p(n, "Colaboração do paciente na manutenção", n < 10)),
      ...Array.from({ length: 30 }, (_, n) => p(100 + n, "Saber a hora de prescrever antibiótico", n < 1)),
      p(999, ".", false),
    ];
    const ab = analisarAbertas(pessoas)!;
    expect(ab.responderam).toBe(50);
    expect(ab.temas[0]).toMatchObject({ id: "adesao", compradores: 10, conversao: 50 });
    expect(ab.temas[0].frasesCompradores[0].texto).toBe("Colaboração do paciente na manutenção");
    expect(ab.porComprador).toHaveLength(11);
  });
});
