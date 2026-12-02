# Opportunity Radar

**Opportunity Radar** helps Indian college students find **currently open** internships, hackathons, competitions, scholarships, fellowships, and open-source programs matched to their profile using live web data.

It combines:
- **TinyFish Search & Fetch APIs** for live web discovery and clean page extraction across 20 trusted Indian and global student portals.
- **Google Gemini (`@google/genai`)** for understanding your profile, triaging search results, and extracting structured, verified opportunities with fit scores and evidence quotes.
- **Next.js App Router + Server-Sent Events (SSE)** for real-time progress streaming and deterministic expiration filtering.

---

## Setup (4 Steps)

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Add your API keys to `.env.local`**
   Copy `.env.example` to `.env.local` (or edit `.env.local` directly) and fill in:
   ```env
   TINYFISH_API_KEY=your_tinyfish_api_key_here
   OPENROUTER_API_KEY=your_openrouter_api_key_here
   OPENROUTER_MODEL=openrouter/free
   ```

3. **Test the 20 trusted sources**
   ```bash
   npm run test:sources
   ```
   This fetches all 20 source URLs via TinyFish Fetch and prints a summary table of status, character count, and a 120-character text preview.

4. **Start the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Adding or Removing Sources

All 20 trusted sources are configured in [`config/sources.ts`](./config/sources.ts). Each entry has:

```ts
{
  name: "Devfolio",
  url: "https://devfolio.co/hackathons",
  domain: "devfolio.co",
  category: "Hackathons",
  jsHeavy: false,
}
```

To add or remove a source, simply edit the `TRUSTED_SOURCES` array in `config/sources.ts` and restart the server.

---

## Note on `jsHeavy` Sources

Sources marked `jsHeavy: true` (such as Hack2skill, DoraHacks, Unstop, Kaggle, and Buddy4Study) rely heavily on client-side JavaScript rendering or dynamic pagination. They may occasionally return thin text (`< 500` characters) with TinyFish Fetch and are candidates for the **TinyFish Agent API** in a future version.
