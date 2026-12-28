# KinRing — Track 6: Call Family More

> **RESOLUTION 06:** *"Build something that keeps people close to family and friends."*

**KinRing** is a warm, human-centered connection companion that helps you stay close to the people who matter most without turning relationships into cold CRM spreadsheets. It surfaces who is due or overdue for a call today, remembers what you talked about last time, tracks upcoming birthdays and milestones, builds a gentle daily connection streak, and crafts warm multilingual check-in greetings and conversation starters.

## Features

- **Who to Call Today Radar:** Ranks family and close friends by call cadence (`cadenceDays`), days since last call, overdue urgency, and nearby milestones.
- **One-Click "Log Call & Note":** Record a phone call, video chat, voice note, or visit along with duration and a memory note so your next conversation picks up right where the last one left off.
- **Memory Cues & Follow-Ups:** Each contact card surfaces the last conversation note and a next-topic prompt before you dial.
- **Multilingual Greeting & Starter Helper:** Generates warm, natural check-in messages and conversation starters in 10 languages (English, Hindi, Marathi, Tamil, Telugu, Bengali, Gujarati, Kannada, Malayalam, Punjabi). Uses `SARVAM_API_KEY` when provided, with a rich built-in offline fallback.
- **Upcoming Milestones & Birthdays:** Highlights birthdays, anniversaries, and personal milestones in the next 30 days (including year-end wraparound).
- **Connection Streak Calendar:** Visualizes your past 35 days of staying in touch alongside current and longest streaks.
- **Zero External Dependencies:** Built purely on Node.js v22 built-in modules (`http`, `fs`, `path`, `crypto`, `node:test`, `node:assert`) with JSON persistence in `data/store.json`.

## Quick Start

```bash
cd 06-call-family-more
npm start
```

Open [http://localhost:3006](http://localhost:3006) in your browser.

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3006` | HTTP server port |
| `HOST` | `127.0.0.1` | Host interface to bind |
| `SARVAM_API_KEY` | *(unset)* | Optional Sarvam AI API key for AI-crafted multilingual check-in messages and conversation starters (falls back to built-in templates when unset) |
| `KINRING_DATA_PATH` | `./data/store.json` | Path to JSON persistence file |

## Running Tests

```bash
npm test
# or
node --test
```
