<p align="center">
  <img src="./public/foodle-art/logo.webp" alt="Foodle logo" width="280" />
</p>

<h1 align="center"><strong>Foodle</strong></h1>

<p align="center">
  <strong>A daily Wordle-style puzzle about food</strong>
</p>

<p align="center">
  <a href="https://foodle.code-orangutan.site/en"><img src="https://img.shields.io/badge/demo-live-blue" alt="Live demo" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-black" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/pnpm-10.34.5-f69220" alt="pnpm 10.34.5" />
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="#features">Features</a> ·
  <a href="#tech-stack">Tech Stack</a> ·
  <a href="https://foodle.code-orangutan.site/en">Play Foodle</a>
</p>

<p align="center">
  <a href="./README.md"><img src="https://img.shields.io/badge/lang-ko-blue.svg" alt="한국어" /></a>
  <a href="./README.en.md"><img src="https://img.shields.io/badge/lang-en-red.svg" alt="English" /></a>
</p>

---

A new puzzle goes live every day at midnight Korea Standard Time (KST). Look at the target photo and pick three of twelve pixel-art ingredients. You have up to three submissions. Each submission reveals the name of each ingredient you picked and whether it was correct, and lets you compare your dish photo with the target side by side. The solution recipe is revealed when you solve the puzzle or use all three tries.

## Table of Contents

- [Quick Start](#quick-start)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Installation & Setup](#installation--setup)
- [Project Structure](#project-structure)
- [Testing](#testing)
- [Docs](#docs)

## Quick Start

You'll need Node.js 22 (22.12 or later) or 24, pnpm 10.34.5, and Docker Compose. Clone the repository using an account with access.

```bash
git clone https://github.com/leey00nsu/foodle.git
cd foodle
pnpm install --frozen-lockfile
cp .env.example .env.local

docker compose up -d --wait db
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Once the development server is running, open the [local English home](http://localhost:3000/en) to see the bibimbap sample without provider API keys. The seed uses the legacy five-slot screen. To precompute 220 combination photos as the live daily puzzle does, follow the [authoring worker setup](#authoring-worker).

## Features

- **Daily ingredient puzzle** · Play without an account. Candidates come from a 120-ingredient catalog, and their names start out hidden. Correct picks stay locked in, and incorrect picks are ruled out for the rest of the game.
- **Sharing and leaderboard** · Once you finish, share your result as emoji or send feedback. If you solve the puzzle, you can enter a nickname on the daily leaderboard.
- **Chef records and cookbook** · Check your completed puzzles on the calendar and browse past daily dishes in the cookbook in Korean or English.
- **Automated authoring** · OpenAI creates a blueprint with the shared dish base and how each candidate is prepared and cooked. A separate worker precomputes photos for all 220 ways to choose three of the twelve ingredients through Leesfield. Gameplay retrieves the stored image for each submission.
- **Admin console** · Plan the monthly menu and review daily authoring status and combination photos. You can also browse the ingredient catalog and read submitted feedback.

## Tech Stack

| Area | Technology |
| --- | --- |
| Web | Next.js App Router, React, TypeScript, next-intl |
| UI | Tailwind CSS, Leement, Reicon, Motion |
| State and tables | TanStack Query, TanStack Table, Zustand |
| Data and authentication | PostgreSQL, Drizzle ORM, Zod, jose |
| Puzzle authoring | Node.js worker, OpenAI API, Leesfield |
| Deployment and testing | Docker Compose, Coolify, Cloudflare, Vitest |

## Installation & Setup

The default `DATABASE_URL` in `.env.example` matches the local Compose database. Store your own API keys and passwords in `.env.local`.

### Authoring Worker

Set `OPENAI_API_KEY`, `LEESFIELD_API_KEY`, and `LEESFIELD_PROJECT_ID`. Set `FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION=static-ingredients-v2` to use the v2 catalog for new puzzles. See the [runtime contract](./docs/prd/runtime-contract.md#로컬-환경과-데이터베이스) for model defaults and API permissions.

```bash
pnpm puzzle:worker
```

The worker starts preparing the next day's puzzle at 10:00 KST and records readiness on its first check at or after 22:00 KST. See [daily puzzle authoring and publication](./docs/prd/runtime-contract.md#일일-문제-출제와-게시) for the workflow.

### Admin

Set `ADMIN_PASSWORD` and a signing secret of at least 32 bytes in `ADMIN_SESSION_SECRET`, then open the [local admin console](http://localhost:3000/admin). If you run the web app at a different address, set `ADMIN_ORIGIN` to match its origin. See [admin access and setup](./docs/prd/runtime-contract.md#관리자-접근) for details.

## Project Structure

```text
src/app/         Next.js pages, admin routes, and API route handlers
src/_app/        App setup, global styles, and providers
src/_pages/      Gameplay, results, records, and cookbook screens
src/widgets/     Shared screen blocks such as navigation
src/features/    Gameplay and admin features
src/entities/    Puzzle and other domain contracts
src/shared/      Shared UI, utilities, and translations
src/server/      Authoring, scoring, admin authentication, and database
public/          Logos, food images, pixel ingredients, and other static files
drizzle/         Database migrations
scripts/         Seed, migration, and authoring worker entry points
```

## Testing

```bash
pnpm test
docker compose up -d --wait db
pnpm test:integration
pnpm build
```

Integration tests use disposable databases on local PostgreSQL and mock OpenAI and Leesfield servers. Set `FOODLE_INTEGRATION_ADMIN_URL` to use a separate test PostgreSQL instance. See [verification commands](./docs/prd/runtime-contract.md#검증-명령) for what each command checks.

## Docs

- [Product requirements](./docs/prd/foodle-prd.md)
- [Architecture overview](./docs/prd/architecture-overview.md)
- [Runtime and deployment](./docs/prd/runtime-contract.md)
- [Design system](./docs/designs/design-system.md)
