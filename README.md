# KinRing — Track 6: Call Family More

> **RESOLUTION 06:** *"Build something that keeps people close to family and friends."*

**KinRing** is a warm, human-centered connection companion powered by **Sarvam AI** that helps you stay close to the people who matter most. It surfaces who is due or overdue for a call today, remembers what you talked about last time, tracks upcoming birthdays, builds a 35-day connection streak, and crafts spoken-audio multilingual greetings in 10 Indian languages.

---

## Sarvam AI Deep Integration

| Sarvam Capability | Model / Endpoint | Role in KinRing |
| --- | --- | --- |
| **Multilingual Greeting & Starters** | `sarvam-105b-conversations` (`/v1/chat/completions`) | Crafts warm, culturally natural check-in messages and memory-aware conversation starters in 10 Indian languages (`POST /api/starter`). |
| **Romanized Pronunciation Helper** | `transliterate` (`/transliterate`) | Automatically transliterates non-Latin Indic greetings into easy-to-read Romanized pronunciation cues. |
| **Native Greeting Voice Preview** | `bulbul:v4-flash` (`/text-to-speech`) | Speaks the generated greeting aloud via **Listen (Bulbul v4)** so you can practice or send a voice note. |
| **Post-Call Memory Extractor** | `sarvam-105b-conversations` (`/v1/chat/completions`) | Polishes messy post-call notes into a crisp memory summary, next-call follow-up topic, and mood (`POST /api/calls/summarize`). |
| **Voice & Copilot Drawer** | `sarvam-prism`, `saaras:v4` | Embedded **Sarvam AI Studio** drawer (`public/sarvam-widget.js`) for call urgency scoring and voice notes (`/api/sarvam/*`). |

When `SARVAM_API_KEY` is unset or offline, KinRing runs cleanly on its rich built-in multilingual templates and memory helpers.

---

## Features

- **Who to Call Today Radar**: Ranks loved ones by target cadence (`cadenceDays`), overdue days, and upcoming milestones.
- **One-Click "Log Call & Note" + AI Extract**: Log calls, video chats, or voice notes with **AI Extract Follow-Up** to remember next-call topics.
- **Multilingual Greeting Helper**: Supports English, Hindi, Marathi, Tamil, Telugu, Bengali, Gujarati, Kannada, Malayalam, and Punjabi with pronunciation cues and Bulbul audio.
- **Upcoming Birthdays & Milestones**: 30-day lookahead with year-end wraparound.
- **35-Day Connection Streak Calendar**: Heatmap and streak tracker persisted in `data/store.json`.
- **Zero External Dependencies**: Pure Node.js v22 built-ins.

---

## Quick Start

```bash
npm start
```

Open **http://localhost:3006** in your browser.

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3006` | HTTP server port |
| `HOST` | `0.0.0.0` | Host interface |
| `SARVAM_API_KEY` | *(unset)* | Enables Sarvam 105B, Transliterate, Bulbul v4, Prism & Saaras v4 (also auto-loaded from `.env`). |
| `KINRING_DATA_PATH` | `./data/store.json` | JSON persistence path |

---

## 2-Minute Demo Walkthrough

1. **Inspect Who to Call Today**: Check the top radar cards showing overdue days and last conversation memories.
2. **Generate & Hear a Multilingual Check-In**: Click **Greeting** on *Amma* or *Paati*, choose `Hindi` or `Tamil`, click **Generate Warm Check-In**, read the Romanized pronunciation cue, and click **Listen (Bulbul v4)** to hear it spoken aloud.
3. **Log a Call with AI Memory Extraction**: Click **Log Call**, type quick messy notes (e.g., *"Talked 20m about her knee physio and Diwali train dates"*), click **AI Extract Follow-Up**, and save to reset cadence and grow your streak.
4. **CLI Smoke Test**:
   ```bash
   curl -X POST http://localhost:3006/api/calls/summarize \
     -H "Content-Type: application/json" \
     -d '{"contactName":"Amma","rawNotes":"Discussed her knee physiotherapy progress and Diwali travel dates"}'
   ```

---

## Running Tests

```bash
npm test
# Optional live Sarvam SDK check:
python sarvam_test.py
```

---

## Project Structure

```text
06-call-family-more/
├── package.json
├── README.md
├── server.js                 # HTTP server, cadence/streak engine, Sarvam AI + fallback
├── sarvam-suite.js           # Unified Sarvam AI client
├── sarvam_test.py            # Python SDK live sanity check
├── .env.example
├── data/store.json
├── public/
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── sarvam-widget.js
└── tests/app.test.js
```
