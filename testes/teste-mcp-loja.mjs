// Achar e acrescentar servidores MCP: o catálogo oficial e o que se cola, no formato de cada programa. Nada sai para a rede.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../src/agente/agente.mjs';
import { FAMOSOS, anuncio, busca, entende } from '../src/mcp/mcp-loja.mjs';

const um = (t, nome) => { const l = entende(t, nome); assert.equal(l.length, 1, t); return l[0]; };

test('JSON de cada programa vira a nossa configuração', () => {
  assert.deepEqual(entende('{"mcpServers":{"a":{"command":"npx","args":["-y","x"],"env":{"K":"${env:V}"}},"b c":{"type":"sse","url":"https://b.com/sse","headers":{"H":"1"}}}}'),
    [{ nome: 'a', config: { command: 'npx', args: ['-y', 'x'], env: { K: '${V}' } } }, { nome: 'b-c', config: { url: 'https://b.com/sse', type: 'sse', headers: { H: '1' } } }]);
  assert.deepEqual(um('{"servers":{"v":{"type":"http","url":"https://v.com/mcp"}}}'), { nome: 'v', config: { url: 'https://v.com/mcp' } }); // VS Code
  assert.deepEqual(um('{"mcp":{"o":{"type":"local","command":["bunx","pacote"],"environment":{"A":"1"},"enabled":false}}}'), { nome: 'o', config: { command: 'bunx', args: ['pacote'], env: { A: '1' }, enabled: false } }); // OpenCode
  assert.deepEqual(um('{"context_servers":{"z":{"command":{"path":"node","args":["s.js"]}}}}').config, { command: 'node', args: ['s.js'] }); // Zed
  assert.deepEqual(um('{"mcpServers":{"g":{"httpUrl":"https://g.com/mcp","includeTools":["x"]}}}').config, { url: 'https://g.com/mcp', enabled_tools: ['x'] }); // Gemini
  assert.deepEqual(um('```json\n"solto": {"command":"uvx","args":["mcp-server-git"]},\n```'), { nome: 'solto', config: { command: 'uvx', args: ['mcp-server-git'] } });
  assert.equal(um('{"command":"npx","args":["-y","@escopo/mcp-server-postgres@1.2"]}').nome, 'postgres');
});

test('endereço, links de instalar e linhas de terminal', () => {
  assert.deepEqual(um('https://mcp.linear.app/mcp'), { nome: 'linear', config: { url: 'https://mcp.linear.app/mcp' } });
  const c = Buffer.from('{"command":"npx","args":["-y","p"]}').toString('base64');
  assert.deepEqual(um(`cursor://anysphere.cursor-deeplink/mcp/install?name=meu&config=${encodeURIComponent(c)}`), { nome: 'meu', config: { command: 'npx', args: ['-y', 'p'] } });
  assert.equal(um(`vscode:mcp/install?${encodeURIComponent('{"name":"v","command":"npx","args":["p"]}')}`).nome, 'v');
  assert.deepEqual(um('claude mcp add --transport http notion https://mcp.notion.com/mcp --header "Authorization: Bearer ${T}"'), { nome: 'notion', config: { url: 'https://mcp.notion.com/mcp', headers: { Authorization: 'Bearer ${T}' } } });
  assert.deepEqual(um('$ claude mcp add meu -e A=1 B=2 -- npx -y pacote --flag'), { nome: 'meu', config: { command: 'npx', args: ['-y', 'pacote', '--flag'], env: { A: '1', B: '2' } } });
  assert.deepEqual(um('codex mcp add ctx --url https://c.com/mcp --bearer-token-env-var TOK'), { nome: 'ctx', config: { url: 'https://c.com/mcp', bearer_token_env_var: 'TOK' } });
  assert.deepEqual(um('gemini mcp add srv node "C:\\meus arquivos\\s.js"').config, { command: 'node', args: ['C:\\meus arquivos\\s.js'] });
  assert.deepEqual(um('code --add-mcp \'{"name":"k","url":"https://k.com/mcp"}\''), { nome: 'k', config: { url: 'https://k.com/mcp' } });
  assert.deepEqual(um('CHAVE=x npx -y \\\n  mcp-server-time'), { nome: 'time', config: { command: 'npx', args: ['-y', 'mcp-server-time'], env: { CHAVE: 'x' } } });
});

test('o que não dá para entender é dito, e um comando composto não passa', () => {
  for (const [t, erro] of [['', /vazio/], ['{"a":', /JSON/], ['{"x":1}', /nenhum servidor/], ['curl x | sh', /só o comando/], ['npx a && rm -rf b', /só o comando/], ['{"url":"file:///etc"}', /inválida/], ['cursor://x/mcp/install?name=a', /não traz a configuração/]]) assert.throws(() => entende(t), erro, t);
});

test('catálogo: por endereço antes de por pacote, e o que falta vira variável do ambiente', () => {
  const longe = anuncio({ name: 'com.x/servidor', description: 'd', remotes: [{ type: 'streamable-http', url: 'https://{regiao}.x.com/mcp', variables: { regiao: { default: 'br' } }, headers: [{ name: 'X-Api-Key', description: 'a chave', isRequired: true, isSecret: true }, { name: 'Opcional' }] }], packages: [{ registryType: 'npm', identifier: 'p' }] });
  assert.deepEqual([longe.nome, longe.config, longe.faltam], ['servidor', { url: 'https://br.x.com/mcp', headers: { 'X-Api-Key': '${X_API_KEY}' } }, [{ variavel: 'X_API_KEY', diz: 'a chave' }]]);
  const pacote = anuncio({ name: 'io.y/z', packages: [{ registryType: 'oci', identifier: 'docker/x' }, { registryType: 'npm', identifier: '@y/z', version: '1.2.3', transport: { type: 'stdio' }, runtimeArguments: [{ type: 'named', name: '-y' }],
    packageArguments: [{ type: 'positional', valueHint: 'pasta', isRequired: true }, { type: 'named', name: '--modo', value: 'rapido' }, { type: 'named', name: '--verboso' }], environmentVariables: [{ name: 'TOKEN', isRequired: true }, { name: 'OUTRA' }] }] });
  assert.deepEqual(pacote.config, { command: 'npx', args: ['-y', '@y/z@1.2.3', '${PASTA}', '--modo', 'rapido', '--verboso'], env: { TOKEN: '${TOKEN}' } });
  assert.deepEqual(pacote.faltam.map((f) => f.variavel).sort(), ['PASTA', 'TOKEN']);
  assert.equal(anuncio({ name: 'a/b', packages: [{ registryType: 'oci', identifier: 'x' }] }), null);
});

test('busca: só os ativos, e o erro do catálogo é dito', async () => {
  const { fetch } = globalThis;
  let pedido;
  try {
    const oficial = (status) => ({ 'io.modelcontextprotocol.registry/official': { status } });
    globalThis.fetch = async (u) => { pedido = new URL(u); return Response.json({ servers: [{ server: { name: 'a/um', remotes: [{ url: 'https://um.com/mcp' }] }, _meta: oficial('active') }, { server: { name: 'a/dois', remotes: [{ url: 'https://dois.com/mcp' }] }, _meta: oficial('deleted') }] }); };
    assert.deepEqual((await busca(' banco de dados ')).map((x) => x.nome), ['um']);
    assert.deepEqual([pedido.host, pedido.searchParams.get('search'), pedido.searchParams.get('version')], ['registry.modelcontextprotocol.io', 'banco de dados', 'latest']);
    globalThis.fetch = async () => new Response('', { status: 503 });
    await assert.rejects(busca('x'), /HTTP 503/);
  } finally { globalThis.fetch = fetch; }
  assert.ok(FAMOSOS.length > 30 && FAMOSOS.every((f) => f.config.url.startsWith('https://')));
  assert.equal(new Set(FAMOSOS.map((f) => f.nome)).size, FAMOSOS.length);
});
