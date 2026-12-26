# KayakLog

A personal mobile app to log kayak outings, track daily streaks, and analyze river stats.

Built with **Expo SDK 56** · **React Native** · **TypeScript**

---

## Features

- **Days paddled** — monthly counts, yearly goals and season comparisons
- **River flows** — current and historical readings, forecasts and opt-in level alerts
- **Daily streak tracker** — flame widget with pulse animation, confetti celebration at 5+ day streaks
- **Trip logging** — per-river entries with laps, km, time, difficulty (I–VI), star rating, and notes
- **River autocomplete** — suggests past rivers as you type, auto-fills country and difficulty
- **184-country picker** — grouped by continent with flag emoji
- **Statistics** — weekly / monthly / yearly bar charts, km, time, laps, rivers, countries, avg rating
- **My Rivers** — aggregated view grouped by country with difficulty badges and star ratings
- **Daily notifications** — configurable reminder time, skips automatically if you already logged today

## Stack

| Layer | Tech |
|---|---|
| Framework | Expo SDK 56, Expo Router (file-based) |
| Language | TypeScript (strict) |
| State | React Context (`useApp()`) |
| Storage | Supabase with per-account offline copies in AsyncStorage and sessions in SecureStore |
| Charts | react-native-gifted-charts |
| Animations | react-native-reanimated 4, react-native-confetti-cannon |
| Bottom sheets | @gorhom/bottom-sheet v5 |
| Notifications | expo-notifications |
| Date logic | date-fns v4 |

## Project Structure

```
app/
  (tabs)/
    index.tsx       # Home — streak widget + season stats
    log.tsx         # Trip log with year/month filter
    add.tsx         # Add / edit a day
    stats.tsx       # Charts and period stats
    rivers.tsx      # Rivers grouped by country
  settings.tsx      # Notifications + data summary

lib/
  types.ts          # Core interfaces (Day, River, Lap, Settings)
  AppContext.tsx     # Global state provider
  storage.ts        # AsyncStorage wrapper + seed data
  streak.ts         # Streak computation logic
  stats.ts          # Aggregation helpers for charts and cards
  filters.ts        # Filter helpers (all / year / month)
  dates.ts          # Date utilities (all date logic lives here)
  notifications.ts  # Schedule / cancel daily reminders
  countries.ts      # 184-country catalog grouped by continent

components/
  StreakWidget       # Animated streak card with week calendar
  StarRating         # 5-star SVG toggle input
  FilterSheet        # Bottom sheet for year/month filtering
  CountryPicker      # Full-screen searchable country modal
  RiverAutocomplete  # Typeahead from past river history
  DayCard            # Trip summary card for the log screen
```

## Getting Started

```bash
# Install dependencies
npm ci --ignore-scripts
npm test
npx tsc --noEmit

# Set the two public development variables described below, then run on iOS
npx expo run:ios
```

Use a signed development build or TestFlight on a phone to verify remote notifications.

## Environments

Development and production use **separate Supabase projects** so local work
can never touch real user data:

| Environment | Supabase project | Where the app gets its config |
|---|---|---|
| Local development | `kayaklog-dev` (`zphpeymhykhegeipenah`) | `.env` (gitignored) |
| Production (App Store) | `kayaklog` (`cqgglagfitznuwnpspma`) | EAS env vars, `production` environment |

Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` for the development project in `.env`.
Keep service credentials and provider keys on the server. Configure the scheduled jobs
with [scheduled_jobs.sql](supabase/scheduled_jobs.sql) and the alert tables with
[flow_alerts.sql](supabase/flow_alerts.sql). Test both on the development project first.

- `.env` must always point at **kayaklog-dev**. Never paste production keys there.
- Production env vars live in EAS (`npx eas-cli env:list --environment production`);
  `eas build --profile production` picks them up automatically.
- Schema changes go to `kayaklog-dev` first. Apply them to production only when
  shipping, and keep them **backward compatible** (additive) — users on older
  app versions keep talking to the same production database.
- The `delete-account` edge function is deployed to both projects; deploy
  updates to dev first, then to production together with the app release.

## Data Model

```typescript
interface Day {
  id: number;
  date: string;        // ISO 8601 e.g. "2026-05-26"
  notes: string;
  rivers: River[];
}

interface River {
  name: string;
  country: string;     // ISO 3166-1 alpha-2
  difficulty: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI';
  laps: Lap[];
}

interface Lap {
  km: number;
  hours: number;
  minutes: number;
  stars: number;       // 0–5
  note: string;
}
```

## License

MIT
