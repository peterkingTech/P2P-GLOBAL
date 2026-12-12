// Owner 2026-12-12: "cut it down … remove the answered, just leave the testimony wall" — the Prayer page keeps
// Begin with Jesus, Pray the Word (+ What are you carrying? + Prayer Paths), My Prayers (journal + confessions),
// the Testimony Wall and the Prayer Wall. Nothing is deleted: the removed screens still exist, data is untouched.
// Run: node tests/prayerSimplified.test.mjs
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (f) => readFileSync(path.join(root, f), "utf8").replace(/\r\n/g, "\n");
let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log(`FAIL ${n}`); } };

const home = src("components/more/PrayerHome.tsx");
// Code only (comments describe what was removed, by name).
const code = home.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
// Kept
ok("Begin with Jesus kept as one quiet line (redesign 2026-12-12: inside A Moment with God)", home.includes('"/prayer/sinners-prayer"') && home.includes("prayer.v2.beginWithJesus"));
ok("Pray the Word on the page; What Are You Carrying? + Prayer Paths inside Pray the Word", home.includes('"/prayer/pray-the-word"') && ["/prayer/discover", "/prayer/paths"].every((r) => src("app/prayer/pray-the-word/index.tsx").includes(`"${r}"`)));
ok("My Prayers (journal + confessions) and the Testimony Wall", home.includes('"/prayer/journal"') && home.includes("My Prayers") && home.includes('"/prayer/testimony/feed"') && home.includes("Testimony Wall"));
ok("Pray Together: Global / My Peer Groups, I'm praying, encouragement + report on the request", home.includes("prayer.v2.togetherTitle") && home.includes('"peer"') && home.includes("setPraying(") && src("app/prayer/request/[id].tsx").includes("reportContent") && src("app/prayer/request/new.tsx").includes("prayer.v2.postAnonymously"));
// Removed from the page
for (const r of ["/prayer/pray-with-me", "/prayer/availability", "/prayer/requests", "/prayer/my-prayer", "/prayer/library", "/prayer/invitation", "/prayer/gathering", "/prayer/build-confession"])
  ok(`page no longer links ${r}`, !home.includes(`"${r}`));
ok("no Pray Now / Upcoming Prayer / availability calls", !/getAvailableNow|getMyGatherings|getMyInvitations|Pray Now|Upcoming Prayer/.test(code));
ok("no written-prayer library", !/p2p_prayer_library|LIBRARY_CATEGORIES|Prayer Library/.test(home));
ok("no 'Most engaged' sort — newest first (server orders by created_at desc)", !/engaged/.test(code) && /order by p.created_at desc/.test(readFileSync(path.join(root, "..", "..", "migrations/272_prayer_requests_visibility.sql"), "utf8")));
ok("no 'mark as answered' anywhere; new requests are requests (testimonies go to the Testimony Wall)", !/markPostAnswered|markAnswered|onAnswer|onTestify/.test(home + src("app/prayer/request/[id].tsx")) && src("lib/prayerRequestsApi.ts").includes('post_type: "request"'));

const journal = src("app/prayer/journal.tsx");
ok("My Prayers screen: Journal + Confessions tabs", journal.includes("My Prayers") && journal.includes('["journal", "Journal"') && journal.includes('["confessions", "Confessions"') && journal.includes('"/prayer/build-confession"'));
ok("journal: no answered filter, no Mark as Answered, no answered archive", !/Mark as Answered|answeredArchive|"unanswered"|markAnswered/.test(journal) && !journal.includes('"answered", "no_longer_needed"'));
ok("journal: notes already written stay visible", journal.includes("e.answerNotes ? <Text"));
ok("journal: back arrow follows the theme (was white on light themes)", !journal.includes('color="#fff"'));
ok("journal: no link into removed scheduling", !journal.includes("/prayer/pray-with-me"));

const ptw = src("app/prayer/pray-the-word/index.tsx");
ok("Pray the Word: What are you carrying? + Prayer Paths; no saved/recent library", ptw.includes('"/prayer/discover"') && ptw.includes('"/prayer/paths"') && !ptw.includes('"/prayer/library"'));
ok("topic + path + testimony screens: no Pray With Me / Save buttons into hidden places",
  !src("app/prayer/pray-the-word/[slug].tsx").includes("/prayer/pray-with-me") && !src("app/prayer/pray-the-word/[slug].tsx").includes('"Save Scripture"')
  && !src("app/prayer/paths/[slug].tsx").includes("/prayer/pray-with-me") && !src("app/prayer/paths/[slug].tsx").includes('"Save Path"')
  && !src("app/prayer/testimony/[id].tsx").includes("/prayer/pray-with-me"));
ok("Testimony Wall left as it is", src("app/prayer/testimony/feed.tsx").includes('"/prayer/testimony/record"'));
ok("nothing deleted: the removed screens still exist (links from other places and notifications keep working)",
  ["availability", "pray-with-me", "requests", "my-prayer", "library/index", "invitation/[id]", "gathering/[id]", "build-confession"].every((f) => existsSync(path.join(root, `app/prayer/${f}.tsx`))));

console.log(`prayerSimplified: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
