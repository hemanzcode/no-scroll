// Escolhe o tipo de avatar: realista (MakeHuman) ou estilizado (geometria simples).
import { buildAvatar, normalize } from './avatar.js';
import { buildHuman, humanReady, loadHuman } from './human.js';
export { loadHuman };
export function needsHuman(cfgs) { return cfgs.some(c => normalize(c).style === 'realista'); }
export function createAvatar(cfg) {
  const c = normalize(cfg);
  if (c.style === 'realista' && humanReady()) { try { return buildHuman(c); } catch (e) { console.warn(e); } }
  return buildAvatar({ ...c, style: 'estilizado' });
}
