// TikTok Live -> Minecraft (RCON)
// Chat: taper le nom d'une entité fait spawn l'entité sur le streamer.
// Cadeaux: paliers définis dans config.json (valeur = pièces x nombre).
import fs, { readFileSync } from 'node:fs';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';
import { Rcon } from 'rcon-client';

// Tout ce qui s'affiche est aussi écrit dans bot.log
const logFile = new URL('./bot.log', import.meta.url);
const log0 = console.log;
console.log = (...a) => {
  log0(...a);
  try { fs.appendFileSync(logFile, `[${new Date().toLocaleTimeString()}] ${a.join(' ')}
`); } catch {}
};

const config = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
const T = config.target;

// ---------- TTS : lit les messages du chat avec la voix Windows ----------
const tts = (() => {
  const c = config.tts ?? {};
  if (!c.enabled) return { say() {} };
  const ps = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    fileURLToPath(new URL('./tts.ps1', import.meta.url)),
    '-Voice', c.voice ?? '', '-Rate', String(c.rate ?? 1), '-Volume', String(c.volume ?? 100)],
    { stdio: ['pipe', 'pipe', 'ignore'] });
  const queue = [];
  let busy = false;
  const next = () => {
    if (busy || !queue.length) return;
    busy = true;
    ps.stdin.write(queue.shift() + '\n', 'utf8');
  };
  readline.createInterface({ input: ps.stdout }).on('line', () => { busy = false; next(); });
  ps.on('exit', () => console.log('[TTS] arrêté'));
  return {
    say(text) {
      text = text.replace(/https?:\/\/\S+/g, '').replace(/[\r\n]+/g, ' ').trim().slice(0, c.maxLength ?? 150);
      if (!text) return;
      if (queue.length >= (c.maxQueue ?? 5)) queue.shift(); // trop de messages : on oublie les plus vieux
      queue.push(text);
      next();
    },
  };
})();

// Registre minecraft:entity_type de la 1.21.11
const ALL_ENTITIES = 'acacia_boat,acacia_chest_boat,allay,area_effect_cloud,armadillo,armor_stand,arrow,axolotl,bamboo_chest_raft,bamboo_raft,bat,bee,birch_boat,birch_chest_boat,blaze,block_display,bogged,breeze,breeze_wind_charge,camel,camel_husk,cat,cave_spider,cherry_boat,cherry_chest_boat,chest_minecart,chicken,cod,command_block_minecart,copper_golem,cow,creaking,creeper,dark_oak_boat,dark_oak_chest_boat,dolphin,donkey,dragon_fireball,drowned,egg,elder_guardian,end_crystal,ender_dragon,ender_pearl,enderman,endermite,evoker,evoker_fangs,experience_bottle,experience_orb,eye_of_ender,falling_block,fireball,firework_rocket,fishing_bobber,fox,frog,furnace_minecart,ghast,giant,glow_item_frame,glow_squid,goat,guardian,happy_ghast,hoglin,hopper_minecart,horse,husk,illusioner,interaction,iron_golem,item,item_display,item_frame,jungle_boat,jungle_chest_boat,leash_knot,lightning_bolt,lingering_potion,llama,llama_spit,magma_cube,mangrove_boat,mangrove_chest_boat,mannequin,marker,minecart,mooshroom,mule,nautilus,oak_boat,oak_chest_boat,ocelot,ominous_item_spawner,painting,pale_oak_boat,pale_oak_chest_boat,panda,parched,parrot,phantom,pig,piglin,piglin_brute,pillager,player,polar_bear,pufferfish,rabbit,ravager,salmon,sheep,shulker,shulker_bullet,silverfish,skeleton,skeleton_horse,slime,small_fireball,sniffer,snow_golem,snowball,spawner_minecart,spectral_arrow,spider,splash_potion,spruce_boat,spruce_chest_boat,squid,stray,strider,tadpole,text_display,tnt,tnt_minecart,trader_llama,trident,tropical_fish,turtle,vex,villager,vindicator,wandering_trader,warden,wind_charge,witch,wither,wither_skeleton,wither_skull,wolf,zoglin,zombie,zombie_horse,zombie_nautilus,zombie_villager,zombified_piglin'.split(',');

// Entités invisibles / non invocables / mots trop courants
const NEVER = new Set(['player', 'fishing_bobber', 'marker', 'interaction', 'area_effect_cloud', 'block_display',
  'item_display', 'text_display', 'leash_knot', 'painting', 'item_frame', 'glow_item_frame', 'item',
  'falling_block', 'experience_orb', 'mannequin', 'ominous_item_spawner']);
const blocked = new Set([...NEVER, ...config.chat.blockedEntities]);

// Alias français -> id
const ALIASES = {
  vache: 'cow', cochon: 'pig', mouton: 'sheep', poule: 'chicken', poulet: 'chicken', araignee: 'spider',
  squelette: 'skeleton', loup: 'wolf', renard: 'fox', abeille: 'bee', cheval: 'horse', golem: 'iron_golem',
  dragon: 'ender_dragon', sorciere: 'witch', villageois: 'villager', chauve_souris: 'bat', grenouille: 'frog',
  lapin: 'rabbit', ours: 'polar_bear', poisson: 'cod', poulpe: 'squid', pieuvre: 'squid', tortue: 'turtle',
  fantome: 'phantom', foudre: 'lightning_bolt', eclair: 'lightning_bolt', chameau: 'camel', perroquet: 'parrot',
  dauphin: 'dolphin', chevre: 'goat', lama: 'llama', ane: 'donkey', noye: 'drowned', gardien: 'guardian',
  zombie_pigman: 'zombified_piglin', pigman: 'zombified_piglin', enderdragon: 'ender_dragon', dynamite: 'tnt',
};

// Dictionnaire de recherche: "ender_dragon", "enderdragon"
const LOOKUP = new Map();
for (const id of ALL_ENTITIES) {
  if (blocked.has(id)) continue;
  LOOKUP.set(id, id);
  LOOKUP.set(id.replaceAll('_', ''), id);
}
for (const [alias, id] of Object.entries(ALIASES)) if (!blocked.has(id)) LOOKUP.set(alias, id);
const KEYS = [...LOOKUP.keys()].sort((a, b) => b.length - a.length); // plus long d'abord

function findEntities(text) {
  let s = '_' + text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_') + '_';
  const found = [];
  for (const key of KEYS) {
    const needle = '_' + key + '_';
    while (s.includes(needle) && found.length < config.chat.maxEntitiesPerMessage) {
      found.push(LOOKUP.get(key));
      s = s.replace(needle, '_'); // évite que "wither_skeleton" matche aussi "wither"
    }
  }
  return found;
}

// ---------- RCON + file d'attente ----------
let rcon = null;
const queue = [];

async function connectRcon() {
  while (true) {
    try {
      rcon = await Rcon.connect(config.rcon);
      rcon.on('end', () => { console.log('[RCON] déconnecté, reconnexion...'); rcon = null; connectRcon(); });
      console.log('[RCON] connecté au serveur Minecraft');
      return;
    } catch {
      console.log('[RCON] serveur pas prêt, nouvel essai dans 5s...');
      await new Promise(r => setTimeout(r, 5000));
    }
  }
}

setInterval(async () => {
  if (!rcon) return;
  for (let i = 0; i < 15 && queue.length; i++) {
    const cmd = queue.shift();
    try { await rcon.send(cmd); } catch (e) { console.log('[RCON] erreur:', e.message); }
  }
}, 100);

const cmd = c => queue.push(c);
const rnd = (a, b) => Math.round((Math.random() * (b - a) + a) * 10) / 10;
const safe = n => String(n || '???').replace(/[^\w.\- ]/g, '').slice(0, 24) || '???';

// NBT ajouté automatiquement à certaines entités
const ENTITY_NBT = {
  // Sans ça, le Warden invoqué creuse et disparaît dans le sol presque tout de suite (5 min de délai)
  warden: 'Brain:{memories:{"minecraft:dig_cooldown":{value:{},ttl:6000L}}}',
};

function nameNbt(name, extra, entity) {
  const parts = [`CustomName:"${name}"`, 'CustomNameVisible:1b'];
  if (ENTITY_NBT[entity]) parts.push(ENTITY_NBT[entity]);
  if (extra) parts.push(extra);
  return `{${parts.join(',')}}`;
}

function announce(text, color = 'yellow') {
  cmd(`title ${T} actionbar {"text":"${text.replaceAll('"', '')}","color":"${color}"}`);
}

function summonOn(entity, name, extra) {
  if (entity === 'tnt') return cmd(`execute at ${T} run summon tnt ~ ~1 ~ {fuse:40}`);
  if (entity === 'lightning_bolt') return cmd(`execute at ${T} run summon lightning_bolt ~ ~ ~`);
  cmd(`execute at ${T} run summon ${entity} ~ ~1 ~ ${nameNbt(name, extra, entity)}`);
}

function rainOf(entity, count, name) {
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [rnd(-8, 8), rnd(10, 20), rnd(-8, 8)];
    const nbt = entity === 'tnt' ? `{fuse:${Math.floor(rnd(60, 100))}}` : nameNbt(name, null, entity);
    cmd(`execute at ${T} run summon ${entity} ~${x} ~${y} ~${z} ${nbt}`);
  }
}

function showTitle(title, user) {
  cmd(`title ${T} title {"text":"${title.replaceAll('"', '')}","color":"red"}`);
  cmd(`title ${T} subtitle {"text":"merci ${user} !","color":"gold"}`);
}

// repeat = nombre de cadeaux dans la série, coinsEach = valeur d'un cadeau
function runGift(user, giftName, coinsEach, repeat) {
  const total = coinsEach * repeat;
  const gift = config.gifts[giftName.toLowerCase().trim()];

  if (!gift) {
    const n = Math.min(total * config.defaultGift.tntPerCoin, config.defaultGift.max);
    console.log(`[CADEAU] ${user} -> ${giftName} x${repeat} (${total} pièces, non configuré) => ${n} TNT`);
    announce(`${user} : ${giftName} x${repeat} = ${n} TNT !`, 'gold');
    if (n <= 5) for (let i = 0; i < n; i++) summonOn('tnt', user);
    else { showTitle(`${n} TNT`, user); rainOf('tnt', n, user); }
    return;
  }

  const times = Math.min(repeat, gift.maxRepeat ?? 20);
  console.log(`[CADEAU] ${user} -> ${giftName} x${repeat} (${total} pièces) => ${gift.name} x${times}`);
  announce(`${user} : ${giftName} x${repeat} = ${gift.name} !`, 'gold');
  if (total >= 5) showTitle(gift.name, user);
  for (let r = 0; r < times; r++) {
    for (const a of gift.actions) {
      const n = a.count ?? 1;
      if (a.type === 'tnt') for (let i = 0; i < n; i++) summonOn('tnt', user);
      if (a.type === 'tntRain') rainOf('tnt', n, user);
      if (a.type === 'rain') rainOf(a.entity, n, user);
      if (a.type === 'summon') for (let i = 0; i < n; i++) summonOn(a.entity, user, a.nbt);
    }
  }
}

// ---------- Événements ----------
const lastChat = new Map();

function onChat(user, text) {
  tts.say(config.tts?.readUsername === false ? text : `${user.replace(/[_.\d]+/g, ' ')} dit : ${text}`);
  if (!config.chat.enabled) return;
  const ents = findEntities(text);
  if (!ents.length) return;
  const now = Date.now();
  if (now - (lastChat.get(user) ?? 0) < config.chat.userCooldownSeconds * 1000) return;
  lastChat.set(user, now);
  console.log(`[CHAT] ${user}: "${text}" => ${ents.join(', ')}`);
  announce(`${user} a invoqué ${ents.join(', ')}`);
  for (const e of ents) summonOn(e, user);
}

let likeBuffer = 0;
// TikTok n'envoie qu'une partie des likes : on se base sur le total du live quand il est fourni.
// Une TNT à chaque centaine franchie (100, 200, 300...). TikFinity et TikTok donnent le même total : pas de double.
let likeTotal = null;
function onLike(user, count, total) {
  if (!config.likes.enabled) return;
  const step = config.likes.likesPerTnt;
  let tnt = 0;
  if (total > 0) {
    if (likeTotal === null) { likeTotal = total; console.log(`[LIKES] total actuel : ${total}`); return; }
    if (total <= likeTotal) return;
    tnt = Math.floor(total / step) - Math.floor(likeTotal / step);
    likeTotal = total;
  } else {
    likeBuffer += count;
    while (likeBuffer >= step) { likeBuffer -= step; tnt++; }
  }
  tnt = Math.min(tnt, 10);
  if (!tnt) return;
  console.log(`[LIKES] ${likeTotal ?? ''} likes => ${tnt} TNT`);
  announce(`${step} likes = TNT !`, 'red');
  for (let i = 0; i < tnt; i++) summonOn('tnt', user);
}

function onFollow(user) {
  if (!config.follow.enabled) return;
  console.log(`[FOLLOW] ${user}`);
  announce(`${user} s'est abonné !`, 'aqua');
  summonOn(config.follow.entity, user);
}

// ---------- TikTok ----------
// Les événements v2 n'ont pas toujours uniqueId : displayId = @pseudo
const who = u => safe(u?.uniqueId || u?.displayId || u?.nickname);

// La librairie n'arrive pas toujours à trouver le live : on lit l'id directement sur la page TikTok
async function findRoomId(user) {
  try {
    const res = await fetch(`https://www.tiktok.com/@${user.replace(/^@/, "").toLowerCase()}/live`, { headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' } });
    return (await res.text()).match(/"roomId":"(d+)"/)?.[1];
  } catch { return undefined; }
}

// Sans l'option payante, les cadeaux arrivent parfois sans nom ni prix : on charge la liste officielle (id -> nom, pièces)
const GIFTS = new Map();
async function loadGiftList() {
  const cache = new URL('./gifts-cache.json', import.meta.url);
  let list;
  try {
    const res = await fetch('https://webcast.tiktok.com/webcast/gift/list/?aid=1988&app_language=en-US&device_platform=web',
      { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' } });
    list = (await res.json()).data.gifts.map(g => ({ id: g.id, name: g.name, coins: g.diamond_count, type: g.type }));
    fs.writeFileSync(cache, JSON.stringify(list));
  } catch {
    try { list = JSON.parse(fs.readFileSync(cache, 'utf8')); } catch { list = []; }
  }
  for (const g of list) GIFTS.set(String(g.id), g);
  console.log(`[CADEAUX] ${GIFTS.size} cadeaux connus`);
}

// TikTok n'envoie plus le chat aux connexions anonymes : TikFinity (connecté avec ton compte)
// le relaie sur ws://localhost:21213. Le même message reçu par les deux sources n'est traité qu'une fois.
const recentChats = new Map();
let tikfinityOn = false;
function chatOnce(user, text) {
  const key = `${user}|${text}`;
  const now = Date.now();
  if (now - (recentChats.get(key) ?? 0) < 5000) return;
  recentChats.set(key, now);
  if (recentChats.size > 500) recentChats.clear();
  onChat(user, text);
}

// Sans TikFinity : on ouvre la page du live dans un Chrome invisible et on lit le chat affiché
async function startWebChat() {
  const { default: puppeteer } = await import('puppeteer-core');
  const chrome = config.webChat?.chromePath ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const user = config.tiktokUsername.replace(/^@/, '').toLowerCase();
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--mute-audio', '--window-size=1400,900'] });
  } catch (e) {
    console.log(`[WEBCHAT] impossible de lancer Chrome (${e.message})`);
    return;
  }
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  // On ne télécharge ni la vidéo ni les images : seulement la page et le chat
  await page.setRequestInterception(true);
  page.on('request', r => ['media', 'image', 'font'].includes(r.resourceType()) ? r.abort() : r.continue());
  await page.exposeFunction('onLiveChat', (name, text) => { if (!tikfinityOn) chatOnce(safe(name), text); });

  const watch = () => page.evaluate(() => {
    if (window.__chatWatch) return;
    window.__chatWatch = true;
    const seen = new WeakSet();
    const read = (m, emit) => {
      if (seen.has(m)) return;
      seen.add(m);
      const name = m.querySelector('[data-e2e="message-owner-name"]')?.textContent?.trim();
      const nameEl = m.querySelector('[data-e2e="message-owner-name"]');
      const text = nameEl?.closest('.flex-col')?.lastElementChild?.innerText?.trim();
      if (emit && name && text) window.onLiveChat(name, text);
    };
    // Les messages déjà affichés au chargement sont ignorés
    document.querySelectorAll('[data-e2e="chat-message"]').forEach(m => read(m, false));
    new MutationObserver(muts => {
      for (const mu of muts) for (const n of mu.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches?.('[data-e2e="chat-message"]')) read(n, true);
        n.querySelectorAll?.('[data-e2e="chat-message"]').forEach(m => read(m, true));
      }
    }).observe(document.body, { childList: true, subtree: true });
  });

  let ok = false;
  const load = async () => {
    try {
      await page.goto(`https://www.tiktok.com/@${user}/live`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('[data-e2e="chat-message"], [data-e2e="room-chat-input-field"]', { timeout: 30000 });
      await watch();
      if (!ok) console.log('[WEBCHAT] connecté, le chat est lu depuis la page du live');
      ok = true;
    } catch {
      if (ok) console.log('[WEBCHAT] chat introuvable (live fini ?), nouvel essai dans 30s');
      ok = false;
    }
  };
  await load();
  // Si le chat disparaît (live coupé puis relancé), on recharge la page
  setInterval(async () => {
    const alive = await page.$('[data-e2e="room-chat-input-field"], [data-e2e="chat-message"]').catch(() => null);
    if (!alive) await load();
  }, 30000);
}

function startTikFinity() {
  const url = config.tikfinity?.url ?? 'ws://localhost:21213/';
  let warned = false;
  const open = () => {
    const ws = new WebSocket(url);
    ws.onopen = () => { warned = false; tikfinityOn = true; console.log('[TIKFINITY] connecté, le chat passe par TikFinity'); };
    ws.onmessage = e => {
      try {
        const { event, data } = JSON.parse(e.data);
        if (event === 'chat') chatOnce(who(data), data.comment ?? data.content ?? '');
        if (event === 'like') onLike(who(data), Number(data.likeCount) || 0, Number(data.totalLikeCount) || 0);
      } catch {}
    };
    ws.onclose = () => {
      tikfinityOn = false;
      if (!warned) { console.log('[TIKFINITY] pas lancé : ouvre TikFinity et connecte-le à ton live pour recevoir le chat'); warned = true; }
      setTimeout(open, 10000);
    };
    ws.onerror = () => {};
  };
  open();
}

function startTikTok() {
  const conn = new TikTokLiveConnection(config.tiktokUsername, { processInitialData: false });

  const startedAt = Date.now();
  conn.on(WebcastEvent.CHAT, d => {
    // TikTok renvoie le dernier message à la connexion : on ignore ceux d'avant le démarrage du bot
    if (Number(d.common?.createTime) < startedAt - 2000) return;
    chatOnce(who(d.user), d.content ?? d.comment ?? '');
  });
  conn.on(WebcastEvent.GIFT, d => {
    const g = d.giftDetails || {};
    const known = GIFTS.get(String(d.giftId));
    if ((g.giftType || known?.type) === 1 && !d.repeatEnd) return; // série en cours, on attend la fin
    runGift(who(d.user), g.giftName || known?.name || `cadeau ${d.giftId}`, g.diamondCount || known?.coins || 1, d.repeatCount || 1);
  });
  conn.on(WebcastEvent.LIKE, d => onLike(who(d.user), d.likeCount || 1, Number(d.totalLikeCount) || 0));
  conn.on(WebcastEvent.FOLLOW, d => onFollow(who(d.user)));
  conn.on(WebcastEvent.STREAM_END, () => console.log('[TIKTOK] live terminé'));
  conn.on(ControlEvent.DISCONNECTED, () => {
    console.log('[TIKTOK] déconnecté, reconnexion dans 15s...');
    setTimeout(connect, 15000);
  });

  async function connect() {
    try {
      const state = await conn.connect(await findRoomId(config.tiktokUsername));
      console.log(`[TIKTOK] connecté au live de @${config.tiktokUsername} (room ${state.roomId})`);
    } catch (e) {
      console.log(`[TIKTOK] impossible de se connecter (${e.message}). Tu es bien en live ? Nouvel essai dans 15s...`);
      setTimeout(connect, 15000);
    }
  }
  connect();
}

// ---------- Console de test ----------
// "chat <texte>"  -> simule un message      ex: chat creeper et warden
// "gift <pieces>" -> simule un cadeau        ex: gift 100
// "like <n>" / "follow"
readline.createInterface({ input: process.stdin }).on('line', line => {
  const [c, ...rest] = line.trim().split(' ');
  const arg = rest.join(' ');
  if (c === 'chat') { lastChat.delete('TEST'); onChat('TEST', arg); }
  else if (c === 'gift') {
    // "gift rose 10" = série de 10 roses ; "gift 50" = cadeau inconnu de 50 pièces
    const m = arg.match(/^(.*?)\s*(\d+)?$/);
    if (m[1]) runGift('TEST', m[1], 1, Number(m[2]) || 1);
    else runGift('TEST', 'cadeau test', Number(m[2]) || 1, 1);
  }
  else if (c === 'like') onLike('TEST', Number(arg) || 100);
  else if (c === 'follow') onFollow('TEST');
  else if (c === 'tts') tts.say(arg);
  else if (c) cmd(line.trim()); // sinon: commande minecraft brute
});

await connectRcon();
if (config.tiktokUsername === 'TON_PSEUDO_TIKTOK') {
  console.log('>> Mets ton pseudo TikTok dans config.json pour te connecter au live. Mode test seulement.');
} else { await loadGiftList(); startTikTok(); if (config.tikfinity?.enabled !== false) startTikFinity(); if (config.webChat?.enabled !== false) startWebChat(); }
console.log('Test: "chat creeper", "gift rose 10", "gift galaxy", "gift 50", "like 100", "follow" ou une commande minecraft.');
