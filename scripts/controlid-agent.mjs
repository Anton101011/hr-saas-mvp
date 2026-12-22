#!/usr/bin/env node
/**
 * On-site agent for Control iD REP-C time clocks (iDClass family), one per branch network. Every cycle, for each
 * device it: pulls the roster the HR system derives from the org chart (hire, transfer and exit already applied),
 * adds / updates / removes users on the device by CPF, uploads changed face photos, then downloads the device's AFD
 * from the last NSR the server has and pushes it. Devices never need to be reachable from the internet.
 *
 * Usage: node scripts/controlid-agent.mjs agent.json
 *   agent.json: { "server": "https://hr.example.com/api/v1", "intervalSeconds": 300,
 *                 "devices": [{ "token": "<push token from HR>", "host": "http://10.0.0.20", "login": "admin", "password": "..." }] }
 *
 * The device calls (login.fcgi, load_users / add_users / update_users / remove_users, get_afd, user_set_image) follow
 * the Control iD REP API and must be validated on the actual model and firmware before rollout.
 */
import { readFile, writeFile } from 'node:fs/promises';

const PAGE = 1000, PUSH_CHUNK = 5000, NAME_MAX = 52;

/** Thin Control iD REP client; `http` is injectable for tests. */
export function controlId(device, http = fetch) {
  let session = '';
  const post = async (path, body, raw = false) => {
    if (!session && path !== 'login.fcgi') session = (await post('login.fcgi', { login: device.login, password: device.password })).session;
    const url = `${device.host}/${path}${path === 'login.fcgi' ? '' : `?session=${encodeURIComponent(session)}`}`;
    const response = await http(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    // An expired session: log in again once.
    if (response.status === 401 && path !== 'login.fcgi' && session) { session = ''; return post(path, body, raw); }
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return raw ? response.text() : response.json();
  };
  return {
    async users() {
      const all = [];
      for (let offset = 0; ; offset += PAGE) { const page = (await post('load_users.fcgi', { limit: PAGE, offset })).users ?? []; all.push(...page); if (page.length < PAGE) return all; }
    },
    add: users => post('add_users.fcgi', { users }),
    update: users => post('update_users.fcgi', { users }),
    remove: cpfs => post('remove_users.fcgi', { users: cpfs.map(Number) }),
    photo: (cpf, jpeg) => post('user_set_image.fcgi', { cpf: Number(cpf), image: jpeg }),
    afd: initialNsr => post('get_afd.fcgi', { initial_nsr: initialNsr, mode: '671' }, true),
  };
}

/** The difference between the roster and what the device holds, keyed by CPF. */
export function plan(roster, deviceUsers, pushedPhotos) {
  const want = new Map(roster.users.map(user => [user.cpf, user])), have = new Map(deviceUsers.map(user => [String(user.cpf).padStart(11, '0'), user]));
  const shape = user => ({ cpf: Number(user.cpf), pis: user.pis ? Number(user.pis) : 0, name: user.name.slice(0, NAME_MAX), registration: user.registration });
  const add = [], update = [];
  for (const [cpf, user] of want) {
    const current = have.get(cpf), next = shape(user);
    if (!current) add.push(next);
    else if (current.name !== next.name || String(current.registration ?? '') !== next.registration || Number(current.pis ?? 0) !== next.pis) update.push(next);
  }
  const remove = [...have.keys()].filter(cpf => !want.has(cpf));
  const photos = roster.users.filter(user => user.photo && pushedPhotos[user.cpf] !== user.photo).map(user => user.cpf);
  return { add, update, remove, photos };
}

/** One sync of one device; returns what changed. */
export async function syncDevice(server, device, state, http = fetch, client = controlId(device, http)) {
  const api = async (path, init = {}) => {
    const response = await http(`${server}${path}`, { ...init, headers: { 'x-device-token': device.token, 'content-type': 'application/json', ...init.headers } });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.json();
  };
  const roster = await api('/time/devices/roster');
  const pushed = state[roster.clockCode] ??= {};
  const changes = plan(roster, await client.users(), pushed);
  if (changes.remove.length) { await client.remove(changes.remove); for (const cpf of changes.remove) delete pushed[cpf]; }
  if (changes.add.length) await client.add(changes.add);
  if (changes.update.length) await client.update(changes.update);
  for (const cpf of changes.photos) {
    const photo = await api(`/time/devices/photos/${cpf}`);
    await client.photo(cpf, photo.jpeg);
    pushed[cpf] = photo.sha256;
  }
  // Marks: everything after the last NSR the server already holds (re-sent records are harmless there).
  const records = (await client.afd(roster.lastNsr + 1)).split(/\r?\n/).filter(line => line.trim());
  let inserted = 0;
  for (let index = 0; index < records.length; index += PUSH_CHUNK) inserted += (await api('/time/devices/push', { method: 'POST', body: JSON.stringify({ records: records.slice(index, index + PUSH_CHUNK) }) })).inserted;
  return { clockCode: roster.clockCode, added: changes.add.length, updated: changes.update.length, removed: changes.remove.length, photos: changes.photos.length, missingCpf: roster.missingCpf.length, inserted };
}

async function main(configPath) {
  const config = JSON.parse(await readFile(configPath, 'utf8')), statePath = `${configPath}.state.json`;
  const state = JSON.parse(await readFile(statePath, 'utf8').catch(() => '{}'));
  for (;;) {
    for (const device of config.devices) {
      try { process.stdout.write(`${new Date().toISOString()} ${JSON.stringify(await syncDevice(config.server, device, state))}\n`); }
      catch (error) { process.stderr.write(`${new Date().toISOString()} ${device.host}: ${error.message}\n`); }
    }
    await writeFile(statePath, JSON.stringify(state));
    await new Promise(resolve => setTimeout(resolve, (config.intervalSeconds ?? 300) * 1000));
  }
}

if (process.argv[1]?.endsWith('controlid-agent.mjs') && process.argv[2]) main(process.argv[2]);
