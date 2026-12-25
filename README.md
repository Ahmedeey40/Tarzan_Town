# Tarzan Town — Ahmed Developer

The website of Ahmed Developer (Tarzan Town): products, websites he built or fixed, services, skills, designs, a prompt gallery (Takes), a video library, a community, and a full admin panel.

- **Next.js 14** (App Router, TypeScript, Tailwind)
- **Supabase**: database, sign-in and picture storage
- **Three languages**: English, Somali, Arabic (right-to-left). Visitors switch at the top; content written in the admin has a box for each language, and an empty language shows the English text.

Nothing on the public pages is written into the code: texts, contact details, numbers, products, websites, pictures and pages all come from the database and are edited in `/admin`.

## Admin (`/admin`)

| Section | What it does |
|---|---|
| Overview | New messages, takes and reviews waiting, and totals |
| Site settings | Brand, homepage top, About, contact details, social links, SEO, "What I build" |
| Products | Name, price (empty = no price, 0 = free), picture, buy link; "Show on the homepage" |
| Websites | Link to each site Ahmed built, redesigned or fixed; opens in a new tab |
| Services, Skills, Designs, Videos, FAQs | Lists shown on the site, in order |
| Takes | Prompts sent by users wait here until approved |
| Pages | Text of Learn, How it works, Help, Terms, Privacy and the page intros |
| Messages | Contact form messages: reply by email, mark read, archive |
| Reviews | Reviews sent by users wait here until approved |
| Community posts / replies | Hide or delete |
| Users | Every account; make someone admin or take it back |

The first admin is the email in the `admin_emails` table (`ahmedcrb1256@gmail.com`). Sign up with that email, confirm it, and the account is admin. An admin role only works after the email is confirmed.

## Users

People sign up with email and password and get a dashboard: profile and photo, their community posts, sending takes (prompt + picture) and writing one review. Takes and reviews appear on the site after the admin approves them.

## Database

`supabase/migrations/` holds the tables, security rules (Row Level Security) and storage buckets; `supabase/seed.sql` holds the starting content. Both are already applied to the Supabase project `tarzan-town`.

- Visitors read only published content; only an admin can change it.
- People can edit only their own posts, profile, takes and reviews.
- Limits stop spam: 3 messages an hour per email, 5 posts an hour, 10 replies in 10 minutes, 5 takes waiting, 1 review waiting.

## Deploy on Vercel

1. Import the GitHub repo, pick the branch `nextjs-supabase`. Framework: Next.js (found by itself).
2. Environment variables (all three are public by design):

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://eqfirqjocypheknktmos.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the project's anon key (Supabase → Project Settings → API Keys) |
   | `NEXT_PUBLIC_SITE_URL` | your domain, e.g. `https://globamart.online` |

3. In Supabase → Authentication → URL Configuration:
   - **Site URL**: your domain
   - **Redirect URLs**: `https://YOUR-DOMAIN/auth/callback` (add the `*.vercel.app` address too while testing)
4. Supabase's built-in email sender only sends a few emails an hour. For real sign-ups, add your own SMTP under Authentication → Emails.

### Trading Machine: Telegram bot on Supabase

The bot runs on Supabase as the Edge Function `supabase/functions/telegram-bot` (deployed with JWT checking off, because Telegram calls it; the function checks Telegram's secret header itself, and admin calls are checked as admin).

Secrets, in Supabase → Edge Functions → Secrets (never in chat, never in Vercel):

| Name | What |
|---|---|
| `TELEGRAM_BOT_TOKEN` | from @BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | 16–256 letters, numbers, `_` or `-` you invent |

Then in the admin: Trading Machine → Telegram → **Connect the bot**. That points Telegram at `https://<project>.supabase.co/functions/v1/telegram-bot`.

### Trading Machine: NOWPayments (Vercel settings, secrets only in Vercel)

| Name | What |
|---|---|
| `NOWPAYMENTS_API_KEY` | NOWPayments → Settings → API keys (secret) |
| `NOWPAYMENTS_IPN_SECRET` | NOWPayments → Settings → IPN secret (secret) |
| `NOWPAYMENTS_SANDBOX` | `true` only while testing with the NOWPayments sandbox account |

Then in the admin: Payments → **Connect NOWPayments**.

Old addresses of the static site (`/About`, `/take.html`, `/Help Center`, …) redirect to the new pages.

## Local development

```bash
cp .env.example .env.local   # fill in the values
npm install
npm run dev
```

`npm run typecheck`, `npm run lint` and `npm run build` must pass before a deploy.
