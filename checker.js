// Nextshore offer checker: deterministic checks against official registers.
// No AI. The caller passes load(path) -> Promise<JSON> for files written by fetch_data.py.
// load must reject with an error whose .status is 404 when a file does not exist;
// any other rejection means "could not check", never "not found".
//
// Three rules this file must keep:
//   1. Never say an offer is safe. The best result is "confirm": nothing wrong found, now ring them.
//   2. A matching NAME proves nothing, because scammers borrow real names.
//   3. If something could not be checked, say so. Silence is not a pass.

export const RULES_CHECKED = '2027-01-01';

export const FEE_CAP_INR = 30000;            // most a registered agent may charge for its service
export const FEE_CAP_WITH_GST = 35400;       // + 18% GST
export const UK_GENERAL_MIN = 41700;         // Skilled Worker, GBP a year
export const UK_LOWER_MIN = 33400;           // new entrants, immigration salary list, STEM PhD
export const UK_PAYSCALE_MIN = 25000;        // health and education jobs on national pay scales

export const GULF = ['AE', 'SA', 'QA', 'KW', 'OM', 'BH'];
export const COUNTRIES = {
  GB: 'United Kingdom', NL: 'Netherlands', AE: 'UAE', SA: 'Saudi Arabia', QA: 'Qatar',
  KW: 'Kuwait', OM: 'Oman', BH: 'Bahrain', OTHER: 'Another country',
};

const SRC = {
  meaCap: { label: 'MEA advisory on overcharging by agents', url: 'https://www.goa.gov.in/wp-content/uploads/2024/08/ADVISORY-ON-OVERCHARGING.pdf' },
  emigrate: { label: 'eMigrate (Ministry of External Affairs)', url: 'https://emigrate.gov.in/' },
  ukRegister: { label: 'UK register of licensed sponsors', url: 'https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers' },
  ukSalary: { label: 'GOV.UK: when you can be paid less', url: 'https://www.gov.uk/skilled-worker-visa/when-you-can-be-paid-less' },
  ukHealthPay: { label: 'GOV.UK: healthcare and education jobs', url: 'https://www.gov.uk/skilled-worker-visa/if-you-work-in-healthcare-or-education' },
  ukJob: { label: 'GOV.UK: Skilled Worker eligible jobs', url: 'https://www.gov.uk/skilled-worker-visa/your-job' },
  ukCare: { label: 'GOV.UK: Health and Care Worker eligible jobs', url: 'https://www.gov.uk/health-care-worker-visa/your-job' },
  ukFraud: { label: 'GOV.UK: fraud, tricks and scams', url: 'https://www.gov.uk/government/publications/frauds-tricks-and-scams/fraud-tricks-and-scams' },
  ind: { label: 'IND public register of recognised sponsors', url: 'https://ind.nl/en/public-register-recognised-sponsors/public-register-work' },
};

// ---------- names ----------
const basic = (name) => String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/['\u2019`]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
  .replace(/\bnational health service\b/g, 'nhs');

// Only used to find the right file. Must match norm() and shard_key() in fetch_data.py.
const STOP = new Set(['ltd', 'limited', 'plc', 'llp', 'llc', 'inc', 'co', 'company', 'the', 'and', 'uk', 'bv', 'b', 'v',
  'nv', 'pvt', 'private', 'gmbh', 'group', 'services', 'service', 'international', 'intl', 'of']);
export const norm = (name) => basic(name).split(' ').filter((w) => w && !STOP.has(w)).join(' ');
export function shardKey(n) {
  const k = n.replace(/[^a-z0-9]/g, '').slice(0, 2);
  return k.length === 2 ? k : (k + '_').slice(0, 2) || '__';
}

// Used to compare names. Drops only words that never tell two companies apart, so
// "Care Services" and "CARE International" stay different.
const LEGAL = new Set(['ltd', 'limited', 'plc', 'llp', 'llc', 'inc', 'bv', 'nv', 'pvt', 'private', 'gmbh', 'the', 'and', 'uk']);
export const legal = (name) => basic(name).replace(/\bb v\b/g, 'bv').replace(/\bn v\b/g, 'nv').replace(/\bu k\b/g, 'uk')
  .split(' ').filter((w) => w && !LEGAL.has(w)).join(' ');
// "Reading Visionplus Limited t/a Specsavers" is known by both names.
const TRADING = /\s+(?:t\/as?|t\.a\.?|trading as)\s+/i;
const parts = (name) => String(name || '').split(TRADING);
const aliases = (name) => parts(name).map(legal).filter(Boolean);
// The registered name, minus only its legal form. "UK Care Services" and "Care Services" are different companies.
const registered = (name) => basic(parts(name)[0]).replace(/\bb v\b/g, 'bv').replace(/\bn v\b/g, 'nv').replace(/\bu k\b/g, 'uk').replace(/^the /, '')
  .split(' ').filter((w) => w && (w === 'uk' || w === 'the' || w === 'and' || !LEGAL.has(w))).join(' ');
const FULL_NAME = /\b(ltd|limited|plc|llp|trust|council|university|b\.?\s?v|n\.?\s?v)\b/i;

export function similarity(a, b) {
  if (a === b) return 1;
  const grams = (s) => { const g = new Map(); const t = ` ${s} `; for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); g.set(k, (g.get(k) || 0) + 1); } return g; };
  const A = grams(a), B = grams(b);
  let inter = 0, total = 0;
  for (const [k, v] of A) { inter += Math.min(v, B.get(k) || 0); total += v; }
  for (const v of B.values()) total += v;
  return total ? (2 * inter) / total : 0;
}

// ---------- contacts (phones() and JUNK must match fetch_data.py) ----------
const FAKE_PHONE = /^(\d)\1{9}$|^(1234567890|0123456789|9876543210|9876543221)$/;
export function phones(s) {
  const out = new Set();
  const emit = (d) => { const p = d.slice(-10); if (p.length === 10 && !FAKE_PHONE.test(p)) out.add(p); };
  for (const m of String(s || '').match(/\+?\d[\d\s().-]{7,}\d/g) || []) {
    const d = m.replace(/\D/g, '');
    if (d.length <= 13) { if (d.length >= 10) emit(d); continue; }
    let buf = '';                                   // several numbers run together
    for (const tok of m.split(/\s+/)) {
      const t = tok.replace(/\D/g, '');
      if (t.length >= 10) { emit(t); buf = ''; } else { buf += t; if (buf.length >= 10) { if (buf.length <= 13) emit(buf); buf = ''; } }
    }
  }
  return [...out];
}
export const emails = (s) => [...new Set((String(s || '').match(/[\w.+-]+@(?:[\w-]+\.)+[a-z]{2,}/gi) || []).map((e) => e.toLowerCase()))];
export const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.co.uk', 'yahoo.in', 'hotmail.com', 'hotmail.co.uk',
  'outlook.com', 'outlook.in', 'rediffmail.com', 'rediff.com', 'ymail.com', 'live.com', 'live.in', 'icloud.com', 'aol.com', 'protonmail.com', 'proton.me',
  'zoho.com', 'zohomail.in', 'mail.com', 'gmx.com', 'yandex.com', 'consultant.com', 'gmail.co', 'vsnl.net', 'msn.com']);
// Shared sites: two agents both listing facebook.com have nothing in common.
const SHARED = /(^|\.)(gov\.in|nic\.in|facebook\.com|instagram\.com|linkedin\.com|google\.com|whatsapp\.com|wa\.me|t\.me|youtube\.com|blogspot\.com|wixsite\.com|wordpress\.com|business\.site|indiamart\.com|justdial\.com|abc\.com|abcdx\.com|safescrypt\.com|e-mudhra\.com)$/;
export function domainOf(s) {
  const d = String(s || '').toLowerCase().trim().split('@').pop().replace(/^https?:\/\//, '').split(/[/?#:]/)[0].replace(/^www\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : '';
}
const ownDomain = (d) => d && !FREE_MAIL.has(d) && !SHARED.test(d);
const sameSite = (a, b) => a === b || a.endsWith('.' + b) || b.endsWith('.' + a)
  || (/(^|\.)nhs\.(net|uk|scot)$/.test(a) && /(^|\.)nhs\.(net|uk|scot)$/.test(b));

const fmtINR = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
const fmtGBP = (n) => '£' + Math.round(n).toLocaleString('en-GB');
const fmtPhone = (p) => p.replace(/(\d{5})(\d{5})/, '$1 $2');

// ---------- reading a pasted message ----------
const NEG = /\b(no|not|never|dont|doesnt|wont|cant|cannot|without|avoid|nor|neither|isnt|arent|beware|refuse|stop)\b/i;
const sentences = (text) => String(text || '').replace(/[\u2018\u2019']/g, '').replace(/\b(rs|no|ltd|co|mr|mrs|ms|dr|approx)\./gi, '$1 ')
  .split(/[!?;\n]+|\.(?=\s|$)|\b(?:but|however)\b/i).map((s) => s.trim()).filter(Boolean);
// The first sentence where re appears and is not being denied ("we never send you on a visit visa").
function said(text, re, extra) {
  for (const s of sentences(text)) {
    const m = re.exec(s);
    if (!m) continue;
    const before = s.slice(0, m.index).split(/[,:]/).pop().slice(-60);
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 30);
    if (NEG.test(before) || /^\s*(is|are|was|will be|jobs? (is|are))?\s*(not|never|strictly prohibited|illegal)\b/i.test(after)) continue;
    if (extra && !extra(s)) continue;
    return s.length > 140 ? s.slice(0, 137) + '…' : s;
  }
  return '';
}
const VISIT = /\b(visit|visiting|visitor|tourist|tourism)\s*visa\b|\bvisa (will be|is|would be|type:?) (a )?(visit|tourist)\b/i;
const COS = '(?:cos|certificate of sponsorship|sponsorship certificate|visa sponsorship|sponsorship|work permit)';
const PAID_BY_THEM = /\b(we|company|employer|trust|hospital|client|us)\b.{0,40}\b(pay|pays|paid|cover|covers|covered|bear|bears|borne|fund|funds|reimburse\w*)\b|\b(paid|covered|borne|funded|met) by\b|\bat (our|the companys|the employers) (cost|expense)\b|\bfree of (cost|charge)\b/i;
const SALARY = /\b(salary|salaries|ctc|stipend|wages?|package|basic pay|per month|monthly|per annum|annual|lpa|earn\w*|allowance|bonus|pay you|sum insured|claim|receive|reimburse\w*)\b|\/\s?month/i;
const PAY_CUE = /\b(pay|paid|payment|payable|fee|fees|charge|charges|deposit|transfer|advance|booking|remit|cost|costs|amount|token|commission|total|instal?lments?)\b/i;

const MONEY = /[₹£$€]\s*\d|\b(rs|inr|gbp|usd|eur|aed|sar|qar|kwd|omr|bhd|cad|aud)\s*\d|\d\s*(k|rupees|lakhs?|pounds?|dollars?|euros?|dirhams?|dhs?|riyals?|aed|gbp|usd|eur|sar|qar|kwd|omr|bhd|inr)\b|\b(ten|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|one|two|three|four|five)\s+(thousand|lakhs?|hundred)\b/i;

export function readText(text) {
  const t = String(text || '').replace(/non[- ]?refundable/gi, 'nonrefund');
  const q = {
    visitArrange: said(t, VISIT, (s) => /\b(send|sent|go|going|travel|fly|enter|arrange\w*|provide\w*|convert\w*|change\w*|first|then|after|initially|process\w*|issue\w*|apply|come)\b/i.test(s) && !/\b(holders?|candidates?) (can|may|also|are|with|on|in)\b|\bon (a )?visit visa (can|may|are|also)\b/i.test(s)),
    visitMention: said(t, VISIT),
    sponsorFee: said(t, new RegExp(`\\b(pay|deposit|transfer|send|remit)\\b[^.]{0,40}\\bfor\\b[^.]{0,30}\\b${COS}\\b|\\b${COS}\\s*(fee|fees|charge|charges|cost|costs|amount|payment)\\b|\\b${COS}\\b.{0,15}\\b(for|at|costs?)\\s*(?:(?:₹|£|rs|inr|gbp)\\s*\\d|\\d[\\d.,]*\\s*(?:lakhs?|lacs?|k)\\b)`, 'i'), (s) => !PAID_BY_THEM.test(s)),
    askMoney: said(t, /\b(send|remit|pay|transfer|deposit|token (amount|money)|instal?lments?)\b/i, (x) => MONEY.test(x) && !SALARY.test(x) && !PAID_BY_THEM.test(x) && !/gov\.?uk|home office|ukvi|official (site|website|portal)/i.test(x)),
    refundable: said(t, /\brefundable\b/i, (s) => PAY_CUE.test(s)),
    guarantee: said(t, /\b(100\s*%|guaranteed?|assured)\b.{0,30}\b(visa|job|placement|selection|work permit)\b|\b(visa|job|placement|work permit)\b.{0,20}\b(guaranteed?|assured)\b/i),
    urgency: said(t, /\b(limited (seats|slots|vacancies)|last date (is )?today|today only|only today|within 24 hours|hurry|pay (now|today|immediately)|immediate payment|urgent(ly)? pay\w*)\b/i),
    chatOnly: said(t, /\b(only (on|via|through|by) (whats\s?app|telegram)|(whats\s?app|telegram) only|contact\w* (me |us )?(on|via|through) telegram)\b/i),
    noInterview: (sentences(t).find((s) => /\b(no interview|without (any )?interview|interview not required|direct (selection|joining)|spot (offer|selection))\b/i.test(s)) || ''),
    personalAccount: said(t, /\b(upi|gpay|google pay|phone\s?pe|paytm)\b/i) || said(t, /\b(personal account|my account|savings account|account number|ifsc)\b/i, (s) => PAY_CUE.test(s) && !/\byour (bank )?account\b|\bsalary\b/i.test(s)),
  };
  const amounts = [];
  let feeQuote = '';
  for (const s of sentences(t)) for (const c of s.split(/,(?!\d)/)) {
    if (!PAY_CUE.test(c) || SALARY.test(c) || PAID_BY_THEM.test(c)) continue;
    const seen = (v) => { if (v > 0) { if (!amounts.length || v > Math.max(...amounts)) feeQuote = s.length > 140 ? s.slice(0, 137) + '…' : s; amounts.push(v); } };
    const val = (n, unit) => parseFloat(n.replace(/,/g, '')) * (/^l/i.test(unit || '') ? 100000 : /^(k|thousand)$/i.test(unit || '') ? 1000 : 1);
    let m, found = false;
    const re = /(?:₹|\brs|\binr|\brupees)\s*([\d,]+(?:\.\d+)?)\s*(lakhs?|lacs?|l|k|thousand)?(?![a-z])|\b(\d[\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|l\b|rupees|inr|\/-)/gi;
    while ((m = re.exec(c))) { found = true; seen(val(m[1] || m[3], m[2] || m[4])); }
    // "Service charge 65,000": no currency given, so count it only right after a word for a fee
    if (!found && !/[£$€]|\b(gbp|usd|eur|euros?|pounds?|dollars?|aed|dhs?|dirhams?|sar|riyals?|qar|kwd|omr|bhd|cad|aud)\b/i.test(c)) {
      const bare = /\b(?:pay|fees?|charges?|costs?|deposit|advance|commission|amount|total|instal?lments?)\b(?:\s*(?:is|of|only|total|just|[:=-]))*\s*(\d{1,3}(?:,\d{2,3})+|\d{4,7})(?!\d)\s*(k)?\b/gi;
      while ((m = bare.exec(c))) seen(val(m[1], m[2]));
    }
  }
  return { quotes: q, amounts, feeQuote, phones: phones(t), emails: emails(t), foreign: /[\u0900-\u0DFF\u0600-\u06FF]/.test(t) };
}

// ---------- registers ----------
async function shard(load, dir, key) {
  try { return await load(`${dir}/${key}.json`); } catch (e) { if (e && e.status === 404) return []; throw e; }
}
// exact: the same registered name. similar: the person must pick or retype it, and that includes a match on a
// trading name alone, because many unrelated shops trade under a famous one. Only exact counts as found.
async function lookup(load, dir, name) {
  const mine = aliases(name);
  if (!mine.length) return { exact: [], similar: [] };
  const full = registered(name);
  const keys = [...new Set(parts(name).map((p) => shardKey(norm(p) || basic(p))))];
  const seen = new Set(), exact = [], near = [];
  for (const rows of await Promise.all(keys.map((k) => shard(load, dir, k)))) {
    for (const r of rows) {
      const id = r[1] + '|' + r[2];
      if (seen.has(id)) continue;
      seen.add(id);
      const theirs = aliases(r[1]);
      if (full && registered(r[1]) === full) { exact.push(r); continue; }
      let s = 0;
      for (const a of mine) for (const b of theirs) s = Math.max(s, a === b ? 1 : b.startsWith(a + ' ') || (a.startsWith(b + ' ') && b.includes(' ')) ? 0.9 - Math.abs(a.length - b.length) / 500 : similarity(a, b));
      if (s >= 0.74) near.push({ r, s });
    }
  }
  return { exact, similar: near.sort((a, b) => b.s - a.s).slice(0, 6).map((x) => x.r) };
}
export async function lookupUK(load, meta, name) {
  const { exact, similar } = await lookup(load, 'uk', name);
  const shape = (r) => ({ name: r[1], town: r[2], ratings: r[3].map((i) => meta.uk.ratings[i]), routes: r[4].map((i) => meta.uk.routes[i]) });
  return { exact: exact.map(shape), similar: similar.map(shape) };
}
export async function lookupNL(load, name) {
  const { exact, similar } = await lookup(load, 'nl', name);
  const shape = (r) => ({ name: r[1], kvk: r[2] });
  return { exact: exact.map(shape), similar: similar.map(shape) };
}

const code = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function matchAgents(list, q) {
  const hits = [];
  for (const a of list) {
    const contact = [], other = [];
    if (q.phones.some((p) => a.phones.includes(p))) contact.push('phone number');
    if (q.emails.some((e) => a.emails.includes(e))) contact.push('email address');
    if (q.domains.some((d) => ownDomain(d) && a.domains.includes(d))) contact.push('website');
    if (q.rc && (code(a.id) === q.rc || (q.rc.length >= 8 && code(a.rc) === q.rc))) other.push('licence number');
    const n = q.name && legal(a.name);
    if (n && n === q.name) other.push('name');
    else if (n && q.name.includes(' ') && similarity(n, q.name) >= 0.9) other.push('similar name');
    if (contact.length || other.length) hits.push({ a, contact, other, active: /^active$/i.test(a.status || '') });
  }
  const score = (h) => h.contact.length * 100 + (h.active ? 20 : 0) + (h.other.includes('licence number') ? 10 : 0) + (h.other.includes('name') ? 5 : 0);
  return hits.sort((x, y) => score(y) - score(x)).slice(0, 5);
}

// ---------- jobs ----------
const CARE = /\b(care (worker|assistant|giver)|caregiver|carer|senior care (worker|assistant)|home care|domiciliary care)\b/i;
const NOT_CARE = /\b(customer|client|nurse|manager|doctor|engineer|developer|officer)\b/i;
const PAYSCALE_JOB = /\b(nurse|nursing|midwife|doctor|surgeon|registrar|physician|an(a)?esthetist|dentist|pharmacist|physiotherap\w*|occupational therap\w*|speech (and language )?therap\w*|radiograph\w*|sonographer|paramedic|optometrist|dietitian|psycholog\w*|podiatrist|biomedical scientist|healthcare scientist|operating department|social worker|teacher)\b/i;
const LOW_SKILL = /\b(driver|warehouse|packer|packing|picker|cleaner|cleaning|labou?rer|helper|kitchen (porter|helper)|dishwasher|waiter|waitress|housekeep\w*|security guard|farm (worker|hand)|fruit pick\w*|delivery (rider|boy)|loader|support worker)\b/i;
const SKILLED_WORDS = /\b(engineer|developer|software|manager|architect|analyst|scientist)\b/i;

// ---------- the check ----------
/**
 * offer: { country, company, jobTitle, website, senderEmail, salary: {amount, currency, period},
 *   agentInvolved (bool), agent: {name, phone, email, licence}, fee (INR), visaType: 'work'|'visit'|'unknown',
 *   asked: {sponsorshipFee, noInterview, chatOnly, personalAccount, urgency, guarantee, noContract}, text }
 * returns { verdict: 'red'|'amber'|'confirm'|'unknown', headline, findings, steps, notChecked, employer, dataAsOf }
 */
export async function checkOffer(offer, load) {
  const meta = await load('meta.json');
  const F = [], notChecked = [];
  const add = (level, title, detail, source, quote) => F.push({ level, title, detail, source, quote: quote || '' });
  const country = COUNTRIES[offer.country] ? offer.country : 'OTHER';
  const txt = readText(offer.text);
  const Q = txt.quotes, asked = offer.asked || {};
  const company = String(offer.company || '').trim();
  const ag = offer.agent || {};
  const agentTyped = Boolean(legal(ag.name) || code(ag.licence) || phones(ag.phone).length || emails(ag.email).length);
  const agentInvolved = offer.agentInvolved ?? agentTyped;
  let identity = false;   // did an official list confirm that this employer or agent exists?
  let sawList = false;

  // 1. Visa
  if (offer.visaType === 'visit' || Q.visitArrange) {
    add('red', 'A job on a visit or tourist visa', 'Work abroad needs a work or employment visa. Travelling on a visit visa to "convert it later" can leave you without legal status, wages or help. India\'s Ministry of External Affairs says a tourist visa is only for tourism.', SRC.meaCap, offer.visaType === 'visit' ? '' : Q.visitArrange);
  } else if (Q.visitMention) {
    add('amber', 'The message mentions a visit visa', 'Ask in writing which visa you will travel on. For a job it must be a work or employment visa, issued before you fly.', SRC.meaCap, Q.visitMention);
  }

  // 2. Money
  const typedFee = Number(offer.fee) || 0;
  const fee = Math.max(typedFee, 0, ...txt.amounts);
  const feeQuote = fee > typedFee ? txt.feeQuote : '';
  if (fee > 0 && !agentInvolved && country === 'GB') {
    add('red', `The employer wants ${fmtINR(fee)} from you`, 'The UK Home Office says a genuine employer will not ask for payment to secure a visa. You pay your own visa application fee, but only on GOV.UK, never to the employer.', SRC.ukFraud, feeQuote);
  } else if (fee > FEE_CAP_WITH_GST) {
    add('red', `They want ${fmtINR(fee)}: above the legal limit`, `A registered agent may charge at most ${fmtINR(FEE_CAP_INR)} + 18% GST (${fmtINR(FEE_CAP_WITH_GST)}) for its service, and must give you a receipt. Visa fees and tickets are separate: pay those yourself on the official site, not through the agent.`, SRC.meaCap, feeQuote);
  } else if (fee > 0 && !agentInvolved) {
    add('amber', `The employer wants ${fmtINR(fee)} from you`, 'Real employers rarely ask new staff for money. Ask what it is for, in writing, and don\'t pay until the company confirms it through its own website.', SRC.meaCap, feeQuote);
  } else if (fee > 0) {
    add('info', `${fmtINR(fee)} is within the legal limit for agents`, `The limit is ${fmtINR(FEE_CAP_WITH_GST)} including GST, and only a registered agent may charge it. Ask for a receipt, and for a signed contract before you pay.`, SRC.meaCap, feeQuote);
  }
  if (!fee && Q.askMoney) {
    const uk = country === 'GB' && !agentInvolved;
    add(uk ? 'red' : 'amber', 'They are asking you to send money', `${uk ? 'The UK Home Office says a genuine employer will not ask for payment to secure a visa.' : `Ask what it is for, in writing. An Indian agent may charge at most ${fmtINR(FEE_CAP_WITH_GST)} for its service, and real employers rarely ask new staff for money.`} Visa fees are paid on the official government site, not to them.`, uk ? SRC.ukFraud : SRC.meaCap, Q.askMoney);
  }
  if (asked.sponsorshipFee || Q.sponsorFee) {
    const quote = asked.sponsorshipFee ? '' : Q.sponsorFee;
    if (country === 'GB') add('red', 'You are being asked to pay for UK sponsorship', 'The employer must pay for the Skilled Worker sponsorship certificate (CoS) and the Immigration Skills Charge. They are not allowed to pass those costs to you.', SRC.ukFraud, quote);
    else add('amber', 'You are being asked to pay for sponsorship or a work permit', 'In many countries the employer must pay for this. Ask for the official government receipt in the employer\'s name before you pay anything.', SRC.meaCap, quote);
  }
  const flag = (on, quote, title, detail, source) => { if (on || quote) add('amber', title, detail, source || SRC.meaCap, on ? '' : quote); };
  flag(asked.personalAccount, Q.personalAccount, 'Payment by UPI or to a personal account', 'A registered agent must give you a receipt. Money sent to a person\'s UPI or own account leaves you little proof and is hard to get back.');
  flag(asked.refundable, Q.refundable, '"Refundable" payment', 'A promise to refund is easy to make and hard to enforce. Get it in writing on letterhead, with the agent\'s licence number.');
  flag(asked.guarantee, Q.guarantee, 'Promises a guaranteed visa or job', 'Only the embassy or immigration office decides on a visa. Nobody can guarantee one.', SRC.ukFraud);
  flag(asked.noInterview, Q.noInterview, 'No proper interview', 'Real employers normally interview before they hire. Ask for a video call with someone from the company.');
  flag(asked.chatOnly, Q.chatOnly, 'Only on WhatsApp, Telegram or social media', 'MEA warns that illegal agents work this way and share few details about where they are. Ask for an office address and a call from the company\'s official number.');
  flag(asked.urgency, Q.urgency, 'Pressure to pay quickly', 'A rush to pay stops you from checking. A real job can wait a few days.');
  flag(asked.noContract, '', 'No signed employment contract', 'Before you travel you should have a contract signed by the employer, and by the agent if there is one, with pay, hours and duties.');

  // 3. Who sent it
  const sender = domainOf(emails(offer.senderEmail)[0]);
  const site = domainOf(offer.website);
  const textOnlyFree = !sender && !agentInvolved && txt.emails.length > 0 && txt.emails.every((e) => FREE_MAIL.has(domainOf(e)));
  if (company && (FREE_MAIL.has(sender) || textOnlyFree)) {
    add('amber', 'The offer uses a free email address', `Anyone can open a ${sender || domainOf(txt.emails[0])} account in any company's name. Ask for an email from the company's own domain.`, SRC.ukFraud, sender ? '' : txt.emails[0]);
  } else if (sender && site && !sameSite(sender, site)) {
    add('amber', 'The email doesn\'t match the company website', `The offer came from ${sender}, but the website is ${site}. Some companies use more than one domain, and so do scammers. Ring the company to ask.`, SRC.ukFraud);
  }

  // 4. Indian agents. Contacts inside pasted text are checked too, but never reported as "not found".
  const q = { name: legal(ag.name), rc: code(ag.licence), phones: [...new Set([...phones(ag.phone), ...txt.phones])], emails: [...new Set([...emails(ag.email), ...emails(offer.senderEmail), ...txt.emails])] };
  q.domains = [...new Set(q.emails.map(domainOf))].filter(ownDomain);
  let official = null;
  if (agentTyped || q.phones.length || q.emails.length) {
    let lists = null;
    try { lists = await Promise.all([load('in/illegal.json'), load('in/agents.json')]); } catch { notChecked.push('The agent: India\'s lists didn\'t load. Try again in a minute.'); }
    if (lists) {
      if (agentTyped) sawList = true;
      const bad = matchAgents(lists[0], q), reg = matchAgents(lists[1], q);
      const badContact = bad.find((h) => h.contact.length), badName = bad.find((h) => h.other.includes('name'));
      const best = reg[0];
      const regContact = best && best.contact.length > 0;
      const listedAt = best ? [best.a.phones.slice(0, 2).map(fmtPhone).join(' or '), best.a.emails.filter((e) => !/emigrate\.gov\.in$/.test(e))[0]].filter(Boolean).join(', ') : '';
      const same = (h) => h.contact.join(' and ');
      if (badContact && regContact && best.active) {
        add('amber', 'The government\'s two lists disagree', `The ${same(badContact)} belongs to licensed agent ${best.a.name}, but also appears on MEA's illegal-agents list under "${badContact.a.name}". Ask eMigrate about both names before you pay.`, SRC.emigrate);
      } else if (badContact) {
        add('red', 'On the government\'s list of illegal agents', `The ${same(badContact)} matches "${badContact.a.name}"${badContact.a.state ? ` (${badContact.a.state})` : ''} on MEA's list of illegal agents. Don't pay them.`, SRC.emigrate);
      } else if (badName) {
        add('amber', 'This name is on the illegal-agents list', `MEA lists "${badName.a.name}"${badName.a.state ? ` (${badName.a.state})` : ''} as an illegal agent. Different businesses can share a name, so compare the address and phone number on eMigrate.`, SRC.emigrate);
      }
      if (best && best.active && !(badContact && regContact)) {
        official = best;
        const who = `${best.a.name}, licence ${best.a.rc || best.a.id}${best.a.state ? `, ${best.a.state}` : ''}`;
        const wrongLicence = best.other.includes('licence number') && q.name && !best.other.some((w) => /name/.test(w)) && similarity(legal(best.a.name), q.name) < 0.6;
        if (wrongLicence) add('amber', 'That licence belongs to a different agency', `The licence number is registered to ${best.a.name}, not "${ag.name}". Ask them to explain, then ring the registered agency${listedAt ? ` on ${listedAt}` : ''}.`, SRC.emigrate);
        else if (regContact) { identity = true; add('ok', `Licensed agent: ${best.a.name}`, `The ${same(best)} matches ${who}. Still ring the listed number to confirm this offer is theirs${listedAt ? `: ${listedAt}` : ''}.`, SRC.emigrate); }
        else add('amber', `"${best.a.name}" is licensed, but is this really them?`, `${q.phones.length || q.emails.length ? 'The phone or email you have doesn\'t match the ones on the official list.' : 'We could only match the name or licence number, and scammers copy both from the public list.'} Ring the official contact before you pay${listedAt ? `: ${listedAt}` : ' (find it on eMigrate)'}.`, SRC.emigrate);
      } else if (best && !best.active) {
        const sure = regContact || best.other.includes('name') || best.other.includes('licence number');
        add(sure ? 'red' : 'amber', `${sure ? 'This agent\'s' : 'A similar agent\'s'} licence is not active`, `MEA lists ${best.a.name}${best.a.state ? ` (${best.a.state})` : ''} as "${best.a.status}". An agent needs an active licence to recruit for jobs abroad.`, SRC.emigrate);
      } else if (agentTyped && !best && !badContact) {
        add('amber', 'Not on the list of licensed agents', 'Agents need a licence from the Ministry of External Affairs to recruit people in India for jobs abroad. Ask for their licence (RC) number and check it on eMigrate. Don\'t pay until you find it there.', SRC.emigrate);
      }
    }
  }
  if (agentInvolved && !agentTyped) notChecked.push('The agent: add their name, phone number or licence number.');

  // 5. The job and the employer
  const title = String(offer.jobTitle || '');
  let employer = null;
  if (country === 'GB') {
    const care = CARE.test(title) && !NOT_CARE.test(title);
    if (care) add('red', 'UK care-worker visas are closed to people outside the UK', 'Since 22 July 2025 employers can\'t bring in new care workers or senior care workers from abroad. GOV.UK lists these jobs only for people extending, updating or switching a visa. If you are outside the UK, treat this as a scam.', SRC.ukCare);
    else if (LOW_SKILL.test(title) && !SKILLED_WORDS.test(title)) add('amber', 'This kind of job rarely gets a UK work visa', 'Most new Skilled Worker visas need a "higher skilled" job. Check that the job\'s occupation code is on GOV.UK\'s list before you go further.', SRC.ukJob);

    const s = offer.salary || {};
    if (s.amount > 0 && (s.currency || 'GBP') === 'GBP') {
      const yearly = s.period === 'month' ? s.amount * 12 : s.period === 'hour' ? s.amount * 37.5 * 52 : s.amount;
      const payscale = PAYSCALE_JOB.test(title) || /\bnhs\b/i.test(company);
      if (yearly < UK_PAYSCALE_MIN) add('red', `${fmtGBP(yearly)} a year is too low for a UK work visa`, `The lowest minimum is ${fmtGBP(UK_PAYSCALE_MIN)}, and that is only for health and education jobs on national pay scales. Most jobs need ${fmtGBP(UK_GENERAL_MIN)}.`, SRC.ukHealthPay);
      else if (payscale) add('info', `Check ${fmtGBP(yearly)} against the national pay scale`, `Health and education jobs on national pay scales need at least ${fmtGBP(UK_PAYSCALE_MIN)} or the scale rate for the job, whichever is higher. Ask which pay band the job is.`, SRC.ukHealthPay);
      else if (yearly < UK_LOWER_MIN) add('amber', `${fmtGBP(yearly)} a year is too low for most UK work visas`, `Most jobs need ${fmtGBP(UK_GENERAL_MIN)}. Even the usual discounts stop at ${fmtGBP(UK_LOWER_MIN)}. Ask the employer exactly which rule they are using.`, SRC.ukSalary);
      else if (yearly < UK_GENERAL_MIN) add('amber', `${fmtGBP(yearly)} is below the usual ${fmtGBP(UK_GENERAL_MIN)}`, 'This only works under a lower-pay rule, for example if you are under 26, a recent graduate or have a relevant PhD. Ask the employer which rule they are using.', SRC.ukSalary);
    }
  }
  if (country === 'GB' || country === 'NL') {
    if (!company) notChecked.push('The employer: add the name on the offer letter.');
    else {
      try {
        employer = country === 'GB' ? await lookupUK(load, meta, company) : await lookupNL(load, company);
        sawList = true;
      } catch { notChecked.push('The employer: the sponsor list didn\'t load. Try again in a minute.'); }
    }
    if (employer) {
      const src = country === 'GB' ? SRC.ukRegister : SRC.ind;
      const reg = country === 'GB' ? 'UK sponsor register' : 'Dutch register of recognised sponsors';
      const e = employer.exact[0];
      if (e && country === 'GB') {
        const routes = [...new Set(employer.exact.flatMap((x) => x.routes))], ratings = [...new Set(employer.exact.flatMap((x) => x.ratings))];
        const weak = ratings.length > 0 && ratings.every((r) => /B rating/.test(r));
        const skilled = routes.some((r) => /Skilled Worker|Global Business Mobility|Scale-up/.test(r));
        const towns = [...new Set(employer.exact.map((x) => x.town).filter(Boolean))].slice(0, 3).join(', ');
        identity = true;
        add(weak || !skilled ? 'amber' : 'ok', `${e.name} is on the ${reg}`, `${towns ? towns + '. ' : ''}Licensed for: ${routes.slice(0, 4).join(', ')}.${weak ? ' It has a B rating, which limits who it can sponsor. Ask how it will sponsor you.' : ''}${!skilled ? ' That doesn\'t include the Skilled Worker route.' : ''} This shows the company exists, not that it sent your offer.`, src);
      } else if (e) {
        identity = true;
        add('ok', `${e.name} is on the ${reg}`, `${e.kvk ? `Company number (KVK) ${e.kvk}. ` : ''}This shows the company exists, not that it sent your offer.`, src);
      } else if (employer.similar.length) {
        add('amber', `No exact match for "${company}"`, `There are similar names on the ${reg}. Copy the full legal name from your offer letter, or pick the right one below.`, src);
      } else if (country === 'GB' && FULL_NAME.test(company)) {
        add('red', `"${company}" is not on the UK sponsor register`, `An employer must be on this list to sponsor a UK work visa. Check the spelling against your offer letter. If the name is right, they can't sponsor you today.`, src);
      } else {
        add('amber', `"${company}" is not on the ${reg}`, `${country === 'GB' ? 'An employer must be on this list to sponsor a UK work visa.' : 'A highly skilled migrant permit needs an employer on this list.'} If you typed a short or brand name, try the full legal name from your offer letter.`, src);
      }
    }
  } else if (company) {
    notChecked.push(`The employer: we don't have an official employer list for ${country === 'OTHER' ? 'this country' : COUNTRIES[country]}.`);
  }
  if (GULF.includes(country)) add('info', `Before you fly to ${COUNTRIES[country]}`, 'If your passport says "Emigration Check Required" (ECR), you need emigration clearance from the Indian government first. Ask to see it on eMigrate.', SRC.emigrate);
  const blank = offer.fee === undefined || offer.fee === null || offer.fee === '';
  if (blank && !fee && !Q.askMoney && !Q.sponsorFee && !asked.sponsorshipFee) notChecked.push('Money: tell us how much they want you to pay, or enter 0. It is the clearest warning sign.');
  if (txt.foreign) notChecked.push('Some of the message: we only read English for now. Phone numbers and emails were still checked.');

  // A stale list can miss a new scammer or a cancelled licence.
  const now = offer.today ? Date.parse(offer.today) : Date.now();
  const old = (d) => d && (now - Date.parse(d)) / 864e5 > 7;
  if (country === 'GB' && old(meta.uk?.asOf)) notChecked.push(`Recent changes: our copy of the UK list is from ${meta.uk.asOf}.`);
  if (old(meta.in?.asOf)) notChecked.push(`Recent changes: our copy of India's agent lists is from ${meta.in.asOf}.`);

  // 6. Result
  const has = (l) => F.some((f) => f.level === l);
  const verdict = has('red') ? 'red' : has('amber') ? 'amber' : identity ? 'confirm' : 'unknown';
  const headline = {
    red: 'Stop. Don\'t pay anything.',
    amber: 'Don\'t pay until you\'ve sorted these out.',
    confirm: 'No warning signs found. Now check it\'s really them.',
    unknown: sawList || F.length ? 'We couldn\'t confirm who is behind this offer.' : 'Not enough to check yet.',
  }[verdict];
  const steps = [];
  if (official || agentInvolved) steps.push('Ring the agent on the number shown on eMigrate, not the number they gave you, and ask if this offer is theirs.');
  if (company || !agentInvolved) steps.push('Find the company\'s website yourself, ring the number there and ask HR if they made this offer.');
  steps.push('Don\'t pay or hand over your passport until you have a signed contract and have confirmed the offer.');
  const order = { red: 0, amber: 1, ok: 2, info: 3 };
  F.sort((a, b) => order[a.level] - order[b.level]);
  return {
    verdict, headline, findings: F, steps, notChecked, employer,
    extracted: { fee, phones: txt.phones, emails: txt.emails },
    dataAsOf: { uk: meta.uk?.asOf, nl: meta.nl?.asOf, in: meta.in?.asOf },
  };
}
