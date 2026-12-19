const TRACKS = {
  6: 'Uptown', 7: 'Withdrawal', 8: 'Underdog', 9: 'Parkland',
  10: 'Docks', 11: 'Commerce', 12: 'Two Islands', 15: 'Industrial',
  16: 'Vector', 17: 'Mudpit', 18: 'Hammerhead', 19: 'Sewage',
  20: 'Meltdown', 21: 'Speedway', 23: 'Stone Park', 24: 'Convict'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=60'
    }
  });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const track = url.searchParams.get('track');
  const carClass = (url.searchParams.get('class') || '').toUpperCase();
  const clauses = [];
  const binds = [];
  if (track && /^\d+$/.test(track)) {
    clauses.push('track_id = ?');
    binds.push(Number(track));
  }
  if (/^[A-E]$/.test(carClass)) {
    clauses.push('car_class = ?');
    binds.push(carClass);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await env.DB.prepare(`
    SELECT track_id, car_class, driver_id, driver_name, best_lap, car_name, race_id, recorded_at
    FROM records
    ${where}
    ORDER BY track_id, car_class, best_lap ASC
    LIMIT 500
  `).bind(...binds).all();
  const records = (rows.results || []).map(row => ({
    ...row,
    track: TRACKS[row.track_id] || `Track ${row.track_id}`,
    raceUrl: `https://www.torn.com/loader.php?sid=racing&tab=log&raceID=${row.race_id}`
  }));
  return json({
    factionId: Number(env.ALLOWED_FACTION_ID || 0),
    tracks: Object.entries(TRACKS).map(([id, name]) => ({ id: Number(id), name })),
    records
  });
}