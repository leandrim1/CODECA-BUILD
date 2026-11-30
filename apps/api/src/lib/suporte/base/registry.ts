import type { Database } from '@codeca/database';
import { buscaTextual } from './busca-textual.js';
import { diversificarPorArtigo } from './diversificar.js';
import { LIMITE_PADRAO, type ProvedorDeBusca } from './tipos.js';

/**
 * Qual implementacao de busca atende.
 *
 * Hoje ha uma so, e o registro parece exagero -- mas e ele que impede o
 * acoplamento de voltar: quem precisa de trechos pede ao registro, nunca ao
 * adaptador. No dia em que um provedor vetorial existir, ele entra aqui e
 * nenhuma rota muda.
 */
export function provedorDeBusca(db: Database, escolhido = 'textual'): ProvedorDeBusca {
  return comDiversidade(adaptador(db, escolhido));
}

function adaptador(db: Database, escolhido: string): ProvedorDeBusca {
  switch (escolhido) {
    case 'textual':
    default:
      return buscaTextual(db);
  }
}

/**
 * Envolve o adaptador com o teto de trechos por artigo.
 *
 * Pede ao adaptador MAIS do que o limite pedido -- quatro vezes -- porque a
 * diversificacao descarta: sem folga, cortar os excedentes de um artigo
 * devolveria menos trechos do que cabia no prompt. O teto de 20 e o mesmo
 * que o adaptador aceita.
 */
function comDiversidade(provedor: ProvedorDeBusca): ProvedorDeBusca {
  return {
    nome: provedor.nome,
    async buscar(consulta) {
      const limite = Math.max(1, Math.min(consulta.limite ?? LIMITE_PADRAO, 20));
      const candidatos = await provedor.buscar({ ...consulta, limite: Math.min(limite * 4, 20) });
      return diversificarPorArtigo(candidatos, limite);
    },
  };
}
