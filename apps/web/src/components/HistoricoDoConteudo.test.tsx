// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@codeca/ui';
import { queryCache } from '../services/queryCache.js';

/**
 * O que a tela do historico promete a quem usa.
 *
 * Os quatro casos daqui sao os que quebram sem ninguem notar, porque a API
 * continua respondendo 200:
 *
 * 1. **O teto aparece.** Vinte versoes e um limite; esconde-lo faria a pessoa
 *    descobrir no dia em que procura a versao de tres semanas atras.
 * 2. **Restaurar pergunta antes.** O servidor recusa sem `confirmado`, mas a
 *    tela que nao pergunta transforma um clique errado em sobrescrita.
 * 3. **Quem so le nao ve o botao de voltar.** A garantia e da rota; a tela nao
 *    deve oferecer o que vai ser recusado.
 * 4. **O campo que nao voltou e dito.** Restauracao parcial anunciada como
 *    sucesso total e a tela mentindo para o cliente.
 */

const lista = vi.fn();
const versao = vi.fn();
const restaurar = vi.fn();

vi.mock('../services/endpoints.js', () => ({
  historicoApi: {
    lista: (...a: unknown[]) => lista(...a),
    versao: (...a: unknown[]) => versao(...a),
    restaurar: (...a: unknown[]) => restaurar(...a),
  },
}));

let capacidades = ['content:read', 'content:write'];

vi.mock('../hooks/useAuth.js', () => ({
  useAuth: () => ({ can: (c: string) => capacidades.includes(c) }),
  useTenantId: () => 'empresa-1',
}));

const { HistoricoDoConteudo } = await import('./HistoricoDoConteudo.js');

const UMA_VERSAO = {
  id: 'v1',
  criadaEm: '2026-03-10T12:00:00.000Z',
  autor: 'maria@empresa.com.br',
  origem: 'painel',
  camposAlterados: ['title'],
};

function respostaComUmaVersao(total = 1) {
  return { items: [UMA_VERSAO], page: 1, pageSize: 10, total, totalPages: 1, maxVersoes: 20 };
}

function montar() {
  render(
    <ToastProvider>
      <HistoricoDoConteudo entityType="property" entityId="imovel-1" />
    </ToastProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  capacidades = ['content:read', 'content:write'];
  /*
    O cache de consultas vive no modulo, e por isso atravessa os testes: sem
    esvazia-lo, o caso da lista vazia recebia a resposta guardada pelo caso
    anterior e passava mostrando uma versao que nao existia naquele cenario.
    Foi assim que ele falhou na primeira execucao -- e e exatamente o que o
    cache faz no painel entre duas telas, de proposito.
  */
  queryCache.clear();
});

describe('HistoricoDoConteudo', () => {
  it('diz quantas versões a plataforma guarda', async () => {
    lista.mockResolvedValue(respostaComUmaVersao(3));
    montar();
    expect(await screen.findByText(/guarda as 20 mais recentes/)).toBeTruthy();
    expect(screen.getByText(/3 alteração\(ões\) registrada\(s\)/)).toBeTruthy();
  });

  it('mostra quem alterou, quando e o que mudou', async () => {
    lista.mockResolvedValue(respostaComUmaVersao());
    montar();
    expect(await screen.findByText('maria@empresa.com.br')).toBeTruthy();
    expect(screen.getByText('Mudou: title')).toBeTruthy();
    expect(screen.getByText('Painel')).toBeTruthy();
  });

  it('pergunta antes de voltar, e só restaura depois do segundo clique', async () => {
    const usuario = userEvent.setup();
    lista.mockResolvedValue(respostaComUmaVersao());
    restaurar.mockResolvedValue({
      entityType: 'property',
      entityId: 'imovel-1',
      camposRestaurados: ['title'],
      camposIgnorados: [],
    });
    montar();

    await usuario.click(await screen.findByRole('button', { name: 'Voltar para esta' }));
    // Nada foi restaurado ainda: o primeiro clique abre a pergunta.
    expect(restaurar).not.toHaveBeenCalled();
    expect(screen.getByText('Voltar o conteúdo para esta versão?')).toBeTruthy();
    // A pergunta diz que dá para voltar atrás -- é o que tira o medo de usar.
    expect(screen.getByText(/dá para voltar atrás/)).toBeTruthy();

    await usuario.click(screen.getByRole('button', { name: 'Voltar para esta versão' }));
    await waitFor(() => expect(restaurar).toHaveBeenCalledWith('empresa-1', 'v1'));
  });

  it('cancelar a pergunta não restaura nada', async () => {
    const usuario = userEvent.setup();
    lista.mockResolvedValue(respostaComUmaVersao());
    montar();

    await usuario.click(await screen.findByRole('button', { name: 'Voltar para esta' }));
    await usuario.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(restaurar).not.toHaveBeenCalled();
    expect(screen.queryByText('Voltar o conteúdo para esta versão?')).toBeNull();
  });

  it('quem só lê vê o histórico e não o botão de voltar', async () => {
    capacidades = ['content:read'];
    lista.mockResolvedValue(respostaComUmaVersao());
    montar();

    expect(await screen.findByText('maria@empresa.com.br')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Voltar para esta' })).toBeNull();
    expect(screen.getByText(/exige permissão de escrita/)).toBeTruthy();
  });

  it('avisa quando um campo da versão não existe mais', async () => {
    const usuario = userEvent.setup();
    lista.mockResolvedValue(respostaComUmaVersao());
    restaurar.mockResolvedValue({
      entityType: 'property',
      entityId: 'imovel-1',
      camposRestaurados: ['title'],
      /*
        O caso que a tela nao pode esconder: o tipo de conteudo perdeu um
        campo, a restauracao o ignorou, e dizer "restaurado" sem ressalva faria
        a pessoa acreditar que o registro ficou identico ao daquela versao.
      */
      camposIgnorados: ['metragem'],
    });
    montar();

    await usuario.click(await screen.findByRole('button', { name: 'Voltar para esta' }));
    await usuario.click(screen.getByRole('button', { name: 'Voltar para esta versão' }));

    expect(await screen.findByText('Versão restaurada, com ressalva')).toBeTruthy();
    expect(screen.getByText(/metragem/)).toBeTruthy();
  });

  it('mostra só os campos que aquela gravação tocou', async () => {
    const usuario = userEvent.setup();
    lista.mockResolvedValue(respostaComUmaVersao());
    versao.mockResolvedValue({
      versao: {
        ...UMA_VERSAO,
        entityType: 'property',
        entityId: 'imovel-1',
        instantaneo: { title: 'Título de antes', slug: 'nao-mudou', price: 100 },
      },
    });
    montar();

    await usuario.click(await screen.findByRole('button', { name: 'Ver como estava' }));
    expect(await screen.findByText('Título de antes')).toBeTruthy();
    // `slug` esta no instantaneo, mas nao mudou: mostra-lo obrigaria a procurar.
    expect(screen.queryByText('nao-mudou')).toBeNull();
  });

  it('sem versão nenhuma, explica por que a lista está vazia', async () => {
    lista.mockResolvedValue({ items: [], page: 1, pageSize: 10, total: 0, totalPages: 0, maxVersoes: 20 });
    montar();
    expect(await screen.findByText(/criar o registro não gera versão/)).toBeTruthy();
  });
});
