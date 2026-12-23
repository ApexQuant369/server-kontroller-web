# Server Kontroller: lightweight VPS monitor

A minimal server monitor that runs for free on Vercel and Neon. A small Bash agent on each Ubuntu
server reports CPU, RAM, disk, load and uptime every minute; the dashboard keeps 7 days of history.

<!-- Add screenshots to docs/screenshots/ and they will show here. -->

## Highlights

- Next.js dashboard with password login and signed session cookie
- Agent is a plain Bash script driven by a systemd timer, authenticated with a shared token
- Tables are created automatically on the first request; old data is pruned after 7 days

## Tech stack

Next.js, TypeScript, PostgreSQL (Neon), Vercel, Bash, systemd.

## Running

Set `DATABASE_URL`, `AGENT_TOKEN`, `ADMIN_PASSWORD` and `AUTH_SECRET` (see `.env.example`), deploy to
Vercel, then install the agent from `agent/`. Step-by-step guide: `DEVELOPMENT.md`.

---

### About the author

Built by **Ali Mustofa**, full-stack developer focused on trading platforms, dashboards and automation.
Need something similar? [Hire me on Upwork](https://www.upwork.com/freelancers/~016d0628f29feeb2b1).
