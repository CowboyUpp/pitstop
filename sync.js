function extractStats(res) {
  const racing = res?.personalstats?.racing || {};
  const races = racing?.races || {};

  const skill = Number(racing.skill) || 0;
  const points = Number(racing.points) || 0;
  const entered = Number(races.entered) || 0;
  const wins = Number(races.won) || 0;
  const ratio = entered > 0 ? Number(((wins / entered) * 100).toFixed(2)) : 0;

  return {
    skill,
    wins,
    races: entered,
    ratio,
    points
  };
}