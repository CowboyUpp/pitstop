const TORN = 'https://api.torn.com/v2';
const ROSTER_TTL_MS = 30 * 60 * 1000;

const TRACKS = {
  6: 'Uptown', 7: 'Withdrawal', 8: 'Underdog', 9: 'Parkland',
  10: 'Docks', 11: 'Commerce', 12: 'Two Islands', 15: 'Industrial',
  16: 'Vector', 17: 'Mudpit', 18: 'Hammerhead', 19: 'Sewage',
  20: 'Meltdown', 21: 'Speedway', 23: 'Stone Park', 24: 'Convict'
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra
    }
  });
}

function raceIdFrom(input) {
  const text = String(input || '').trim();
  const fromParam = text.match(/[?&](?:race|raceID|id)=(\d+)/i);
  if (fromParam) return fromParam[1];
  const bare = text.match(/^\d{4,}$/);
  if (bare) return bare[0];
  const any = text.match(/(\d{5,})/);
  return any ? any[1] : '';
}

async function torn(path, key) {
  const url = new URL(`${TORN}${path}`);
  url.searchParams.set('key', key);
  url.searchParams.set('comment', 'PitstopBoard');
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (body?.error) {
    const err = new Error(body.error.error || body.error.message || 'Torn API error');
    err.code = Number(body.error.code) || 0;
    throw err;
  }
  return body;
}

function membersOf(body) {
  const raw = body?.members || body?.faction?.members || body;
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    return Object.entries(raw).map(([id, member]) => ({
      id: Number(member?.id || id),
      name: member?.name || member?.playername || `Player ${id}`
    }));
  }
  return [];
}

function resultsOf(race) {
  const raw = race?.results || race?.race?.results || [];
  return Array.isArray(raw) ? raw : Object.values(raw || {});
}

async function refreshRoster(env, key, factionId) {
  const fresh = await env.DB.prepare(
    'SELECT MAX(updated_at) AS updated FROM faction_roster'
  ).first();
  if (fresh?.updated && Date.now() - fresh.updated < ROSTER_TTL_MS) return;

  const body = await torn(`/faction/${factionId}/members`, key);
  const members = membersOf(body);
  const now = Date.now();
  const statements = [
    env.DB.prepare('DELETE FROM faction_roster'),
    ...members
      .filter(m => m.id)
      .map(m => env.DB.prepare(
        'INSERT INTO faction_roster (player_id, name, updated_at) VALUES (?, ?, ?)'
      ).bind(m.id, m.name, now))
  ];
  if (statements.length > 1) await env.DB.batch(statements);
}

export async function onRequestPost({ request, env }) {
  const apiKey = String(env.TORN_API_KEY || '').trim();
  try {
    const payload = await request.json();
    const raceId = raceIdFrom(payload.raceId);
    const allowed = Number(env.ALLOWED_FACTION_ID || 0);

    if (!apiKey) return json({ error: 'Server API key is not configured.' }, 500);
    if (!raceId) return json({ error: 'Could not read a race ID from that.' }, 400);
    if (!allowed) return json({ error: 'ALLOWED_FACTION_ID is not configured.' }, 500);

    const existing = await env.DB.prepare(
      'SELECT race_id FROM processed_races WHERE race_id = ?'
    ).bind(raceId).first();
    if (existing) {
      return json({ ok: true, alreadyLogged: true, raceId, message: 'Already logged.' });
    }

    await refreshRoster(env, apiKey, allowed);

    const race = await torn(`/racing/${raceId}/race`, apiKey);
    const status = String(race?.status || race?.race?.status || '').toLowerCase();
    if (status && !['finished', 'complete', 'completed'].includes(status)) {
      return json({ error: 'Race is not finished yet.', status }, 409);
    }

    const trackId = Number(race?.track_id || race?.race?.track_id || 0);
    const roster = await env.DB.prepare('SELECT player_id, name FROM faction_roster').all();
    const members = new Map((roster.results || []).map(row => [Number(row.player_id), row.name]));

    let membersFound = 0;
    let newPbs = 0;
    const now = Date.now();
    const writes = [];

    for (const result of resultsOf(race)) {
      const driverId = Number(result.driver_id || result.player_id || result.id || 0);
      if (!members.has(driverId)) continue;
      const bestLap = Number(result.best_lap_time || result.best_lap || 0);
      if (!Number.isFinite(bestLap) || bestLap <= 0) continue;
      if (result.has_crashed === true) continue;

      membersFound += 1;
      const carClass = String(result.car_class || '').toUpperCase() || '?';
      const carName = result.car_item_name || result.car_name || '';
      const current = await env.DB.prepare(
        'SELECT best_lap FROM records WHERE track_id = ? AND car_class = ? AND driver_id = ?'
      ).bind(trackId, carClass, driverId).first();

      if (!current || bestLap < Number(current.best_lap)) {
        writes.push(env.DB.prepare(`
          INSERT INTO records (track_id, car_class, driver_id, driver_name, best_lap, car_name, race_id, recorded_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(track_id, car_class, driver_id) DO UPDATE SET
            driver_name = excluded.driver_name,
            best_lap = excluded.best_lap,
            car_name = excluded.car_name,
            race_id = excluded.race_id,
            recorded_at = excluded.recorded_at
          WHERE excluded.best_lap < records.best_lap
        `).bind(trackId, carClass, driverId, members.get(driverId) || `Player ${driverId}`, bestLap, carName, raceId, now));
        newPbs += 1;
      }
    }

    writes.push(env.DB.prepare(
      'INSERT INTO processed_races (race_id, submitted_by, processed_at) VALUES (?, ?, ?)'
    ).bind(raceId, 0, now));
    await env.DB.batch(writes);

    return json({
      ok: true,
      raceId,
      trackId,
      track: TRACKS[trackId] || `Track ${trackId}`,
      submittedBy: 'public',
      membersFound,
      newPbs,
      message: newPbs
        ? `Logged ${membersFound} faction member${membersFound === 1 ? '' : 's'}, ${newPbs} new PB${newPbs === 1 ? '' : 's'}.`
        : `Logged ${membersFound} faction member${membersFound === 1 ? '' : 's'}. No new personal bests.`
    });
  } catch (error) {
    const status = error.code === 2 ? 401 : 502;
    return json({ error: error.message || 'Submit failed.' }, status);
  }
}