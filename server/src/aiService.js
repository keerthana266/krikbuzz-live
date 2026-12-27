import { config, getActiveAiProvider } from './config.js';
import { buildGroundingFactSheet } from './cricketEngine.js';

const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|fucker|shit|bastard|bitch|asshole|dickhead|motherfucker|cunt|slut|whore|retard|faggot|nigger|chutiya|madarchod|behenchod|bhosdike|harami|kamina|gandu|randi)\b/i,
  /\b(kill yourself|kys|go die|i will kill you|bomb the|shoot you|murder you)\b/i,
  /\b(hate\s+(indians|australians|muslims|hindus|christians|blacks|whites))\b/i,
  /(idiot|stupid loser|trash human|scumbag|piece of crap)\s+(fan|you|everyone|player)/i,
];

/**
 * Calls configured LLM provider (Gemini, Groq, or OpenRouter) with a strict timeout.
 * Returns null cleanly if no key is configured or request fails.
 */
async function callLLM({ systemPrompt, userPrompt, temperature = 0.2, maxTokens = 220, timeoutMs = 6000 }) {
  const provider = getActiveAiProvider();
  if (provider.name === 'grounded-local') return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (provider.name === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        config.geminiModel
      )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature, maxOutputTokens: maxTokens },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return typeof text === 'string' && text.trim() ? text.trim() : null;
    }

    const endpoint =
      provider.name === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : 'https://openrouter.ai/api/v1/chat/completions';
    const apiKey = provider.name === 'groq' ? config.groqApiKey : config.openRouterApiKey;
    const model = provider.name === 'groq' ? config.groqModel : config.openRouterModel;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    return typeof text === 'string' && text.trim() ? text.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generates an instant grounded fallback commentary line from ball data ONLY.
 */
export function buildInstantCommentary(ball) {
  const { bowler, batsman, runsOffBat, extraType, extras, isWicket, wicketType, over, ballInOver } = ball;
  const tag = `${Math.max(0, over - 1)}.${ballInOver}`;

  if (isWicket) {
    const how =
      wicketType === 'lbw'
        ? 'trapped plumb in front'
        : wicketType === 'bowled'
          ? 'shatters the stumps'
          : wicketType === 'run out'
            ? 'direct hit! Caught short of the crease'
            : wicketType === 'stumped'
              ? 'beaten in flight and stumped'
              : 'edges it straight to the fielder';
    return `WICKET at ${tag}! ${bowler} removes ${batsman} — ${how}.`;
  }
  if (extraType === 'wide') {
    return `Wide ball from ${bowler} (${extras} extra${extras === 1 ? '' : 's'}). Extra run added to the total.`;
  }
  if (extraType === 'no-ball') {
    return `No-ball by ${bowler}! ${runsOffBat > 0 ? `${batsman} adds ${runsOffBat} off the bat plus 1 extra.` : '1 extra run conceded.'}`;
  }
  if (extraType === 'bye' || extraType === 'leg-bye') {
    return `${extras} ${extraType}${extras === 1 ? '' : 's'} taken off ${bowler}'s delivery by ${batsman}.`;
  }
  if (runsOffBat === 6) {
    return `SIX! ${batsman} launches ${bowler} cleanly over the rope for maximum runs!`;
  }
  if (runsOffBat === 4) {
    return `FOUR! ${batsman} finds the gap off ${bowler} and races it to the boundary.`;
  }
  if (runsOffBat === 0) {
    return `Dot ball — ${bowler} keeps ${batsman} quiet at ${tag}.`;
  }
  return `${runsOffBat} run${runsOffBat === 1 ? '' : 's'} — ${batsman} rotates the strike nicely off ${bowler}.`;
}

/**
 * M6(a): One-line AI commentary generated strictly from ball data ONLY.
 * Always called asynchronously AFTER the ball is stored and broadcast so it NEVER blocks live fan-out.
 */
export async function generateAiCommentary(ball, scoreboardSnapshot) {
  const provider = getActiveAiProvider();
  if (provider.name === 'grounded-local') {
    return { text: buildInstantCommentary(ball), aiGenerated: false };
  }

  const factLine = JSON.stringify({
    overBall: `${Math.max(0, ball.over - 1)}.${ball.ballInOver}`,
    batsman: ball.batsman,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    scoreAfterBall: `${scoreboardSnapshot.runs}/${scoreboardSnapshot.wickets}`,
  });

  const llmText = await callLLM({
    systemPrompt:
      'You are a crisp T20 cricket commentator. Write EXACTLY one lively sentence (max 22 words) describing ONLY the ball JSON provided. Never invent shot types, stadium weather, player career stats, or numbers not present in the JSON. No quotes, no hashtags.',
    userPrompt: `BALL_DATA: ${factLine}`,
    temperature: 0.45,
    maxTokens: 60,
    timeoutMs: 4500,
  });

  if (!llmText) {
    return { text: buildInstantCommentary(ball), aiGenerated: false };
  }

  const singleLine = llmText.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
  return { text: singleLine, aiGenerated: true };
}

/**
 * M5: AI moderation that blocks abusive chat messages (HTTP 422).
 * Runs fast deterministic safety rules first, then LLM moderation when available.
 */
export async function moderateChatMessage(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }

  // Fast deterministic safety check (always active, zero latency)
  for (const regex of ABUSIVE_PATTERNS) {
    if (regex.test(trimmed)) {
      return {
        allowed: false,
        reason: 'Message flagged for abusive, hateful, or threatening language.',
      };
    }
  }

  // Check excessive screaming/spam repetition
  if (/(.)\1{10,}/.test(trimmed)) {
    return { allowed: false, reason: 'Message flagged as repetitive spam.' };
  }

  const provider = getActiveAiProvider();
  if (provider.name === 'grounded-local') {
    return { allowed: true, reason: null };
  }

  const llmRes = await callLLM({
    systemPrompt:
      'You are a cricket fan chat moderator. Classify if the message contains abuse, hate speech, harassment, slurs, profanity, threats, or severe toxicity. Friendly sports banter ("great six", "bad bowling", "go India!") is ALLOWED. Respond ONLY with strict JSON: {"allowed": true|false, "reason": "short reason or null"}',
    userPrompt: `MESSAGE: ${JSON.stringify(trimmed)}`,
    temperature: 0,
    maxTokens: 60,
    timeoutMs: 3500,
  });

  if (!llmRes) {
    return { allowed: true, reason: null };
  }

  try {
    const jsonMatch = llmRes.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { allowed: true, reason: null };
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      allowed: Boolean(parsed.allowed),
      reason: parsed.allowed ? null : parsed.reason || 'Flagged by AI moderation.',
    };
  } catch {
    return { allowed: true, reason: null };
  }
}

/**
 * Extracts all numeric tokens from text to verify an LLM did not invent any statistic.
 */
function extractNumbers(str) {
  return (String(str).match(/\d+(?:\.\d+)?/g) || []).map((n) => Number(n));
}

function collectAllowedNumbers(factSheet) {
  const allowed = new Set([0, 1, 2, 3, 4, 5, 6, 10]);
  const raw = JSON.stringify(factSheet);
  for (const num of extractNumbers(raw)) {
    allowed.add(num);
  }
  return allowed;
}

/**
 * Checks whether an LLM response cites only numbers present in the authoritative fact sheet.
 */
export function hasHallucinatedNumbers(answerText, factSheet) {
  const allowed = collectAllowedNumbers(factSheet);
  const cited = extractNumbers(answerText);
  return cited.some((num) => !allowed.has(num));
}

/**
 * Deterministic grounded Q&A resolver — never invents stats, refuses unanswerable questions cleanly.
 */
export function answerDeterministically(question, facts) {
  const q = String(question || '').toLowerCase().trim();

  if (!q) {
    return {
      answer: 'Please ask a question about the current match (for example: "Who is the top scorer?" or "What is the current score?").',
      grounded: true,
      refused: false,
    };
  }

  // Explicitly refuse out-of-scope / unanswerable questions
  const outOfScope =
    /\b(weather|rain|temperature|humidity|pitch report|ticket|price|salary|net worth|wife|girlfriend|age|birthday|height|world cup 2011|ipl|next match|predict|who will win|odds|betting|stock|president|capital of|recipe|code|poem)\b/i;
  if (outOfScope.test(q) && !/\b(current score|top scorer|wickets|run rate)\b/i.test(q)) {
    return {
      answer: "I can't answer that from the stored match data. I only have live ball-by-ball statistics for this match.",
      grounded: true,
      refused: true,
    };
  }

  if (facts.totalBallsRecorded === 0) {
    return {
      answer: `No balls have been bowled yet in ${facts.matchTitle}. Ask again once the match is underway.`,
      grounded: true,
      refused: true,
    };
  }

  // Player-specific lookup
  const allPlayers = [
    ...facts.innings1.batting.map((b) => ({ type: 'bat', inn: 1, team: facts.innings1.team, data: b })),
    ...facts.innings2.batting.map((b) => ({ type: 'bat', inn: 2, team: facts.innings2.team, data: b })),
    ...facts.innings1.bowling.map((b) => ({ type: 'bowl', inn: 1, team: facts.innings1.team, data: b })),
    ...facts.innings2.bowling.map((b) => ({ type: 'bowl', inn: 2, team: facts.innings2.team, data: b })),
  ];

  // Top scorer / most runs
  if (/(top|highest|leading|best)\s+(scorer|run|bat)|who.*most runs|who.*scored.*most/i.test(q)) {
    const t = facts.topScorer;
    if (!t) {
      return { answer: 'No batter has recorded runs in the stored match data yet.', grounded: true, refused: false };
    }
    return {
      answer: `${t.name} (${t.team}) is the top scorer with ${t.runs} runs off ${t.balls} balls (${t.fours} fours, ${t.sixes} sixes, strike rate ${t.strikeRate}).`,
      grounded: true,
      refused: false,
    };
  }

  // Top wicket-taker / best bowler
  if (/(top|highest|leading|best)\s+(wicket|bowler)|who.*most wickets|who.*taken.*wickets/i.test(q)) {
    const w = facts.topWicketTaker;
    if (!w || w.wickets === 0) {
      return { answer: 'No wickets have fallen yet in the current match data.', grounded: true, refused: false };
    }
    return {
      answer: `${w.name} (${w.team}) leads the wicket-takers with ${w.wickets} wicket${w.wickets === 1 ? '' : 's'} for ${w.runs} runs in ${w.overs} overs (economy ${w.economy}).`,
      grounded: true,
      refused: false,
    };
  }

  // Check if user asked about a specific player by name or surname
  const matchedBat = allPlayers.find((p) => {
    if (p.type !== 'bat') return false;
    const parts = p.data.name.toLowerCase().split(' ');
    return q.includes(p.data.name.toLowerCase()) || parts.some((part) => part.length > 3 && q.includes(part));
  });
  const matchedBowl = allPlayers.find((p) => {
    if (p.type !== 'bowl') return false;
    const parts = p.data.name.toLowerCase().split(' ');
    return q.includes(p.data.name.toLowerCase()) || parts.some((part) => part.length > 3 && q.includes(part));
  });

  if (matchedBat && (q.includes('score') || q.includes('run') || q.includes('stat') || q.includes('how') || q.includes('did') || q.includes('bat') || !matchedBowl)) {
    const b = matchedBat.data;
    const status = b.out ? b.dismissal : 'not out';
    return {
      answer: `${b.name} (${matchedBat.team}, innings ${matchedBat.inn}) has scored ${b.runs} runs off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes, SR ${b.strikeRate}) — ${status}.`,
      grounded: true,
      refused: false,
    };
  }

  if (matchedBowl) {
    const b = matchedBowl.data;
    return {
      answer: `${b.name} (innings ${matchedBowl.inn}) has bowling figures of ${b.wickets}/${b.runs} in ${b.overs} overs (economy ${b.economy}).`,
      grounded: true,
      refused: false,
    };
  }

  // Boundaries: sixes / fours
  if (/\b(six|sixes|6s)\b/i.test(q)) {
    return {
      answer: `There have been ${facts.totalSixes} sixes in total so far (${facts.innings1.team}: ${facts.innings1.sixes}, ${facts.innings2.team}: ${facts.innings2.sixes}).`,
      grounded: true,
      refused: false,
    };
  }
  if (/\b(four|fours|4s|boundar)\b/i.test(q)) {
    return {
      answer: `Total boundaries so far: ${facts.totalFours} fours and ${facts.totalSixes} sixes.`,
      grounded: true,
      refused: false,
    };
  }

  // Extras
  if (/\b(extra|extras|wide|wides|no.?ball|bye|leg.?bye)\b/i.test(q)) {
    const inn = facts.currentInnings === 1 ? facts.innings1 : facts.innings2;
    return {
      answer: `Total extras in the match: ${facts.totalExtras}. Current innings (${inn.team}) extras: ${inn.extras.total} (wides: ${inn.extras.wides}, no-balls: ${inn.extras.noBalls}, byes: ${inn.extras.byes}, leg-byes: ${inn.extras.legByes}).`,
      grounded: true,
      refused: false,
    };
  }

  // Last ball
  if (/\b(last ball|previous ball|latest ball|just happened|recent ball)\b/i.test(q) && facts.lastBall) {
    const lb = facts.lastBall;
    return {
      answer: `Last delivery (seq ${lb.seq}, innings ${lb.innings}, over ${lb.over}.${lb.ballInOver}): ${lb.summary}.`,
      grounded: true,
      refused: false,
    };
  }

  // Target / required run rate / chase
  if (/\b(target|need|required|chase|rrr|remaining)\b/i.test(q)) {
    if (!facts.target) {
      return {
        answer: `Innings 1 is still in progress (${facts.battingTeam} ${facts.currentScore}), so no target has been set yet.`,
        grounded: true,
        refused: false,
      };
    }
    if (facts.status === 'completed') {
      return {
        answer: `The chase is complete. Target was ${facts.target}. Result: ${facts.resultText}.`,
        grounded: true,
        refused: false,
      };
    }
    return {
      answer: `Target is ${facts.target}. ${facts.battingTeam} need ${facts.runsNeeded} more runs from ${facts.ballsRemaining} balls (required run rate: ${facts.requiredRunRate}).`,
      grounded: true,
      refused: false,
    };
  }

  // Run rate
  if (/\b(run rate|crr|scoring rate)\b/i.test(q)) {
    return {
      answer: `${facts.battingTeam}'s current run rate is ${facts.runRate} (${facts.currentScore}).`,
      grounded: true,
      refused: false,
    };
  }

  // Partnership
  if (/\bpartnership\b/i.test(q)) {
    return {
      answer: `Current partnership for ${facts.battingTeam}: ${facts.partnership.runs} runs off ${facts.partnership.balls} balls.`,
      grounded: true,
      refused: false,
    };
  }

  // Specific over lookup
  const overMatch = q.match(/over\s+(\d+)/i);
  if (overMatch) {
    const overNum = Number.parseInt(overMatch[1], 10);
    const innNum = /innings\s*1|first innings|1st/i.test(q) ? 1 : /innings\s*2|second innings|2nd/i.test(q) ? 2 : facts.currentInnings;
    const inn = innNum === 1 ? facts.innings1 : facts.innings2;
    const ov = inn.oversSummary.find((o) => o.over === overNum);
    if (!ov) {
      return {
        answer: `Over ${overNum} of innings ${innNum} has not been bowled yet in the stored match data.`,
        grounded: true,
        refused: true,
      };
    }
    return {
      answer: `Innings ${innNum}, Over ${ov.over} (${ov.bowler}): ${ov.runs} runs, ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'} — [${ov.balls.join(', ')}].`,
      grounded: true,
      refused: false,
    };
  }

  // Wickets / fall of wickets
  if (/\b(wicket|wickets|out|dismiss)\b/i.test(q)) {
    const inn = facts.currentInnings === 1 ? facts.innings1 : facts.innings2;
    if (inn.fallOfWickets.length === 0) {
      return { answer: `No wickets have fallen yet in innings ${facts.currentInnings} (${inn.team} ${inn.runs}/${inn.wickets}).`, grounded: true, refused: false };
    }
    const list = inn.fallOfWickets
      .map((f) => `${f.wicket}-${f.runs} (${f.batsman}, ${f.overs} ov)`)
      .join(', ');
    return {
      answer: `${inn.team} have lost ${inn.wickets} wicket${inn.wickets === 1 ? '' : 's'}. Fall of wickets: ${list}.`,
      grounded: true,
      refused: false,
    };
  }

  // Toss / venue / teams / result / score
  if (/\btoss\b/i.test(q)) {
    return { answer: `Toss: ${facts.toss}.`, grounded: true, refused: false };
  }
  if (/\b(venue|stadium|where|ground)\b/i.test(q)) {
    return { answer: `Venue: ${facts.venue}.`, grounded: true, refused: false };
  }
  if (/\b(score|status|winning|result|summary|how is)\b/i.test(q)) {
    if (facts.status === 'completed') {
      return {
        answer: `Match finished: ${facts.resultText}. ${facts.innings1.team}: ${facts.innings1.runs}/${facts.innings1.wickets} (${facts.innings1.overs}), ${facts.innings2.team}: ${facts.innings2.runs}/${facts.innings2.wickets} (${facts.innings2.overs}).`,
        grounded: true,
        refused: false,
      };
    }
    const extra = facts.target
      ? ` Target: ${facts.target}, need ${facts.runsNeeded} off ${facts.ballsRemaining} balls (RRR ${facts.requiredRunRate}).`
      : '';
    return {
      answer: `${facts.battingTeam} are ${facts.currentScore} (CRR ${facts.runRate}).${extra}`,
      grounded: true,
      refused: false,
    };
  }

  // Safe refusal for anything the stored match data cannot reliably answer
  return {
    answer:
      "I can't answer that from the stored match data. Try asking about the current score, top scorer, top wicket-taker, boundaries, extras, run rate, target, partnership, or a specific over.",
    grounded: true,
    refused: true,
  };
}

/**
 * M6(b): Grounded "Ask the match" endpoint logic.
 * - Uses LLM only if configured, strictly constrained to MATCH_DATA JSON.
 * - Verifies cited numbers with numeric guardrail against the fact sheet; falls back if hallucinated.
 */
export async function askMatch(question, matchState, cycleBalls) {
  const facts = buildGroundingFactSheet(matchState, cycleBalls);
  const provider = getActiveAiProvider();

  if (provider.name !== 'grounded-local') {
    const llmAnswer = await callLLM({
      systemPrompt:
        'You are a strictly factual cricket match assistant for Krikbuzz Live. Answer the user question using ONLY the exact data inside MATCH_DATA JSON. NEVER invent, guess, estimate, or calculate numbers that are not explicitly in MATCH_DATA. If the data cannot answer the question (e.g. weather, predictions, personal life, other matches, future outcomes), refuse politely saying: "I cannot answer that from the stored match data." Keep answers concise (1-2 sentences).',
      userPrompt: `MATCH_DATA:\n${JSON.stringify(facts)}\n\nQUESTION: ${question}`,
      temperature: 0,
      maxTokens: 160,
      timeoutMs: 6000,
    });

    if (llmAnswer && !hasHallucinatedNumbers(llmAnswer, facts)) {
      return {
        answer: llmAnswer,
        grounded: true,
        provider: provider.name,
        refused: /cannot answer|can't answer|not available|no data/i.test(llmAnswer),
      };
    }
  }

  const fallback = answerDeterministically(question, facts);
  return {
    ...fallback,
    provider: 'grounded-local',
  };
}

/**
 * G2: Generates an AI innings summary with 3 highlights when an innings concludes.
 */
export async function generateInningsSummary(inningsStats, inningsNumber, target) {
  const topBat = [...inningsStats.battingTable].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowl = [...inningsStats.bowlingTable].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bestOver = [...inningsStats.oversSummary].sort((a, b) => b.runs - a.runs)[0];

  const fallbackHighlights = [
    topBat
      ? `${topBat.name} led the batting with ${topBat.runs} off ${topBat.balls} balls (${topBat.fours}×4, ${topBat.sixes}×6).`
      : `${inningsStats.battingTeamName} posted ${inningsStats.runs}/${inningsStats.wickets} in ${inningsStats.overs} overs.`,
    topBowl && topBowl.wickets > 0
      ? `${topBowl.name} starred with the ball, taking ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs.`
      : `${inningsStats.fours} fours and ${inningsStats.sixes} sixes powered a run rate of ${inningsStats.runRate}.`,
    bestOver
      ? `Momentum peaked in over ${bestOver.over}, which yielded ${bestOver.runs} runs.`
      : inningsNumber === 1 && target
        ? `Target set at ${target} runs for the chase.`
        : `Extras contributed ${inningsStats.extras.total} runs to the total.`,
  ];

  const fallbackHeadline =
    inningsNumber === 1
      ? `${inningsStats.battingTeamName} finish on ${inningsStats.runs}/${inningsStats.wickets} (${inningsStats.overs} ov)`
      : `${inningsStats.battingTeamName} end chase at ${inningsStats.runs}/${inningsStats.wickets} (${inningsStats.overs} ov)`;

  const provider = getActiveAiProvider();
  if (provider.name === 'grounded-local') {
    return { headline: fallbackHeadline, highlights: fallbackHighlights };
  }

  const compactData = {
    innings: inningsNumber,
    battingTeam: inningsStats.battingTeamName,
    runs: inningsStats.runs,
    wickets: inningsStats.wickets,
    overs: inningsStats.overs,
    runRate: inningsStats.runRate,
    fours: inningsStats.fours,
    sixes: inningsStats.sixes,
    target,
    topBat,
    topBowl,
    bestOver: bestOver ? { over: bestOver.over, runs: bestOver.runs } : null,
  };

  const llmText = await callLLM({
    systemPrompt:
      'Summarize this cricket innings strictly from the JSON facts. Return ONLY valid JSON: {"headline": "...", "highlights": ["...", "...", "..."]} with exactly 3 short highlight bullets (max 18 words each). Never invent any number.',
    userPrompt: JSON.stringify(compactData),
    temperature: 0.2,
    maxTokens: 200,
    timeoutMs: 5000,
  });

  if (!llmText) {
    return { headline: fallbackHeadline, highlights: fallbackHighlights };
  }

  try {
    const match = llmText.match(/\{[\s\S]*\}/);
    if (!match) return { headline: fallbackHeadline, highlights: fallbackHighlights };
    const parsed = JSON.parse(match[0]);
    if (
      typeof parsed.headline === 'string' &&
      Array.isArray(parsed.highlights) &&
      parsed.highlights.length === 3
    ) {
      return {
        headline: parsed.headline.trim(),
        highlights: parsed.highlights.map((h) => String(h).trim()),
      };
    }
  } catch {
    // Fall back safely
  }

  return { headline: fallbackHeadline, highlights: fallbackHighlights };
}
