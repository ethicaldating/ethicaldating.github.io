# Ethical Dating

Dating for people who want a long-term relationship. No photos, no swiping, and at most one introduction a week.

1. An AI interviews you. You read and approve what it writes about you.
2. On Sundays you may be introduced to one person. You are each other's only match.
3. If it ends, you each explain why before meeting someone new. Anyone who felt unsafe can leave without explaining.

## How matches are chosen

1. **Hard requirements** must fit both ways: gender, age, distance and children ([SQL](db/schema.sql), `candidate_pairs`).
2. **Claude scores** each person's closest candidates on long-term compatibility, in both directions. The lower score counts ([code](api/match.js)).
3. **Couples are chosen for the whole group at once**, not first come, first served. Pairs scoring under 65 are never introduced. People who have waited longer get up to 5 extra points each ([code](lib/pairing.js)).

Introductions are written using only the text each person approved for sharing.

An AI's guess at compatibility is still a guess. Nobody can reliably predict which couples will last, so treat the scores as a careful filter.

## Put it online

The website is static and runs on GitHub Pages. The API in `api/` runs on [Vercel](https://vercel.com), with a [Neon](https://neon.com) Postgres database.

1. Create the database and load the schema: `psql "$DATABASE_URL" -1 -f db/schema.sql`
2. Set these environment variables in the Vercel project:
   - `DATABASE_URL`: the pooled Neon connection string
   - `ANTHROPIC_API_KEY`: from the [Claude Console](https://platform.claude.com). Set a monthly spend limit there first.
   - `SMTP_URL` and `EMAIL_FROM`: for sign-in codes. Gmail works with an app password: `smtps://you%40gmail.com:APP_PASSWORD@smtp.gmail.com`
   - `CRON_SECRET`: a long random string
3. Run `vercel --prod`, put the API's address in `config.js`, and push.

Matching runs on Sundays between 17:00 and 20:00 UTC (`vercel.json`).

## Reviewing reports

A reported person is kept out of matching until you look at the report, so check the `reports` table often. To clear someone, set `resolved` to true on their reports and `held` to false on their row in `profiles`. People who say they are under 18 in the interview are also held.

## Run it locally

Needs Node 22, Docker and `psql`.

```sh
npm install
docker run -d --rm -e POSTGRES_PASSWORD=local -p 127.0.0.1:5439:5432 postgres:17-alpine
docker run -d --rm -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
cat > .env <<'END'
DATABASE_URL=postgres://postgres:local@127.0.0.1:5439/postgres
SMTP_URL=smtp://127.0.0.1:1025
EMAIL_FROM="Ethical Dating <hello@example.com>"
CRON_SECRET=local
ANTHROPIC_API_KEY=test
ANTHROPIC_BASE_URL=http://127.0.0.1:8099
END
psql postgres://postgres:local@127.0.0.1:5439/postgres -1 -f db/schema.sql
node tests/fake-claude.mjs &              # or use a real key and remove ANTHROPIC_BASE_URL
node --env-file=.env tests/server.mjs &   # http://127.0.0.1:8000
npm test                                  # matching algorithm
node --env-file=.env tests/e2e.mjs        # the whole journey; deletes local users
```

Sign-in emails appear at http://127.0.0.1:8025.
