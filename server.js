'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 10000);
const HOST = '0.0.0.0';
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS || 500);
const NICK_MAX = 24;
const DEFAULT_NICK = String(process.env.DEFAULT_NICK || 'gg./sgbesty').slice(0, NICK_MAX);

const clients = new Map(); // playerId -> { ws, nick, x, y, z, room, joinedAt }
const rooms = new Map();

function id(prefix) { return `${prefix}_${crypto.randomBytes(8).toString('hex')}`; }
function cleanNick(value) {
  const nick = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, NICK_MAX);
  return nick || DEFAULT_NICK;
}
function cleanRoom(value) {
  const room = String(value ?? 'world').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return room || 'world';
}
function send(ws, type, data = {}) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type, ...data }));
}
function broadcast(room, type, data, exceptId) {
  for (const player of clients.values()) {
    if (player.room === room && player.playerId !== exceptId) send(player.ws, type, data);
  }
}
function publicPlayer(p) {
  return { playerId: p.playerId, nick: p.nick, x: p.x, y: p.y, z: p.z, room: p.room };
}
function roomPlayers(room) {
  return [...clients.values()].filter(p => p.room === room).map(publicPlayer);
}
function leave(player) {
  if (!player) return;
  clients.delete(player.playerId);
  broadcast(player.room, 'player_left', { playerId: player.playerId });
}

function handleMessage(player, raw) {
  let msg;
  try { msg = JSON.parse(raw.toString()); } catch { return send(player.ws, 'error', { code: 'invalid_json' }); }
  const type = String(msg.type || '');

  if (type === 'setnick') {
    const oldNick = player.nick;
    player.nick = cleanNick(msg.nick);
    send(player.ws, 'nick_set', { player: publicPlayer(player) });
    broadcast(player.room, 'player_updated', { player: publicPlayer(player), oldNick }, player.playerId);
    return;
  }

  if (type === 'move') {
    const x = Number(msg.x), y = Number(msg.y), z = Number(msg.z || 0);
    if (![x, y, z].every(Number.isFinite) || Math.abs(x) > 100000 || Math.abs(y) > 100000 || Math.abs(z) > 100000) {
      return send(player.ws, 'error', { code: 'invalid_position' });
    }
    player.x = x; player.y = y; player.z = z;
    broadcast(player.room, 'player_moved', { player: publicPlayer(player) }, player.playerId);
    return;
  }

  if (type === 'join_room') {
    const nextRoom = cleanRoom(msg.room);
    if (nextRoom === player.room) return send(player.ws, 'room_joined', { room: player.room, players: roomPlayers(player.room) });
    const previous = player.room;
    broadcast(previous, 'player_left', { playerId: player.playerId });
    player.room = nextRoom;
    send(player.ws, 'room_joined', { room: nextRoom, players: roomPlayers(nextRoom) });
    broadcast(nextRoom, 'player_joined', { player: publicPlayer(player) }, player.playerId);
    return;
  }

  if (type === 'chat') {
    const text = String(msg.text || '').trim().slice(0, 300);
    if (text) broadcast(player.room, 'chat', { playerId: player.playerId, nick: player.nick, text });
    return;
  }

  if (type === 'ping') return send(player.ws, 'pong', { at: Date.now() });
  send(player.ws, 'error', { code: 'unknown_message', type });
}

const httpServer = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/') {
    const body = JSON.stringify({ ok: true, service: 'stumblebyte-multiplayer', players: clients.size, maxPlayers: MAX_PLAYERS, rooms: [...new Set([...clients.values()].map(p => p.room))].length });
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'access-control-allow-origin': '*' });
    return res.end(body);
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: 'not_found' }));
});

const wss = new WebSocketServer({ server: httpServer, maxPayload: 32 * 1024 });
wss.on('connection', (ws, req) => {
  if (clients.size >= MAX_PLAYERS) return ws.close(1013, 'server_full');
  const query = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).searchParams;
  const player = { playerId: id('player'), nick: cleanNick(query.get('nick')), isFirstNick: !query.get('nick'), x: 0, y: 0, z: 0, room: cleanRoom(query.get('room')), ws, joinedAt: Date.now() };
  clients.set(player.playerId, player);
  send(ws, 'welcome', { player: publicPlayer(player), players: roomPlayers(player.room), protocol: 1, defaultNickApplied: player.isFirstNick });
  broadcast(player.room, 'player_joined', { player: publicPlayer(player) }, player.playerId);
  ws.on('message', raw => handleMessage(player, raw));
  ws.on('close', () => { leave(player); });
  ws.on('error', () => { leave(player); });
});

httpServer.listen(PORT, HOST, () => console.log(`Multiplayer server listening on ${HOST}:${PORT}`));

// Discord is optional. The game server does not require a Discord token.
async function startDiscord() {
  if (!process.env.DISCORD_TOKEN) return console.log('Discord bot disabled: DISCORD_TOKEN is not set');
  let discord;
  try { discord = require('discord.js'); } catch { return console.error('Discord bot disabled: run npm install before using DISCORD_TOKEN'); }
  const { Client, GatewayIntentBits } = discord;
  const bot = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] });
  bot.once('ready', () => console.log(`Discord bot online as ${bot.user.tag}`));
  bot.on('messageCreate', message => {
    if (message.author.bot || !message.content.startsWith('!setnick ')) return;
    const [, playerId, ...nickParts] = message.content.trim().split(/\s+/);
    const player = clients.get(playerId);
    if (!player) return void message.reply('Jogador não encontrado ou offline.');
    const oldNick = player.nick;
    player.nick = cleanNick(nickParts.join(' '));
    send(player.ws, 'nick_set', { player: publicPlayer(player), source: 'discord' });
    broadcast(player.room, 'player_updated', { player: publicPlayer(player), oldNick, source: 'discord' }, player.playerId);
    message.reply(`Nick atualizado para **${player.nick}** (${player.playerId}).`);
  });
  await bot.login(process.env.DISCORD_TOKEN);
}
startDiscord().catch(err => console.error('Discord login failed:', err.message));

function shutdown() {
  for (const p of clients.values()) p.ws.close(1001, 'server_shutdown');
  httpServer.close(() => process.exit(0));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
