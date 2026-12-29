// Modos especializados: um conjunto de orientação, esforço e ferramentas para um tipo de trabalho, que a pessoa liga em /model.
// Desligado, nada daqui vai ao modelo nem custa nada. O primeiro é o Game Dev, afinado para o gpt-6.3-astra (docs/game-dev.md).

export const ESPECIAIS = {
  game: {
    nome: 'Game Dev',
    feitoPara: 'gpt-6.3-astra',
    // A OpenAI indica "Extra high" como a escolha de qualidade para experiências 3D interativas; "High" é a equilibrada.
    esforcos: ['xhigh', 'high'],
  },
};

/** O id de um modo que existe, ou null. Vem da configuração, que a pessoa edita. */
export const especialDe = (id) => (typeof id === 'string' && Object.hasOwn(ESPECIAIS, id) ? id : null);

/** O esforço que vale: o que a pessoa fixou; senão, o do modo, se o modelo o tiver; senão, undefined, que é o padrão do modelo. */
export function esforcoDe(especial, modelo, esforco) {
  if (esforco || !especialDe(especial)) return esforco;
  return ESPECIAIS[especial].esforcos.find((e) => modelo.esforcos?.includes(e));
}
