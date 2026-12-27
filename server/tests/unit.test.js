import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOvers,
  calcRunRate,
  runsToBucket,
  scorePrediction,
  computeInningsStats,
  isOverLockedForPrediction,
  buildGroundingFactSheet,
} from '../src/cricketEngine.js';
import { SlidingWindowRateLimiter } from '../src/rateLimiter.js';
import {
  moderateChatMessage,
  hasHallucinatedNumbers,
  answerDeterministically,
  buildInstantCommentary,
} from '../src/aiService.js';

test('formatOvers counts only legal balls accurately', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(14), '2.2');
});

test('calcRunRate handles zero balls and computes exact rate', () => {
  assert.equal(calcRunRate(0, 0), 0);
  assert.equal(calcRunRate(12, 6), 12);
  assert.equal(calcRunRate(10, 4), 15);
  assert.equal(calcRunRate(17, 12), 8.5);
});

test('computeInningsStats handles wides, no-balls, byes, wickets, and run rate correctly', () => {
  const balls = [
    { over: 1, ballInOver: 1, batsman: 'Rohit Sharma', nonStriker: 'Virat Kohli', bowler: 'Mitchell Starc', runsOffBat: 4, extras: 0, extraType: null, totalRuns: 4, isLegal: true, isWicket: false },
    { over: 1, ballInOver: 1, batsman: 'Rohit Sharma', nonStriker: 'Virat Kohli', bowler: 'Mitchell Starc', runsOffBat: 0, extras: 1, extraType: 'wide', totalRuns: 1, isLegal: false, isWicket: false },
    { over: 1, ballInOver: 2, batsman: 'Rohit Sharma', nonStriker: 'Virat Kohli', bowler: 'Mitchell Starc', runsOffBat: 1, extras: 1, extraType: 'no-ball', totalRuns: 2, isLegal: false, isWicket: false },
    { over: 1, ballInOver: 2, batsman: 'Virat Kohli', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc', runsOffBat: 0, extras: 2, extraType: 'leg-bye', totalRuns: 2, isLegal: true, isWicket: false },
    { over: 1, ballInOver: 3, batsman: 'Virat Kohli', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc', runsOffBat: 0, extras: 0, extraType: null, totalRuns: 0, isLegal: true, isWicket: true, wicketType: 'bowled', dismissedBatsman: 'Virat Kohli' },
  ];

  const stats = computeInningsStats(balls, 'IND', 'AUS', 6);
  assert.equal(stats.runs, 9);
  assert.equal(stats.wickets, 1);
  assert.equal(stats.legalBalls, 3); // wide + no-ball excluded
  assert.equal(stats.overs, '0.3');
  assert.equal(stats.runRate, 18); // 9 runs in 0.5 overs
  assert.equal(stats.extras.wides, 1);
  assert.equal(stats.extras.noBalls, 1);
  assert.equal(stats.extras.legByes, 2);
  assert.equal(stats.extras.total, 4);
  assert.equal(stats.fours, 1);

  const rohit = stats.battingTable.find((b) => b.name === 'Rohit Sharma');
  assert.equal(rohit.runs, 5); // 4 + 1 off no-ball
  assert.equal(rohit.balls, 2); // wide does not count as ball faced

  const starc = stats.bowlingTable.find((b) => b.name === 'Mitchell Starc');
  assert.equal(starc.wickets, 1);
  assert.equal(starc.runs, 7); // leg-byes excluded from bowler runs
  assert.equal(starc.overs, '0.3');
});

test('prediction buckets and scoring award 10 exact, 3 adjacent, 0 miss', () => {
  assert.equal(runsToBucket(0), '0-5');
  assert.equal(runsToBucket(5), '0-5');
  assert.equal(runsToBucket(6), '6-10');
  assert.equal(runsToBucket(10), '6-10');
  assert.equal(runsToBucket(11), '11+');
  assert.equal(runsToBucket(24), '11+');

  assert.equal(scorePrediction('0-5', 3).points, 10);
  assert.equal(scorePrediction('0-5', 8).points, 3);
  assert.equal(scorePrediction('0-5', 14).points, 0);

  assert.equal(scorePrediction('6-10', 7).points, 10);
  assert.equal(scorePrediction('6-10', 4).points, 3);
  assert.equal(scorePrediction('6-10', 12).points, 3);

  assert.equal(scorePrediction('11+', 15).points, 10);
  assert.equal(scorePrediction('11+', 9).points, 3);
  assert.equal(scorePrediction('11+', 2).points, 0);
});

test('over prediction locking blocks started overs and keeps upcoming overs open', () => {
  const state = {
    status: 'live',
    totalOvers: 6,
    currentInnings: 1,
    innings: {
      1: { startedOvers: [1] },
      2: { startedOvers: [] },
    },
  };
  assert.equal(isOverLockedForPrediction(state, 1, 1).locked, true);
  assert.equal(isOverLockedForPrediction(state, 1, 2).locked, false);
  assert.equal(isOverLockedForPrediction(state, 2, 1).locked, false);
  assert.equal(isOverLockedForPrediction(state, 1, 7).locked, true);
});

test('SlidingWindowRateLimiter allows 5 messages per 10 seconds and blocks the 6th', () => {
  const limiter = new SlidingWindowRateLimiter({ maxRequests: 5, windowMs: 10_000 });
  const t0 = 100_000;

  for (let i = 0; i < 5; i += 1) {
    assert.equal(limiter.check('u1', t0 + i * 100).allowed, true);
  }
  const blocked = limiter.check('u1', t0 + 1000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);

  // After window expires, allowed again
  assert.equal(limiter.check('u1', t0 + 10_100).allowed, true);
});

test('moderation blocks abuse and allows friendly banter', async () => {
  const ok = await moderateChatMessage('What a massive six by Rohit! Go India!');
  assert.equal(ok.allowed, true);

  const bad = await moderateChatMessage('You are a fucking idiot');
  assert.equal(bad.allowed, false);
  assert.ok(bad.reason);
});

test('grounding guardrail detects hallucinated numbers and deterministic Q&A refuses out-of-scope', () => {
  const matchState = {
    title: 'India vs Australia',
    venue: 'Wankhede Stadium, Mumbai',
    toss: 'India bat first',
    format: 'T20 Express',
    totalOvers: 6,
    status: 'live',
    resultText: null,
    currentInnings: 1,
    battingTeamName: 'India',
    bowlingTeamName: 'Australia',
    runs: 18,
    wickets: 1,
    overs: '1.0',
    runRate: 18,
    target: null,
    runsNeeded: null,
    ballsRemaining: 30,
    requiredRunRate: 0,
    partnership: { runs: 10, balls: 3 },
    innings: {
      1: {
        battingTeam: 'IND',
        battingTeamName: 'India',
        runs: 18,
        wickets: 1,
        overs: '1.0',
        runRate: 18,
        fours: 1,
        sixes: 2,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
        battingTable: [
          { name: 'Rohit Sharma', runs: 14, balls: 4, fours: 1, sixes: 2, strikeRate: 350, out: false, dismissal: 'not out' },
        ],
        bowlingTable: [
          { name: 'Mitchell Starc', overs: '1.0', runs: 18, wickets: 1, economy: 18 },
        ],
        oversSummary: [{ over: 1, runs: 18, wickets: 1, bowler: 'Mitchell Starc', balls: ['4', '6', 'W', '0', '6', '2'] }],
        fallOfWickets: [{ wicket: 1, runs: 10, overs: '0.3', batsman: 'Virat Kohli' }],
      },
      2: {
        battingTeam: 'AUS',
        battingTeamName: 'Australia',
        runs: 0,
        wickets: 0,
        overs: '0.0',
        runRate: 0,
        fours: 0,
        sixes: 0,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
        battingTable: [],
        bowlingTable: [],
        oversSummary: [],
        fallOfWickets: [],
      },
    },
  };

  const balls = [{ seq: 1, innings: 1, over: 1, ballInOver: 1, batsman: 'Rohit Sharma', bowler: 'Mitchell Starc', totalRuns: 4, isWicket: false, summary: 'FOUR!' }];
  const facts = buildGroundingFactSheet(matchState, balls);

  assert.equal(hasHallucinatedNumbers('Rohit scored 14 runs off 4 balls.', facts), false);
  assert.equal(hasHallucinatedNumbers('Rohit scored 99 runs today.', facts), true);

  const topAns = answerDeterministically('Who is the top scorer?', facts);
  assert.match(topAns.answer, /Rohit Sharma/);
  assert.match(topAns.answer, /14/);
  assert.equal(topAns.refused, false);

  const weatherAns = answerDeterministically('What is the weather in Mumbai tomorrow?', facts);
  assert.equal(weatherAns.refused, true);
  assert.match(weatherAns.answer, /can't answer/i);

  const line = buildInstantCommentary({
    over: 1,
    ballInOver: 2,
    bowler: 'Mitchell Starc',
    batsman: 'Rohit Sharma',
    runsOffBat: 6,
    extras: 0,
    extraType: null,
    isWicket: false,
  });
  assert.match(line, /SIX/);
  assert.match(line, /Rohit Sharma/);
});
