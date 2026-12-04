import { describe, expect, it } from "vitest";
import { analisarAbertas, termos } from "./respostas-abertas";
import type { Pessoa } from "./insights-lead-score";
import type { Inscrito } from "./analise";

const p = (n: number, barreira: string, comprou: boolean): Pessoa => ({
  inscrito: { email: `p${n}@x.com`, nome: "P", classe: "C", nota: 50, extras: { barreira, mais_confuso: "Medicação e dosagem de anestésico" } } as unknown as Inscrito,
  comprou, vendido: comprou ? 1000 : 0, coletado: comprou ? 500 : 0,
});

describe("respostas abertas", () => {
  it("junta plural, tira acento e palavras vazias", () => {
    expect(termos("A colaboração dos Pacientes")).toEqual(["colaboracao", "paciente", "colaboracao paciente"]);
  });
  it("acha a dor que vende e lista o que os compradores escreveram", () => {
    const pessoas = [
      ...Array.from({ length: 20 }, (_, n) => p(n, "Colaboração do paciente", n < 10)),
      ...Array.from({ length: 30 }, (_, n) => p(100 + n, "Falta de tempo", n < 1)),
      p(999, ".", false),
    ];
    const ab = analisarAbertas(pessoas)!;
    const q = ab.perguntas[0];
    expect(q.responderam).toBe(50);
    expect(q.temasQueVendem[0].termo).toMatch(/colaboração|paciente/);
    expect(q.temasQueNaoVendem.map((t) => t.termo)).toContain("falta");
    expect(ab.compradores).toHaveLength(11);
  });
  it("sem respostas suficientes devolve null", () => {
    expect(analisarAbertas([p(1, "x", false)])).toBeNull();
  });
});
