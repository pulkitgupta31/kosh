// Card issuers and a starter catalog of popular Indian credit cards.
// Rates are effective value as % of spend. Banks change these often: every entry carries
// the month it was last checked and a source link, and every card's rules can be edited in the app.

export const ISSUERS = [
  { id: 'hdfc', name: 'HDFC Bank', color: '#1f3c88', domains: ['hdfcbank.net', 'hdfcbank.com', 'hdfc.bank.in'], match: /hdfc\s*bank/i },
  { id: 'icici', name: 'ICICI Bank', color: '#9a3412', domains: ['icicibank.com', 'icici.bank.in'], match: /icici\s*bank/i },
  { id: 'sbi', name: 'SBI Card', color: '#33388f', domains: ['sbicard.com'], match: /sbi\s*card|state bank of india/i },
  { id: 'axis', name: 'Axis Bank', color: '#7f1d3f', domains: ['axisbank.com', 'axis.bank.in', 'axisbank.co.in'], match: /axis\s*bank/i },
  { id: 'kotak', name: 'Kotak Mahindra Bank', color: '#b91c1c', domains: ['kotak.com', 'kotak.bank.in'], match: /kotak/i },
  { id: 'amex', name: 'American Express', color: '#2c6a86', domains: ['americanexpress.com', 'aexp.com', 'welcome.aexp.com'], match: /american\s*express|amex/i },
  { id: 'idfc', name: 'IDFC FIRST Bank', color: '#8f1d22', domains: ['idfcfirstbank.com', 'idfcfirst.bank.in'], match: /idfc\s*first/i },
  { id: 'hsbc', name: 'HSBC', color: '#3a3a3a', domains: ['hsbc.co.in', 'mail.hsbc.co.in', 'hsbc.bank.in'], match: /\bhsbc\b/i },
  { id: 'sc', name: 'Standard Chartered', color: '#0f6b58', domains: ['sc.com'], match: /standard\s*chartered/i },
  { id: 'au', name: 'AU Small Finance Bank', color: '#b45309', domains: ['aubank.in', 'au.bank.in'], match: /\bau\s*(small finance)?\s*bank/i },
  { id: 'rbl', name: 'RBL Bank', color: '#1e4f8a', domains: ['rblbank.com', 'rbl.bank.in'], match: /\brbl\s*bank/i },
  { id: 'indusind', name: 'IndusInd Bank', color: '#6f3326', domains: ['indusind.com', 'indusind.bank.in'], match: /indusind/i },
  // Kiwi's RuPay credit card is issued by YES BANK; Kiwi sends its statements and alerts itself (gokiwi.in).
  { id: 'yes', name: 'YES BANK', color: '#1d4e89', domains: ['yesbank.in', 'yes.bank.in', 'gokiwi.in'], match: /\byes\s*bank|\bgo\s?kiwi\b|\bkiwi\s+(?:rupay|credit|card|app|statement)/i },
  { id: 'onecard', name: 'OneCard', color: '#1c1c1e', domains: ['getonecard.app', 'onecard.app'], match: /\bone\s?card\b/i },
  { id: 'federal', name: 'Federal Bank', color: '#1f5aa6', domains: ['federalbank.co.in', 'federal.bank.in'], match: /federal\s*bank/i },
  { id: 'bob', name: 'BOBCARD', color: '#b4501b', domains: ['bobcard.co.in', 'bobfinancial.com'], match: /bobcard|bank of baroda|bob financial/i },
  { id: 'other', name: 'Other', color: '#2b3a4a', domains: [], match: null },
];
export const issuerById = (id) => ISSUERS.find((i) => i.id === id) || ISSUERS[ISSUERS.length - 1];
export const issuerByName = (name) => ISSUERS.find((i) => i.name === name) || ISSUERS.find((i) => i.match && i.match.test(name || ''));
export function issuerFromText(text = '', from = '') {
  const f = String(from).toLowerCase();
  for (const i of ISSUERS) if (i.domains.some((d) => f.includes(d))) return i;
  for (const i of ISSUERS) if (i.match && i.match.test(text)) return i;
  return null;
}
export const offersSearchUrl = (issuerName, cardName = '') =>
  'https://www.google.com/search?q=' + encodeURIComponent(`${cardName || issuerName} credit card offers this month`);

// Where people spend. "other" is a card's base rate.
export const SPEND_CATS = [
  { id: 'online', label: 'Online shopping' },
  { id: 'amazon', label: 'Amazon' },
  { id: 'flipkart', label: 'Flipkart & Myntra' },
  { id: 'food', label: 'Food delivery' },
  { id: 'grocery', label: 'Groceries' },
  { id: 'dining', label: 'Dining out' },
  { id: 'travel', label: 'Flights & hotels' },
  { id: 'cabs', label: 'Cabs' },
  { id: 'fuel', label: 'Fuel' },
  { id: 'bills', label: 'Bills & recharges' },
  { id: 'upi', label: 'UPI' },
  { id: 'movies', label: 'Movies' },
  { id: 'intl', label: 'International' },
  { id: 'other', label: 'Everything else' },
];

const r = (rate, note) => ({ r: rate, n: note });

export const CARDS = [
  {
    id: 'hdfc-millennia', issuer: 'hdfc', name: 'Millennia', network: 'Visa / Mastercard', fee: 1000, waiver: 100000,
    checked: '2026-12', src: 'https://www.hdfcbank.com/personal/products/cards/millennia-cards/millennia-credit-card',
    rewards: {
      amazon: r(5, '5% on 10 partner sites, capped ₹1,000/month'), flipkart: r(5, 'Flipkart and Myntra are partner sites'),
      food: r(5, 'Swiggy and Zomato'), cabs: r(5, 'Uber'), movies: r(5, 'BookMyShow'), online: r(1, 'Other online spends 1%'),
      fuel: r(0, 'No cashback on fuel'), upi: r(0), other: r(1, '1% on other spends'),
    },
    perks: ['1% fuel surcharge waiver', 'Lounge access unlocked by quarterly spend', 'Fee waived on ₹1 lakh yearly spend'],
  },
  {
    // The original Swiggy HDFC Bank card. HDFC now also lists Swiggy Ornge and Swiggy BLCK (below): pick the one
    // printed on your card. Rates from HDFC's card page; HDFC's page does not name the network.
    id: 'hdfc-swiggy', issuer: 'hdfc', name: 'Swiggy', aliases: ['swiggy hdfc bank credit card'], network: 'Mastercard',
    fee: 500, waiver: 200000, checked: '2026-12', src: 'https://www.hdfc.bank.in/credit-cards/swiggy-hdfc-bank-credit-card',
    cashback: 'Statement credit on the next statement',
    rewards: {
      food: r(10, 'Swiggy food, Instamart, Dineout and Genie; capped ₹1,500 a statement'), grocery: r(10, 'Only on Swiggy Instamart'),
      dining: r(10, 'Only when paid through Swiggy Dineout'),
      online: r(5, 'Online apparel, electronics, department stores, personal care, home décor, pharmacies, pet stores, discount stores and entertainment; capped ₹1,500 a statement'),
      amazon: r(5, 'When the item is in a 5% category'), flipkart: r(5, 'When the item is in a 5% category'),
      cabs: r(5, 'Local cabs are a 5% category'), movies: r(5, 'Entertainment is a 5% category'),
      bills: r(1), fuel: r(0, 'Fuel is excluded'), upi: r(0, 'Not a RuPay card, so no UPI'),
      other: r(1, '1% capped ₹500 a statement; wallet, rent, government, jewellery and EMI earn nothing'),
    },
    caps: { food: 1500, online: 1500, other: 500 },
    minTxn: 100,
    perks: ['Cashback only on spends of ₹100 or more', 'Swiggy One for 3 months if activated within 30 days', 'Fee waived on ₹2 lakh yearly spend'],
  },
  {
    id: 'hdfc-swiggy-ornge', issuer: 'hdfc', name: 'Swiggy Ornge', aliases: ['ornge'], network: 'Mastercard',
    fee: 500, waiver: 150000, checked: '2026-12', src: 'https://www.hdfc.bank.in/credit-cards/swiggy-ornge-hdfc-bank-credit-card',
    cashback: 'Statement credit',
    rewards: {
      food: r(5, 'Swiggy food, Instamart and Dineout; spends of ₹249 or more'), grocery: r(5, 'Only on Swiggy Instamart'), dining: r(5, 'Only through Swiggy Dineout'),
      online: r(5, 'Select online merchants such as Amazon, BookMyShow, Ajio and Nykaa'), amazon: r(5), movies: r(5, 'BookMyShow'),
      flipkart: r(1), fuel: r(0), upi: r(0), other: r(1, '1% on other eligible spends'),
    },
    minTxn: 249,
    perks: ['HDFC\'s page states no monthly caps', '12 months of Swiggy One after activation', 'Fee waived on ₹1.5 lakh yearly spend'],
  },
  {
    id: 'hdfc-swiggy-blck', issuer: 'hdfc', name: 'Swiggy BLCK', aliases: ['blck'], network: 'Mastercard',
    fee: 1000, waiver: 200000, checked: '2026-12', src: 'https://www.hdfc.bank.in/credit-cards/swiggy-blck-hdfc-bank-credit-card',
    cashback: 'Statement credit, used against the amount due',
    rewards: {
      food: r(10, 'Swiggy app; spends of ₹249 or more'), grocery: r(10, 'Only on Swiggy Instamart'), dining: r(10, 'Only through Swiggy Dineout'),
      online: r(5, 'Select online merchants such as Amazon, BookMyShow, Ajio and Nykaa'), amazon: r(5), movies: r(5, 'BookMyShow'),
      flipkart: r(1), fuel: r(0), upi: r(0), other: r(1, '1% on other spends of ₹100 or more'),
    },
    minTxn: 100,
    perks: ['HDFC\'s page states no monthly caps', 'First-year fee waived on ₹75,000 spend in 90 days', '3 months of Swiggy BLCK membership', 'Fee waived on ₹2 lakh yearly spend'],
  },
  {
    id: 'hdfc-tataneu-infinity', issuer: 'hdfc', name: 'Tata Neu Infinity', network: 'Visa / RuPay', fee: 1499, waiver: 300000, checked: null,
    src: null,
    rewards: {
      grocery: r(5, 'NeuCoins on BigBasket via Tata Neu'), travel: r(5, 'Air India and IHCL via Tata Neu'), online: r(1.5),
      amazon: r(1.5), flipkart: r(1.5), upi: r(1.5, 'RuPay variant on UPI'), fuel: r(0), other: r(1.5, '1.5% NeuCoins on non-Tata spends'),
    },
    perks: ['Domestic and international lounge visits', '1% fuel surcharge waiver'],
  },
  {
    id: 'hdfc-infinia', issuer: 'hdfc', name: 'Infinia Metal', network: 'Visa / Mastercard', fee: 12500, waiver: 1000000, checked: null,
    src: null,
    rewards: {
      other: r(3.3, '5 points per ₹150, best value on flights and hotels'), travel: r(3.3, 'Higher through SmartBuy accelerated points'),
      intl: r(3.3, 'Low forex markup'), fuel: r(0), upi: r(0),
    },
    perks: ['Unlimited airport lounge access', 'Golf privileges', 'Invite-only'],
  },
  {
    id: 'hdfc-regalia-gold', issuer: 'hdfc', name: 'Regalia Gold', network: 'Visa / Mastercard', fee: 2500, waiver: 400000, checked: null,
    src: null,
    rewards: { other: r(1.3, '4 points per ₹150; more through SmartBuy'), travel: r(1.3), intl: r(1.3), fuel: r(0), upi: r(0) },
    perks: ['Domestic and international lounge access', 'Milestone vouchers'],
  },
  {
    id: 'icici-amazonpay', issuer: 'icici', name: 'Amazon Pay', aliases: ['amazon pay'], network: 'Visa', fee: 0, waiver: null,
    checked: '2026-12', src: 'https://www.icici.bank.in/personal-banking/cards/credit-card/amazon-pay-credit-card',
    cashback: 'Amazon Pay balance, within 2 working days after the statement',
    rewards: {
      amazon: r(5, 'Prime members; 3% without Prime'), travel: r(5, 'Flights and hotels booked on Amazon (Prime)'),
      bills: r(2, 'Paid through Amazon Pay'), online: r(1, 'ICICI\'s page says 2% at Amazon Pay partner merchants in one place and 1% in another'),
      grocery: r(1), fuel: r(0, 'Fuel earns nothing; 1% surcharge waiver'), intl: r(0, 'International spends earn nothing; 1.99% forex markup'),
      upi: r(0, 'Visa card, so no UPI'), other: r(1, '1% everywhere else'),
    },
    perks: ['Lifetime free', 'Cashback lands as Amazon Pay balance and does not expire', '1% fuel surcharge waiver'],
  },
  {
    id: 'sbi-cashback', issuer: 'sbi', name: 'Cashback', aliases: ['cashback sbi card'], network: 'Visa', fee: 999, waiver: 200000,
    checked: '2026-12', src: 'https://www.sbicard.com/sbi-card-en/assets/docs/pdf/cashback-revised.pdf',
    cashback: 'Credited to the card account',
    rewards: {
      online: r(5, '5% online, capped ₹2,000 a statement'), amazon: r(5), flipkart: r(5), food: r(5, 'Delivery apps count as online'),
      grocery: r(5, 'Online orders; 1% in store'), travel: r(5, 'Online bookings (not railways)'), cabs: r(5, 'App bookings'), movies: r(5),
      dining: r(1, 'Paying at the restaurant is 1%'), bills: r(0, 'Utilities and insurance are excluded'),
      fuel: r(0, 'Excluded'), upi: r(0, 'Visa card, so no UPI'), intl: r(1),
      other: r(1, '1% in store, capped ₹2,000 a statement; rent, wallet, education, jewellery, gaming, tolls and government payments earn nothing'),
    },
    caps: { online: 2000, other: 2000, total: 4000 },
    perks: ['Cashback capped at ₹4,000 a statement (₹2,000 online, ₹2,000 in store) since 1 Apr 2026', 'Merchant EMI and Flexipay earn nothing', 'Fee waived on ₹2 lakh yearly spend', '1% fuel surcharge waiver'],
  },
  {
    id: 'sbi-simplyclick', issuer: 'sbi', name: 'SimplyCLICK', network: 'Visa', fee: 499, waiver: 100000, checked: null,
    src: null,
    rewards: {
      amazon: r(2.5, '10X points at partner sites'), flipkart: r(2.5, 'Myntra is a 10X partner'), movies: r(2.5, 'BookMyShow 10X'),
      travel: r(2.5, 'Cleartrip and Yatra 10X'), online: r(1.25, '5X on other online spends'), fuel: r(0), upi: r(0), other: r(0.25),
    },
    perks: ['Yearly online milestone vouchers'],
  },
  {
    id: 'axis-ace', issuer: 'axis', name: 'ACE', network: 'Visa', fee: 499, waiver: 200000,
    checked: '2026-12', src: 'https://www.axis.bank.in/cards/credit-card/axis-bank-ace-credit-card',
    rewards: {
      bills: r(5, 'Bills and recharges paid through Google Pay; capped monthly'), food: r(4, 'Swiggy and Zomato'), cabs: r(4, 'Ola'),
      online: r(1.5), amazon: r(1.5), flipkart: r(1.5), grocery: r(1.5), dining: r(1.5), travel: r(1.5), intl: r(1.5),
      fuel: r(0), upi: r(0), other: r(1.5, '1.5% unlimited'),
    },
    perks: ['Terms updated 28 Aug 2026: check Axis for the latest'],
  },
  {
    id: 'axis-flipkart', issuer: 'axis', name: 'Flipkart', network: 'Visa / Mastercard', fee: 500, waiver: 350000,
    checked: '2026-12', src: 'https://www.axis.bank.in/cards/credit-card/flipkart-axisbank-credit-card',
    rewards: {
      flipkart: r(5, '5% Flipkart, 7.5% Myntra (capped quarterly)'), travel: r(5, 'Cleartrip, capped quarterly'), food: r(4, 'Swiggy'),
      cabs: r(4, 'Uber'), movies: r(4, 'PVR'), online: r(1), amazon: r(1), fuel: r(0), upi: r(0), other: r(1),
    },
    perks: ['Tolls no longer earn cashback (2026)'],
  },
  {
    id: 'axis-atlas', issuer: 'axis', name: 'Atlas', network: 'Visa', fee: 5000, waiver: null, checked: null,
    src: null,
    rewards: { travel: r(5, '5 EDGE Miles per ₹100 on travel; value depends on how you redeem'), other: r(2, '2 miles per ₹100'), intl: r(2), fuel: r(0), upi: r(0) },
    perks: ['Milestone miles by yearly spend', 'Lounge access by tier'],
  },
  {
    id: 'hsbc-liveplus', issuer: 'hsbc', name: 'Live+', network: 'Visa', fee: 999, waiver: 200000,
    checked: '2026-12', src: 'https://www.hsbc.co.in/credit-cards/products/live-plus',
    rewards: {
      dining: r(10, '10% capped ₹1,200/month across 10% categories'), food: r(10), grocery: r(10), bills: r(10, 'Utilities joined the 10% list in Jul 2026'),
      online: r(1.5, 'Eligible shopping categories earn 10%'), amazon: r(1.5), flipkart: r(1.5), fuel: r(0), upi: r(0), other: r(1.5, '1.5% unlimited'),
    },
    perks: ['Fee waived on ₹2 lakh yearly spend'],
  },
  {
    id: 'amex-mrcc', issuer: 'amex', name: 'Membership Rewards', network: 'Amex', fee: 1500, waiver: 150000, checked: null,
    src: null,
    rewards: { other: r(1.5, '1 point per ₹50, plus monthly bonus for 4 spends of ₹1,500'), fuel: r(0), bills: r(1), upi: r(0) },
    perks: ['Gold collection redemptions give the best value'],
  },
  {
    // Kiwi's card is the YES BANK Klick RuPay credit card, used through the Kiwi app on UPI. Rates from Kiwi's
    // rewards policy; Kiwis are worth ₹0.25 each.
    id: 'yes-kiwi', issuer: 'yes', name: 'Kiwi', aliases: ['kiwi', 'klick'], network: 'RuPay', fee: 0, waiver: null,
    checked: '2026-12', src: 'https://gokiwi.in/rewards-policy-v2',
    cashback: 'Kiwis in the Kiwi app (₹0.25 each), moved to your bank account in lots of 500',
    rewards: {
      upi: r(1.5, 'Scan & pay; 2% with Kiwi Neon; cards issued before 4 Jul 2024 earn 1%'),
      dining: r(1.5, 'Scan & pay at the counter'), grocery: r(1.5, 'Scan & pay in the shop; 0.5% when ordered online'),
      online: r(0.5, 'Online payments'), amazon: r(0.5), flipkart: r(0.5), food: r(0.5, 'Delivery apps are online payments'), movies: r(0.5),
      bills: r(0, 'Utilities are an excluded category'), cabs: r(0, 'Transportation is an excluded category'), travel: r(0, 'Transportation is an excluded category'),
      fuel: r(0, '1% fuel surcharge waiver only'), intl: r(0),
      other: r(1.5, 'Scan & pay; counted in steps of ₹100'),
    },
    caps: { monthlyPctOfLimit: 1 },
    perks: [
      'Cashback counts each payment in whole ₹100 steps (₹199 earns as ₹100)',
      'Monthly cashback is capped at 1% of your credit limit',
      'Government, utilities, transportation, insurance, real estate and business services earn nothing',
      'Lifetime free',
    ],
  },
  {
    // Amex's page names no network: Amex cards run on Amex's own. Points value is Kosh's assumption (about ₹0.50
    // a point when redeemed for vouchers or travel), not Amex's figure.
    id: 'amex-platinum-reserve', issuer: 'amex', name: 'Platinum Reserve', aliases: ['platinum reserve'], network: 'American Express',
    fee: 10000, waiver: 1000000, checked: '2026-12', src: 'https://www.americanexpress.com/in/credit-cards/platinum-reserve-credit-card/',
    cashback: 'Membership Rewards points',
    rewards: {
      other: r(1, '1 Membership Rewards point per ₹50; about 1% if a point is worth ₹0.50, which depends on how you redeem'),
      travel: r(1), dining: r(1), online: r(1), amazon: r(1), flipkart: r(1), food: r(1), grocery: r(1), intl: r(1),
      fuel: r(0, 'Fuel earns no points'), bills: r(0, 'Utilities and insurance earn no points'), upi: r(0, 'Amex cards cannot be used on UPI'),
    },
    milestones: [{ every: 'month', spend: 50000, get: 'Movie or online shopping voucher (₹12,000 a year); enrol first' }],
    perks: [
      '11,000 bonus points in the first year for ₹30,000 spent in 90 days after the fee is paid',
      '₹12,000 a year in vouchers for spending ₹50,000 in each month (enrolment needed)',
      'Golf twice a month in a month with ₹50,000 spend',
      'Airport lounges in India and Priority Pass (2 free international visits a year)',
      'Accor Plus Explorer, Taj Epicure and EazyDiner Prime',
      'Cash, and EMI made at the shop counter, earn no points',
      'Fee waived on ₹10 lakh yearly spend',
    ],
  },
  {
    id: 'onecard', issuer: 'onecard', name: 'OneCard', network: 'Visa', fee: 0, waiver: null, checked: null,
    src: null,
    rewards: { other: r(0.2, '5X (about 1%) on your top two categories each month'), fuel: r(0), intl: r(0.2) },
    perks: ['Lifetime free', 'Metal card'],
  },
];
export const catalogById = (id) => CARDS.find((c) => c.id === id);
export const catalogForIssuer = (issuerId) => CARDS.filter((c) => c.issuer === issuerId);
export function guessCatalog(issuerId, text = '') {
  const t = text.toLowerCase();
  let best = null, bestLen = 0;
  for (const c of catalogForIssuer(issuerId)) {
    for (const name of [c.name, ...(c.aliases || [])]) {
      const n = name.toLowerCase();
      if (n.length > bestLen && t.includes(n)) { best = c; bestLen = n.length; }
    }
  }
  return best || catalogForIssuer(issuerId).find((c) => t.includes(c.name.toLowerCase().split(' ')[0])) || null;
}

// Best rate a user's card earns in a spend category (user overrides win over the catalog).
export function cardRate(card, cat) {
  const own = card.rules && card.rules[cat];
  if (own && own.r != null && own.r !== '') return { r: Number(own.r), n: own.n || '', src: 'yours' };
  const cat0 = card.catalogId && catalogById(card.catalogId);
  if (cat0) {
    const x = cat0.rewards[cat];
    if (x) return { ...x, src: 'catalog' };
    if (cat0.rewards.other) return { ...cat0.rewards.other, n: cat0.rewards.other.n || 'Base rate', src: 'catalog' };
  }
  const base = card.rules && card.rules.other;
  if (base && base.r != null) return { r: Number(base.r), n: base.n || 'Base rate', src: 'yours' };
  return null;
}
