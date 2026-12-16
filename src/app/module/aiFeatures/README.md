# AI Features Module

**Author:** S M Samiul Hasan — https://github.com/smsamiulhasansaim

The remaining AI feature areas from the HireFlow plan. Candidate-job
matching/shortlisting lives in the `aiShortlist` module.

| Endpoint | What it does |
| --- | --- |
| `POST /api/v1/ai/resume-parse` | Resume text → structured profile (name, skills, experience, education, summary) |
| `POST /api/v1/ai/candidate-summary` | Recruiter-friendly candidate summary with strengths and watch points |
| `POST /api/v1/ai/interview-questions` | Interview questions tailored to the job and candidate |
| `POST /api/v1/ai/interview-feedback` | Interview notes → summary, strengths, concerns, recommendation |
| `POST /api/v1/ai/insights` | Pipeline stage counts, average days per stage, bottleneck stage (no AI call needed) |

All endpoints are restricted to SUPER_ADMIN / ADMIN / MANAGER.
AI provider is selected via `.env` (`AI_PROVIDER`, `GEMINI_API_KEY` /
`OPENAI_API_KEY`). AI is decision-support only — final hiring decisions
stay with humans, and protected attributes are never used.

Please keep the author credit in this module intact.
