import {unpack} from '../core/crypto.js';
import {get, put, putMany, all} from '../core/db.js';
import {buildCode16, parseCode16} from '../core/normalize.js';
import {cmpNum} from '../core/utils.js';
import {getBin} from './unlock.js';

const inRoute = (r, rt) =>
  r.sector === rt.sector &&
  cmpNum([r.blk, r.bld, r.apt], rt.from) >= 0 &&
  cmpNum([r.blk, r.bld, r.apt], rt.to) <= 0;

function resolveCode16(row, fallback = {}) {
  if (!row && !fallback) return '0000000000000000';
  if (typeof row === 'string' || typeof row === 'number') return buildCode16(row);
  if (row?.code16) return buildCode16(row.code16);
  if (row?.code) return buildCode16(row.code);
  if (Array.isArray(row?.parts)) return buildCode16(row.parts);
  return buildCode16({...fallback, ...(row || {})});
}

async function fetchJsonSafe(path) {
  try {
    const url = new URL(path, location.href).href;
    const r = await fetch(url, {cache: 'no-store'});
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

export async function syncMaster(a, say = () => {}, masterPath = 'data/master.bin') {
  say('تحميل الملف الثابت للعملاء…');
  const masterObj = await unpack(await getBin(masterPath), a.master);
  const rawItems = Array.isArray(masterObj)
    ? masterObj
    : (masterObj.customers || masterObj.items || masterObj.rows || []);

  const pairs = [];
  const names = [];

  for (const item of rawItems) {
    const code16 = resolveCode16(item, masterObj);
    const parts = parseCode16(code16);
    const record = {
      code16,
      ...parts,
      name: String(item.name ?? item.customerName ?? '').trim(),
      subNo: String(item.subNo ?? item.subscriberNo ?? item.sub_no ?? '').trim()
    };
    pairs.push([code16, record]);
    if (record.name) names.push([code16, record.name]);
  }

  await putMany('master', pairs);
  if (names.length) await putMany('namesDirectory', names);

  await put('meta', 'master', {
    version: masterObj.version || masterObj.created || '',
    updatedAt: new Date().toISOString(),
    total: pairs.length
  });

  return {masterObj, total: pairs.length};
}

export async function fetchNew(a, say = () => {}) {
  const ver = await fetchJsonSafe('version.json');

  let routes = [], buttons = [];
  try {
    const s = await unpack(
      await getBin(`data/settings_${encodeURIComponent(a.name)}_${a.no}.bin`),
      a.userKey
    );
    routes = s.routes || [];
    buttons = s.buttons || [];
  } catch {
    say('تنبيه: لم يُحمَّل ملف الإعدادات (خط السير)');
  }

  if (ver && ver.delta) {
    const prevMaster = await get('meta', 'master');
    if (!prevMaster || (ver.masterVersion && prevMaster.version !== ver.masterVersion)) {
      await syncMaster(a, say, ver.masterPath || 'data/master.bin');
    }

    const masterRows = await all('master');
    const masterMap = new Map(masterRows.map(m => [m.code16, m]));

    say('تحميل ملف الدلتا…');
    const deltaObj = await unpack(await getBin(ver.delta), a.master);
    const isDelta = deltaObj.kind === 'delta' || Boolean(ver.delta);
    const items = Array.isArray(deltaObj)
      ? deltaObj
      : (deltaObj.items || deltaObj.rows || deltaObj.records || []);

    const pairs = [], names = [];
    const cycle = deltaObj.cycle || ver.cycle || '';
    const created = deltaObj.created || ver.created || '';
    const deltaId = ver.deltaId || deltaObj.id || `${cycle}|${ver.delta}`;

    for (const row of items) {
      const code16 = resolveCode16(row, deltaObj);
      const parts = parseCode16(code16);
      const m = masterMap.get(code16);
      const count = Number(row.count ?? row[1] ?? 0) || 0;
      const value = Number(row.value ?? row.amount ?? row[2] ?? 0) || 0;
      const name = String(m?.name ?? row.name ?? '').trim();
      const subNo = String(m?.subNo ?? row.subNo ?? '').trim();

      const r = {
        code16,
        ...parts,
        cat: row.cat ?? m?.cat ?? parts.daily,
        sector: parts.sec,
        blk: parts.blk,
        bld: parts.bld,
        apt: parts.apt,
        sub: parts.sub,
        subNo,
        name,
        count,
        value,
        cycle
      };

      r.inRoute = routes.some(rt => inRoute(r, rt));
      pairs.push([code16, r]);
      if (name) names.push([code16, name]);
    }

    return {
      mode: isDelta ? 'delta' : 'monthly',
      deltaId,
      full: {cycle, created},
      routes,
      buttons,
      pairs,
      names,
      ver
    };
  }

  say('تحميل الملف الشهري…');
  const full = await unpack(await getBin('data/full.bin'), a.master);
  const pairs = [], names = [];

  for (const [cat, c] of Object.entries(full.categories || {})) {
    for (const sec in c.sectors) {
      for (const blk in c.sectors[sec]) {
        for (const bld in c.sectors[sec][blk]) {
          for (const apt in c.sectors[sec][blk][bld]) {
            const [count, value] = c.sectors[sec][blk][bld][apt];
            const code16 = resolveCode16(
              {
                gov: c.gov ?? full.gov,
                zone: c.zone ?? full.zone,
                daily: c.daily ?? full.daily ?? cat,
                sec,
                blk,
                bld,
                apt,
                sub: c.sub ?? full.sub ?? '00'
              }
            );
            const parts = parseCode16(code16);
            const r = {
              code16,
              ...parts,
              cat,
              sector: parts.sec,
              blk: parts.blk,
              bld: parts.bld,
              apt: parts.apt,
              sub: parts.sub,
              count,
              value,
              name: c.names?.[sec + blk + bld + apt] || ''
            };
            r.inRoute = routes.some(rt => inRoute(r, rt));
            pairs.push([code16, r]);
            if (r.name) names.push([code16, r.name]);
          }
        }
      }
    }
  }

  return {mode: 'monthly', full, routes, buttons, pairs, names, ver};
}

export async function commit(n) {
  await putMany('subscribers', n.pairs);
  if (n.names.length) await putMany('namesDirectory', n.names);

  const prev = (await get('meta', 'file')) || {};
  const appliedDeltas = Array.isArray(prev.appliedDeltas) ? [...prev.appliedDeltas] : [];
  if (n.mode === 'delta' && n.deltaId && !appliedDeltas.includes(n.deltaId)) {
    appliedDeltas.push(n.deltaId);
  }

  await put('meta', 'file', {
    cycle: n.full.cycle,
    created: n.full.created,
    loaded: new Date().toISOString(),
    routes: n.routes.length ? n.routes : (prev.routes || []),
    buttons: n.buttons.length ? n.buttons : (prev.buttons || []),
    appliedDeltas
  });

  if (n.ver) {
    await put('meta', 'ver', n.ver);
  } else {
    const latestVer = await fetchJsonSafe('version.json');
    if (latestVer) {
      await put('meta', 'ver', latestVer);
    }
  }
}

export async function loadFiles(a, say, hook) {
  const n = await fetchNew(a, say);
  if (hook) await hook(n);
  await commit(n);
  return n.pairs.length;
}
