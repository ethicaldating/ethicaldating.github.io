# Ethical Dating

Dating for people who want a long-term relationship. No photos, no swiping, and at most one match a week.

1. People build a face, answer a few questions and take three short psychology tests.
2. On Sundays, each person gets at most one match. They are each other's only match.
3. If it ends, both say why before meeting someone new. Anyone who felt unsafe can leave without explaining.

## How matches are chosen

1. **Hard requirements** must fit both ways: gender, age, distance and children (`candidate_pairs` in [db/schema.sql](db/schema.sql)).
2. **Test results** are compared: 50% life together, 30% how they get close, 20% personality ([quiz.js](quiz.js)).
3. **Gemini scores** the best-fitting pairs once a week, from anonymous test results only ([api/match.js](api/match.js)). The final score is the average of steps 2 and 3.
4. **Couples are chosen for the whole group at once**. Pairs under 65 are never introduced, and people who have waited longer get up to 5 extra points each ([lib/pairing.js](lib/pairing.js)).

The personality test is the public-domain [Mini-IPIP](https://ipip.ori.org/MiniIPIPKey.htm). The other two were written for this app and haven't been scientifically validated. Nobody can reliably predict which couples will last, so treat the scores as a careful filter.

## Put it online

The website is static and runs on GitHub Pages. The API in `api/` runs on [Vercel](https://vercel.com), with a [Neon](https://neon.com) Postgres database.

1. Create the database and load the schema: `psql "$DATABASE_URL" -1 -f db/schema.sql`
2. Set these environment variables in the Vercel project:
   - `DATABASE_URL`: the pooled Neon connection string
   - `SMTP_URL` and `EMAIL_FROM`: for sign-in codes. Gmail works with an app password: `smtps://you%40gmail.com:APP_PASSWORD@smtp.gmail.com`
3. Run `vercel --prod`, put the API's address in `config.js`, and push.

This collects profiles. **To start matching**, also set `CRON_SECRET` (a long random string) and `GEMINI_API_KEY`, then redeploy. Matching runs on Sundays between 17:00 and 18:00 UTC.

Google doesn't allow free Gemini keys in apps offered to people in the EEA, the UK or Switzerland. Turn on billing for the key before matching people there.

## Reviewing reports

A reported person is kept out of matching until you look at the report, so check the `reports` table often. To clear someone, set `resolved` to true on their reports and `held` to false on their row in `profiles`.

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
GEMINI_API_KEY=test
GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:8099
END
psql postgres://postgres:local@127.0.0.1:5439/postgres -1 -f db/schema.sql
node tests/fake-gemini.mjs &              # or use a real key and remove GOOGLE_GEMINI_BASE_URL
node --env-file=.env tests/server.mjs &   # http://127.0.0.1:8000
npm test                                  # matching algorithm
node --env-file=.env tests/e2e.mjs        # the whole journey; deletes local users
```

Sign-in emails appear at http://127.0.0.1:8025.
