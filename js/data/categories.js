// Spending categories for transactions, subscription merchants, insurers.

export const TXN_CATS = {
  food: 'Food & dining', groceries: 'Groceries', shopping: 'Shopping', travel: 'Travel', cabs: 'Cabs', fuel: 'Fuel',
  bills: 'Bills & utilities', entertainment: 'Entertainment', health: 'Health & fitness', education: 'Education',
  insurance: 'Insurance', rent: 'Rent', emi: 'EMI & loans', cash: 'Cash', fees: 'Fees & charges', investment: 'Investments',
  transfer: 'Transfers', payment: 'Card payment', income: 'Money in', other: 'Other',
};

const RULES = [
  ['payment', /payment received|thank you for (your )?payment|bbps payment received|autopay (received|credit)|neft payment|upi payment received|imps payment rec/],
  ['groceries', /instamart|bigbasket|big basket|blinkit|grofers|zepto|dmart|d-mart|avenue supermart|jiomart|reliance fresh|reliance smart|more retail|spencer|nature'?s basket|star bazaar|ratnadeep|supermarket|kirana|swiggy instamart|amazon fresh|flipkart minutes/],
  ['food', /swiggy|zomato|domino|mcdonald|kfc|pizza|restaurant|cafe|caf[eé]|starbucks|burger|haldiram|eatsure|faasos|biryani|bakery|dineout|chai|food|kitchen|dhaba|baskin|subway/],
  ['cabs', /\buber\b|\bola\b|olacabs|ola money|rapido|blusmart|namma yatri|meru cab/],
  ['travel', /makemytrip|make my trip|goibibo|cleartrip|yatra|ixigo|irctc|indigo|interglobe|air india|vistara|akasa|spicejet|airbnb|\boyo\b|booking\.com|agoda|hotel|airways|airlines|redbus|abhibus|railway|metro rail|fastag|toll/],
  ['fuel', /petrol|fuel|hpcl|bpcl|iocl|indian oil|bharat petroleum|hindustan petroleum|\bshell\b|nayara|jio-?bp|filling st|service st/],
  ['bills', /electricity|bescom|msedcl|tata power|adani elec|bses|tneb|kseb|\bairtel\b|reliance jio|\bjio\b|vodafone|\bvi\b|bsnl|act fibernet|broadband|\bdth\b|tata play|mahanagar gas|indraprastha gas|piped gas|water board|bbps|recharge|billdesk|municipal|property tax/],
  ['entertainment', /netflix|spotify|hotstar|prime video|primevideo|sonyliv|sony liv|zee5|jiocinema|jiohotstar|bookmyshow|\bpvr\b|inox|youtube|apple\.com\/bill|apple services|itunes|google play|steam|playstation|xbox|gaana|wynk|audible/],
  ['health', /pharmacy|apollo|1mg|tata 1mg|pharmeasy|netmeds|medplus|hospital|clinic|diagnostic|labs?\b|practo|cult\.?fit|curefit|healthkart|gym/],
  ['education', /school|college|university|coursera|udemy|byju|unacademy|upgrad|vedantu|tuition/],
  ['insurance', /insurance|\blic\b|hdfc life|icici pru|max life|star health|acko|digit|care health|niva bupa|tata aig|bajaj allianz|policybazaar/],
  ['rent', /\brent\b|nobroker|cred rent|nestaway|housing\.com/],
  ['emi', /\bemi\b|loan/],
  ['cash', /\batm\b|cash withdrawal|cash adv/],
  ['fees', /\bfee\b|fees|charges|\bgst\b|igst|cgst|sgst|interest|late pay|finance charge|surcharge|markup|over ?limit/],
  ['investment', /zerodha|groww|upstox|kuvera|paytm money|mutual fund|\bsip\b|\bnps\b|\bppf\b|smallcase/],
  ['shopping', /amazon|flipkart|myntra|ajio|nykaa|meesho|tata cliq|tatacliq|croma|reliance digital|decathlon|ikea|lenskart|firstcry|h&m|zara|uniqlo|westside|lifestyle|pantaloons|shoppers stop|apple india|mall|store|mart\b|retail/],
  ['transfer', /\bupi\b|neft|imps|rtgs|transfer/],
];
export function categorize(desc = '') {
  const d = String(desc).toLowerCase();
  for (const [cat, re] of RULES) if (re.test(d)) return cat;
  return 'other';
}

// Known subscriptions: name, match, default cycle, category.
export const SUB_MERCHANTS = [
  ['Netflix', /netflix/, 'monthly'], ['Spotify', /spotify/, 'monthly'], ['YouTube Premium', /youtube ?premium|youtube/, 'monthly'],
  ['iCloud+', /icloud/, 'monthly'], ['Apple One', /apple one/, 'monthly'], ['Apple Music', /apple music/, 'monthly'], ['Apple TV+', /apple tv/, 'monthly'],
  ['Google One', /google one|google storage/, 'monthly'], ['Amazon Prime', /amazon prime|prime membership/, 'yearly'], ['Prime Video', /prime ?video/, 'monthly'],
  ['JioHotstar', /hotstar|jiocinema|jiohotstar/, 'monthly'], ['SonyLIV', /sonyliv|sony liv/, 'yearly'], ['ZEE5', /zee5/, 'yearly'],
  ['Audible', /audible/, 'monthly'], ['Kindle Unlimited', /kindle unlimited/, 'monthly'], ['Microsoft 365', /microsoft 365|office 365|microsoft\*/, 'yearly'],
  ['Xbox Game Pass', /xbox|game pass/, 'monthly'], ['PlayStation Plus', /playstation|\bpsn\b/, 'monthly'], ['Adobe', /adobe/, 'monthly'],
  ['Canva', /\bcanva\b/, 'yearly'], ['Notion', /\bnotion\b/, 'monthly'], ['Dropbox', /dropbox/, 'yearly'], ['ChatGPT', /openai|chatgpt/, 'monthly'],
  ['Claude', /anthropic|claude\.ai/, 'monthly'], ['LinkedIn Premium', /linkedin/, 'monthly'], ['Medium', /medium\.com/, 'monthly'],
  ['GitHub', /github/, 'monthly'], ['Figma', /figma/, 'monthly'], ['Duolingo', /duolingo/, 'yearly'], ['Headspace', /headspace/, 'yearly'],
  ['cult.fit', /cult\.?fit|cultpass|curefit/, 'monthly'], ['Swiggy One', /swiggy one/, 'quarterly'], ['Zomato Gold', /zomato gold/, 'quarterly'],
  ['Times Prime', /times prime/, 'yearly'], ['The Hindu', /the hindu/, 'yearly'], ['NYTimes', /nytimes|new york times/, 'monthly'],
  ['Airtel Xstream', /xstream/, 'monthly'], ['Tata Play Binge', /binge/, 'monthly'], ['Crunchyroll', /crunchyroll/, 'monthly'],
  ['JioSaavn', /saavn/, 'monthly'], ['Gaana', /gaana/, 'monthly'], ['Wynk', /wynk/, 'monthly'], ['Lionsgate Play', /lionsgate/, 'monthly'],
];
export function subMerchant(text = '') {
  const t = String(text).toLowerCase();
  // order matters: specific names before generic ones
  for (const [name, re, cycle] of SUB_MERCHANTS) if (re.test(t)) return { name, cycle };
  return null;
}

export const INSURERS = [
  'LIC', 'HDFC Life', 'ICICI Prudential Life', 'SBI Life', 'Axis Max Life', 'Tata AIA', 'Bajaj Life', 'Kotak Life', 'Aditya Birla Sun Life',
  'PNB MetLife', 'Star Health', 'Care Health', 'Niva Bupa', 'HDFC ERGO', 'ICICI Lombard', 'Bajaj General', 'Tata AIG', 'Go Digit', 'Acko',
  'ManipalCigna', 'Aditya Birla Health', 'SBI General', 'New India Assurance', 'United India', 'Oriental Insurance', 'National Insurance',
  'Royal Sundaram', 'IFFCO Tokio', 'Cholamandalam MS', 'Zuno', 'Future Generali', 'Universal Sompo', 'Reliance General', 'Other',
];
const INSURER_RE = [
  ['LIC', /\blic\b|life insurance corporation/i], ['HDFC Life', /hdfc life|hdfclife/i], ['ICICI Prudential Life', /icici pru/i], ['SBI Life', /sbi life/i],
  ['Axis Max Life', /max life|axis max/i], ['Tata AIA', /tata aia/i], ['Bajaj Life', /bajaj (allianz )?life/i], ['Kotak Life', /kotak (mahindra )?life/i],
  ['Aditya Birla Sun Life', /birla sun life/i], ['PNB MetLife', /metlife/i], ['Star Health', /star health/i], ['Care Health', /care health|careinsurance|religare health/i],
  ['Niva Bupa', /niva bupa|max bupa/i], ['HDFC ERGO', /hdfc ergo|hdfcergo/i], ['ICICI Lombard', /icici lombard/i], ['Bajaj General', /bajaj (allianz )?general/i],
  ['Tata AIG', /tata aig/i], ['Go Digit', /\bdigit\b|godigit/i], ['Acko', /\backo\b/i], ['ManipalCigna', /manipal ?cigna/i],
  ['Aditya Birla Health', /aditya birla health|abhicl/i], ['SBI General', /sbi general/i], ['New India Assurance', /new india assurance/i],
  ['United India', /united india/i], ['Oriental Insurance', /oriental insurance/i], ['National Insurance', /national insurance/i],
  ['Royal Sundaram', /royal sundaram/i], ['IFFCO Tokio', /iffco/i], ['Cholamandalam MS', /chola/i], ['Zuno', /zuno|edelweiss general/i],
  ['Future Generali', /generali/i], ['Universal Sompo', /sompo/i], ['Reliance General', /reliance general/i],
];
export function insurerFrom(text = '') {
  for (const [n, re] of INSURER_RE) if (re.test(text)) return n;
  return null;
}
export const POLICY_TYPES = [
  { value: 'term', label: 'Term life' }, { value: 'health', label: 'Health' }, { value: 'life', label: 'Life / endowment / ULIP' },
  { value: 'motor', label: 'Car or bike' }, { value: 'home', label: 'Home' }, { value: 'travel', label: 'Travel' }, { value: 'other', label: 'Other' },
];
export const policyIcon = (t) => ({ term: 'umbrella', life: 'umbrella', health: 'heart', motor: 'car', travel: 'plane', home: 'home' }[t] || 'shield');
