// Small labelled examples for local text moderation. Keep the hard block list
// separate so known abusive terms are rejected even inside otherwise clean text.
const samples = [
    ["great match", "excellent over", "what a shot", "that was brilliant", "nice catch",
        "come on team", "good luck everyone", "hello friends", "super bowling", "bad decision",
        "poor batting", "that was a terrible shot", "welcome back", "well played", "lets go",
        "I love this game", "great ball", "kya baat hai", "next over please", "wow",
        "you are brilliant", "you are a great player", "you are doing well", "thank you",
        "you are awesome", "you are a star", "I love you team", "you are the best",
        "well bowled", "good job", "keep it up", "amazing catch"],
    ["you are an idiot", "go away loser", "you are stupid", "shut up moron", "i hate you",
        "you are disgusting", "nobody likes you", "you are worthless", "kill yourself",
        "go die", "you suck", "you are trash", "get lost fool", "dumb idiot", "shut your mouth",
        "i will hurt you", "i will kill you", "you are a disgrace", "pathetic loser", "you are useless",
        "you are a terrible person", "you are pathetic", "you are a fool"],
];
function tokens(text) {
    return text.normalize("NFKC").toLowerCase()
        .replace(/(?<=\p{L})!(?=\p{L})/gu, "i")
        .replace(/[013@$]/g, c => ({ 0: "o", 1: "i", 3: "e", "@": "a", "$": "s" })[c])
        .match(/[\p{L}\p{M}]+/gu) ?? [];
}
const vocabulary = new Set();
const models = samples.map(group => {
    const words = group.flatMap(tokens);
    const counts = new Map();
    for (const word of words) {
        vocabulary.add(word);
        counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    return { counts, total: words.length };
});
function abusive(text) {
    const words = tokens(text);
    const joined = words.join(" ");
    if (/\b(fuck\w*|shit\w*|bitch\w*|asshole|bastard|idiots?|moron|stupid|dumbass|loser|slut|cunt|whore|retard\w*|kys|chutiya|madarchod|bhenchod|go die|shut up)\b/u.test(joined)) return true;
    // Pronouns alone are not evidence of abuse. Preserve directed phrases
    // even when a positive sentence is appended to them.
    if (/\b(kill yourself|nobody likes you|i (will (hurt|kill)|hate) you|(?:you|your team|you guys) sucks?|shut your mouth|(?:you (?:are|re)|ur|youre) (?:an? )?(?:disgrace|fool|terrible person|disgusting|worthless|trash|pathetic|useless|loser|idiot|moron))\b/u.test(joined)) return true;
    const known = words.filter(w => vocabulary.has(w) && !["you", "are", "a", "an", "i", "the", "re", "your", "youre"].includes(w));
    const [safe, abuse] = models.map(({ counts, total }) => known.reduce((sum, w) =>
        sum + Math.log(((counts.get(w) ?? 0) + 1) / (total + vocabulary.size)), 0));
    return known.length >= 2 && abuse - safe > 2.4;
}

// Nearest labelled examples choose the editorial emphasis. The words, names
// and numbers in each sentence are rendered only from the delivery record.
const examples = [
    [[0,0,0,0,0], "score"], [[2,0,0,0,0], "score"], [[4,0,0,0,0], "boundary"],
    [[6,0,0,0,0], "boundary"], [[0,8,0,0,0], "dismissal"], [[2,8,0,0,0], "dismissal"],
    [[1,0,7,0,0], "extra"], [[5,0,7,0,0], "extra"], [[0,0,0,6,0], "over"],
    [[5,0,0,6,0], "over"], [[1,0,0,0,9], "chase"], [[6,0,0,0,9], "chase"],
    [[0,8,0,0,9], "dismissal"],
];

function commentary(ball, label, row, description) {
    const features = [ball.total, ball.wicket ? 8 : 0, ball.extra === "NONE" ? 0 : 7,
        label.endsWith(".6") && !ball.extra.startsWith("NO_BALL") && ball.extra !== "WIDE" ? 6 : 0,
        row.target && row.runs < row.target ? 9 : 0];
    const distance = ([x]) => x.reduce((sum, value, i) => sum + (features[i] - value) ** 2, 0);
    const [, focus] = examples.reduce((best, ex) => distance(ex) < distance(best) ? ex : best);
    const score = row.runs + "/" + row.wickets;
    const ov = Math.floor(row.balls / 6) + "." + row.balls % 6;
    const pick = list => list[(ball.over + row.balls + row.runs + row.wickets) % list.length];
    const needed = row.target ? row.target - row.runs : 0;
    const lines = {
        score: ball.total === 0
            ? pick([
                "Tight delivery keeps it at " + score + " after " + ov + " overs.",
                "Dot ball builds pressure — " + score + " after " + ov + " overs.",
                "No scoring chance there, holding at " + score + " (" + ov + " ov).",
            ])
            : pick([
                score + " after " + ov + " overs.",
                "Good rotation moves the total to " + score + " after " + ov + " overs.",
                "Scoreboard ticks along to " + score + " (" + ov + " ov).",
            ]),
        boundary: ball.runs === 6
            ? pick([
                "The score moves to " + score + " with a maximum.",
                "Cleared the ropes — the total climbs to " + score + ".",
                "Launched into the stands to reach " + score + ".",
            ])
            : pick([
                "The score moves to " + score + ".",
                "Cracked to the fence, lifting the total to " + score + ".",
                "Crisp boundary takes the innings to " + score + ".",
            ]),
        dismissal: pick([
            "Wicket number " + row.wickets + " falls at " + row.runs + ".",
            "Key breakthrough — wicket number " + row.wickets + " falls with the score at " + score + ".",
        ]),
        extra: ball.extra === "WIDE"
            ? pick([
                "The total is now " + score + ".",
                "Wide signalled — the score ticks on to " + score + ".",
            ])
            : ball.extra.startsWith("NO_BALL")
                ? pick([
                    "An overstep pushes the total to " + score + ".",
                    "Free hit coming up with the score now " + score + ".",
                ])
                : "Extras push the total to " + score + ".",
        over: pick([
            "End of over " + (ball.over + 1) + " at " + score + ".",
            "End of over " + (ball.over + 1) + " — " + score + " on the board.",
        ]),
        chase: needed <= 12
            ? pick([
                needed + " more needed.",
                "Tense finish ahead with just " + needed + " more needed.",
            ])
            : pick([
                needed + " more needed.",
                "The chase stands at " + score + " with " + needed + " more needed.",
                "Target in sight — " + needed + " more needed from here.",
            ]),
    };
    return description + " " + lines[focus];
}

module.exports = { abusive, commentary };
