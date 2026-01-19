## Jarvis Operations Console

Jarvis is a personal AI command center designed to feel like a focused, always-on operations partner. The interface blends directive-based chat, live diagnostics, task management, and environmental intelligence into a single cockpit experience.

## Getting Started

Install dependencies (already handled if you used `create-next-app`):

```bash
npm install
```

Set up environment secrets. The server-side assistant integrates with OpenAI when an API key is present. Create a `.env.local` file:

```env
OPENAI_API_KEY=sk-...
```

Without a key, Jarvis falls back to an offline simulation mode.

Run the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

### Voice and Weather Access

- Grant microphone permission to dictate commands hands-free and receive spoken responses.
- Approve location sharing to populate the environmental intelligence panel automatically. You can also manually override the coordinates in the sidebar.

## Project Structure Highlights

- `src/app/page.tsx` — main client interface with chat, quick directives, task console, telemetry panels, and voice control.
- `src/app/api/chat/route.ts` — orchestrates the operations briefing, weather intel, and OpenAI handoff.
- `src/app/globals.css` — gradient-driven theme and Tailwind layers.

## Production Build

```bash
npm run lint
npm run build
npm run start
```

Deploy to Vercel once the build succeeds:

```bash
vercel deploy --prod --yes --token $VERCEL_TOKEN --name agentic-4045c16c
```
