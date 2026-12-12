// Guessing a category for a payment read from a bank email, from who it was
// paid to. Safe for server and client: no database here. The guess is only a
// default; the person approves or changes it on the "From your bank" card.

export type CategoryGuess = {
  name: string;
  // Other names an existing category may go by, so a second one isn't made
  aliases?: string[];
};

// Shop names arrive shouted, cut short and often glued together
// ("Guptakiranaevamgene"), so the telling words are matched anywhere and only
// the short ones as whole words. The first rule that matches wins.
const SPEND_RULES: [CategoryGuess, RegExp][] = [
  [
    { name: "Fuel", aliases: ["petrol", "fuel & petrol"] },
    /petrol|\bfuels?\b|filling st|service station|hpcl|bpcl|iocl|indian ?oil|bharat ?petro|hindustan ?petro/,
  ],
  [
    { name: "Electricity", aliases: ["electricity bill"] },
    /electricity|electric (?:bill|board)|power distribution|vidyut (?:vitran|vibhag)|cspdcl|msedcl|mseb|bescom|tneb|uppcl|discom/,
  ],
  [
    { name: "Health", aliases: ["medical"] },
    /medical|medico|pharma|chemist|hospital|clinic|diagnostic|patholog|apollo|medplus|\b1mg\b|dental|^dr\.? /,
  ],
  [
    { name: "Groceries", aliases: ["grocery"] },
    /kirana|grocer|supermarket|super market|provision|general st|\bmart\b|bigbasket|blinkit|zepto|instamart|d-?mart|dairy|vegetable|sabzi|\bfruits?\b/,
  ],
  [
    { name: "Food", aliases: ["food & dining"] },
    /swiggy|zomato|restaurant|\bcafe\b|dhaba|\btea\b|\bchai|sweets|bakery|biryani|pizza|burger|juice|canteen|tiffin|hotel|\bfoods?\b|\bkfc\b|domino|mcdonald|\bpaan\b|\bpan(?: (?:shop|palace|center|centre|corner|bhandar))?$/,
  ],
  [
    { name: "Transport", aliases: ["travel"] },
    /\buber\b|\bola\b|rapido|irctc|redbus|\bmetro\b|railway|travels|fastag|\btoll\b|parking|indigo|air india/,
  ],
  [
    { name: "Bills" },
    /\bjio|airtel|vodafone|\bbsnl\b|recharge|broadband|fibernet|\bdth\b|tata ?play|water (?:bill|board|supply)|gas agency|indane|bharat ?gas|\bhp gas\b|insurance|\blic\b|\brent\b/,
  ],
  [
    { name: "Education" },
    /school|college|university|academy|coaching|classes|tuition|udemy|coursera|book (?:depot|store)|stationer/,
  ],
  [
    { name: "Entertainment" },
    /netflix|spotify|hotstar|prime video|youtube|bookmyshow|\bpvr\b|inox|cinema|gaming/,
  ],
  [{ name: "EMI" }, /\bemi\b|bajaj finance|finance (?:ltd|limited)|\bloan\b/],
  [
    { name: "Shopping" },
    /amazon|flipkart|myntra|meesho|\bajio\b|nykaa|garment|cloth|fashion|footwear|\bshoes?\b|jewel|electronic|electrical|hardware|mobile (?:shop|store)|\bmall\b|bazaa?r/,
  ],
];

const BUSINESS = /store|traders?|enterprise|\bpvt\b|\bltd\b|\bllp\b|agency|cent(?:er|re)\b|\bshop\b|services?\b/;

const PERSONAL: CategoryGuess = { name: "Personal", aliases: ["personal expense"] };
const OTHER: CategoryGuess = { name: "Other" };

export function guessCategory(payment: {
  direction: "debit" | "credit";
  merchant: string | null;
  body: string;
}): CategoryGuess {
  const who = (payment.merchant ?? "").toLowerCase().trim();
  // The bank's own line says whether the other side is a person's account
  // (P2A, P2P) or a registered merchant (P2M)
  const toPerson =
    /\b(?:UPI|IMPS)\/P2[AP]\//i.test(payment.body) && who !== "" && !BUSINESS.test(who);

  if (payment.direction === "credit") {
    if (/salary/i.test(payment.body)) return { name: "Salary" };
    if (/refund|cashback|reversal|reversed/i.test(payment.body)) return { name: "Refunds" };
    return toPerson ? PERSONAL : OTHER;
  }

  const rule = SPEND_RULES.find(([, words]) => words.test(who));
  if (rule) return rule[0];
  return toPerson ? PERSONAL : OTHER;
}
