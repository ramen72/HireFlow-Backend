/**
 * @author S M Samiul Hasan (https://github.com/smsamiulhasansaim)
 * AI Shortlisting — skill alias normalization
 * Part of the HireFlow team project; please keep this credit intact.
 *
 * Pure and deterministic: no I/O, no randomness, same input -> same output.
 *
 * `normalizeSkill` maps one free-text skill to its canonical lowercase form
 * ("React.js" -> "react", "Node" -> "node.js", "Postgres" -> "postgresql").
 * `expandSkills` normalizes a list, expands composite stack names into the
 * skills they stand for ("MERN" -> mongodb, express, react, node.js) and
 * de-duplicates while preserving first-seen order.
 *
 * Composite names are replaced by their parts, never kept alongside them:
 * a job asking for "MERN" is really asking for those four skills, so a
 * candidate listing the four parts separately must match in full, and a
 * candidate listing only "MERN" must match a job asking for "React".
 * Vague labels with no agreed parts ("full-stack", "frontend") are kept
 * as-is rather than expanded into skills nobody actually claimed.
 */

/** Canonical form for every known alias. Keys are pre-normalized lookup keys. */
export const SKILL_ALIASES: Readonly<Record<string, string>> = {
  // JavaScript ecosystem
  js: "javascript",
  javascript: "javascript",
  "java script": "javascript",
  ecmascript: "javascript",
  es6: "javascript",
  es2015: "javascript",
  ts: "typescript",
  typescript: "typescript",
  "type script": "typescript",
  react: "react",
  "react.js": "react",
  reactjs: "react",
  "react js": "react",
  "react native": "react native",
  reactnative: "react native",
  node: "node.js",
  "node.js": "node.js",
  nodejs: "node.js",
  "node js": "node.js",
  express: "express",
  "express.js": "express",
  expressjs: "express",
  next: "next.js",
  "next.js": "next.js",
  nextjs: "next.js",
  nest: "nestjs",
  "nest.js": "nestjs",
  nestjs: "nestjs",
  vue: "vue",
  "vue.js": "vue",
  vuejs: "vue",
  nuxt: "nuxt",
  "nuxt.js": "nuxt",
  angular: "angular",
  angularjs: "angularjs",
  "angular.js": "angularjs",
  svelte: "svelte",
  "svelte.js": "svelte",
  jquery: "jquery",
  redux: "redux",
  "redux toolkit": "redux",
  rtk: "redux",
  tailwind: "tailwind css",
  "tailwind css": "tailwind css",
  tailwindcss: "tailwind css",
  bootstrap: "bootstrap",
  html: "html",
  html5: "html",
  css: "css",
  css3: "css",
  sass: "sass",
  scss: "sass",
  less: "less",
  webpack: "webpack",
  vite: "vite",
  babel: "babel",
  deno: "deno",
  bun: "bun",

  // Languages
  python: "python",
  py: "python",
  java: "java",
  kotlin: "kotlin",
  swift: "swift",
  php: "php",
  ruby: "ruby",
  go: "go",
  golang: "go",
  rust: "rust",
  "c++": "c++",
  cpp: "c++",
  "c#": "c#",
  csharp: "c#",
  "c sharp": "c#",
  ".net": ".net",
  ".net core": ".net",
  dotnet: ".net",
  "asp.net": "asp.net",
  dart: "dart",
  scala: "scala",
  r: "r",
  sql: "sql",
  nosql: "nosql",

  // Frameworks / runtimes
  django: "django",
  flask: "flask",
  fastapi: "fastapi",
  laravel: "laravel",
  rails: "ruby on rails",
  "ruby on rails": "ruby on rails",
  spring: "spring",
  "spring boot": "spring boot",
  springboot: "spring boot",
  flutter: "flutter",
  "react native cli": "react native",
  wordpress: "wordpress",
  wp: "wordpress",

  // Databases
  mongo: "mongodb",
  mongodb: "mongodb",
  "mongo db": "mongodb",
  postgres: "postgresql",
  postgresql: "postgresql",
  "postgres sql": "postgresql",
  mysql: "mysql",
  mariadb: "mariadb",
  sqlite: "sqlite",
  redis: "redis",
  firebase: "firebase",
  firestore: "firestore",
  supabase: "supabase",
  prisma: "prisma",
  mongoose: "mongoose",
  elasticsearch: "elasticsearch",
  "elastic search": "elasticsearch",

  // Cloud / DevOps
  aws: "aws",
  "amazon web services": "aws",
  gcp: "gcp",
  "google cloud": "gcp",
  "google cloud platform": "gcp",
  azure: "azure",
  "microsoft azure": "azure",
  docker: "docker",
  kubernetes: "kubernetes",
  k8s: "kubernetes",
  "ci/cd": "ci/cd",
  cicd: "ci/cd",
  "ci cd": "ci/cd",
  jenkins: "jenkins",
  "github actions": "github actions",
  terraform: "terraform",
  ansible: "ansible",
  linux: "linux",
  nginx: "nginx",
  apache: "apache",
  git: "git",
  github: "github",
  gitlab: "gitlab",

  // APIs / architecture / data
  rest: "rest",
  "rest api": "rest",
  "rest apis": "rest",
  "restful api": "rest",
  "restful apis": "rest",
  restful: "rest",
  graphql: "graphql",
  "graph ql": "graphql",
  grpc: "grpc",
  oauth: "oauth",
  oauth2: "oauth",
  jwt: "jwt",
  microservices: "microservices",
  "micro services": "microservices",
  "machine learning": "machine learning",
  ml: "machine learning",
  "deep learning": "deep learning",
  "artificial intelligence": "artificial intelligence",
  ai: "artificial intelligence",
  "data analysis": "data analysis",
  pandas: "pandas",
  numpy: "numpy",
  tensorflow: "tensorflow",
  pytorch: "pytorch",

  // Testing / tooling / design
  jest: "jest",
  vitest: "vitest",
  cypress: "cypress",
  playwright: "playwright",
  "unit testing": "unit testing",
  figma: "figma",
  "ui/ux": "ui/ux",
  "ui ux": "ui/ux",
  ux: "ux",
  ui: "ui",
  agile: "agile",
  scrum: "scrum",
};

/**
 * Composite stack names and the concrete skills they stand for.
 * Expansion replaces the composite with these parts (see file header).
 */
export const COMPOSITE_SKILLS: Readonly<Record<string, readonly string[]>> = {
  mern: ["mongodb", "express", "react", "node.js"],
  "mern stack": ["mongodb", "express", "react", "node.js"],
  mean: ["mongodb", "express", "angular", "node.js"],
  "mean stack": ["mongodb", "express", "angular", "node.js"],
  pern: ["postgresql", "express", "react", "node.js"],
  "pern stack": ["postgresql", "express", "react", "node.js"],
  lamp: ["linux", "apache", "mysql", "php"],
  "lamp stack": ["linux", "apache", "mysql", "php"],
};

/**
 * Lookup key for a raw skill: trimmed, lowercased, parenthetical notes and
 * trailing version numbers dropped ("React (Hooks)" / "React 18" -> "react"),
 * underscores/hyphens between words become spaces ("machine-learning" ->
 * "machine learning", "node-js" -> "node js" which then aliases to node.js).
 * Dots, "+", "#" and "/" are kept: they carry meaning in node.js, c++, c#,
 * ci/cd.
 */
const lookupKey = (skill: string): string =>
  skill
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+v?\d+(?:\.\d+)*$/, "")
    .replace(/\.+$/, "")
    .trim();

/**
 * Canonical lowercase form of a single skill, or "" for blank input.
 * Unknown skills pass through in cleaned lowercase form so they can still
 * match an identical skill on the other side. Composite stack names are
 * returned as their own name here; use `expandSkills` to split them.
 */
export function normalizeSkill(skill: string): string {
  if (typeof skill !== "string") return "";
  const key = lookupKey(skill);
  if (key === "") return "";
  return SKILL_ALIASES[key] ?? key;
}

/**
 * Normalize a skill list into canonical, de-duplicated skills with
 * composite stacks expanded into their parts. Entries that pack several
 * skills into one string separated by commas/semicolons/pipes are split.
 * First-seen order is preserved, so output is deterministic for a given
 * input order. Blank entries are dropped.
 */
export function expandSkills(
  skills: readonly (string | null | undefined)[] | null | undefined,
): string[] {
  if (!skills) return [];
  const seen = new Set<string>();
  const expanded: string[] = [];

  const push = (canonical: string): void => {
    if (canonical !== "" && !seen.has(canonical)) {
      seen.add(canonical);
      expanded.push(canonical);
    }
  };

  for (const entry of skills) {
    if (typeof entry !== "string") continue;
    for (const part of entry.split(/[,;|]/)) {
      const key = lookupKey(part);
      if (key === "") continue;
      const composite = COMPOSITE_SKILLS[key];
      if (composite) {
        for (const component of composite) push(component);
      } else {
        push(SKILL_ALIASES[key] ?? key);
      }
    }
  }
  return expanded;
}
