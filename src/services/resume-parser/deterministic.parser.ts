import type {
  ParsedEducation,
  ParsedExperience,
  ParsedResumeDraft,
  ParsedResumeDraftResult
} from "./types.js";

const MONTH_NAMES: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12
};

const MONTH_PATTERN =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const DATE_TOKEN_SOURCE = `(?:${MONTH_PATTERN}\\.?,?\\s+(?:19|20)\\d{2}|(?:0?[1-9]|1[0-2])[\\/](?:19|20)\\d{2}|(?:19|20)\\d{2}[\\/-](?:0?[1-9]|1[0-2])|(?:19|20)\\d{2})`;
const BOUNDED_DATE_TOKEN = `(?<!\\d)${DATE_TOKEN_SOURCE}(?!\\d)`;
const PRESENT_TOKEN = "(?:present|current|currently|now|ongoing|today)";
const DATE_RANGE_RE = new RegExp(
  `(${BOUNDED_DATE_TOKEN})\\s*(?:–|—|(?:-|to|until)(?=\\s|$)|\\s+(?:-|to|until)\\s+)\\s*(${PRESENT_TOKEN}|${BOUNDED_DATE_TOKEN})`,
  "i"
);
const SINCE_RE = new RegExp(`\\bsince\\s+(${BOUNDED_DATE_TOKEN})`, "i");
const SINGLE_DATE_RE = new RegExp(BOUNDED_DATE_TOKEN, "gi");
const YEAR_HINT_RE = /\b(?:19|20)\d{2}\b/;

interface ParsedDateRange {
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
  matchedText: string;
}

function parseDateToken(token: string): { value: string; current: boolean } | null {
  const cleaned = token
    .toLowerCase()
    .replace(/[,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;
  if (/^(present|current|currently|now|ongoing|today)$/.test(cleaned)) {
    return { value: "", current: true };
  }

  const monthName = cleaned.match(new RegExp(`^(${MONTH_PATTERN})\\.?\\s+((?:19|20)\\d{2})$`, "i"));
  if (monthName) {
    const month = MONTH_NAMES[(monthName[1] ?? "").replace(/\./g, "").toLowerCase()];
    const year = Number(monthName[2]);
    if (month && Number.isFinite(year)) {
      return { value: `${year}-${String(month).padStart(2, "0")}`, current: false };
    }
  }

  const slashMonthFirst = cleaned.match(/^(0?[1-9]|1[0-2])[\/]((?:19|20)\d{2})$/);
  if (slashMonthFirst) {
    const month = Number(slashMonthFirst[1]);
    const year = Number(slashMonthFirst[2]);
    return { value: `${year}-${String(month).padStart(2, "0")}`, current: false };
  }

  const numericYearFirst = cleaned.match(/^((?:19|20)\d{2})[\/-](0?[1-9]|1[0-2])$/);
  if (numericYearFirst) {
    const year = Number(numericYearFirst[1]);
    const month = Number(numericYearFirst[2]);
    return { value: `${year}-${String(month).padStart(2, "0")}`, current: false };
  }

  const yearOnly = cleaned.match(/^((?:19|20)\d{2})$/);
  if (yearOnly) {
    return { value: `${yearOnly[1]}-01`, current: false };
  }
  return null;
}

export function normalizeMonthString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parsed = parseDateToken(value);
  return parsed && !parsed.current ? parsed.value : null;
}

function parseDateRange(text: string, allowSingle = false): ParsedDateRange | null {
  const rangeMatch = DATE_RANGE_RE.exec(text);
  if (rangeMatch) {
    const start = parseDateToken(rangeMatch[1] ?? "");
    const end = parseDateToken(rangeMatch[2] ?? "");
    if (start && end && !start.current) {
      return {
        startDate: start.value,
        endDate: end.current ? null : end.value,
        isCurrent: end.current,
        matchedText: rangeMatch[0]
      };
    }
  }

  const sinceMatch = SINCE_RE.exec(text);
  if (sinceMatch) {
    const start = parseDateToken(sinceMatch[1] ?? "");
    if (start && !start.current) {
      return {
        startDate: start.value,
        endDate: null,
        isCurrent: true,
        matchedText: sinceMatch[0]
      };
    }
  }

  if (allowSingle) {
    SINGLE_DATE_RE.lastIndex = 0;
    const single = SINGLE_DATE_RE.exec(text);
    if (single) {
      const parsed = parseDateToken(single[0]);
      if (parsed && !parsed.current) {
        return {
          startDate: null,
          endDate: parsed.value,
          isCurrent: false,
          matchedText: single[0]
        };
      }
    }
  }
  return null;
}

function normalizeRangeDates(range: ParsedDateRange): ParsedDateRange {
  if (!range.isCurrent && range.startDate && range.endDate && range.endDate < range.startDate) {
    return { ...range, endDate: null };
  }
  return range;
}

const ROLE_KEYWORDS_RE =
  /\b(engineer|developer|programmer|architect|scientist|analyst|designer|manager|director|lead|head|consultant|specialist|officer|associate|assistant|administrator|coordinator|supervisor|technician|accountant|recruiter|marketer|writer|editor|researcher|intern|trainee|founder|owner|president|vice president|vp|cto|ceo|cfo|devops|sre|qa|tester|product owner|scrum master)\b/i;
const COMPANY_HINT_RE =
  /\b(inc|llc|ltd|limited|corp|corporation|company|co\.|group|holdings|technologies|technology|systems|solutions|software|services|labs|laboratory|consulting|agency|bank|university|hospital|studio|media|networks|global|international)\b\.?/i;
const EDUCATION_INSTITUTION_RE =
  /\b(university|college|institute|institution|school|academy|polytechnic|varsity|seminary|conservatory)\b/i;
const DEGREE_RE =
  /\b(bachelor(?:'s)?|master(?:'s)?|doctorate|ph\.?d|mba|b\.?sc|m\.?sc|b\.?s\.?|m\.?s\.?|b\.?a\.?|m\.?a\.?|b\.?tech|m\.?tech|b\.?e\.?|m\.?e\.?|associate(?:'s)?|diploma|high school diploma|hsc|ssc|ged)\b/i;

const SKILL_DICTIONARY: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: "JavaScript", aliases: ["javascript", "es6"] },
  { canonical: "TypeScript", aliases: ["typescript", "ts"] },
  { canonical: "React", aliases: ["react", "react.js", "reactjs"] },
  { canonical: "Next.js", aliases: ["next.js", "nextjs", "next js"] },
  { canonical: "Vue.js", aliases: ["vue.js", "vuejs", "vue"] },
  { canonical: "Angular", aliases: ["angular", "angularjs"] },
  { canonical: "Svelte", aliases: ["svelte", "sveltekit"] },
  { canonical: "Node.js", aliases: ["node.js", "nodejs", "node"] },
  { canonical: "Express", aliases: ["express", "express.js", "expressjs"] },
  { canonical: "NestJS", aliases: ["nestjs", "nest.js"] },
  { canonical: "HTML", aliases: ["html", "html5"] },
  { canonical: "CSS", aliases: ["css", "css3"] },
  { canonical: "Tailwind CSS", aliases: ["tailwind", "tailwindcss", "tailwind css"] },
  { canonical: "Sass", aliases: ["sass", "scss"] },
  { canonical: "Redux", aliases: ["redux", "redux toolkit"] },
  { canonical: "GraphQL", aliases: ["graphql", "apollo graphql"] },
  { canonical: "REST APIs", aliases: ["rest api", "rest apis", "restful api", "restful apis", "restful services"] },
  { canonical: "PostgreSQL", aliases: ["postgresql", "postgres", "psql"] },
  { canonical: "MySQL", aliases: ["mysql", "mariadb"] },
  { canonical: "MongoDB", aliases: ["mongodb", "mongo"] },
  { canonical: "Redis", aliases: ["redis"] },
  { canonical: "SQLite", aliases: ["sqlite"] },
  { canonical: "SQL", aliases: ["sql"] },
  { canonical: "Prisma", aliases: ["prisma"] },
  { canonical: "Python", aliases: ["python"] },
  { canonical: "Django", aliases: ["django"] },
  { canonical: "Flask", aliases: ["flask"] },
  { canonical: "FastAPI", aliases: ["fastapi", "fast api"] },
  { canonical: "Java", aliases: ["java"] },
  { canonical: "Spring Boot", aliases: ["spring boot", "springboot", "spring"] },
  { canonical: "C#", aliases: ["c#", "c sharp"] },
  { canonical: ".NET", aliases: [".net", "dotnet", "asp.net"] },
  { canonical: "Go", aliases: ["golang", "go"] },
  { canonical: "Rust", aliases: ["rust"] },
  { canonical: "Ruby", aliases: ["ruby"] },
  { canonical: "Ruby on Rails", aliases: ["ruby on rails", "rails"] },
  { canonical: "PHP", aliases: ["php"] },
  { canonical: "Laravel", aliases: ["laravel"] },
  { canonical: "Kotlin", aliases: ["kotlin"] },
  { canonical: "Swift", aliases: ["swift"] },
  { canonical: "C++", aliases: ["c++", "cpp"] },
  { canonical: "AWS", aliases: ["aws", "amazon web services"] },
  { canonical: "Azure", aliases: ["azure", "microsoft azure"] },
  { canonical: "GCP", aliases: ["gcp", "google cloud", "google cloud platform"] },
  { canonical: "Docker", aliases: ["docker"] },
  { canonical: "Kubernetes", aliases: ["kubernetes", "k8s"] },
  { canonical: "Terraform", aliases: ["terraform"] },
  { canonical: "CI/CD", aliases: ["ci/cd", "cicd", "continuous integration", "continuous delivery"] },
  { canonical: "GitHub Actions", aliases: ["github actions"] },
  { canonical: "Jenkins", aliases: ["jenkins"] },
  { canonical: "Linux", aliases: ["linux", "unix"] },
  { canonical: "Git", aliases: ["git"] },
  { canonical: "Microservices", aliases: ["microservices", "microservice architecture"] },
  { canonical: "Kafka", aliases: ["kafka", "apache kafka"] },
  { canonical: "RabbitMQ", aliases: ["rabbitmq"] },
  { canonical: "Jest", aliases: ["jest"] },
  { canonical: "Vitest", aliases: ["vitest"] },
  { canonical: "Cypress", aliases: ["cypress"] },
  { canonical: "Playwright", aliases: ["playwright"] },
  { canonical: "Figma", aliases: ["figma"] },
  { canonical: "Agile", aliases: ["agile"] },
  { canonical: "Scrum", aliases: ["scrum"] },
  { canonical: "Machine Learning", aliases: ["machine learning", "ml"] },
  { canonical: "Deep Learning", aliases: ["deep learning"] },
  { canonical: "TensorFlow", aliases: ["tensorflow"] },
  { canonical: "PyTorch", aliases: ["pytorch"] },
  { canonical: "Pandas", aliases: ["pandas"] },
  { canonical: "NumPy", aliases: ["numpy"] },
  { canonical: "Data Analysis", aliases: ["data analysis", "data analytics"] },
  { canonical: "Power BI", aliases: ["power bi", "powerbi"] },
  { canonical: "Tableau", aliases: ["tableau"] },
  { canonical: "Microsoft Excel", aliases: ["excel", "microsoft excel"] },
  { canonical: "Project Management", aliases: ["project management"] },
  { canonical: "Product Management", aliases: ["product management"] },
  { canonical: "Communication", aliases: ["communication"] },
  { canonical: "Leadership", aliases: ["leadership"] },
  { canonical: "Problem Solving", aliases: ["problem solving"] }
];

const SKILL_PATTERNS = SKILL_DICTIONARY.flatMap((entry) =>
  entry.aliases.map((alias) => ({
    canonical: entry.canonical,
    pattern: new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(alias)}(?=$|[^A-Za-z0-9])`, "i")
  }))
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanLine(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

function titleCaseIfUpper(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed !== trimmed.toUpperCase()) return trimmed;
  return trimmed
    .toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_match, prefix: string, letter: string) => `${prefix}${letter.toUpperCase()}`);
}

function isBulletLine(line: string): boolean {
  return /^\s*(?:[•▪▫◦‣⁃·*\-–—]|\d{1,2}[.)])\s+/.test(line);
}

function stripBullet(line: string): string {
  return cleanLine(line.replace(/^\s*(?:[•▪▫◦‣⁃·*\-–—]|\d{1,2}[.)])\s+/, ""));
}

interface Section {
  key: "summary" | "skills" | "experience" | "education" | "other" | null;
  lines: string[];
}

function canonicalHeading(line: string): Section["key"] {
  const cleaned = cleanLine(
    line
      .replace(/^[#>*\-\u2022]+\s*/, "")
      .replace(/[:\s]+$/, "")
      .toLowerCase()
  );
  if (!cleaned || cleaned.length > 45) return null;
  if (
    [
      "summary",
      "professional summary",
      "profile",
      "about",
      "about me",
      "objective",
      "career objective",
      "professional profile",
      "overview"
    ].includes(cleaned)
  ) {
    return "summary";
  }
  if (
    [
      "skills",
      "technical skills",
      "core skills",
      "key skills",
      "skills & tools",
      "skills and tools",
      "technologies",
      "technical proficiencies",
      "competencies",
      "core competencies",
      "expertise"
    ].includes(cleaned)
  ) {
    return "skills";
  }
  if (
    [
      "experience",
      "work experience",
      "professional experience",
      "employment",
      "employment history",
      "work history",
      "career history",
      "relevant experience"
    ].includes(cleaned)
  ) {
    return "experience";
  }
  if (
    [
      "education",
      "academic background",
      "academics",
      "educational background",
      "education & training",
      "education and training",
      "qualifications",
      "academic qualifications"
    ].includes(cleaned)
  ) {
    return "education";
  }
  if (
    [
      "projects",
      "personal projects",
      "certifications",
      "certificates",
      "awards",
      "honors",
      "languages",
      "interests",
      "references",
      "volunteer experience",
      "publications"
    ].includes(cleaned)
  ) {
    return "other";
  }
  return null;
}

function splitSections(text: string): { preamble: string[]; sections: Section[] } {
  const lines = text.split("\n").map((line) => line.replace(/\s+/g, " ").trimEnd());
  const preamble: string[] = [];
  const sections: Section[] = [];
  let current: Section | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (current) current.lines.push("");
      continue;
    }
    const heading = canonicalHeading(trimmed);
    if (heading) {
      current = { key: heading, lines: [] };
      sections.push(current);
      continue;
    }
    if (current) {
      current.lines.push(trimmed);
    } else {
      preamble.push(trimmed);
    }
  }
  return { preamble, sections };
}

function extractEmail(text: string): string | undefined {
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : undefined;
}

function extractPhone(text: string): string | undefined {
  const candidates = new Set<string>();
  const patterns = [
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]\d{3,4}/g,
    /\+\d{9,15}\b/g,
    /\b0\d{9,13}\b/g
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const candidate = cleanLine(match[0]);
      const digitCount = candidate.replace(/\D/g, "").length;
      if (digitCount >= 9 && digitCount <= 15) candidates.add(candidate);
    }
  }
  return candidates.values().next().value;
}

function normalizeUrl(raw: string): string | undefined {
  const cleaned = raw
    .trim()
    .replace(/^[([{<"'`]+/, "")
    .replace(/[)\]}>"'`,;.]+$/, "");
  if (!cleaned) return undefined;
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const url = new URL(withProtocol);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    if (!url.hostname.includes(".")) return undefined;
    return url.toString().replace(/\/$/, "");
  } catch {
    return undefined;
  }
}

function isLikelyUrlToken(token: string, line: string): boolean {
  if (/^https?:\/\//i.test(token) || /^www\./i.test(token)) return true;
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?$/i.test(token)) return false;
  if (token.includes("/")) return true;
  if (/(portfolio|website|web site|site|blog|github|gitlab|linkedin|behance|dribbble)/i.test(line)) return true;
  return false;
}

function extractLinks(text: string): string[] {
  const links: string[] = [];
  for (const line of text.split("\n")) {
    for (const rawToken of line.split(/\s+/)) {
      if (!rawToken || rawToken.includes("@")) continue;
      const token = rawToken.replace(/^[([{<"'`]+/, "").replace(/[)\]}>"'`,;.]+$/, "");
      if (!isLikelyUrlToken(token, line)) continue;
      const normalized = normalizeUrl(token);
      if (normalized) links.push(normalized);
    }
  }
  return links;
}

function extractLinkedIn(text: string): string | undefined {
  const match = text.match(
    /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9\-_%]+\/?/i
  );
  if (!match) return undefined;
  const normalized = normalizeUrl(`https://${match[0].replace(/^https?:\/\//i, "")}`);
  return normalized?.replace(/\/$/, "");
}

function extractPortfolio(text: string, linkedinUrl: string | undefined): string | undefined {
  const links = extractLinks(text).filter((link) => {
    if (linkedinUrl && link.includes("linkedin.com")) return false;
    return !/linkedin\.com/i.test(link);
  });
  const lines = text.split("\n");
  const mentioned = links.find((link) =>
    lines.some(
      (line) =>
        line.includes(link.replace(/^https?:\/\//, "").replace(/^www\./, "")) &&
        /(portfolio|website|github|gitlab|behance|dribbble|blog)/i.test(line)
    )
  );
  if (mentioned) return mentioned;
  return (
    links.find((link) => /github\.com|gitlab\.com|behance\.net|dribbble\.com/i.test(link)) ??
    links[0]
  );
}

function extractName(preamble: string[]): string | undefined {
  for (const line of preamble.slice(0, 5)) {
    const cleaned = cleanLine(line.replace(/^[•\-*]\s*/, ""));
    if (!cleaned || cleaned.length < 2 || cleaned.length > 80) continue;
    if (/[@\d]/.test(cleaned)) continue;
    if (/(resume|curriculum vitae|vitae|profile|contact)/i.test(cleaned)) continue;
    if (/https?:|www\.|\.com\b/i.test(cleaned)) continue;
    const words = cleaned.split(/\s+/);
    if (words.length < 1 || words.length > 5) continue;
    if (!/^[\p{L}][\p{L}\s.'-]+$/u.test(cleaned)) continue;
    return titleCaseIfUpper(cleaned);
  }
  return undefined;
}

function extractLocation(preamble: string[]): string | undefined {
  for (const line of preamble.slice(0, 10)) {
    const cleaned = cleanLine(line);
    if (!cleaned || /[@\d]/.test(cleaned) || /https?:|www\./i.test(cleaned)) continue;
    if (cleaned.length > 100) continue;
    if (/^[\p{L}][\p{L} .'-]+,\s*[\p{L}][\p{L} .'-]+$/u.test(cleaned)) {
      return titleCaseIfUpper(cleaned);
    }
  }
  return undefined;
}

function extractHeadline(preamble: string[], name: string | undefined): string | undefined {
  const candidates = preamble.filter((line) => {
    const cleaned = cleanLine(line);
    if (!cleaned || cleaned === name) return false;
    if (/[@]/.test(cleaned) || /https?:|www\.|linkedin\.com/i.test(cleaned)) return false;
    if (/\d{3}/.test(cleaned)) return false;
    return cleaned.length >= 2 && cleaned.length <= 160;
  });
  const withRole = candidates.find((line) => ROLE_KEYWORDS_RE.test(line));
  if (withRole) return titleCaseIfUpper(cleanLine(withRole));
  const locationLike = (line: string) =>
    /^[\p{L}][\p{L} .'-]+,\s*[\p{L}][\p{L} .'-]+$/u.test(cleanLine(line));
  const first = candidates.find((line) => !locationLike(line));
  return first ? titleCaseIfUpper(cleanLine(first)) : undefined;
}

function extractSummary(section: Section | undefined): string | undefined {
  if (!section) return undefined;
  const lines = section.lines.map(stripBullet).filter(Boolean);
  if (lines.length === 0) return undefined;
  return lines.join(" ").replace(/\s+/g, " ").trim().slice(0, 5000) || undefined;
}

function canonicalizeSkill(raw: string): string | undefined {
  let token = cleanLine(raw)
    .replace(/^[-–—:•▪*]\s*/, "")
    .replace(/[.;]+$/, "")
    .trim();
  if (!token || token.length > 50) return undefined;
  if (/^(and|or|etc|others?|skills?)$/i.test(token)) return undefined;
  if (token.split(/\s+/).length > 6) return undefined;
  for (const entry of SKILL_DICTIONARY) {
    if (entry.aliases.some((alias) => alias.toLowerCase() === token.toLowerCase())) {
      return entry.canonical;
    }
  }
  return token;
}

function extractSkills(sections: Section[], fullText: string): string[] {
  const seen = new Set<string>();
  const skills: string[] = [];
  const add = (raw: string) => {
    const canonical = canonicalizeSkill(raw);
    if (!canonical) return;
    const key = canonical.toLowerCase();
    if (seen.has(key)) return;
    if (skills.length >= 50) return;
    seen.add(key);
    skills.push(canonical);
  };

  for (const section of sections) {
    if (section.key !== "skills") continue;
    for (const line of section.lines) {
      let content = cleanLine(line);
      if (!content) continue;
      content = content.replace(/^[^:]{1,30}:\s*/, "");
      for (const part of content.split(/[,;|•▪]|\s{2,}/)) {
        add(part);
      }
    }
  }

  for (const { canonical, pattern } of SKILL_PATTERNS) {
    if (pattern.test(fullText)) add(canonical);
  }
  return skills;
}

function cleanFragment(value: string): string {
  return cleanLine(
    value
      .replace(/^[\s|,;•▪*\-–—]+/, "")
      .replace(/[\s|,;•▪*\-–—]+$/, "")
  );
}

function splitFragments(fragments: string[]): string[] {
  const parts: string[] = [];
  for (const fragment of fragments) {
    const cleaned = cleanFragment(fragment);
    if (!cleaned) continue;
    const atSplit = cleaned.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
    if (atSplit && atSplit[1] && atSplit[2]) {
      parts.push(cleanFragment(atSplit[1]), cleanFragment(atSplit[2]));
      continue;
    }
    for (const piece of cleaned.split(/\s+[|•]\s+|\s+[—–]\s+/)) {
      const pieceClean = cleanFragment(piece);
      if (!pieceClean) continue;
      const commaParts = pieceClean.split(",").map(cleanFragment).filter(Boolean);
      if (commaParts.length === 2 && commaParts.some((part) => ROLE_KEYWORDS_RE.test(part))) {
        parts.push(commaParts[0] ?? "", commaParts[1] ?? "");
      } else {
        parts.push(pieceClean);
      }
    }
  }
  return parts.filter(Boolean);
}

function parseRoleAndCompany(fragments: string[]): { title?: string; company?: string } {
  const parts = splitFragments(fragments);
  if (parts.length === 0) return {};
  if (parts.length === 1) {
    const only = parts[0] ?? "";
    if (ROLE_KEYWORDS_RE.test(only) && !COMPANY_HINT_RE.test(only)) return { title: only };
    if (COMPANY_HINT_RE.test(only) && !ROLE_KEYWORDS_RE.test(only)) return { company: only };
    return ROLE_KEYWORDS_RE.test(only) ? { title: only } : { company: only };
  }
  const rolePart = parts.find((part) => ROLE_KEYWORDS_RE.test(part) && !COMPANY_HINT_RE.test(part))
    ?? parts.find((part) => ROLE_KEYWORDS_RE.test(part));
  const companyPart =
    parts.find((part) => part !== rolePart && COMPANY_HINT_RE.test(part)) ??
    parts.find((part) => part !== rolePart);
  const title = rolePart ?? parts[0];
  const company = companyPart ?? parts.find((part) => part !== title);
  return {
    ...(title ? { title: title.slice(0, 200) } : {}),
    ...(company ? { company: company.slice(0, 200) } : {})
  };
}

function cleanDescription(lines: string[]): string | undefined {
  const text = lines
    .map(stripBullet)
    .filter(Boolean)
    .join("\n")
    .trim();
  return text ? text.slice(0, 5000) : undefined;
}

function dateHeaderIndices(lines: string[], ranges: Array<ParsedDateRange | null>, maxLookback: number): number[][] {
  const claimed = new Set<number>();
  const result: number[][] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!ranges[i]) {
      result.push([]);
      continue;
    }
    const indices: number[] = [];
    let found = 0;
    for (let j = i - 1; j >= 0 && found < maxLookback; j -= 1) {
      const line = (lines[j] ?? "").trim();
      if (!line) continue;
      if (isBulletLine(line)) break;
      if (ranges[j]) break;
      if (claimed.has(j)) break;
      if (line.length > 140) break;
      indices.unshift(j);
      found += 1;
    }
    for (const index of indices) claimed.add(index);
    result.push(indices);
  }
  return result;
}

function parseExperienceSection(section: Section | undefined): { items: ParsedExperience[]; warnings: string[] } {
  const warnings: string[] = [];
  if (!section) return { items: [], warnings };
  const lines = section.lines;
  const ranges = lines.map((line) => parseDateRange(line));
  const dateIndices = ranges.map((range, index) => (range ? index : -1)).filter((index) => index >= 0);

  if (dateIndices.length === 0) {
    const hasText = lines.some((line) => line.trim().length > 0);
    if (!hasText) return { items: [], warnings };
    const items: ParsedExperience[] = [];
    const blocks: string[][] = [];
    let current: string[] = [];
    for (const line of lines) {
      if (!line.trim()) {
        if (current.length > 0) blocks.push(current);
        current = [];
      } else {
        current.push(line);
      }
    }
    if (current.length > 0) blocks.push(current);
    for (const block of blocks) {
      const headerLines = block.filter((line) => !isBulletLine(line)).slice(0, 2);
      const role = parseRoleAndCompany(headerLines);
      if (!role.title || !role.company) continue;
      const description = cleanDescription(block.slice(headerLines.length));
      items.push({
        title: role.title,
        company: role.company,
        startDate: null,
        endDate: null,
        isCurrent: false,
        ...(description ? { description } : {})
      });
    }
    if (items.length === 0) {
      warnings.push("We found a work experience section but could not read its dates or entries.");
    } else {
      warnings.push("Some work experience dates could not be read; review the entries before applying.");
    }
    return { items: items.slice(0, 30), warnings };
  }

  const headerIndices = dateHeaderIndices(lines, ranges, 2);
  const claimed = new Set<number>(headerIndices.flat());
  const items: ParsedExperience[] = [];
  let skipped = 0;
  let reversedDates = false;

  for (const index of dateIndices) {
    if (items.length >= 30) break;
    const rawRange = ranges[index];
    if (!rawRange) continue;
    const range = normalizeRangeDates(rawRange);
    if (!range.isCurrent && rawRange.endDate && !range.endDate) reversedDates = true;
    const fragments: string[] = [];
    for (const headerIndex of headerIndices[index] ?? []) {
      fragments.push(lines[headerIndex] ?? "");
    }
    const dateLineWithoutRange = cleanFragment((lines[index] ?? "").replace(rawRange.matchedText, " "));
    if (dateLineWithoutRange) fragments.push(dateLineWithoutRange);
    const role = parseRoleAndCompany(fragments);

    if (!role.title || !role.company) {
      skipped += 1;
    }

    const descriptionLines: string[] = [];
    for (let j = index + 1; j < lines.length; j += 1) {
      if (ranges[j]) break;
      if (claimed.has(j)) break;
      const line = (lines[j] ?? "").trim();
      if (!line) continue;
      descriptionLines.push(line);
    }

    if (role.title && role.company) {
      const description = cleanDescription(descriptionLines);
      items.push({
        title: role.title,
        company: role.company,
        startDate: range.startDate,
        endDate: range.isCurrent ? null : range.endDate,
        isCurrent: range.isCurrent,
        ...(description ? { description } : {})
      });
    }
  }

  if (skipped > 0) {
    warnings.push(
      "Some work experience entries were skipped because a role title or company name could not be read. Add them manually if needed."
    );
  }
  if (reversedDates) {
    warnings.push("At least one work experience end date appeared before its start date, so the end date was cleared.");
  }
  return { items, warnings };
}

function parseEducationSection(section: Section | undefined): { items: ParsedEducation[]; warnings: string[] } {
  const warnings: string[] = [];
  if (!section) return { items: [], warnings };
  const lines = section.lines;
  const ranges = lines.map((line) => parseDateRange(line, true));
  const dateIndices = ranges.map((range, index) => (range ? index : -1)).filter((index) => index >= 0);

  if (dateIndices.length === 0) {
    const entries = parseEducationBlocks(lines);
    if (entries.items.length === 0 && lines.some((line) => line.trim())) {
      warnings.push("We found an education section but could not read its dates or entries.");
    } else if (entries.items.length > 0) {
      warnings.push("Education dates could not be read; review the entries before applying.");
    }
    return { items: entries.items.slice(0, 30), warnings: entries.warnings.concat(warnings) };
  }

  const headerIndices = dateHeaderIndices(lines, ranges, 3);
  const claimed = new Set<number>(headerIndices.flat());
  const items: ParsedEducation[] = [];
  let skipped = 0;

  for (const index of dateIndices) {
    if (items.length >= 30) break;
    const rawRange = ranges[index];
    if (!rawRange) continue;
    const range = normalizeRangeDates(rawRange);
    const fragments: string[] = [];
    for (const headerIndex of headerIndices[index] ?? []) {
      fragments.push(lines[headerIndex] ?? "");
    }
    const dateLineWithoutRange = cleanFragment((lines[index] ?? "").replace(rawRange.matchedText, " "));
    if (dateLineWithoutRange) fragments.push(dateLineWithoutRange);
    const parsed = parseEducationFragments(fragments);
    if (!parsed) {
      skipped += 1;
      continue;
    }
    items.push({
      institution: parsed.institution,
      ...(parsed.degree ? { degree: parsed.degree } : {}),
      ...(parsed.fieldOfStudy ? { fieldOfStudy: parsed.fieldOfStudy } : {}),
      startDate: range.startDate,
      endDate: range.endDate
    });
  }

  if (skipped > 0) {
    warnings.push(
      "Some education entries were skipped because an institution name could not be read. Add them manually if needed."
    );
  }
  return { items, warnings };
}

function parseEducationFragments(
  fragments: string[]
): { institution: string; degree?: string; fieldOfStudy?: string } | null {
  const parts = splitFragments(fragments);
  if (parts.length === 0) return null;
  const institutionPart =
    parts.find((part) => EDUCATION_INSTITUTION_RE.test(part)) ??
    parts.find((part) => !DEGREE_RE.test(part));
  const degreePart = parts.find((part) => DEGREE_RE.test(part) && part !== institutionPart) ??
    parts.find((part) => DEGREE_RE.test(part));

  if (!institutionPart) return null;
  let degree: string | undefined;
  let fieldOfStudy: string | undefined;
  if (degreePart) {
    const inMatch = degreePart.match(/^(.*?)\s+in\s+(.+)$/i);
    if (inMatch && inMatch[1] && inMatch[2]) {
      degree = cleanFragment(inMatch[1]).slice(0, 200) || undefined;
      fieldOfStudy = cleanFragment(inMatch[2]).slice(0, 200) || undefined;
    } else {
      degree = cleanFragment(degreePart).slice(0, 200) || undefined;
    }
  }
  return {
    institution: cleanFragment(institutionPart).slice(0, 200),
    ...(degree ? { degree } : {}),
    ...(fieldOfStudy ? { fieldOfStudy } : {})
  };
}

function parseEducationBlocks(lines: string[]): { items: ParsedEducation[]; warnings: string[] } {
  const items: ParsedEducation[] = [];
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (!line.trim()) {
      if (current.length > 0) blocks.push(current);
      current = [];
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) blocks.push(current);
  for (const block of blocks) {
    const parsed = parseEducationFragments(block.slice(0, 3).filter((line) => !isBulletLine(line)));
    if (!parsed || !parsed.degree) continue;
    items.push({
      institution: parsed.institution,
      ...(parsed.degree ? { degree: parsed.degree } : {}),
      ...(parsed.fieldOfStudy ? { fieldOfStudy: parsed.fieldOfStudy } : {}),
      startDate: null,
      endDate: null
    });
  }
  return { items, warnings: [] };
}

function monthIndex(monthString: string): number | null {
  const match = monthString.match(/^((?:19|20)\d{2})-(0[1-9]|1[0-2])$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year * 12 + (month - 1);
}

function calculateExperienceYears(experiences: ParsedExperience[], now: Date): number | undefined {
  const intervals: Array<[number, number]> = [];
  const currentIndex = now.getUTCFullYear() * 12 + now.getUTCMonth();
  for (const experience of experiences) {
    if (!experience.startDate) continue;
    const start = monthIndex(experience.startDate);
    if (start == null) continue;
    let end: number | null = null;
    if (experience.isCurrent) {
      end = currentIndex;
    } else if (experience.endDate) {
      end = monthIndex(experience.endDate);
    }
    if (end == null || end < start) continue;
    intervals.push([start, end]);
  }
  if (intervals.length === 0) return undefined;
  intervals.sort((a, b) => a[0] - b[0]);
  let totalMonths = 0;
  let currentStart = intervals[0]?.[0] ?? 0;
  let currentEnd = intervals[0]?.[1] ?? 0;
  for (let i = 1; i < intervals.length; i += 1) {
    const next = intervals[i];
    if (!next) continue;
    if (next[0] <= currentEnd + 1) {
      currentEnd = Math.max(currentEnd, next[1]);
    } else {
      totalMonths += currentEnd - currentStart;
      currentStart = next[0];
      currentEnd = next[1];
    }
  }
  totalMonths += currentEnd - currentStart;
  if (totalMonths <= 0) return undefined;
  return Math.min(80, Math.max(0, Math.round(totalMonths / 12)));
}

function extractYearsMentioned(summary: string | undefined, fullText: string): number | undefined {
  const source = `${summary ?? ""}\n${fullText.slice(0, 3000)}`;
  const match = source.match(/\b(\d{1,2})\+?\s+years?(?:\s+of)?\s+(?:professional\s+|relevant\s+|hands-on\s+)?experience\b/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) && value >= 0 && value <= 80 ? value : undefined;
}

export function parseResumeDeterministically(text: string, now: Date = new Date()): ParsedResumeDraftResult {
  const cleanedText = text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").trim();
  const { preamble, sections } = splitSections(cleanedText);
  const warnings: string[] = [];

  const email = extractEmail(cleanedText);
  const phone = extractPhone(cleanedText.slice(0, 2500));
  const linkedinUrl = extractLinkedIn(cleanedText.slice(0, 3000));
  const portfolioUrl = extractPortfolio(`${preamble.join("\n")}\n${cleanedText.slice(0, 1500)}`, linkedinUrl);
  const fullName = extractName(preamble);
  const location = extractLocation(preamble);
  const headline = extractHeadline(preamble, fullName);
  const summarySection = sections.find((section) => section.key === "summary");
  const summary = extractSummary(summarySection);
  const skills = extractSkills(sections, cleanedText);

  const experienceSection = sections.find((section) => section.key === "experience");
  const educationSection = sections.find((section) => section.key === "education");
  const experienceResult = parseExperienceSection(experienceSection);
  const educationResult = parseEducationSection(educationSection);
  warnings.push(...experienceResult.warnings, ...educationResult.warnings);

  const experiences = experienceResult.items;
  const education = educationResult.items;
  const experienceYears =
    calculateExperienceYears(experiences, now) ??
    extractYearsMentioned(summary, cleanedText);

  const draft: ParsedResumeDraft = {};
  if (fullName) draft.fullName = fullName;
  if (phone) draft.phone = phone;
  if (location) draft.location = location;
  if (headline) draft.headline = headline;
  if (summary) draft.summary = summary;
  if (skills.length > 0) draft.skills = skills;
  if (experienceYears != null) draft.experienceYears = experienceYears;
  if (linkedinUrl) draft.linkedinUrl = linkedinUrl;
  if (portfolioUrl) draft.portfolioUrl = portfolioUrl;
  if (experiences.length > 0) draft.experiences = experiences;
  if (education.length > 0) draft.education = education;

  if (email && !fullName && !skills.length) {
    warnings.push("Most profile details could not be detected; review the file or fill in your profile manually.");
  }

  return { draft, warnings: [...new Set(warnings)], parser: "DETERMINISTIC" };
}
