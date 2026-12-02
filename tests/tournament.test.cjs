// Tournament module tests (Node)
const path = require('path');
let store = {};
global.localStorage = {
  getItem: (k) => (store[k] !== undefined ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};
global.crypto = require('crypto');

const admin = { id: 'admin', name: 'ผู้ดูแล', role: 'admin' };
const me = { id: 'user-a', name: 'แอ้ม', level: 'B' };
const u2 = { id: 'user-b', name: 'ปอนด์', level: 'C' };
const u3 = { id: 'user-c', name: 'เจมส์', level: 'B+' };
const u4 = { id: 'user-d', name: 'แนน', level: 'A' };
const pB2 = { id: 'user-pb2', name: 'เพชร', level: 'B' };
const pC2 = { id: 'user-pc2', name: 'ครีม', level: 'C' };
const pCancel = { id: 'user-x', name: 'จ๊อบ', level: 'C' };

function session(user) { store['smashup_session_v1'] = JSON.stringify(user); }
function noSession() { delete store['smashup_session_v1']; }

const T = require(path.join(__dirname, '..', 'shared', 'tournament.js'));
let pass = 0, fail = 0;
function assert(name, cond) { if (cond) { pass++; console.log('PASS: ' + name); } else { fail++; console.log('FAIL: ' + name); } }
function expectReject(name, fn, re) {
  let err = '';
  try { fn(); } catch (e) { err = e.message; }
  if (re instanceof RegExp) assert(name, re.test(err)); else assert(name, err.length > 0);
}
// Play every pending two-player match (winner = side 1) until the bracket finishes.
function playAll(tid, key) {
  let rounds = T.getById(tid).brackets[key];
  let guard = 0;
  while (guard++ < 200) {
    const pending = rounds.find(r => r.matches.find(m => !m.winnerSlot && m.player1 && m.player2));
    if (!pending) return rounds;
    const m = pending.matches.find(x => !x.winnerSlot && x.player1 && x.player2);
    T.setWinner(tid, key, m.round, m.position, 1, '21-10', admin);
    rounds = T.getById(tid).brackets[key];
  }
  return rounds;
}

// ============================================================
// Access control: only the organiser (admin) may manage tournaments.
// ============================================================
noSession();
expectReject('create requires login', () => T.create({ name: 'X', event: 'SMASHUP CHAMPIONSHIP #1' }), /เข้าสู่ระบบ/);
session(me);
expectReject('create with player session rejected', () => T.create({ name: 'X', event: 'SMASHUP CHAMPIONSHIP #1' }, me), /เฉพาะผู้ดูแล/);
session(admin);

// ============================================================
// Main flow: finishing one bracket must NOT close the tournament.
// ============================================================
const t1 = T.create({ name: 'SMASHUP TEST CHAMP', event: 'SMASHUP CHAMPIONSHIP #1' }, admin);
assert('admin create returns tournament', t1 && t1.id && t1.status === 'registration');
assert('create assigns name', t1.name === 'SMASHUP TEST CHAMP');
assert('create assigns categories', t1.categories.includes('ชายเดี่ยว'));

session(me);
expectReject('create blocked for open slot by player session', () => T.create({ name: 'dup', event: 'OPEN DOUBLES DAY' }, me), /เฉพาะผู้ดูแล/);
session(admin);

// Register players: 2 of level B and 2 of level C (for two brackets on one event), plus a cancellable one.
const r1 = T.register(t1.id, { category: 'ชายเดี่ยว', level: 'B' }, me);
assert('register creates reg', r1 && r1.userId === 'user-a' && r1.status === 'registered');
const r2 = T.register(t1.id, { category: 'ชายเดี่ยว', level: 'C' }, u2);
const rb2 = T.register(t1.id, { category: 'ชายเดี่ยว', level: 'B' }, pB2);
const rc2 = T.register(t1.id, { category: 'ชายเดี่ยว', level: 'C' }, pC2);
const rx = T.register(t1.id, { category: 'ชายเดี่ยว', level: 'C' }, pCancel);
const fresh = T.getById(t1.id);
assert('5 registrations count', fresh.registrations.filter(r => r.category === 'ชายเดี่ยว' && r.status !== 'cancelled').length === 5);

try { T.register(t1.id, { category: 'ชายเดี่ยว', level: 'B' }, me); assert('duplicate reg blocked', false); } catch { assert('duplicate reg blocked', true); }
try { T.register('nonexistent', { category: 'ชายเดี่ยว' }, me); assert('unknown tournament blocked', false); } catch { assert('unknown tournament blocked', true); }

// Cancel registration
const cancelled = T.cancelRegistration(t1.id, rx.id, pCancel);
assert('cancel sets status', cancelled.status === 'cancelled');
assert('cancel reduces active count', T.getById(t1.id).registrations.filter(r => r.category === 'ชายเดี่ยว' && r.status !== 'cancelled').length === 4);

// Admin permission is enforced for bracket building too.
session(me);
expectReject('buildBracket with player session rejected', () => T.buildBracket(t1.id, 'ชายเดี่ยว', 'B', me), /เฉพาะผู้ดูแล/);
session(admin);
expectReject('buildBracket without session rejected', () => T.buildBracket(t1.id, 'ชายเดี่ยว', 'B', null), /เข้าสู่ระบบ/);

// Level B bracket (2 players → final only).
const rounds = T.buildBracket(t1.id, 'ชายเดี่ยว', 'B', admin);
assert('buildBracket creates rounds', Array.isArray(rounds) && rounds.length === 1);
assert('status changes to in-progress', T.getById(t1.id).status === 'in-progress');
assert('round name is final for 2 players', rounds[0].name === 'รอบชิงชนะเลิศ');
const m0 = rounds[0].matches[0];
assert('two-player match created', !!m0 && m0.player1 && m0.player2);
const winSlot = m0.player1.id === 'user-a' ? 1 : 2;
T.setWinner(t1.id, 'ชายเดี่ยว::B', m0.round, m0.position, winSlot, '21-15, 21-18', admin);
const freshRounds = T.getById(t1.id).brackets['ชายเดี่ยว::B'];
const freshM = freshRounds[m0.round].matches[m0.position];
assert('setWinner updates match', freshM.winnerSlot === winSlot && freshM.score === '21-15, 21-18');

const ranks = T.rankings(t1.id, 'ชายเดี่ยว::B');
assert('rankings returns array', Array.isArray(ranks));
assert('rankings has entries after final', ranks.length >= 1);
assert('rankings includes winner', ranks.some(r => r.rank === 1));

// --- Bug 1 regression: finishing the B bracket must NOT auto-complete the tournament ---
assert('tournament NOT auto-completed after one bracket', T.getById(t1.id).status === 'in-progress');
assert('isBracketComplete true for finished bracket', T.isBracketComplete(T.getById(t1.id).brackets['ชายเดี่ยว::B']) === true);

// Building the level C bracket on the SAME tournament must still work.
const cRounds = T.buildBracket(t1.id, 'ชายเดี่ยว', 'C', admin);
assert('second bracket built after first finished', !!T.getById(t1.id).brackets['ชายเดี่ยว::C']);
assert('canClose false while bracket C still incomplete', T.canClose(t1.id) === false);
expectReject('close rejected while bracket C incomplete', () => T.closeTournament(t1.id, admin), /ยังมีสาย/);
playAll(t1.id, 'ชายเดี่ยว::C');
assert('level C bracket has decided champion', T.getById(t1.id).brackets['ชายเดี่ยว::C'][0].matches[0].winnerSlot === 1);
assert('canClose now true with all brackets done', T.canClose(t1.id) === true);
T.closeTournament(t1.id, admin);
assert('closeTournament sets completed', T.getById(t1.id).status === 'completed');

// Closed tournament rejects further play.
expectReject('buildBracket on completed tournament rejected', () => T.buildBracket(t1.id, 'ชายเดี่ยว', 'B', admin), /เสร็จสิ้น/);
expectReject('setWinner on completed tournament rejected', () => T.setWinner(t1.id, 'ชายเดี่ยว::B', 0, 0, 1, '21-0', admin), /เสร็จสิ้น/);
expectReject('close already-completed tournament rejected', () => T.closeTournament(t1.id, admin), /เสร็จสิ้น/);

// ============================================================
// Bug 2: duplicate bracket build must be rejected and leave data intact.
// ============================================================
const t2 = T.create({ name: 'DUP BRACKET TEST', event: 'SMASHUP CHAMPIONSHIP #1' }, admin);
T.register(t2.id, { category: 'หญิงเดี่ยว', level: 'B' }, me);
T.register(t2.id, { category: 'หญิงเดี่ยว', level: 'B' }, u2);
const builtOnce = T.buildBracket(t2.id, 'หญิงเดี่ยว', 'B', admin);
const beforeDup = JSON.parse(JSON.stringify(T.getById(t2.id)));
expectReject('duplicate buildBracket rejected', () => T.buildBracket(t2.id, 'หญิงเดี่ยว', 'B', admin), /จัดสาย/);
const afterDup = T.getById(t2.id);
assert('duplicate reject does not re-randomize bracket', JSON.stringify(beforeDup.brackets['หญิงเดี่ยว::B']) === JSON.stringify(afterDup.brackets['หญิงเดี่ยว::B']));
assert('duplicate reject leaves startedAt unchanged', afterDup.startedAt === beforeDup.startedAt);
assert('duplicate reject leaves status unchanged', afterDup.status === beforeDup.status);
playAll(t2.id, 'หญิงเดี่ยว::B');
T.closeTournament(t2.id, admin);
assert('dup test tournament closable', T.getById(t2.id).status === 'completed');

// ============================================================
// Bug 3: recorded results are locked (semi and final).
// ============================================================
const t3 = T.create({ name: 'LOCK TEST', event: 'OPEN DOUBLES DAY' }, admin);
T.register(t3.id, { category: 'ชายเดี่ยว', level: 'B' }, me);
T.register(t3.id, { category: 'ชายเดี่ยว', level: 'C' }, u2);
T.register(t3.id, { category: 'ชายเดี่ยว', level: 'B+' }, u3);
T.register(t3.id, { category: 'ชายเดี่ยว', level: 'A' }, u4);
const r3b = T.buildBracket(t3.id, 'ชายเดี่ยว', null, admin);
assert('size 4 bracket round names', r3b.map(r => r.name).join(', ') === 'รอบรองชนะเลิศ, รอบชิงชนะเลิศ');
const semi = r3b[0].matches.find(m => m.player1 && m.player2);
const semiWin = semi.player1.id === 'user-a' ? 1 : 2;
T.setWinner(t3.id, 'ชายเดี่ยว', semi.round, semi.position, semiWin, '21-10', admin);
expectReject('semi overwritten with other winner rejected', () => T.setWinner(t3.id, 'ชายเดี่ยว', semi.round, semi.position, semiWin === 1 ? 2 : 1, '21-5', admin), /บันทึกแล้ว/);
expectReject('semi identical resave rejected', () => T.setWinner(t3.id, 'ชายเดี่ยว', semi.round, semi.position, semiWin, '21-10', admin), /บันทึกแล้ว/);
let lockedSemi = T.getById(t3.id).brackets['ชายเดี่ยว'][semi.round].matches[semi.position];
assert('locked semi winner unchanged', lockedSemi.winnerSlot === semiWin && lockedSemi.score === '21-10');
const otherSemi = r3b[0].matches.find(m => m !== semi && m.player1 && m.player2);
T.setWinner(t3.id, 'ชายเดี่ยว', otherSemi.round, otherSemi.position, 1, '21-12', admin);
const final3 = T.getById(t3.id).brackets['ชายเดี่ยว'][1].matches[0];
assert('final match has both players after semis', !!(final3.player1 && final3.player2));
T.setWinner(t3.id, 'ชายเดี่ยว', 1, 0, 2, '21-15, 21-9', admin);
assert('champion recorded', T.getById(t3.id).brackets['ชายเดี่ยว'][1].matches[0].winnerSlot === 2);
expectReject('final result overwrite rejected', () => T.setWinner(t3.id, 'ชายเดี่ยว', 1, 0, 1, '21-0,21-0', admin), /บันทึกแล้ว/);
lockedSemi = T.getById(t3.id).brackets['ชายเดี่ยว'][1].matches[0];
assert('champion and score unchanged after rejected overwrite', lockedSemi.winnerSlot === 2 && lockedSemi.score === '21-15, 21-9');
const champ = T.rankings(t3.id, 'ชายเดี่ยว');
assert('rankings unchanged after rejected overwrite', champ[0] && champ[0].rank === 1 && champ[0].name === final3.player2.name);
T.closeTournament(t3.id, admin);

// ============================================================
// BYE handling: system BYE results are set, locked, and the flow finishes.
// ============================================================
const t4 = T.create({ name: 'BYE TEST', event: 'OPEN DOUBLES DAY' }, admin);
T.register(t4.id, { category: 'หญิงเดี่ยว', level: 'C' }, me);
T.register(t4.id, { category: 'หญิงเดี่ยว', level: 'B' }, u2);
T.register(t4.id, { category: 'หญิงเดี่ยว', level: 'A' }, u4);
const rounds2 = T.buildBracket(t4.id, 'หญิงเดี่ยว', null, admin);
assert('BYE round has match with BYE', rounds2[0].matches.some(m => m.score === 'BYE'));
const byeMatch = T.getById(t4.id).brackets['หญิงเดี่ยว'][0].matches.find(m => m.score === 'BYE');
assert('BYE match present', !!byeMatch);
expectReject('setWinner on BYE match rejected', () => T.setWinner(t4.id, 'หญิงเดี่ยว', byeMatch.round, byeMatch.position, 1, '21-0', admin), /ผู้เล่นครบ/);
playAll(t4.id, 'หญิงเดี่ยว');
const t4Fresh = T.getById(t4.id);
assert('bye bracket completed with champion', t4Fresh.brackets['หญิงเดี่ยว'][1].matches[0].winnerSlot === 1);
assert('canClose after BYE flow', T.canClose(t4.id) === true);
T.closeTournament(t4.id, admin);

// ============================================================
// Close edge cases: no brackets / incomplete bracket.
// ============================================================
const t5 = T.create({ name: 'CLOSE EDGE', event: 'OPEN DOUBLES DAY' }, admin);
T.register(t5.id, { category: 'ชายเดี่ยว', level: 'C' }, me);
T.register(t5.id, { category: 'ชายเดี่ยว', level: 'C' }, u2);
assert('canClose false with no bracket', T.canClose(t5.id) === false);
expectReject('close rejected with no bracket', () => T.closeTournament(t5.id, admin), /ไม่มีสาย/);
T.buildBracket(t5.id, 'ชายเดี่ยว', 'C', admin);
assert('canClose false with incomplete bracket', T.canClose(t5.id) === false);
expectReject('close rejected with incomplete bracket', () => T.closeTournament(t5.id, admin), /ยังมีสาย/);
playAll(t5.id, 'ชายเดี่ยว::C');
assert('canClose true after filling bracket', T.canClose(t5.id) === true);
T.closeTournament(t5.id, admin);
assert('edge tournament closed', T.getById(t5.id).status === 'completed');

// ============================================================
// Bug 5: round naming by rounds remaining / bracket size.
// ============================================================
const nameTests = [
  [0, 1, 2, 'รอบชิงชนะเลิศ'],
  [0, 2, 4, 'รอบรองชนะเลิศ'], [1, 2, 4, 'รอบชิงชนะเลิศ'],
  [0, 3, 8, 'รอบก่อนรองชนะเลิศ'], [1, 3, 8, 'รอบรองชนะเลิศ'], [2, 3, 8, 'รอบชิงชนะเลิศ'],
  [0, 4, 16, 'รอบ 16 คน'], [1, 4, 16, 'รอบก่อนรองชนะเลิศ'], [2, 4, 16, 'รอบรองชนะเลิศ'], [3, 4, 16, 'รอบชิงชนะเลิศ'],
  [0, 5, 32, 'รอบ 32 คน'], [1, 5, 32, 'รอบ 16 คน'], [4, 5, 32, 'รอบชิงชนะเลิศ'],
  [0, 6, 64, 'รอบ 64 คน'], [1, 6, 64, 'รอบ 32 คน'], [2, 6, 64, 'รอบ 16 คน'], [5, 6, 64, 'รอบชิงชนะเลิศ'],
];
nameTests.forEach(([r, total, size, expected]) => {
  assert('roundName(size ' + size + ', round ' + r + ') = ' + expected, T.roundName(r, total, size) === expected);
});

// 8-player bracket name check in a real bracket.
const t6 = T.create({ name: 'SIZE 8', event: 'OPEN DOUBLES DAY' }, admin);
for (let i = 0; i < 8; i++) T.register(t6.id, { category: 'คู่ผสม', level: 'C' }, { id: 's8-' + i, name: 'S' + i });
const r8 = T.buildBracket(t6.id, 'คู่ผสม', 'C', admin);
assert('size 8 bracket names', r8.map(r => r.name).join(', ') === 'รอบก่อนรองชนะเลิศ, รอบรองชนะเลิศ, รอบชิงชนะเลิศ');
playAll(t6.id, 'คู่ผสม::C');
T.closeTournament(t6.id, admin);

// ============================================================
// Session changes / logout invalidate admin commands from a stale page.
// ============================================================
const t7 = T.create({ name: 'STALE SESSION', event: 'SMASHUP CHAMPIONSHIP #1' }, admin);
T.register(t7.id, { category: 'ชายเดี่ยว', level: 'B' }, me);
T.register(t7.id, { category: 'ชายเดี่ยว', level: 'C' }, u2);
const staleRounds = T.buildBracket(t7.id, 'ชายเดี่ยว', null, admin);
const staleFinal = staleRounds[staleRounds.length - 1].matches[0];
session(me);
expectReject('stale admin session rejected on setWinner', () => T.setWinner(t7.id, 'ชายเดี่ยว', staleFinal.round, staleFinal.position, 1, '21-8', admin), /เซสชันหมดอายุ/);
expectReject('stale admin session rejected on buildBracket', () => T.buildBracket(t7.id, 'ชายเดี่ยว', null, admin), /เซสชันหมดอายุ/);
expectReject('stale admin session rejected on closeTournament', () => T.closeTournament(t7.id, admin), /เซสชันหมดอายุ/);
expectReject('stale admin session rejected on create', () => T.create({ name: 'X', event: 'OPEN DOUBLES DAY' }, admin), /เซสชันหมดอายุ/);
noSession();
expectReject('logged-out session rejected on admin action', () => T.setWinner(t7.id, 'ชายเดี่ยว', staleFinal.round, staleFinal.position, 1, '21-8', admin), /เข้าสู่ระบบ/);
session(admin);
playAll(t7.id, 'ชายเดี่ยว');
T.closeTournament(t7.id, admin);

// ============================================================
// Invalid operations (kept from the original suite, run on a live bracket).
// ============================================================
const t8 = T.create({ name: 'SEED TEST', event: 'SMASHUP CHAMPIONSHIP #1' }, admin);
['A', 'B+', 'C', 'C', 'C', 'C'].forEach((lv, i) => {
  T.register(t8.id, { category: 'ชายเดี่ยว', level: lv }, { id: 'u-seed-' + i, name: 'P' + i });
});
const rounds3 = T.buildBracket(t8.id, 'ชายเดี่ยว', null, admin);
expectReject('invalid round blocked', () => T.setWinner(t8.id, 'ชายเดี่ยว', 99, 0, 1, null, admin), /รอบไม่ถูกต้อง/);
expectReject('invalid category blocked', () => T.buildBracket(t8.id, 'คู่混淆', 'B', admin), /ไม่พอจัดสาย/);
const firstRound3 = rounds3[0].matches;
const mIdxA = firstRound3.findIndex(m => (m.player1 && m.player1.level === 'A') || (m.player2 && m.player2.level === 'A'));
const mIdxB = firstRound3.findIndex(m => (m.player1 && m.player1.level === 'B+') || (m.player2 && m.player2.level === 'B+'));
assert('top seed (A) placed in first-round match', mIdxA >= 0);
assert('second seed (B+) placed in first-round match', mIdxB >= 0);
assert('top seeds drawn into different first-round matches', mIdxA >= 0 && mIdxB >= 0 && mIdxA !== mIdxB);
assert('top seed (A) occupies seed slot 0', firstRound3[0].player1 && firstRound3[0].player1.level === 'A');
assert('seedOrder(8) standard layout', JSON.stringify(T.seedOrder(8)) === JSON.stringify([0, 7, 4, 3, 2, 5, 6, 1]));
assert('rankOf known/unknown levels', T.rankOf('A') > T.rankOf('C') && T.rankOf('') === 0);

// State machine hardening: bracket exists → registration locked.
const openReg = T.getById(t8.id).registrations.find(r => r.status === 'registered');
expectReject('cancel after buildBracket rejected', () => T.cancelRegistration(t8.id, openReg.id, { id: openReg.userId }), /จัดสาย/);
assert('rejected cancel leaves registration intact', T.getById(t8.id).registrations.find(r => r.id === openReg.id).status === 'registered');
expectReject('register after buildBracket rejected', () => T.register(t8.id, { category: 'หญิงเดี่ยว', level: 'C' }, { id: 'u-late', name: 'Late' }), /ปิดรับสมัคร/);
playAll(t8.id, 'ชายเดี่ยว');
T.closeTournament(t8.id, admin);

// ============================================================
// Player flow: register and cancel own entry before brackets begin.
// ============================================================
const t11 = T.create({ name: 'PLAYER FLOW', event: 'OPEN DOUBLES DAY' }, admin);
T.register(t11.id, { category: 'หญิงเดี่ยว', level: 'B' }, me);
T.register(t11.id, { category: 'หญิงเดี่ยว', level: 'C' }, u2);
T.register(t11.id, { category: 'หญิงเดี่ยว', level: 'B+' }, u3);
const meReg = T.getById(t11.id).registrations.find(r => r.userId === 'user-a');
const meCancelled = T.cancelRegistration(t11.id, meReg.id, me);
assert('player can cancel own registration before brackets', meCancelled.status === 'cancelled');
assert('new tournament creatable after previous event closed', t11.status === 'registration');
T.buildBracket(t11.id, 'หญิงเดี่ยว', null, admin);
playAll(t11.id, 'หญิงเดี่ยว');
T.closeTournament(t11.id, admin);

// ============================================================
// Exact skill-level grouping: a B bracket must not contain C players.
// ============================================================
const t10 = T.create({ name: 'GROUPED LEVEL TEST', event: 'OPEN DOUBLES DAY' }, admin);
T.register(t10.id, { category: 'ชายเดี่ยว', level: 'B' }, { id: 'b1', name: 'B1' });
T.register(t10.id, { category: 'ชายเดี่ยว', level: 'B' }, { id: 'b2', name: 'B2' });
T.register(t10.id, { category: 'ชายเดี่ยว', level: 'C' }, { id: 'c1', name: 'C1' });
T.register(t10.id, { category: 'ชายเดี่ยว', level: 'C' }, { id: 'c2', name: 'C2' });
const groupedB = T.buildBracket(t10.id, 'ชายเดี่ยว', 'B', admin);
const groupedPlayers = groupedB[0].matches.flatMap(m => [m.player1, m.player2]).filter(Boolean);
assert('grouped bracket uses a separate key', !!T.getById(t10.id).brackets['ชายเดี่ยว::B']);
assert('grouped bracket contains only selected level', groupedPlayers.length === 2 && groupedPlayers.every(p => p.level === 'B'));
playAll(t10.id, 'ชายเดี่ยว::B');
T.closeTournament(t10.id, admin);
assert('grouped bracket completes independently and closes', T.getById(t10.id).status === 'completed');

// 1 player is not enough to build a bracket (kept last: it stays in registration).
const t9 = T.create({ name: 'ONE PLAYER', event: 'OPEN DOUBLES DAY' }, admin);
T.register(t9.id, { category: 'ชายเดี่ยว', level: 'C' }, { id: 'solo', name: 'Solo' });
expectReject('1-player buildBracket rejected', () => T.buildBracket(t9.id, 'ชายเดี่ยว', null, admin), /ไม่พอจัดสาย/);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);