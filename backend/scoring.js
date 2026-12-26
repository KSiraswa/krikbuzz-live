const { requireValue, RequestError } = require("./cricket-validation");

function check(condition, message) {
    if (!condition) throw new RequestError(409, message);
}

function team(state, key) {
    return state.teams.find(t => t.id === key);
}

function eligible(state, teamId, playerId) {
    return team(state, teamId).players.some(p => p.id === playerId);
}

function newBatter() {
    return { runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
}

function openInnings(state, battingTeamId, picks, target = null) {
    const bowlingTeamId = state.teams.find(t => t.id !== battingTeamId).id;
    const { strikerId, nonStrikerId, bowlerId } = picks;
    requireValue(eligible(state, battingTeamId, strikerId) && eligible(state, battingTeamId, nonStrikerId)
        && strikerId !== nonStrikerId, "Select two different batters from the batting XI.");
    requireValue(eligible(state, bowlingTeamId, bowlerId), "Select a bowler from the fielding XI.");
    state.innings.push({
        number: state.innings.length + 1, battingTeamId, bowlingTeamId, target,
        strikerId, nonStrikerId, bowlerId, lastBowlerId: null, runs: 0, wickets: 0, balls: 0,
        freeHit: false, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
        batters: { [strikerId]: newBatter(), [nonStrikerId]: newBatter() },
        bowlers: {}, recent: [], end: null,
    });
    state.status = "LIVE";
    state.undoVersion = null;
    state.followOnAvailable = false;
}

function startScore(match, members) {
    check(match.setup.stage === "READY", "Prepare the playing XIs, toss and opening innings first.");
    const state = {
        format: match.format, overLimit: match.setup.overLimit,
        teams: [match.homeTeam, match.awayTeam].map(({ id, name, code }) => ({
            id, name, code,
            players: members.filter(m => m.teamId === id).map(m => ({ id: m.playerId, name: m.player.name })),
        })),
        innings: [], result: null,
    };
    openInnings(state, match.setup.opening.battingTeamId, match.setup.opening);
    return state;
}

function total(state, teamId) {
    return state.innings.reduce((n, row) => n + (row.battingTeamId === teamId ? row.runs : 0), 0);
}

function finish(state, result) {
    state.status = "FINISHED";
    state.result = result;
}

function closeInnings(state, reason) {
    const row = state.innings.at(-1);
    row.end = reason;
    const batting = team(state, row.battingTeamId);
    const bowling = team(state, row.bowlingTeamId);
    const margin = total(state, batting.id) - total(state, bowling.id);
    if (row.target !== null) {
        if (margin === 0) return finish(state, "Match tied");
        const amount = margin > 0 ? 10 - row.wickets : -margin;
        const unit = margin > 0 ? "wicket" : "run";
        return finish(state, (margin > 0 ? batting.name : bowling.name) + " won by " +
            amount + " " + unit + (amount === 1 ? "" : "s"));
    }
    if (row.number === 3 && margin < 0) {
        return finish(state, bowling.name + " won by an innings and " + -margin + (margin === -1 ? " run" : " runs"));
    }
    state.status = "BREAK";
    state.followOnAvailable = state.format === "TEST" && row.number === 2 && margin <= -200;
}

function rotate(row) {
    [row.strikerId, row.nonStrikerId] = [row.nonStrikerId, row.strikerId];
}

function scoreBall(state, row, action) {
    check(row.strikerId && row.nonStrikerId && row.bowlerId, "Choose the next batter or bowler first.");
    const { runs, extra = "NONE", wicket = null, dismissedId = null, crossed = false } = action;
    requireValue(Number.isInteger(runs) && runs >= 0 && runs <= 6, "Runs must be between 0 and 6.");
    requireValue(["NONE", "WIDE", "NO_BALL", "BYE", "LEG_BYE", "NO_BALL_BYE", "NO_BALL_LEG_BYE"].includes(extra),
        "Invalid extra.");
    const wide = extra === "WIDE";
    const noBall = extra.startsWith("NO_BALL");
    const legal = !wide && !noBall;
    const bye = extra.endsWith("BYE");
    requireValue(!bye || runs > 0, "Enter the number of byes.");
    const penalty = legal ? 0 : 1;
    const batterRuns = wide || bye ? 0 : runs;
    const runOut = wicket === "RUN_OUT";
    const out = dismissedId ?? row.strikerId;
    requireValue(typeof crossed === "boolean" && (!crossed || runOut), "Only a run out can include a crossing.");
    if (wicket !== null) {
        requireValue(["BOWLED", "CAUGHT", "LBW", "STUMPED", "HIT_WICKET", "RUN_OUT"].includes(wicket),
            "Invalid dismissal.");
        requireValue([row.strikerId, row.nonStrikerId].includes(out), "Choose a batter at the crease.");
        if (!runOut) {
            requireValue(out === row.strikerId && !runs && !noBall && !row.freeHit &&
                (!wide || ["STUMPED", "HIT_WICKET"].includes(wicket)), "Dismissal not available on this ball.");
        }
        requireValue(!row.target || row.runs + penalty + runs < row.target, "The winning run ends the match.");
    } else requireValue(dismissedId === null, "Choose a dismissal first.");
    requireValue(!(penalty && row.target === row.runs + 1 && runs > 0), "The penalty alone wins the match.");

    const striker = row.batters[row.strikerId];
    const bowler = row.bowlers[row.bowlerId] ??= { balls: 0, runs: 0, wickets: 0 };
    const event = { runs, extra, wicket, total: runs + penalty, strikerId: row.strikerId,
        bowlerId: row.bowlerId, dismissedId: wicket ? out : null, over: Math.floor(row.balls / 6) };
    row.recent = [...row.recent.slice(-11), event];
    row.runs += event.total;
    if (wide) row.extras.wides += event.total;
    if (noBall) row.extras.noBalls++;
    if (bye) row.extras[extra.includes("LEG") ? "legByes" : "byes"] += runs;
    if (!wide) striker.balls++;
    striker.runs += batterRuns;
    if (batterRuns === 4) striker.fours++;
    if (batterRuns === 6) striker.sixes++;
    bowler.runs += bye ? penalty : event.total;
    if (legal) {
        row.balls++;
        bowler.balls++;
    }
    if (state.format !== "TEST") row.freeHit = noBall || (wide && row.freeHit);
    if (wicket) {
        row.wickets++;
        row.batters[out].out = wicket;
        if (!runOut) bowler.wickets++;
        if (out === row.strikerId) row.strikerId = null;
        else row.nonStrikerId = null;
    }
    // Automatic penalties do not change ends. A run-out may occur after crossing.
    if ((runs + Number(crossed)) % 2) rotate(row);
    if (row.target && row.runs >= row.target) return closeInnings(state, "Target reached");
    if (row.wickets === 10) return closeInnings(state, "All out");
    if (state.overLimit && row.balls === state.overLimit * 6) return closeInnings(state, "Overs complete");
    if (legal && row.balls % 6 === 0) {
        rotate(row);
        row.lastBowlerId = row.bowlerId;
        row.bowlerId = null;
    }
}

function advanceScore(previous, action, version) {
    const state = structuredClone(previous);
    const row = state.innings.at(-1);
    check(state.status !== "FINISHED", "The match has ended.");
    if (action.type === "ABANDON" || action.type === "DRAW") {
        requireValue(action.type !== "DRAW" || state.format === "TEST", "Only Tests can end in a draw.");
        state.undoVersion = version;
        finish(state, action.type === "DRAW" ? "Match drawn" : "No result");
    } else if (action.type === "NEXT_INNINGS") {
        check(state.status === "BREAK", "The innings is still in progress.");
        requireValue(action.followOn === undefined || typeof action.followOn === "boolean", "Invalid follow-on choice.");
        requireValue(!action.followOn || state.followOnAvailable, "Follow-on is unavailable.");
        const batting = action.followOn ? row.battingTeamId : row.bowlingTeamId;
        const bowling = action.followOn ? row.bowlingTeamId : row.battingTeamId;
        const final = state.format !== "TEST" || row.number === 3;
        openInnings(state, batting, action, final ? total(state, bowling) - total(state, batting) + 1 : null);
    } else {
        check(state.status === "LIVE", "Start the next innings first.");
        switch (action.type) {
        case "BALL":
            state.undoVersion = version;
            scoreBall(state, row, action);
            break;
        case "BATTER":
            check(!row.strikerId || !row.nonStrikerId, "Both batters are already selected.");
            requireValue(eligible(state, row.battingTeamId, action.playerId) && !row.batters[action.playerId],
                "Choose a batter who has not batted this innings.");
            row.batters[action.playerId] = newBatter();
            if (!row.strikerId) row.strikerId = action.playerId;
            else row.nonStrikerId = action.playerId;
            break;
        case "BOWLER":
            check(!row.bowlerId, "The over is still in progress.");
            requireValue(eligible(state, row.bowlingTeamId, action.playerId) && action.playerId !== row.lastBowlerId,
                "Choose a different bowler from the fielding XI.");
            requireValue(!state.overLimit || (row.bowlers[action.playerId]?.balls ?? 0) < state.overLimit * 6 / 5,
                "This bowler has reached the innings limit.");
            row.bowlerId = action.playerId;
            break;
        case "DECLARE":
            requireValue(state.format === "TEST", "Only Tests can be declared.");
            state.undoVersion = version;
            closeInnings(state, "Declared");
            break;
        default:
            requireValue(false, "Unknown scoring action.");
        }
    }
    return state;
}

module.exports = { startScore, advanceScore };
