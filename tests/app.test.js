'use strict';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createServer,
  computeContactPriority,
  computeStreakMetrics,
  computeUpcomingMilestones,
} = require('../server');

function makeTempDataPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinring-test-'));
  return { dir, file: path.join(dir, 'store.json') };
}

async function startTestServer(options = {}) {
  const server = createServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    server,
    baseUrl,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('KinRing cadence, milestone, and streak calculations', () => {
  it('computes never-called, overdue, due-today, upcoming, and connected statuses accurately', () => {
    const now = new Date('2026-12-28T18:00:00.000Z');

    const neverCalled = computeContactPriority(
      { id: '1', name: 'Dadi', cadenceDays: 5, lastCalledAt: null },
      now
    );
    assert.equal(neverCalled.priority.status, 'overdue');
    assert.equal(neverCalled.priority.neverCalled, true);
    assert.equal(neverCalled.priority.isDueOrOverdue, true);

    const overdue = computeContactPriority(
      { id: '2', name: 'Amma', cadenceDays: 3, lastCalledAt: '2026-12-22T18:00:00.000Z' },
      now
    );
    assert.equal(overdue.priority.status, 'overdue');
    assert.equal(overdue.priority.daysSince, 6);
    assert.equal(overdue.priority.daysOverdue, 3);
    assert.equal(overdue.priority.urgencyLabel, '3d overdue');

    const dueToday = computeContactPriority(
      { id: '3', name: 'Baba', cadenceDays: 4, lastCalledAt: '2026-12-24T18:00:00.000Z' },
      now
    );
    assert.equal(dueToday.priority.status, 'due-today');
    assert.equal(dueToday.priority.daysUntilDue, 0);
    assert.equal(dueToday.priority.isDueOrOverdue, true);

    const upcoming = computeContactPriority(
      { id: '4', name: 'Priya', cadenceDays: 7, lastCalledAt: '2026-12-23T18:00:00.000Z' },
      now
    );
    assert.equal(upcoming.priority.status, 'upcoming');
    assert.equal(upcoming.priority.daysUntilDue, 2);
    assert.equal(upcoming.priority.isDueOrOverdue, false);

    const connected = computeContactPriority(
      { id: '5', name: 'Rohan', cadenceDays: 14, lastCalledAt: '2026-12-27T18:00:00.000Z' },
      now
    );
    assert.equal(connected.priority.status, 'connected');
    assert.equal(connected.priority.daysUntilDue, 13);
    assert.ok(overdue.priority.urgencyScore > dueToday.priority.urgencyScore);
    assert.ok(dueToday.priority.urgencyScore > upcoming.priority.urgencyScore);
    assert.ok(upcoming.priority.urgencyScore > connected.priority.urgencyScore);
  });

  it('handles upcoming birthdays and milestones across year wraparound', () => {
    const now = new Date('2026-12-28T12:00:00.000Z');
    const contacts = [
      {
        id: 'c1',
        name: 'Asha',
        relationship: 'Aunt',
        birthday: '1970-01-03',
        milestones: [{ id: 'm1', title: 'New Year Lunch', date: '12-30', type: 'milestone' }],
      },
      {
        id: 'c2',
        name: 'Vikram',
        relationship: 'Brother',
        birthday: '1992-05-10',
        milestones: [],
      },
    ];

    const upcoming = computeUpcomingMilestones(contacts, now, 30);
    assert.equal(upcoming.length, 2);
    assert.equal(upcoming[0].title, 'New Year Lunch');
    assert.equal(upcoming[0].daysAway, 2);
    assert.equal(upcoming[1].contactName, 'Asha');
    assert.equal(upcoming[1].daysAway, 6);
    assert.match(upcoming[1].title, /turns 57/);
  });

  it('computes current streak, longest streak, and 35-day calendar', () => {
    const now = new Date('2026-12-28T18:00:00.000Z');
    const calls = [
      { id: '1', contactName: 'Amma', timestamp: '2026-12-28T10:00:00.000Z' },
      { id: '2', contactName: 'Baba', timestamp: '2026-12-27T11:00:00.000Z' },
      { id: '3', contactName: 'Priya', timestamp: '2026-12-26T15:00:00.000Z' },
      { id: '4', contactName: 'Rohan', timestamp: '2026-12-10T12:00:00.000Z' },
      { id: '5', contactName: 'Rohan', timestamp: '2026-12-11T12:00:00.000Z' },
      { id: '6', contactName: 'Rohan', timestamp: '2026-12-12T12:00:00.000Z' },
      { id: '7', contactName: 'Rohan', timestamp: '2026-12-13T12:00:00.000Z' },
    ];

    const streak = computeStreakMetrics(calls, now, 35);
    assert.equal(streak.currentStreakDays, 3);
    assert.equal(streak.longestStreakDays, 4);
    assert.equal(streak.calledToday, true);
    assert.equal(streak.callsThisWeek, 3);
    assert.equal(streak.calendar.length, 35);
    assert.equal(streak.calendar[34].date, '2026-12-28');
    assert.equal(streak.calendar[34].isToday, true);
    assert.equal(streak.calendar[34].count, 1);
  });
});

describe('KinRing HTTP API and static file server', () => {
  let temp;
  let instance;

  beforeEach(async () => {
    temp = makeTempDataPath();
    instance = await startTestServer({
      dataPath: temp.file,
      now: () => new Date('2026-12-28T18:00:00.000Z'),
      sarvamApiKey: '',
    });
  });

  afterEach(async () => {
    await instance.close();
    fs.rmSync(temp.dir, { recursive: true, force: true });
  });

  it('serves static assets and blocks path traversal', async () => {
    const htmlRes = await fetch(`${instance.baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get('content-type'), /text\/html/);
    const html = await htmlRes.text();
    assert.match(html, /KinRing/);
    assert.match(html, /Who to Call Today/);

    const cssRes = await fetch(`${instance.baseUrl}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get('content-type'), /text\/css/);

    const jsRes = await fetch(`${instance.baseUrl}/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get('content-type'), /javascript/);

    const traversalRes = await fetch(`${instance.baseUrl}/../server.js`);
    assert.ok(traversalRes.status === 403 || traversalRes.status === 404);
  });

  it('returns health, seeded dashboard, and filtered contacts', async () => {
    const healthRes = await fetch(`${instance.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.app, 'KinRing');
    assert.equal(health.hasSarvamKey, false);

    const dashRes = await fetch(`${instance.baseUrl}/api/dashboard`);
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.ok(dash.contacts.length >= 5);
    assert.ok(dash.radar.length >= 2);
    assert.equal(dash.streak.calendar.length, 35);
    assert.ok(dash.upcomingMilestones.length >= 1);

    const friendsRes = await fetch(`${instance.baseUrl}/api/contacts?circle=close-friends`);
    assert.equal(friendsRes.status, 200);
    const friendsData = await friendsRes.json();
    assert.ok(friendsData.contacts.every((c) => c.circle === 'close-friends'));

    const dueRes = await fetch(`${instance.baseUrl}/api/contacts?status=due`);
    const dueData = await dueRes.json();
    assert.ok(dueData.contacts.every((c) => c.priority.isDueOrOverdue));
  });

  it('creates, updates, logs calls for, and deletes a contact with persistence', async () => {
    // Validation check
    const badRes = await fetch(`${instance.baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '' }),
    });
    assert.equal(badRes.status, 400);

    // Create contact with no calls yet -> overdue on radar
    const createRes = await fetch(`${instance.baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Maasi (Sunita)',
        relationship: 'Aunt',
        circle: 'family',
        cadenceDays: 5,
        preferredLanguage: 'Hindi',
        birthday: '1968-01-02',
        lastNote: 'Loves mango pickle season.',
        nextTopic: 'Ask about her winter garden.',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.contact.name, 'Maasi (Sunita)');
    assert.equal(created.contact.priority.status, 'overdue');

    const contactId = created.contact.id;

    // Update cadence
    const patchRes = await fetch(`${instance.baseUrl}/api/contacts/${contactId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cadenceDays: 10 }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.contact.cadenceDays, 10);

    // Log a call -> resets overdue status to connected and updates memory note
    const callRes = await fetch(`${instance.baseUrl}/api/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactId,
        channel: 'video',
        durationMinutes: 25,
        mood: 'Heartfelt',
        note: 'Talked about her marigold beds and upcoming family wedding.',
        followUpTopic: 'Send train tickets screenshot.',
      }),
    });
    assert.equal(callRes.status, 201);
    const callPayload = await callRes.json();
    assert.equal(callPayload.contact.priority.status, 'connected');
    assert.equal(callPayload.contact.priority.daysSince, 0);
    assert.equal(callPayload.contact.lastNote, 'Talked about her marigold beds and upcoming family wedding.');
    assert.equal(callPayload.contact.nextTopic, 'Send train tickets screenshot.');

    // Verify persisted JSON file reflects the new contact and call
    const persisted = JSON.parse(fs.readFileSync(temp.file, 'utf8'));
    assert.ok(persisted.contacts.some((c) => c.id === contactId));
    assert.ok(persisted.calls.some((call) => call.contactId === contactId));

    // Delete contact
    const delRes = await fetch(`${instance.baseUrl}/api/contacts/${contactId}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);

    const missingPatch = await fetch(`${instance.baseUrl}/api/contacts/${contactId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cadenceDays: 3 }),
    });
    assert.equal(missingPatch.status, 404);
  });

  it('generates multilingual starters via built-in fallback and optional Sarvam integration', async () => {
    const builtinRes = await fetch(`${instance.baseUrl}/api/starter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactId: 'c-amma',
        language: 'Hindi',
        tone: 'warm',
        context: 'Visiting next month',
      }),
    });
    assert.equal(builtinRes.status, 200);
    const builtin = await builtinRes.json();
    assert.equal(builtin.source, 'builtin');
    assert.equal(builtin.language, 'Hindi');
    assert.ok(builtin.message.length > 0);
    assert.ok(builtin.starters.some((s) => s.includes('jasmine') || s.includes('physio')));
    assert.ok(builtin.starters.some((s) => s.includes('Visiting next month')));

    // Now test with SARVAM_API_KEY and mocked fetch
    const tempSarvam = makeTempDataPath();
    const sarvamInstance = await startTestServer({
      dataPath: tempSarvam.file,
      now: () => new Date('2026-12-28T18:00:00.000Z'),
      sarvamApiKey: 'test-sarvam-key',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  message: 'வணக்கம் பாட்டி! எப்படி இருக்கீங்க?',
                  transliteration: 'Vanakkam Paati! Eppadi irukkeenga?',
                  starters: ['Ask about Madurai temple stories', 'Plan Sunday video call'],
                }),
              },
            },
          ],
        }),
      }),
    });

    try {
      const sarvamRes = await fetch(`${sarvamInstance.baseUrl}/api/starter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactId: 'c-paati',
          language: 'Tamil',
          tone: 'warm',
        }),
      });
      assert.equal(sarvamRes.status, 200);
      const sarvamData = await sarvamRes.json();
      assert.equal(sarvamData.source, 'sarvam');
      assert.equal(sarvamData.language, 'Tamil');
      assert.match(sarvamData.message, /வணக்கம்/);
      assert.equal(sarvamData.languageCode, 'ta-IN');
      assert.equal(sarvamData.starters.length, 2);

      const sumRes = await fetch(`${sarvamInstance.baseUrl}/api/calls/summarize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawNotes: 'Talked to Paati about temple festival and mango harvest',
          contactName: 'Paati',
        }),
      });
      assert.equal(sumRes.status, 200);
    } finally {
      await sarvamInstance.close();
      fs.rmSync(tempSarvam.dir, { recursive: true, force: true });
    }
  });
});
