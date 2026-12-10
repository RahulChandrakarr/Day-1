// The 2027 life plan: the map's shape, the starting routine and money plan,
// and the year goals (with month milestones) the map sets up in Plan.
import type { Budget, BudgetRow, GoalSeed, MapNode, PlanTemplate, RoutineKey, RoutineRow } from "./plan-map";

// Short builder: ids come from the parent's id and the title
type Spec = Omit<MapNode, "id" | "children"> & { id?: string; children?: (Spec | string)[] };
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || "x";

function build(spec: Spec | string, parentId: string, used: Set<string>): MapNode {
  const s: Spec = typeof spec === "string" ? { title: spec } : spec;
  let id = s.id ?? (parentId ? `${parentId}.${slug(s.title)}` : slug(s.title));
  for (let i = 2; used.has(id); i++) id = `${s.id ?? `${parentId}.${slug(s.title)}`}-${i}`;
  used.add(id);
  const { children, ...rest } = s;
  const node: MapNode = { ...rest, id };
  if (children?.length) node.children = children.map((c) => build(c, id, used));
  return node;
}

// A topic with sub-topics; folded until opened
const T = (title: string, ...children: (Spec | string)[]): Spec => ({ title, closed: true, children });
const slots = (keys: [key: string, label: string | undefined, placeholder: string][]): MapNode["widget"] => ({
  kind: "slots",
  slots: keys.map(([key, label, placeholder]) => ({ key, label, placeholder })),
});

// ---------------------------------------------------------------------------
// Career
// ---------------------------------------------------------------------------
const roadmap: Spec = {
  id: "career.roadmap",
  title: "Roadmap: do it in this order",
  note: "The career plan for 2027, step by step. Each step is a goal in Plan → Year, broken into months.",
  children: [
    { title: "1 · MCA 3rd semester exam", lines: ["**Jan 1 – 10", "Only exams. Nothing else."], goal: "MCA: finish both semesters" },
    { title: "2 · Quick-switch prep + apply", lines: ["**Jan 10 – Feb (7 weeks)", "Resume, your stack, easy DSA. Apply daily."], goal: "Switch to a better job" },
    { title: "3 · Interviews → offer → notice", lines: ["**Feb – Apr (2–3 months)", "MCA 4th semester exams run alongside."], goal: "Switch to a better job" },
    { title: "4 · MNC preparation while working", lines: ["**May – Oct (6 months)", "Core DSA, CS basics, system design, 1 AI project."], goal: "MNC preparation" },
    { title: "5 · Apply to the top 20 MNCs", lines: ["**Nov 2027 – Feb 2028", "Referrals first, mock interviews, then interviews."], goal: "Apply to the top 20 MNCs" },
    { title: "6 · Start side income small", lines: ["**From May, weekends", "Freelance or 1 product, once the new job is settled."], goal: "Side income" },
    { title: "7 · English & communication", lines: ["**Every day, from January", "15–20 min: speak, record, learn 5 words."], goal: "English & communication" },
  ],
};

const mncPrep: Spec = {
  id: "career.mnc",
  title: "MNC preparation",
  lines: ["**Step 4 · May – Oct 2027 (6 months)", "Alongside the new job", "1–1.5 h weekdays, 3 h weekends"],
  goal: "MNC preparation",
  children: [
    T(
      "Common to all MNCs",
      T(
        "DSA: core 10 patterns",
        "1. Arrays & hashing",
        "2. Two pointers",
        "3. Sliding window",
        "4. Stacks",
        "5. Binary search",
        "6. Linked lists",
        "7. Trees: BFS & DFS",
        "8. Heaps: top-K",
        "9. Graphs: BFS & DFS",
        "10. 1D dynamic programming",
        T("How not to quit", "1 pattern every 2 weeks", "Easy first, then medium", "Stuck 30 min? Read the solution", "Redo it yourself next day", "1–2 problems a day, not 10"),
        { ...T("Later, only if time", "Backtracking", "Tries", "Union-find", "Dijkstra", "2D / grid DP", "Knapsack, LIS / LCS"), tentative: true },
      ),
      T("Operating systems", "Processes & threads", "CPU scheduling", "Deadlocks", "Memory & paging", "Locks & concurrency"),
      T(
        "DBMS",
        T("SQL", "Joins", "Indexes", "Normalisation", "Transactions & ACID", "Isolation levels", "Query optimisation"),
        T("NoSQL", "Document DBs: MongoDB", "Key-value: Redis", "CAP & consistency", "When to use NoSQL"),
      ),
      T("Computer networks", "OSI & TCP/IP", "TCP vs UDP", "HTTP / HTTPS", "DNS", "WebSockets", "CDN & load balancing"),
      T("OOP", "Classes & objects", "Inheritance", "Polymorphism", "Abstraction", "SOLID principles"),
      T(
        "System design",
        T("Low-level (LLD)", "Class diagrams", "Design patterns", "Parking lot", "Movie booking", "Rate limiter"),
        T("High-level (HLD)", "Scalability", "Caching", "Load balancing", "Sharding", "Message queues", "CAP theorem", "URL shortener", "Chat app"),
      ),
      T("AI-assisted coding", "Prompting for code", "Reviewing AI output", "Debugging with AI"),
      T("Behavioural", "STAR stories", "Project deep-dive", "Amazon leadership principles", "Resume polish"),
    ),
    T(
      "English & communication",
      T("Speaking fluency", "Speak 10 min daily, record it", "Shadowing: repeat after videos", "Think in English, don't translate", "Mock interviews in English"),
      T("Vocabulary", "5 new words a day, use them", "Work & tech vocabulary", "Read 1 English article daily"),
      T("Grammar basics", "Tenses", "Articles: a, an, the", "Common Indian-English mistakes"),
      T("Interview answers", "Tell me about yourself", "Explain your projects", "Why this company?", "STAR stories"),
      T("Body language", "Eye contact", "Posture & hand gestures", "Calm voice, slow pace", "Video calls: camera & light"),
      T("Professional behaviour", "Clear emails & chat messages", "Listen, don't interrupt", "Ask good questions", "Say no politely"),
    ),
    T(
      "Full-stack track",
      T(
        "Frontend",
        T("HTML & CSS", "Semantic HTML", "Flexbox & grid", "Responsive design", "Accessibility"),
        T("JavaScript", "Scope & hoisting", "Closures", "this keyword", "Prototypes", "Promises & async/await", "Event loop", "ES6+ features"),
        T("TypeScript", "Types & interfaces", "Generics", "Utility types", "Narrowing"),
        T("React", "Hooks", "State management", "Context", "Forms", "Performance", "Testing"),
        T("Next.js", "App Router", "Server components", "Data fetching & caching", "SSR / SSG", "Middleware"),
      ),
      T(
        "Backend",
        T("Node.js", "Express", "Middleware", "Streams", "Error handling"),
        T("APIs", "REST design", "GraphQL", "Auth: JWT & OAuth", "Validation", "Rate limiting"),
      ),
      T("Databases", T("SQL", "PostgreSQL / MySQL", "Joins & indexes", "Prisma ORM"), T("NoSQL", "MongoDB", "Redis caching")),
      T(
        "DevOps & cloud",
        T("Linux & Git", "Shell basics", "Git workflows"),
        T("Docker", "Images & containers", "Docker Compose"),
        T("CI/CD", "GitHub Actions", "Automated tests"),
        T("AWS", "EC2", "S3", "Lambda", "RDS"),
      ),
      T("Testing", "Unit: Jest / Vitest", "Integration", "E2E: Playwright"),
    ),
    T(
      "AI / ML engineer track",
      T("Python", "Data structures", "OOP in Python", T("Libraries", "NumPy", "Pandas", "Matplotlib", "Jupyter")),
      T("Maths for ML", "Linear algebra", "Probability & stats", "Calculus: gradients"),
      T(
        "ML basics",
        T("Supervised", "Linear regression", "Logistic regression", "Decision trees", "Random forests", "SVM"),
        T("Unsupervised", "K-means clustering", "PCA"),
        T("Evaluation", "Train / test split", "Precision, recall, F1", "Overfitting & regularisation"),
        T("Tools", "scikit-learn"),
      ),
      T(
        "Deep learning",
        T("Foundations", "Neural networks", "Backpropagation", "Optimisers"),
        T("Architectures", "CNNs", "RNNs", "Transformers & attention"),
        T("Framework", "PyTorch"),
      ),
      T("LLMs", "Tokens & embeddings", "Prompt engineering", "LLM APIs", "Tool calling", "Fine-tuning: LoRA"),
      T("RAG", "Chunking", "Embeddings", T("Vector databases", "pgvector", "Pinecone", "Chroma"), "Retrieval & reranking", "RAG evaluation"),
      T("AI agents", "Tool use", "Planning", "Memory", "Agent frameworks", "MCP"),
      T("MLOps", "Serving with FastAPI", "Docker for ML", "Experiment tracking: MLflow", "Monitoring & evals"),
    ),
    T(
      "Getting hired",
      T("Practice volume", "1–2 problems a day", "~150 problems by October", "Timed online assessments", "Revise weak patterns"),
      T("Mock interviews", "Peer mock interviews", "Think out loud while coding", "System design mocks", "Behavioural mocks"),
      T("Resume & profile", "One-page ATS-friendly resume", "Impact with numbers", "LinkedIn profile", "GitHub: pinned projects"),
      T("Portfolio projects", "1 full-stack project, live", "1 AI / LLM project, live", "Clear READMEs & demos"),
      T("Applying smart", "Referrals via LinkedIn", "Careers pages & job alerts", "Message recruiters", "Track every application"),
      T("Company-specific prep", "Past questions per company", "Interview format per company", "Amazon leadership principles"),
    ),
  ],
};

const job: Spec = {
  id: "career.job",
  title: "Job",
  lines: ["**Steps 2–3 · Jan 10 – Apr 2027", "Switch first: remote or onsite", "Next role with AI/ML exposure", "Good brand, healthy culture"],
  goal: "Switch to a better job",
  children: [
    {
      title: "Quick-switch prep (7 weeks)",
      lines: [
        "Resume + LinkedIn, polish 2 projects",
        "Revise your stack: JS, React, Node, SQL",
        "Easy DSA: arrays, strings, hashing",
        "Practise 'Tell me about yourself'",
        "Apply 5–10 jobs a day from week 2",
      ],
    },
    { title: "Remote (first choice)", lines: ["Target ₹50–60k / month"] },
    { title: "Onsite / relocate", lines: ["Target ₹70–80k / month", "Bengaluru, Pune, Mumbai or NCR"] },
    {
      title: "Top 20 MNCs to apply to",
      closed: true,
      goal: "Apply to the top 20 MNCs",
      lines: [
        "Google · Microsoft · Amazon · Meta",
        "Apple · Adobe · Salesforce · Atlassian",
        "Uber · NVIDIA · Oracle · Walmart",
        "Flipkart · Intuit · PayPal · Cisco",
        "SAP Labs · ServiceNow · Goldman Sachs",
        "JPMorgan Chase",
      ],
    },
  ],
};

const career: Spec = {
  id: "career",
  title: "Career",
  tone: "career",
  side: "left",
  children: [roadmap, mncPrep, job],
};

const college: Spec = {
  id: "college",
  title: "College",
  tone: "college",
  side: "right",
  lines: ["MCA: 2 semesters left", "MBA: if money allows"],
  children: [
    { title: "MCA 3rd semester exam", lines: ["Early January 2027"], goal: "MCA: finish both semesters" },
    { title: "MCA 4th semester", lines: ["January – March 2027", "Fee ≈ ₹20k (Mar/Apr), from savings"], goal: "MCA: finish both semesters" },
    { title: "MBA", lines: ["Start in 2027, if money allows"], tentative: true, goal: "MBA decision" },
  ],
};

// ---------------------------------------------------------------------------
// Finance (the main focus of 2027)
// ---------------------------------------------------------------------------
const finance: Spec = {
  id: "finance",
  title: "Finance",
  tone: "finance",
  side: "right",
  lines: ["Main focus of 2027"],
  children: [
    {
      id: "finance.plan",
      title: "Month-by-month plan",
      note: "50/30/20 rule: of each month's income, at most 50% on needs (rent, food, bills, EMIs), at most 30% on wants, at least 20% to savings + debt repayment. On ₹28k, needs above 50% is normal: keep wants small and still save 20%+. Left over should be ₹0 or more.",
      widget: { kind: "budget" },
      live: "budget",
    },
    {
      id: "finance.side",
      title: "Side income",
      tone: "teal",
      goal: "Side income",
      children: [
        "Freelancing / client projects",
        {
          id: "finance.side.products",
          title: "Build your own products",
          closed: true,
          children: [
            { id: "finance.side.web", title: "Web products", widget: { kind: "list", key: "products.web", placeholder: "Product name", start: 5 } },
            { id: "finance.side.app", title: "App products", widget: { kind: "list", key: "products.app", placeholder: "Product name", start: 5 } },
          ],
        },
        { title: "Social media content", lines: ["Videos on YouTube and Instagram"] },
        { title: "Stock trading", lines: ["Not dependable income"], tentative: true },
      ],
    },
    {
      id: "finance.basics",
      title: "Money basics",
      goal: "Learn money management",
      lines: [
        "50/30/20: needs, wants, savings",
        "Track every rupee for 3 months",
        "Pay yourself first on salary day",
        "Basics: SIP, mutual funds, FD",
        "Term + health insurance basics",
      ],
    },
    {
      id: "finance.savings",
      title: "Savings",
      live: "bank",
      goal: "Start investing (SIP)",
      lines: [
        "Save a fixed amount on salary day",
        "Separate account, no debit card",
        "Raise saving with every hike",
        "Start SIP after emergency fund",
      ],
    },
    {
      id: "finance.debts",
      title: "Debts & dues",
      live: "debts",
      goal: "Clear all debt",
      lines: [
        "List every debt and EMI (~₹40k)",
        "Laptop EMI ≈ ₹4k, ~10 months left",
        "MCA fee ≈ ₹20k (Mar/Apr)",
        "Clear costliest debt first",
        "No new EMIs until clear",
      ],
      widget: slots([
        ["fin.due1", "Due", "Who / what · ₹ amount"],
        ["fin.due2", "Due", "Who / what · ₹ amount"],
        ["fin.due3", "Due", "Who / what · ₹ amount"],
      ]),
    },
    {
      id: "finance.emergency",
      title: "Emergency fund",
      goal: "Emergency fund",
      lines: [
        "Target: 3–6 months of expenses",
        "Start with 1 month, then grow",
        "Keep it in a separate savings/FD",
        "Only for real emergencies",
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Health & lifestyle (drawn below the centre)
// ---------------------------------------------------------------------------
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const life: Spec = {
  id: "life",
  title: "Health & lifestyle",
  tone: "life",
  children: [
    { id: "life.weekday", title: "Weekday routine", lines: ["Monday – Friday"], widget: { kind: "routine", key: "weekday" } },
    {
      id: "life.weekend",
      title: "Weekend routine",
      children: [
        { id: "life.saturday", title: "Saturday", widget: { kind: "routine", key: "saturday" } },
        { id: "life.sunday", title: "Sunday", widget: { kind: "routine", key: "sunday" } },
      ],
    },
    {
      id: "life.fitness",
      title: "Fitness & health",
      goal: "Fitness & health",
      lines: ["Run or home workout daily", "Push-ups, squats, planks", "Stamina, not bodybuilding", "Sleep 7–8 hours", "Doctor check: frequent illness"],
    },
    {
      id: "life.reading",
      title: "Reading: 12 books",
      goal: "Read 12 books",
      widget: slots(MONTH_NAMES.map((m, i) => [`life.book${i + 1}`, m, "Book name"])),
    },
    {
      id: "life.growth",
      title: "Personal growth",
      tentative: true,
      goal: "Personal growth",
      lines: [
        "Talk to 1 new person a week",
        "1 tech meetup or event a month",
        "Explain a topic on video weekly",
        "Journal 5 minutes at night",
        "Monthly review: keep, stop, start",
      ],
    },
    {
      id: "life.habits",
      title: "Habits",
      goal: "Daily habits",
      lines: [
        "Call family every day",
        "Cook and eat your own meals",
        "Sunday: plan the coming week",
        "Phone-free first hour of the day",
        "Insurance + documents sorted",
      ],
    },
    {
      id: "life.room",
      title: "Room & cleanliness",
      lines: [
        "**Clean your room every 2nd day",
        "Clean desk, good chair, lamp",
        "Bed made daily, 10-min night tidy",
        "Weekly deep clean + laundry day",
        "Remove what you don't use",
      ],
    },
    {
      id: "life.trips",
      title: "Trips",
      widget: slots([1, 2, 3, 4].map((k) => [`life.trip${k}`, undefined, `Trip ${k}: add later`])),
    },
    {
      id: "life.style",
      title: "Clothing & style",
      closed: true,
      children: [
        { title: "Colour basics", lines: ["Neutrals go with everything:", "navy, grey, white, black, beige"] },
        { title: "Shirt + pant combos", lines: ["Light shirt + dark pant (or flip)", "Max 3 colours in one outfit"] },
        { title: "Fit before brand", lines: ["Right size: shoulders, length", "Tailor pants if needed (cheap)"] },
        { title: "Basic wardrobe", lines: ["4–5 shirts, 2–3 pants, 2 shoes", "Belt colour matches your shoes"] },
      ],
    },
    {
      id: "life.grooming",
      title: "Grooming",
      lines: ["Haircut every 4–6 weeks", "Face wash, moisturiser, sunscreen", "Beard or clean-shave routine", "Nails, deodorant, ironed clothes"],
    },
    {
      id: "life.gadgets",
      title: "Gadgets",
      widget: slots([
        ["life.phone", "Phone", "Model name"],
        ["life.headphones", "Headphones", "Model name"],
      ]),
    },
    {
      id: "life.bike",
      title: "Bike",
      lines: ["Hunter 350: first choice", "Sell the NS125 (about ₹50k)", "Buy after debt + buffer are done"],
    },
    {
      id: "life.car",
      title: "Car (later)",
      tentative: true,
      lines: ["Only when financially stable:", "no debt + emergency fund ready", "Count insurance, fuel, parking"],
      widget: slots([["life.car", "Car", "Fill in after research"]]),
    },
    {
      id: "life.fun",
      title: "Monthly fun budget",
      lines: ["Small fixed amount, guilt-free", "Movies, food out, hobbies", "Amount = 'Wants' in the money plan"],
    },
  ],
};

// ---------------------------------------------------------------------------
// Routine and money defaults
// ---------------------------------------------------------------------------
const routines: Record<RoutineKey, RoutineRow[]> = {
  weekday: [
    ["07:00", "Wake up, water, no phone"],
    ["07:15", "Run or home workout"],
    ["08:00", "Bath, groom, breakfast"],
    ["08:30", "MNC prep: DSA (1 h)"],
    ["09:30", "Get ready, quick tidy"],
    ["10:00", "Work starts"],
    ["13:30", "Lunch + 10-min walk"],
    ["19:00", "Work ends, cook dinner"],
    ["20:00", "Dinner + call family"],
    ["20:45", "Clean room (every 2nd day)"],
    ["21:15", "English: speak 15 min, record"],
    ["21:45", "Side income / revise notes"],
    ["22:30", "Read, plan tomorrow"],
    ["23:30", "Phone away, wind down"],
    ["00:00", "Sleep"],
  ],
  saturday: [
    ["07:00", "Wake up, water, no phone"],
    ["07:30", "Run or home workout"],
    ["09:00", "Breakfast"],
    ["09:30", "MNC prep (3 h)"],
    ["13:00", "Cook lunch, rest"],
    ["15:00", "Side income / content"],
    ["19:00", "Friends, fun"],
    ["00:00", "Sleep"],
  ],
  sunday: [
    ["07:00", "Wake up, water, no phone"],
    ["08:30", "Deep clean + laundry"],
    ["12:00", "Cook lunch"],
    ["14:00", "Rest, fun, friends"],
    ["18:00", "Plan the coming week"],
    ["20:00", "Call family"],
    ["00:00", "Sleep"],
  ],
};

const activities = [
  "English: speak 15 min, record",
  "English: 5 new words",
  "Wake up, water, no phone",
  "Run or home workout",
  "Bath, groom, breakfast",
  "Breakfast",
  "MNC prep: DSA",
  "MNC prep (3 h)",
  "Job prep / apply to jobs",
  "Get ready, quick tidy",
  "Work starts",
  "Work ends",
  "Lunch + 10-min walk",
  "Cook lunch",
  "Cook dinner",
  "Dinner + call family",
  "Call family",
  "Clean room (every 2nd day)",
  "Deep clean + laundry",
  "Side income / content",
  "Side income / revise notes",
  "Read, plan tomorrow",
  "Plan the coming week",
  "Friends, fun",
  "Rest",
  "Phone away, wind down",
  "Sleep",
];

const row = (inc: number, spend: number, emi: number, debt: number, one: number, save: number, focus: string): BudgetRow => {
  const needs = spend >= 20000 ? 14000 : 12000;
  return { inc, needs, wants: spend - needs, emi, debt, one, save, focus };
};
const budget: Budget = {
  startDebt: 40000,
  startSave: 0,
  rows: [
    row(28000, 15000, 4000, 0, 0, 9000, "Track every rupee. Save for MCA fee"),
    row(28000, 15000, 4000, 0, 0, 9000, "Job hunt. Keep saving for the fee"),
    row(28000, 15000, 4000, 0, 20000, 9000, "Pay MCA fee from savings"),
    row(28000, 15000, 4000, 0, 0, 9000, "Offer + notice period. No new spends"),
    row(55000, 20000, 4000, 10000, 0, 21000, "New salary: start clearing debt"),
    row(55000, 20000, 4000, 10000, 0, 21000, "Save fixed amount on salary day"),
    row(55000, 20000, 4000, 10000, 0, 21000, "Review budget, cut leaks"),
    row(55000, 20000, 4000, 10000, 0, 21000, "Debt cleared!"),
    row(55000, 20000, 4000, 0, 0, 31000, "Last laptop EMI"),
    row(55000, 20000, 0, 0, 0, 35000, "Emergency fund done. Start SIP"),
    row(55000, 20000, 0, 0, 0, 35000, "Decide on bike (if affordable)"),
    row(55000, 20000, 0, 0, 0, 35000, "Year review, plan 2028"),
  ],
};

// ---------------------------------------------------------------------------
// Year goals: each branch's plan, by month. Plan → Month and Week break these
// down further.
// ---------------------------------------------------------------------------
const goals: GoalSeed[] = [
  {
    title: "Switch to a better job",
    emoji: "💼",
    start: 1,
    end: 4,
    notes: "Remote ₹50–60k first choice, onsite ₹70–80k (Bengaluru, Pune, Mumbai or NCR). A role with AI/ML exposure, good brand, healthy culture.",
    target: 1,
    unit: "offer",
    months: {
      1: ["MCA 3rd sem exam (Jan 1–10): only exams", "Resume + LinkedIn updated", "Polish 2 projects for the resume", "Revise JS, React, Node, SQL", "Start applying: 5–10 jobs a day"],
      2: ["Easy DSA: arrays, strings, hashing", "Practise 'Tell me about yourself'", "Apply 5–10 jobs a day", "Give first interviews"],
      3: ["Interviews; note every question asked", "Keep applying until an offer", "Get an offer (remote ₹50–60k / onsite ₹70–80k)"],
      4: ["Accept offer, serve notice period", "Plan the move if onsite", "Join the new job (by May)"],
    },
  },
  {
    title: "MNC preparation",
    emoji: "🧠",
    start: 5,
    end: 10,
    notes: "Alongside the new job: 1–1.5 h weekdays, 3 h weekends. Core 10 DSA patterns, CS basics, system design, 1 AI project. 1–2 problems a day, not 10.",
    target: 150,
    unit: "problems",
    months: {
      5: ["DSA: arrays & hashing, two pointers", "OOP + SOLID revision", [`Solve 25 problems`, 25]],
      6: ["DSA: sliding window, stacks", "Operating systems basics", [`Solve 25 problems`, 25]],
      7: ["DSA: binary search, linked lists", "DBMS: SQL + NoSQL", [`Solve 25 problems`, 25]],
      8: ["DSA: trees BFS & DFS, heaps", "Computer networks", "Start the AI / LLM project", [`Solve 25 problems`, 25]],
      9: ["DSA: graphs BFS & DFS", "System design: LLD", "Finish the AI project, put it live", [`Solve 25 problems`, 25]],
      10: ["DSA: 1D dynamic programming", "System design: HLD", "Mock interviews + STAR stories", [`Solve 25 problems`, 25]],
    },
  },
  {
    title: "Apply to the top 20 MNCs",
    emoji: "🎯",
    start: 11,
    end: 12,
    notes: "Nov 2027 – Feb 2028. Referrals first, mock interviews, then interviews. Track every application.",
    target: 20,
    unit: "applications",
    months: {
      11: ["One-page ATS resume with numbers", "Ask for referrals on LinkedIn", "Apply to the first 10 MNCs", "Weekly mock interviews"],
      12: ["Apply to the other 10 MNCs", "Company-specific prep: past questions", "Interviews; revise weak patterns"],
    },
  },
  {
    title: "English & communication",
    emoji: "🗣️",
    start: 1,
    end: 12,
    notes: "Every day, 15–20 min: speak and record, learn 5 words, read 1 article. Interview answers and body language before every interview round.",
    months: {
      1: ["Speak 10 min daily and record it", "5 new words a day"],
      2: ["Practise 'Tell me about yourself' in English", "Shadowing: repeat after videos"],
      3: ["Explain your projects out loud"],
      4: ["Grammar: tenses, articles"],
      5: ["Clear emails & chat messages at the new job"],
      6: ["Read 1 English article daily"],
      7: ["Common Indian-English mistakes"],
      8: ["Body language: eye contact, posture"],
      9: ["Explain a tech topic on video"],
      10: ["Mock interviews in English"],
      11: ["STAR stories in English"],
      12: ["Record yourself: compare with January"],
    },
  },
  {
    title: "MCA: finish both semesters",
    emoji: "🎓",
    start: 1,
    end: 4,
    notes: "3rd semester exam early January; 4th semester January – March. Fee ≈ ₹20k in Mar/Apr, paid from savings.",
    months: {
      1: ["3rd semester exam (Jan 1–10)", "Start 4th semester"],
      2: ["4th semester classes + project"],
      3: ["4th semester exams", "Pay MCA fee (≈ ₹20k) from savings"],
      4: ["Results; collect documents"],
    },
  },
  {
    title: "MBA decision",
    emoji: "🏫",
    start: 6,
    end: 7,
    notes: "Start in 2027 only if money allows: after debt is clear and savings are on track.",
    months: {
      6: ["Shortlist MBA options (online / weekend)", "Check fees against the money plan"],
      7: ["Decide: start this year or wait"],
    },
  },
  {
    title: "Side income",
    emoji: "🚀",
    start: 5,
    end: 12,
    notes: "Start small on weekends once the new job is settled: freelancing, 1 own product, YouTube / Instagram videos. Stock trading is not dependable income.",
    months: {
      5: ["Pick one: freelance or 1 product"],
      6: ["Set up a freelance profile / portfolio"],
      7: ["First client or first product version"],
      8: ["Post 1 video a week"],
      9: ["Ship the product / finish 1 client project"],
      10: ["Ask for reviews, improve"],
      11: ["Second client or product update"],
      12: ["Review: what earned, what didn't"],
    },
  },
  {
    title: "Clear all debt",
    emoji: "🧾",
    start: 1,
    end: 9,
    notes: "About ₹40k of debt plus the laptop EMI (≈ ₹4k a month, ~10 months left). Clear costliest first. No new EMIs until clear.",
    target: 40000,
    unit: "₹",
    months: {
      1: ["List every debt and EMI with amounts", "Pay laptop EMI"],
      2: ["Pay laptop EMI"],
      3: ["Pay laptop EMI"],
      4: ["Pay laptop EMI"],
      5: [["Repay ₹10,000 of debt", 10000], "Pay laptop EMI"],
      6: [["Repay ₹10,000 of debt", 10000], "Pay laptop EMI"],
      7: [["Repay ₹10,000 of debt", 10000], "Pay laptop EMI"],
      8: [["Repay ₹10,000: debt cleared", 10000], "Pay laptop EMI"],
      9: ["Last laptop EMI"],
    },
  },
  {
    title: "Emergency fund",
    emoji: "🛟",
    start: 1,
    end: 10,
    notes: "Target 3–6 months of expenses, kept in a separate savings account or FD, only for real emergencies. Start with 1 month, then grow.",
    target: 120000,
    unit: "₹",
    months: {
      1: ["Open a separate savings account (no debit card)", [`Save ₹9,000`, 9000]],
      2: [[`Save ₹9,000`, 9000]],
      3: [[`Save ₹9,000`, 9000], "MCA fee comes out of this"],
      4: [[`Save ₹9,000`, 9000]],
      5: [[`Save ₹21,000`, 21000]],
      6: [[`Save ₹21,000`, 21000], "1 month of expenses saved"],
      7: [[`Save ₹21,000`, 21000]],
      8: [[`Save ₹21,000`, 21000]],
      9: [[`Save ₹31,000`, 31000]],
      10: [[`Save ₹35,000`, 35000], "Emergency fund done"],
    },
  },
  {
    title: "Start investing (SIP)",
    emoji: "📈",
    start: 10,
    end: 12,
    notes: "Only after the emergency fund is ready. Raise saving with every hike.",
    months: {
      10: ["Learn index funds vs active funds", "Start a monthly SIP"],
      11: ["Term + health insurance in place"],
      12: ["Year review: savings, SIP, plan 2028"],
    },
  },
  {
    title: "Learn money management",
    emoji: "📒",
    start: 1,
    end: 3,
    notes: "50/30/20 rule. Track every rupee for 3 months. Pay yourself first on salary day.",
    months: {
      1: ["Track every rupee in Finance", "Learn the 50/30/20 rule"],
      2: ["Keep tracking; find the leaks", "Basics: SIP, mutual funds, FD"],
      3: ["3-month review: set real numbers in the money plan", "Term + health insurance basics"],
    },
  },
  {
    title: "Fitness & health",
    emoji: "💪",
    start: 1,
    end: 12,
    notes: "Run or home workout daily: stamina, not bodybuilding. Sleep 7–8 hours. Doctor check for frequent illness.",
    months: {
      1: ["Workout daily: push-ups, squats, planks", "Wake 7 am, sleep 12"],
      2: ["Doctor check: frequent illness"],
      3: ["Run 2 km without stopping"],
      6: ["Run 5 km"],
      9: ["Health check-up"],
      12: ["Review: stamina, weight, sleep"],
    },
  },
  {
    title: "Read 12 books",
    emoji: "📚",
    start: 1,
    end: 12,
    notes: "One book a month. Names are on the map under Reading.",
    target: 12,
    unit: "books",
    months: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, [["Finish this month's book", 1]]])) as GoalSeed["months"],
  },
  {
    title: "Personal growth",
    emoji: "🌱",
    start: 1,
    end: 12,
    notes: "Talk to 1 new person a week, 1 tech meetup a month, explain a topic on video weekly, journal 5 minutes at night, monthly review: keep, stop, start.",
    months: Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [i + 1, ["1 tech meetup or event", "Monthly review: keep, stop, start"]]),
    ) as GoalSeed["months"],
  },
  {
    title: "Daily habits",
    emoji: "🏠",
    start: 1,
    end: 12,
    notes: "Call family every day, cook your own meals, clean your room every 2nd day, Sunday: plan the coming week, phone-free first hour.",
    months: {
      1: ["Sort insurance + documents", "Set up the room: desk, chair, lamp"],
      2: ["Cook most meals at home"],
      4: ["Sort clothes: basic wardrobe"],
      6: ["Plan the first trip"],
      11: ["Decide on the bike (Hunter 350) if affordable"],
    },
  },
];

const used = new Set<string>();
const root = build(
  {
    id: "root",
    title: "2027",
    lines: ["Life plan"],
    children: [career, finance, college, life],
  },
  "",
  used,
);

export const PLAN_2027: PlanTemplate = {
  id: "life-2027",
  year: 2027,
  root,
  goals,
  routines,
  activities,
  budget,
};

// The starting map for a year: the 2027 plan, or a blank one to grow
export function templateFor(year: number): PlanTemplate {
  if (year === PLAN_2027.year) return PLAN_2027;
  return {
    id: "blank",
    year,
    root: { id: "root", title: String(year), lines: ["Life plan"] },
    goals: [],
    routines,
    activities,
    budget: {
      startDebt: 0,
      startSave: 0,
      rows: Array.from({ length: 12 }, () => ({ inc: 0, needs: 0, wants: 0, emi: 0, debt: 0, one: 0, save: 0, focus: "" })),
    },
  };
}
