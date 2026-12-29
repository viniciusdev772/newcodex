// Um jogo de verdade, pequeno: pegar as três moedas ganha, encostar no espinho perde. Serve para provar a ferramenta play_game.
const x = document.getElementById('c').getContext('2d');
const teclas = new Set();
const CHAO = 380;
let e;
const novo = () => { e = { tela: 'titulo', x: 60, y: CHAO, vy: 0, moedas: [220, 520, 740], pontos: 0, passos: 0 }; };
novo();
addEventListener('keydown', (k) => {
  teclas.add(k.code);
  if (k.code === 'Enter' && e.tela !== 'jogo') { novo(); e.tela = 'jogo'; }
});
addEventListener('keyup', (k) => teclas.delete(k.code));

function passo(dt) {
  if (e.tela !== 'jogo') return;
  e.passos++;
  e.x = Math.max(20, Math.min(780, e.x + ((teclas.has('ArrowRight') ? 1 : 0) - (teclas.has('ArrowLeft') ? 1 : 0)) * 260 * dt));
  if (teclas.has('Space') && e.y === CHAO) e.vy = -620;
  e.vy += 1500 * dt;
  e.y = Math.min(CHAO, e.y + e.vy * dt);
  if (e.y === CHAO) e.vy = 0;
  e.moedas = e.moedas.filter((m) => { const pegou = Math.abs(m - e.x) < 24 && e.y > CHAO - 60; if (pegou) e.pontos++; return !pegou; });
  if (Math.abs(e.x - 380) < 26 && e.y > CHAO - 34) e.tela = 'perdeu';
  else if (!e.moedas.length) e.tela = 'ganhou';
}
function desenha() {
  x.fillStyle = '#1b3a4b'; x.fillRect(0, 0, 800, 450);
  x.fillStyle = '#2d6a4f'; x.fillRect(0, CHAO + 20, 800, 50);
  x.fillStyle = '#e63946'; x.beginPath(); x.moveTo(360, CHAO + 20); x.lineTo(380, CHAO - 14); x.lineTo(400, CHAO + 20); x.fill();
  x.fillStyle = '#ffd166'; for (const m of e.moedas) { x.beginPath(); x.arc(m, CHAO, 12, 0, 7); x.fill(); }
  x.fillStyle = '#f1faee'; x.fillRect(e.x - 16, e.y - 20, 32, 40);
  x.font = '28px sans-serif'; x.fillText(`${{ titulo: 'Enter para jogar', jogo: 'Pegue as moedas', ganhou: 'Ganhou!', perdeu: 'Perdeu. Enter tenta de novo' }[e.tela]}   ${e.pontos}/3`, 20, 40);
}
window.render_game_to_text = () => JSON.stringify({ tela: e.tela, x: Math.round(e.x), y: Math.round(e.y), pontos: e.pontos, moedas: e.moedas });
window.advanceTime = (ms) => { for (let i = Math.round(ms / (1000 / 60)); i > 0; i--) passo(1 / 60); desenha(); };
let antes;
let sobra = 0;
requestAnimationFrame(function quadro(t) {
  sobra += Math.min(250, t - (antes ?? t));
  antes = t;
  for (; sobra >= 1000 / 60; sobra -= 1000 / 60) passo(1 / 60);
  desenha();
  window.__ready = true;
  requestAnimationFrame(quadro);
});
