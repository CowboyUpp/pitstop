function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=30'
    }
  });
}

export async function onRequestGet({ env }) {
  try {
    const rows = await env.DB.prepare(`
      SELECT
        player_id,
        name,
        COALESCE(racing_skill, 0) AS racing_skill,
        COALESCE(racing_wins, 0) AS racing_wins,
        COALESCE(races_entered, 0) AS races_entered,
        COALESCE(win_ratio, 0) AS win_ratio,
        COALESCE(racing_points, 0) AS racing_points
      FROM faction_roster
      ORDER BY racing_skill DESC, racing_wins DESC, name ASC
    `).all();

    const drivers = rows.results || [];
    const count = drivers.length;
    const totalSkill = drivers.reduce((sum, d) => sum + Number(d.racing_skill || 0), 0);
    const totalWins = drivers.reduce((sum, d) => sum + Number(d.racing_wins || 0), 0);
    const totalRaces = drivers.reduce((sum, d) => sum + Number(d.races_entered || 0), 0);
    const winRatio = totalRaces > 0 ? (totalWins / totalRaces) * 100 : 0;

    return json({
      drivers,
      averages: {
        drivers: count,
        skill: count > 0 ? totalSkill / count : 0,
        wins: totalWins,
        races: totalRaces,
        win_ratio: winRatio
      }
    });
  } catch (err) {
    return json({ error: err.message || 'Failed to load leaderboard.' }, 500);
  }
}