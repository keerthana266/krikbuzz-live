import crypto from 'node:crypto';
import { config } from './config.js';
import { formatBallRow } from './db.js';
import { scorePrediction } from './cricketEngine.js';
import { getMatchStateSnapshot, getLeaderboard, getCycleBalls } from './matchStore.js';
import { buildInstantCommentary, generateAiCommentary, generateInningsSummary } from './aiService.js';

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught', 'caught', 'run out', 'stumped'];

function pickRandomOutcome(state) {
  const isDeathOver = state.overs ? Number.parseInt(state.overs.split('.')[0], 10) >= state.totalOvers - 2 : false;
  const r = Math.random();

  if (r < 0.04) return { extraType: 'wide', extras: 1, runsOffBat: 0, isWicket: false };
  if (r < 0.065) {
    const nbBat = Math.random() < 0.4 ? (Math.random() < 0.5 ? 4 : 1) : 0;
    return { extraType: 'no-ball', extras: 1, runsOffBat: nbBat, isWicket: false };
  }
  if (r < 0.08) return { extraType: 'leg-bye', extras: Math.random() < 0.7 ? 1 : 2, runsOffBat: 0, isWicket: false };
  if (r < 0.09) return { extraType: 'bye', extras: 1, runsOffBat: 0, isWicket: false };

  const wicketProb = isDeathOver ? 0.1 : 0.065;
  if (r < 0.09 + wicketProb) {
    const wicketType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
    return { extraType: null, extras: 0, runsOffBat: 0, isWicket: true, wicketType };
  }

  const batRoll = Math.random();
  if (isDeathOver) {
    if (batRoll < 0.18) return { extraType: null, extras: 0, runsOffBat: 0, isWicket: false };
    if (batRoll < 0.45) return { extraType: null, extras: 0, runsOffBat: 1, isWicket: false };
    if (batRoll < 0.58) return { extraType: null, extras: 0, runsOffBat: 2, isWicket: false };
    if (batRoll < 0.80) return { extraType: null, extras: 0, runsOffBat: 4, isWicket: false };
    return { extraType: null, extras: 0, runsOffBat: 6, isWicket: false };
  }

  if (batRoll < 0.28) return { extraType: null, extras: 0, runsOffBat: 0, isWicket: false };
  if (batRoll < 0.58) return { extraType: null, extras: 0, runsOffBat: 1, isWicket: false };
  if (batRoll < 0.70) return { extraType: null, extras: 0, runsOffBat: 2, isWicket: false };
  if (batRoll < 0.72) return { extraType: null, extras: 0, runsOffBat: 3, isWicket: false };
  if (batRoll < 0.88) return { extraType: null, extras: 0, runsOffBat: 4, isWicket: false };
  return { extraType: null, extras: 0, runsOffBat: 6, isWicket: false };
}

function buildShortSummary(ball) {
  if (ball.isWicket) return `WICKET! ${ball.batsman} ${ball.wicketType || 'out'} b ${ball.bowler}`;
  if (ball.extraType === 'wide') return `Wide (${ball.extras} extra) by ${ball.bowler}`;
  if (ball.extraType === 'no-ball') return `No-ball by ${ball.bowler} (${ball.totalRuns} total)`;
  if (ball.extraType === 'bye' || ball.extraType === 'leg-bye') return `${ball.extras} ${ball.extraType}`;
  if (ball.runsOffBat === 6) return `SIX! ${ball.batsman} smashes ${ball.bowler}`;
  if (ball.runsOffBat === 4) return `FOUR! ${ball.batsman} drives ${ball.bowler}`;
  if (ball.runsOffBat === 0) return `Dot ball by ${ball.bowler} to ${ball.batsman}`;
  return `${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} by ${ball.batsman} off ${ball.bowler}`;
}

export function createMatchSimulator({ db, pubsub, matchId = 'demo', intervalMs = config.simIntervalMs }) {
  let timer = null;
  let running = false;
  let paused = false;
  let resetTimeout = null;
  let busy = false;

  /**
   * Scores all unscored predictions for a completed (cycle, innings, over).
   */
  async function scoreOverPredictions(cycle, innings, overNum) {
    const overBalls = db
      .prepare(
        'SELECT total_runs FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?'
      )
      .all(matchId, cycle, innings, overNum);
    const actualRuns = overBalls.reduce((sum, b) => sum + Number(b.total_runs || 0), 0);

    const pending = db
      .prepare(
        `SELECT * FROM predictions
         WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND scored_at IS NULL`
      )
      .all(matchId, cycle, innings, overNum);

    const now = new Date().toISOString();
    let lastBucket = '0-5';
    const updateStmt = db.prepare(`
      UPDATE predictions
      SET points_awarded = ?, actual_runs = ?, actual_bucket = ?, scored_at = ?
      WHERE id = ?
    `);

    for (const pred of pending) {
      const result = scorePrediction(pred.bucket, actualRuns);
      lastBucket = result.actualBucket;
      updateStmt.run(result.points, actualRuns, result.actualBucket, now, pred.id);
    }

    if (pending.length > 0) {
      const leaderboard = getLeaderboard(db, matchId);
      await pubsub.publish(matchId, {
        type: 'prediction_scored',
        matchId,
        cycle,
        innings,
        over: overNum,
        actualRuns,
        actualBucket: lastBucket,
        scoredCount: pending.length,
        leaderboard,
      });
    } else {
      // Still emit over completion so UI updates prediction window smoothly
      const { runsToBucket } = await import('./cricketEngine.js');
      await pubsub.publish(matchId, {
        type: 'prediction_scored',
        matchId,
        cycle,
        innings,
        over: overNum,
        actualRuns,
        actualBucket: runsToBucket(actualRuns),
        scoredCount: 0,
        leaderboard: getLeaderboard(db, matchId),
      });
    }
  }

  /**
   * Starts a brand new match cycle for the always-live demo match while keeping seq strictly increasing.
   */
  async function startNewCycle() {
    const now = new Date().toISOString();
    db.prepare('UPDATE matches SET current_cycle = current_cycle + 1, status = ?, updated_at = ? WHERE id = ?').run(
      'live',
      now,
      matchId
    );
    const snapshot = getMatchStateSnapshot(db, matchId);
    await pubsub.publish(matchId, {
      type: 'match_reset',
      matchId,
      cycle: snapshot.cycle,
      message: 'New match started! Previous match finished — scores reset for the new innings.',
      scoreboard: snapshot,
    });
    return snapshot;
  }

  /**
   * Generates and saves an innings summary (G2) asynchronously without blocking the ball feed.
   */
  function scheduleInningsSummary(cycle, inningsNum, inningsStats, target) {
    setImmediate(async () => {
      try {
        const exists = db
          .prepare('SELECT id FROM innings_summaries WHERE match_id = ? AND cycle = ? AND innings = ?')
          .get(matchId, cycle, inningsNum);
        if (exists) return;

        const { headline, highlights } = await generateInningsSummary(inningsStats, inningsNum, target);
        const now = new Date().toISOString();
        db.prepare(`
          INSERT OR IGNORE INTO innings_summaries
          (id, match_id, cycle, innings, batting_team, score_text, headline, highlights_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          `sum-${crypto.randomUUID().slice(0, 8)}`,
          matchId,
          cycle,
          inningsNum,
          inningsStats.battingTeamName,
          inningsStats.scoreText,
          headline,
          JSON.stringify(highlights),
          now
        );

        await pubsub.publish(matchId, {
          type: 'innings_summary',
          matchId,
          cycle,
          innings: inningsNum,
          battingTeam: inningsStats.battingTeamName,
          scoreText: inningsStats.scoreText,
          headline,
          highlights,
        });
      } catch (err) {
        console.error('[simulator] Failed to generate innings summary:', err.message);
      }
    });
  }

  /**
   * Bowls one delivery atomically, persists it with monotonic seq, publishes to WebSocket hub immediately,
   * then enriches commentary via AI asynchronously so live feed latency stays well under 1 second.
   */
  async function bowlNextBall(override = {}) {
    if (busy) return null;
    busy = true;

    try {
      let state = getMatchStateSnapshot(db, matchId);
      if (!state) return null;

      // If match finished, immediately rotate to new cycle for deterministic/manual or demo continuity
      if (state.status === 'completed') {
        if (state.isDemo) {
          state = await startNewCycle();
        } else {
          return null;
        }
      }

      const activeInn = state.innings[state.currentInnings];
      const choice = pickRandomOutcome(state);

      const extraType = override.extraType !== undefined ? override.extraType : choice.extraType;
      const isLegal = extraType !== 'wide' && extraType !== 'no-ball';
      const isWicket = override.isWicket !== undefined ? Boolean(override.isWicket) : choice.isWicket;
      const wicketType = isWicket ? override.wicketType || choice.wicketType || 'caught' : null;

      let runsOffBat = override.runs !== undefined ? Number(override.runs) : choice.runsOffBat;
      let extras = 0;

      if (extraType === 'wide') {
        extras = override.extras !== undefined ? Number(override.extras) : choice.extras || 1;
        runsOffBat = 0;
      } else if (extraType === 'no-ball') {
        extras = 1;
        runsOffBat = override.runs !== undefined ? Number(override.runs) : choice.runsOffBat;
      } else if (extraType === 'bye' || extraType === 'leg-bye') {
        extras = override.runs !== undefined ? Math.max(1, Number(override.runs)) : choice.extras || 1;
        runsOffBat = 0;
      }

      if (isWicket && wicketType !== 'run out') {
        runsOffBat = 0;
      }

      const totalRuns = runsOffBat + extras;
      const overNum = Math.floor(activeInn.legalBalls / 6) + 1;
      const ballInOver = isLegal ? (activeInn.legalBalls % 6) + 1 : activeInn.legalBalls % 6;

      const draftBall = {
        over: overNum,
        ballInOver,
        batsman: activeInn.striker,
        nonStriker: activeInn.nonStriker,
        bowler: activeInn.currentBowler,
        runsOffBat,
        extras,
        extraType,
        totalRuns,
        isLegal,
        isWicket,
        wicketType,
        dismissedBatsman: isWicket ? activeInn.striker : null,
      };

      const summary = buildShortSummary(draftBall);
      const instantCommentary = buildInstantCommentary(draftBall);
      const now = new Date().toISOString();

      // Atomic SQLite transaction: increment seq and insert ball
      let insertedSeq;
      let insertedRow;
      db.exec('BEGIN IMMEDIATE;');
      try {
        const matchRow = db.prepare('SELECT last_seq, current_cycle FROM matches WHERE id = ?').get(matchId);
        insertedSeq = matchRow.last_seq + 1;
        const cycle = matchRow.current_cycle;

        db.prepare('UPDATE matches SET last_seq = ?, updated_at = ? WHERE id = ?').run(insertedSeq, now, matchId);
        db.prepare(`
          INSERT INTO balls (
            match_id, seq, cycle, innings, over_num, ball_in_over,
            batting_team, bowling_team, batsman, non_striker, bowler,
            runs_off_bat, extras, extra_type, total_runs,
            is_legal, is_wicket, wicket_type, dismissed_batsman,
            summary, commentary, ai_generated, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          matchId,
          insertedSeq,
          cycle,
          state.currentInnings,
          overNum,
          ballInOver,
          activeInn.battingTeam,
          activeInn.bowlingTeam,
          draftBall.batsman,
          draftBall.nonStriker,
          draftBall.bowler,
          runsOffBat,
          extras,
          extraType,
          totalRuns,
          isLegal ? 1 : 0,
          isWicket ? 1 : 0,
          wicketType,
          draftBall.dismissedBatsman,
          summary,
          instantCommentary,
          0,
          now
        );
        insertedRow = db
          .prepare('SELECT * FROM balls WHERE match_id = ? AND seq = ?')
          .get(matchId, insertedSeq);
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }

      const ballEvent = formatBallRow(insertedRow);
      const updatedState = getMatchStateSnapshot(db, matchId);

      // Update match status if completed
      if (updatedState.status === 'completed') {
        db.prepare('UPDATE matches SET status = ?, updated_at = ? WHERE id = ?').run('completed', now, matchId);
      }

      // Immediately broadcast ball + exact updated scoreboard (< 10ms fan-out!)
      await pubsub.publish(matchId, {
        ...ballEvent,
        scoreboard: updatedState,
      });

      // Check if an over just completed (6th legal ball) -> score predictions!
      const prevInn = state.innings[state.currentInnings];
      const newInn = updatedState.innings[state.currentInnings];
      const overJustCompleted = isLegal && newInn.legalBalls % 6 === 0 && newInn.legalBalls > prevInn.legalBalls;
      const inningsJustEnded = !prevInn.completed && newInn.completed;

      if (overJustCompleted || inningsJustEnded) {
        await scoreOverPredictions(ballEvent.cycle, ballEvent.innings, overNum);
      }

      // Trigger G2 AI Innings Summary asynchronously when an innings finishes
      if (inningsJustEnded) {
        scheduleInningsSummary(
          ballEvent.cycle,
          ballEvent.innings,
          newInn,
          ballEvent.innings === 1 ? updatedState.target : null
        );
      }

      // Non-blocking M6(a) AI commentary enrichment
      setImmediate(async () => {
        try {
          const aiLine = await generateAiCommentary(ballEvent, updatedState);
          if (aiLine.aiGenerated) {
            db.prepare('UPDATE balls SET commentary = ?, ai_generated = 1 WHERE match_id = ? AND seq = ?').run(
              aiLine.text,
              matchId,
              insertedSeq
            );
            await pubsub.publish(matchId, {
              type: 'commentary_update',
              matchId,
              seq: insertedSeq,
              commentary: aiLine.text,
              aiGenerated: true,
            });
          }
        } catch {
          // Never interrupt live stream on commentary failure
        }
      });

      // If demo match completed, schedule clean auto-loop into next match
      if (updatedState.status === 'completed' && updatedState.isDemo && running && !paused) {
        if (resetTimeout) clearTimeout(resetTimeout);
        resetTimeout = setTimeout(() => {
          if (running && !paused) {
            startNewCycle().catch(() => {});
          }
        }, 6000);
      }

      return { ball: ballEvent, scoreboard: updatedState };
    } finally {
      busy = false;
    }
  }

  function start() {
    if (running) return;
    running = true;
    paused = false;

    // Seed initial ball quickly if demo match is completely empty
    const existingCount = db.prepare('SELECT COUNT(*) as c FROM balls WHERE match_id = ?').get(matchId).c;
    if (existingCount === 0) {
      bowlNextBall().catch((err) => console.error('[simulator] initial ball error:', err.message));
    }

    timer = setInterval(() => {
      if (paused || busy) return;
      const matchRow = db.prepare('SELECT status FROM matches WHERE id = ?').get(matchId);
      if (!matchRow || matchRow.status === 'completed') return;
      bowlNextBall().catch((err) => console.error('[simulator] tick error:', err.message));
    }, intervalMs);
  }

  function pause() {
    paused = true;
    if (resetTimeout) {
      clearTimeout(resetTimeout);
      resetTimeout = null;
    }
  }

  function resume() {
    paused = false;
  }

  function stop() {
    running = false;
    paused = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (resetTimeout) {
      clearTimeout(resetTimeout);
      resetTimeout = null;
    }
  }

  return {
    start,
    pause,
    resume,
    stop,
    bowlNextBall,
    startNewCycle,
    isRunning: () => running && !paused,
    getIntervalMs: () => intervalMs,
  };
}
