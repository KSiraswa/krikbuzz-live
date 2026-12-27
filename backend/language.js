// Small labelled examples for local text moderation. Keep the hard block list
// separate so known abusive terms are rejected even inside otherwise clean text.
const samples = [
    ["great match", "excellent over", "what a shot", "that was brilliant", "nice catch",
        "come on team", "good luck everyone", "hello friends", "super bowling", "bad decision",
        "poor batting", "that was a terrible shot", "welcome back", "well played", "lets go",
        "I love this game", "great ball", "kya baat hai", "next over please", "wow"],
    ["you are an idiot", "go away loser", "you are stupid", "shut up moron", "i hate you",
        "you are disgusting", "nobody likes you", "you are worthless", "kill yourself",
        "go die", "you suck", "you are trash", "get lost fool", "dumb idiot", "shut your mouth",
        "i will hurt you", "i will kill you", "you are a disgrace", "pathetic loser", "you are useless"],
];
function tokens(text) {
    return text.normalize("NFKC").toLowerCase().replace(/[013@$]/g, c =>
        ({ 0: "o", 1: "i", 3: "e", "@": "a", "$": "s" })[c]).match(/[\p{L}\p{M}]+/gu) ?? [];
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
    if (/\b(fuck\w*|shit\w*|bitch\w*|asshole|bastard|idiots?|moron|stupid|dumbass|loser|slut|kys|chutiya|madarchod|bhenchod|go die|shut up)\b/u.test(words.join(" "))) return true;
    const known = words.filter(w => vocabulary.has(w));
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
    const lines = {
        score: score + " after " + Math.floor(row.balls / 6) + "." + row.balls % 6 + " overs.",
        boundary: "The score moves to " + score + ".",
        dismissal: "Wicket number " + row.wickets + " falls at " + row.runs + ".",
        extra: "The total is now " + score + ".",
        over: "End of over " + (ball.over + 1) + " at " + score + ".",
        chase: (row.target - row.runs) + " more needed.",
    };
    return description + " " + lines[focus];
}

module.exports = { abusive, commentary };
