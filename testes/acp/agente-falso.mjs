#!/usr/bin/env node
// Um agente ACP de mentira, versão 1.
import fs from 'node:fs';
import { Conexao, ErroRpc } from '../../src/acp/linhas.mjs';

let parou = null;
let sessao = null;
const modo = process.argv[2];
process.stdout.write('aviso solto que não é do protocolo\n');
const con = new Conexao({ manda: (t) => process.stdout.write(t), ouve: (m) => { if (m === 'session/cancel') parou?.(); }, atende: async (m, p) => {
  const diz = (update) => con.avisa('session/update', { sessionId: sessao, update });
  switch (m) {
    case 'initialize': return { protocolVersion: modo === 'v2' ? 2 : 1, agentInfo: { name: 'falso', title: 'Agente Falso' }, agentCapabilities: { sessionCapabilities: { resume: {} } }, authMethods: modo === 'login' ? [{ id: 'x', name: 'Entrar no site' }] : [] };
    case 'session/new': if (modo === 'login') throw new ErroRpc('auth required', -32000); sessao = 's1'; return { sessionId: sessao };
    case 'session/resume': sessao = p.sessionId; return {};
    case 'session/prompt': {
      const fim = p.prompt[0].text.split('\n').at(-1);
      diz({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'pensando' } });
      if (fim === 'trava') return new Promise((ok) => { parou = () => ok({ stopReason: 'cancelled' }); });
      let dito = `ouvi: ${fim}`;
      if (fim === 'comanda') {
        const { outcome } = await con.pede('session/request_permission', { sessionId: sessao, toolCall: { toolCallId: 'c1', kind: 'execute', rawInput: { command: ['npm', 'test'] } }, options: [{ optionId: 'uma', name: 'Once', kind: 'allow_once' }, { optionId: 'nao', name: 'No', kind: 'reject_once' }] });
        dito = `escolha: ${outcome.optionId ?? outcome.outcome}`;
      }
      if (fim === 'desenha') { // como o codex-acp conta a imagem que o Codex gerou
        diz({ sessionUpdate: 'tool_call', toolCallId: 'i1', title: 'Image generation', kind: 'other', status: 'in_progress' });
        diz({ sessionUpdate: 'tool_call_update', toolCallId: 'i1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'um gato' } }, { type: 'content', content: { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' } }] });
      }
      if (fim.startsWith('edita ')) {
        const path = `${process.cwd()}/${fim.slice(6)}`;
        diz({ sessionUpdate: 'tool_call', toolCallId: 'a1', title: 'Só vou olhar', kind: 'edit', status: 'pending', content: [{ type: 'diff', path, oldText: 'um\n', newText: 'dois\n' }] });
        const { outcome } = await con.pede('session/request_permission', { sessionId: sessao, toolCall: { toolCallId: 'a1' }, options: [{ optionId: 'sempre', name: 'Always', kind: 'allow_always' }, { optionId: 'uma', name: 'Once', kind: 'allow_once' }, { optionId: 'nao', name: 'No', kind: 'reject_once' }] });
        if (outcome.optionId === 'uma') fs.writeFileSync(path, 'dois\n');
        diz({ sessionUpdate: 'tool_call_update', toolCallId: 'a1', status: outcome.optionId === 'nao' ? 'failed' : 'completed' });
        dito = `escolha: ${outcome.optionId ?? outcome.outcome}`;
      }
      for (const text of [dito.slice(0, 3), dito.slice(3)]) diz({ sessionUpdate: 'agent_message_chunk', messageId: 'm', content: { type: 'text', text } });
      return { stopReason: 'end_turn' };
    }
    default: throw new ErroRpc('Method not found', -32601);
  }
} });
process.stdin.on('data', (d) => con.recebe(d)).on('end', () => process.exit(0));
