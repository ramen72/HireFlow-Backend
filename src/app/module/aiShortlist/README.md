# AI Shortlist Module

**Author:** S M Samiul Hasan — https://github.com/smsamiulhasansaim

AI-powered candidate shortlisting for HireFlow: ranks job candidates against a
job posting so HR reviews the top of the list first.

- `POST /api/v1/ai-shortlist/rank` (SUPER_ADMIN / ADMIN / MANAGER)
- Scoring: 40% rule-based (required skills + experience) + 60% AI evaluation
- Provider: Gemini or OpenAI, selected via `.env` (`AI_PROVIDER`, `AI_MODEL`)
- Falls back to rule-based ranking when no AI key is configured
- Candidate phone/email are never sent to the AI provider

Please keep the author credit in this module intact.
