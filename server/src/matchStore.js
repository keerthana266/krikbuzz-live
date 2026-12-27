import { formatBallRow } from './db.js';
import { computeMatchState } from './cricketEngine.js';

export function getCycleBalls(db, matchId, cycle) {
  const rows = db
    .prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC')
    .all(matchId, cycle);
  return rows.map(formatBallRow);
}

export function getMatchStateSnapshot(db, matchId) {
  const matchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!matchRow) return null;

  const cycleBalls = getCycleBalls(db, matchId, matchRow.current_cycle);
  const summaries = db
    .prepare(
      'SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC'
    )
    .all(matchId, matchRow.current_cycle);

  return computeMatchState(matchRow, cycleBalls, summaries);
}

export function getLeaderboard(db, matchId) {
  const rows = db
    .prepare(`
      SELECT
        u.id AS user_id,
        u.name AS name,
        u.role AS role,
        COALESCE(SUM(CASE WHEN p.scored_at IS NOT NULL THEN p.points_awarded ELSE 0 END), 0) AS points,
        COALESCE(SUM(CASE WHEN p.points_awarded = 10 THEN 1 ELSE 0 END), 0) AS exact_hits,
        COALESCE(SUM(CASE WHEN p.points_awarded = 3 THEN 1 ELSE 0 END), 0) AS adjacent_hits,
        COUNT(p.id) AS total_predictions,
        COALESCE(SUM(CASE WHEN p.scored_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS scored_predictions
      FROM predictions p
      INNER JOIN users u ON u.id = p.user_id
      WHERE p.match_id = ?
      GROUP BY u.id, u.name, u.role
      ORDER BY points DESC, exact_hits DESC, adjacent_hits DESC, u.name ASC
    `)
    .all(matchId);

  return rows.map((r, idx) => ({
    rank: idx + 1,
    userId: r.user_id,
    name: r.name,
    role: r.role,
    points: Number(r.points),
    exactHits: Number(r.exact_hits),
    adjacentHits: Number(r.adjacent_hits),
    totalPredictions: Number(r.total_predictions),
    scoredPredictions: Number(r.scored_predictions),
  }));
}

export function getUserPredictions(db, matchId, userId, cycle = null) {
  const query =
    cycle !== null
      ? `SELECT * FROM predictions WHERE match_id = ? AND user_id = ? AND cycle = ? ORDER BY innings DESC, over_num DESC`
      : `SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 30`;
  const rows =
    cycle !== null
      ? db.prepare(query).all(matchId, userId, cycle)
      : db.prepare(query).all(matchId, userId);

  return rows.map((r) => ({
    id: r.id,
    matchId: r.match_id,
    cycle: r.cycle,
    innings: r.innings,
    over: r.over_num,
    bucket: r.bucket,
    pointsAwarded: r.points_awarded,
    actualRuns: r.actual_runs,
    actualBucket: r.actual_bucket,
    scored: Boolean(r.scored_at),
    createdAt: r.created_at,
  }));
}
