import type { Database } from '@codeca/database';
import { buscaTextual } from './busca-textual.js';
import type { ProvedorDeBusca } from './tipos.js';

/**
 * Qual implementacao de busca atende.
 *
 * Hoje ha uma so, e o registro parece exagero -- mas e ele que impede o
 * acoplamento de voltar: quem precisa de trechos pede ao registro, nunca ao
 * adaptador. No dia em que um provedor vetorial existir, ele entra aqui e
 * nenhuma rota muda.
 */
export function provedorDeBusca(db: Database, escolhido = 'textual'): ProvedorDeBusca {
  switch (escolhido) {
    case 'textual':
    default:
      return buscaTextual(db);
  }
}
