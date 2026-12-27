import { TEAMS } from './db.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

export function runsToBucket(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = runsToBucket(actualRuns);
  const predIdx = BUCKETS.indexOf(predictedBucket);
  const actIdx = BUCKETS.indexOf(actualBucket);
  if (predIdx === -1 || actIdx === -1) {
    return { points: 0, actualBucket, outcome: 'miss' };
  }
  const dist = Math.abs(predIdx - actIdx);
  if (dist === 0) return { points: 10, actualBucket, outcome: 'exact' };
  if (dist === 1) return { points: 3, actualBucket, outcome: 'adjacent' };
  return { points: 0, actualBucket, outcome: 'miss' };
}

export function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

export function calcRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number((runs / (legalBalls / 6)).toFixed(2));
}

export function getTeamRoster(code) {
  return TEAMS[code] || TEAMS.IND;
}

/**
 * Pure computation of a single innings scoreboard + detailed stats from its balls.
 */
export function computeInningsStats(balls, battingTeamCode, bowlingTeamCode, totalOvers) {
  const battingRoster = getTeamRoster(battingTeamCode);
  const bowlingRoster = getTeamRoster(bowlingTeamCode);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let dotBalls = 0;
  const extrasBreakdown = { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 };

  const batters = new Map();
  const bowlers = new Map();
  const overMap = new Map();
  const fallOfWickets = [];

  let partnershipRuns = 0;
  let partnershipBalls = 0;

  let striker = battingRoster.players[0];
  let nonStriker = battingRoster.players[1];
  let nextBatterIdx = 2;
  let currentBowler = bowlingRoster.bowlers[0];

  const ensureBatter = (name) => {
    if (!batters.has(name)) {
      batters.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissal: 'not out',
      });
    }
    return batters.get(name);
  };

  const ensureBowler = (name) => {
    if (!bowlers.has(name)) {
      bowlers.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        runs: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        dots: 0,
        economy: 0,
      });
    }
    return bowlers.get(name);
  };

  if (balls.length > 0) {
    ensureBatter(balls[0].batsman);
    ensureBatter(balls[0].nonStriker);
  } else {
    ensureBatter(striker);
    ensureBatter(nonStriker);
  }

  for (const b of balls) {
    const bat = ensureBatter(b.batsman);
    ensureBatter(b.nonStriker);
    const bowl = ensureBowler(b.bowler);

    const extraType = b.extraType || null;
    const isLegal = Boolean(b.isLegal);
    const batRuns = Number(b.runsOffBat ?? b.runs ?? 0);
    const extraRuns = Number(b.extras ?? 0);
    const total = Number(b.totalRuns ?? batRuns + extraRuns);

    runs += total;
    partnershipRuns += total;
    extrasBreakdown.total += extraRuns;

    if (extraType === 'wide') {
      extrasBreakdown.wides += extraRuns;
      bowl.wides += extraRuns;
      bowl.runs += total;
    } else if (extraType === 'no-ball') {
      extrasBreakdown.noBalls += extraRuns;
      bowl.noBalls += 1;
      bowl.runs += total;
      bat.runs += batRuns;
      bat.balls += 1;
      partnershipBalls += 1;
    } else if (extraType === 'bye') {
      extrasBreakdown.byes += extraRuns;
      bat.balls += 1;
      partnershipBalls += 1;
    } else if (extraType === 'leg-bye') {
      extrasBreakdown.legByes += extraRuns;
      bat.balls += 1;
      partnershipBalls += 1;
    } else {
      bat.runs += batRuns;
      bat.balls += 1;
      bowl.runs += batRuns;
      partnershipBalls += 1;
    }

    if (batRuns === 4 && extraType !== 'bye' && extraType !== 'leg-bye') {
      bat.fours += 1;
      fours += 1;
    }
    if (batRuns === 6 && extraType !== 'bye' && extraType !== 'leg-bye') {
      bat.sixes += 1;
      sixes += 1;
    }

    if (isLegal) {
      legalBalls += 1;
      bowl.legalBalls += 1;
      if (total === 0) {
        dotBalls += 1;
        bowl.dots += 1;
      }
    }

    if (!overMap.has(b.over)) {
      overMap.set(b.over, {
        over: b.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        bowler: b.bowler,
        balls: [],
      });
    }
    const ov = overMap.get(b.over);
    ov.runs += total;
    if (isLegal) ov.legalBalls += 1;
    ov.balls.push(formatBallBadge(b));

    // Advance strike tracker
    striker = b.batsman;
    nonStriker = b.nonStriker;
    currentBowler = b.bowler;

    if (b.isWicket) {
      wickets += 1;
      ov.wickets += 1;
      if (b.wicketType !== 'run out') {
        bowl.wickets += 1;
      }
      const dismissedName = b.dismissedBatsman || b.batsman;
      const dBat = ensureBatter(dismissedName);
      dBat.out = true;
      dBat.dismissal = b.wicketType
        ? b.wicketType === 'run out'
          ? 'run out'
          : `${b.wicketType} b ${b.bowler}`
        : `b ${b.bowler}`;

      fallOfWickets.push({
        wicket: wickets,
        runs,
        overs: formatOvers(legalBalls),
        batsman: dismissedName,
        bowler: b.bowler,
        wicketType: b.wicketType || 'out',
      });

      partnershipRuns = 0;
      partnershipBalls = 0;

      if (wickets < 10) {
        while (
          nextBatterIdx < battingRoster.players.length &&
          batters.has(battingRoster.players[nextBatterIdx])
        ) {
          nextBatterIdx += 1;
        }
        const incoming = battingRoster.players[nextBatterIdx] || `Batter ${wickets + 2}`;
        nextBatterIdx += 1;
        ensureBatter(incoming);
        if (dismissedName === striker) {
          striker = incoming;
        } else {
          nonStriker = incoming;
        }
      }
    }

    // Rotate strike on odd runs scored off bat or byes/leg-byes
    const rotatingRuns = extraType === 'wide' ? Math.max(0, extraRuns - 1) : extraType === 'no-ball' ? batRuns : total;
    if (rotatingRuns % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    // Swap strike at end of completed legal over
    if (isLegal && legalBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const battingTable = [...batters.values()].map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
  }));

  const bowlingTable = [...bowlers.values()].map((b) => ({
    ...b,
    overs: formatOvers(b.legalBalls),
    economy: b.legalBalls > 0 ? Number((b.runs / (b.legalBalls / 6)).toFixed(2)) : 0,
  }));

  const oversSummary = [...overMap.values()]
    .sort((a, b) => a.over - b.over)
    .map((ov) => ({
      ...ov,
      complete: ov.legalBalls >= 6,
      bucket: runsToBucket(ov.runs),
    }));

  const startedOvers = oversSummary.map((o) => o.over);
  const completedOvers = oversSummary.filter((o) => o.complete).length;

  const currentOverNumber = Math.floor(legalBalls / 6) + 1;
  const ballsInCurrentOver = legalBalls % 6;

  // Next bowler suggestion if over ended
  if (ballsInCurrentOver === 0 && legalBalls > 0) {
    const nextOverIdx = Math.floor(legalBalls / 6) % bowlingRoster.bowlers.length;
    currentBowler = bowlingRoster.bowlers[nextOverIdx];
  }

  const isComplete = wickets >= 10 || legalBalls >= totalOvers * 6;

  return {
    battingTeam: battingTeamCode,
    battingTeamName: battingRoster.name,
    bowlingTeam: bowlingTeamCode,
    bowlingTeamName: bowlingRoster.name,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calcRunRate(runs, legalBalls),
    fours,
    sixes,
    dotBalls,
    extras: extrasBreakdown,
    battingTable,
    bowlingTable,
    oversSummary,
    fallOfWickets,
    startedOvers,
    completedOvers,
    currentOverNumber,
    ballsInCurrentOver,
    isComplete,
    striker,
    nonStriker,
    currentBowler,
    partnership: {
      runs: partnershipRuns,
      balls: partnershipBalls,
    },
    scoreText: `${runs}/${wickets}`,
    recentBalls: balls.slice(-12).map(formatBallBadge),
  };
}

export function formatBallBadge(b) {
  if (b.isWicket) return 'W';
  if (b.extraType === 'wide') return b.extras > 1 ? `${b.extras}Wd` : 'Wd';
  if (b.extraType === 'no-ball') return b.runsOffBat > 0 ? `${b.runsOffBat}Nb` : 'Nb';
  if (b.extraType === 'bye') return `${b.extras}B`;
  if (b.extraType === 'leg-bye') return `${b.extras}Lb`;
  return String(b.runsOffBat ?? b.runs ?? 0);
}

/**
 * Full match snapshot computed from current cycle balls + saved innings summaries.
 */
export function computeMatchState(matchRow, cycleBalls = [], summaries = []) {
  const totalOvers = matchRow.total_overs;
  const teamA = matchRow.team_a_code;
  const teamB = matchRow.team_b_code;

  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1 = computeInningsStats(inn1Balls, teamA, teamB, totalOvers);
  const inn2 = computeInningsStats(inn2Balls, teamB, teamA, totalOvers);

  const target = inn1.isComplete ? inn1.runs + 1 : null;
  const inn2Complete =
    inn2.isComplete || (target !== null && inn2.runs >= target);

  let currentInnings = 1;
  let status = 'live';
  let resultText = null;

  if (inn1.isComplete || inn2Balls.length > 0) {
    currentInnings = 2;
  }

  if (inn1.isComplete && inn2Complete) {
    status = 'completed';
    if (inn2.runs >= target) {
      const wicketsLeft = 10 - inn2.wickets;
      const ballsLeft = Math.max(0, totalOvers * 6 - inn2.legalBalls);
      resultText = `${TEAMS[teamB].name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'} (${ballsLeft} ball${ballsLeft === 1 ? '' : 's'} left)`;
    } else if (inn1.runs > inn2.runs) {
      const margin = inn1.runs - inn2.runs;
      resultText = `${TEAMS[teamA].name} won by ${margin} run${margin === 1 ? '' : 's'}`;
    } else {
      resultText = 'Match Tied!';
    }
  }

  const active = currentInnings === 1 ? inn1 : inn2;
  const ballsRemaining = Math.max(0, totalOvers * 6 - active.legalBalls);
  const runsNeeded = currentInnings === 2 && target !== null ? Math.max(0, target - inn2.runs) : null;
  const requiredRunRate =
    currentInnings === 2 && target !== null && ballsRemaining > 0 && runsNeeded > 0
      ? Number((runsNeeded / (ballsRemaining / 6)).toFixed(2))
      : 0;

  // Next open prediction over
  let nextPrediction = null;
  if (status === 'live') {
    const startedSet = new Set(active.startedOvers);
    for (let ov = 1; ov <= totalOvers; ov += 1) {
      if (!startedSet.has(ov)) {
        nextPrediction = { innings: currentInnings, over: ov };
        break;
      }
    }
    if (!nextPrediction && currentInnings === 1) {
      nextPrediction = { innings: 2, over: 1 };
    }
  }

  return {
    id: matchRow.id,
    title: matchRow.title,
    format: matchRow.format,
    venue: matchRow.venue,
    toss: matchRow.toss,
    totalOvers,
    cycle: matchRow.current_cycle,
    lastSeq: matchRow.last_seq,
    isDemo: Boolean(matchRow.is_demo),
    status,
    resultText,
    teams: {
      a: { code: teamA, name: matchRow.team_a_name, color: getTeamRoster(teamA).color },
      b: { code: teamB, name: matchRow.team_b_name, color: getTeamRoster(teamB).color },
    },
    currentInnings,
    battingTeam: active.battingTeam,
    battingTeamName: active.battingTeamName,
    bowlingTeam: active.bowlingTeam,
    bowlingTeamName: active.bowlingTeamName,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    scoreText: active.scoreText,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    striker: active.battingTable.find((b) => b.name === active.striker) || null,
    nonStriker: active.battingTable.find((b) => b.name === active.nonStriker) || null,
    bowler: active.bowlingTable.find((b) => b.name === active.currentBowler) || {
      name: active.currentBowler,
      overs: '0.0',
      runs: 0,
      wickets: 0,
      economy: 0,
    },
    partnership: active.partnership,
    recentBalls: active.recentBalls,
    nextPrediction,
    innings: {
      1: { ...inn1, completed: inn1.isComplete },
      2: { ...inn2, completed: inn2Complete },
    },
    inningsSummaries: summaries.map((s) => ({
      innings: s.innings,
      battingTeam: s.batting_team,
      scoreText: s.score_text,
      headline: s.headline,
      highlights: JSON.parse(s.highlights_json || '[]'),
      createdAt: s.created_at,
    })),
    updatedAt: matchRow.updated_at,
  };
}

/**
 * Checks whether predictions for a given (innings, over) are locked.
 */
export function isOverLockedForPrediction(matchState, innings, over) {
  if (matchState.status === 'completed') {
    return { locked: true, reason: 'This match innings cycle has already completed.' };
  }
  if (over < 1 || over > matchState.totalOvers) {
    return { locked: true, reason: `Over must be between 1 and ${matchState.totalOvers}.` };
  }
  if (matchState.currentInnings > innings) {
    return { locked: true, reason: `Innings ${innings} has already finished.` };
  }
  const innStats = matchState.innings[innings];
  if (innStats && innStats.startedOvers.includes(over)) {
    return { locked: true, reason: `Over ${over} of innings ${innings} has already started and is locked.` };
  }
  return { locked: false, reason: null };
}

/**
 * Builds an exact, grounded JSON fact sheet used by "Ask the match" AI + anti-hallucination validator.
 */
export function buildGroundingFactSheet(matchState, cycleBalls) {
  const allBatters = [
    ...matchState.innings[1].battingTable.map((b) => ({ ...b, innings: 1, team: matchState.innings[1].battingTeam })),
    ...matchState.innings[2].battingTable.map((b) => ({ ...b, innings: 2, team: matchState.innings[2].battingTeam })),
  ];
  const allBowlers = [
    ...matchState.innings[1].bowlingTable.map((b) => ({ ...b, innings: 1, team: matchState.innings[1].bowlingTeam })),
    ...matchState.innings[2].bowlingTable.map((b) => ({ ...b, innings: 2, team: matchState.innings[2].bowlingTeam })),
  ];

  const battersPlayed = allBatters.filter((b) => b.balls > 0 || b.runs > 0 || b.out);
  const bowlersBowled = allBowlers.filter((b) => b.legalBalls > 0 || b.runs > 0 || b.wickets > 0);

  const topScorer = [...battersPlayed].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const topWicketTaker =
    [...bowlersBowled].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;

  const totalFours = matchState.innings[1].fours + matchState.innings[2].fours;
  const totalSixes = matchState.innings[1].sixes + matchState.innings[2].sixes;
  const totalWickets = matchState.innings[1].wickets + matchState.innings[2].wickets;
  const totalExtras = matchState.innings[1].extras.total + matchState.innings[2].extras.total;

  const lastBall = cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] : null;

  return {
    matchTitle: matchState.title,
    venue: matchState.venue,
    toss: matchState.toss,
    format: matchState.format,
    totalOvers: matchState.totalOvers,
    status: matchState.status,
    resultText: matchState.resultText,
    currentInnings: matchState.currentInnings,
    battingTeam: matchState.battingTeamName,
    bowlingTeam: matchState.bowlingTeamName,
    currentScore: `${matchState.runs}/${matchState.wickets} in ${matchState.overs} overs`,
    runs: matchState.runs,
    wickets: matchState.wickets,
    overs: matchState.overs,
    runRate: matchState.runRate,
    target: matchState.target,
    runsNeeded: matchState.runsNeeded,
    ballsRemaining: matchState.ballsRemaining,
    requiredRunRate: matchState.requiredRunRate,
    totalBallsRecorded: cycleBalls.length,
    topScorer,
    topWicketTaker,
    totalFours,
    totalSixes,
    totalWickets,
    totalExtras,
    partnership: matchState.partnership,
    innings1: {
      team: matchState.innings[1].battingTeamName,
      runs: matchState.innings[1].runs,
      wickets: matchState.innings[1].wickets,
      overs: matchState.innings[1].overs,
      runRate: matchState.innings[1].runRate,
      fours: matchState.innings[1].fours,
      sixes: matchState.innings[1].sixes,
      extras: matchState.innings[1].extras,
      batting: matchState.innings[1].battingTable,
      bowling: matchState.innings[1].bowlingTable,
      oversSummary: matchState.innings[1].oversSummary,
      fallOfWickets: matchState.innings[1].fallOfWickets,
    },
    innings2: {
      team: matchState.innings[2].battingTeamName,
      runs: matchState.innings[2].runs,
      wickets: matchState.innings[2].wickets,
      overs: matchState.innings[2].overs,
      runRate: matchState.innings[2].runRate,
      fours: matchState.innings[2].fours,
      sixes: matchState.innings[2].sixes,
      extras: matchState.innings[2].extras,
      batting: matchState.innings[2].battingTable,
      bowling: matchState.innings[2].bowlingTable,
      oversSummary: matchState.innings[2].oversSummary,
      fallOfWickets: matchState.innings[2].fallOfWickets,
    },
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          innings: lastBall.innings,
          over: lastBall.over,
          ballInOver: lastBall.ballInOver,
          batsman: lastBall.batsman,
          bowler: lastBall.bowler,
          totalRuns: lastBall.totalRuns,
          isWicket: lastBall.isWicket,
          summary: lastBall.summary,
        }
      : null,
  };
}
