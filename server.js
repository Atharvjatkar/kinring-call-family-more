'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sarvamSuite = require('./sarvam-suite');

const DEFAULT_PORT = Number(process.env.PORT) || 3006;
const DEFAULT_HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_DATA_PATH = process.env.KINRING_DATA_PATH || path.join(__dirname, 'data', 'store.json');

const MS_PER_DAY = 86_400_000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const SUPPORTED_LANGUAGES = [
  'English',
  'Hindi',
  'Marathi',
  'Tamil',
  'Telugu',
  'Bengali',
  'Gujarati',
  'Kannada',
  'Malayalam',
  'Punjabi',
];

const LANGUAGE_CODE_MAP = {
  English: 'en-IN',
  Hindi: 'hi-IN',
  Marathi: 'mr-IN',
  Tamil: 'ta-IN',
  Telugu: 'te-IN',
  Bengali: 'bn-IN',
  Gujarati: 'gu-IN',
  Kannada: 'kn-IN',
  Malayalam: 'ml-IN',
  Punjabi: 'pa-IN',
};

function toUtcDateKey(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return d.toISOString().slice(0, 10);
}

function addDaysUtc(dateInput, deltaDays) {
  const d = new Date(dateInput);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d;
}

function parseMonthDay(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  const fullMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (fullMatch) {
    const month = Number(fullMatch[2]);
    const day = Number(fullMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { month, day, year: Number(fullMatch[1]) };
    }
    return null;
  }
  const mdMatch = /^(\d{2})-(\d{2})$/.exec(trimmed);
  if (mdMatch) {
    const month = Number(mdMatch[1]);
    const day = Number(mdMatch[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { month, day, year: null };
    }
  }
  return null;
}

function computeNextOccurrence(monthDayStr, now = new Date()) {
  const parsed = parseMonthDay(monthDayStr);
  if (!parsed) return null;

  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  let candidateYear = todayUtc.getUTCFullYear();
  let candidate = new Date(Date.UTC(candidateYear, parsed.month - 1, parsed.day));

  if (candidate < todayUtc) {
    candidateYear += 1;
    candidate = new Date(Date.UTC(candidateYear, parsed.month - 1, parsed.day));
  }

  const daysAway = Math.round((candidate.getTime() - todayUtc.getTime()) / MS_PER_DAY);
  return {
    nextDate: toUtcDateKey(candidate),
    daysAway,
    isToday: daysAway === 0,
    turningAge: parsed.year ? candidateYear - parsed.year : null,
  };
}

function computeUpcomingMilestones(contacts, now = new Date(), windowDays = 30) {
  const items = [];

  for (const contact of contacts) {
    if (contact.birthday) {
      const next = computeNextOccurrence(contact.birthday, now);
      if (next && next.daysAway <= windowDays) {
        items.push({
          id: `${contact.id}-birthday`,
          contactId: contact.id,
          contactName: contact.name,
          relationship: contact.relationship,
          type: 'birthday',
          title: next.turningAge
            ? `${contact.name}'s Birthday (turns ${next.turningAge})`
            : `${contact.name}'s Birthday`,
          date: next.nextDate,
          daysAway: next.daysAway,
          isToday: next.isToday,
        });
      }
    }

    if (Array.isArray(contact.milestones)) {
      for (const milestone of contact.milestones) {
        const next = computeNextOccurrence(milestone.date, now);
        if (next && next.daysAway <= windowDays) {
          items.push({
            id: milestone.id || `${contact.id}-${milestone.title}`,
            contactId: contact.id,
            contactName: contact.name,
            relationship: contact.relationship,
            type: milestone.type || 'milestone',
            title: milestone.title,
            date: next.nextDate,
            daysAway: next.daysAway,
            isToday: next.isToday,
          });
        }
      }
    }
  }

  items.sort((a, b) => a.daysAway - b.daysAway || a.contactName.localeCompare(b.contactName));
  return items;
}

function computeContactPriority(contact, now = new Date()) {
  const cadenceDays = Math.max(1, Number(contact.cadenceDays) || 7);
  const nowMs = now.getTime();
  const lastMs = contact.lastCalledAt ? Date.parse(contact.lastCalledAt) : NaN;
  const hasValidLast = Number.isFinite(lastMs);

  let daysSince = null;
  let daysUntilDue = 0;
  let daysOverdue = 0;
  let status = 'overdue';
  let urgencyScore = 0;
  let urgencyLabel = '';

  if (!hasValidLast) {
    status = 'overdue';
    daysOverdue = cadenceDays;
    daysUntilDue = -cadenceDays;
    urgencyScore = 120 + cadenceDays;
    urgencyLabel = 'No call logged yet';
  } else {
    const elapsedDays = Math.max(0, (nowMs - lastMs) / MS_PER_DAY);
    daysSince = Math.floor(elapsedDays);

    if (daysSince > cadenceDays) {
      status = 'overdue';
      daysOverdue = daysSince - cadenceDays;
      daysUntilDue = -daysOverdue;
      urgencyScore = 70 + (daysSince / cadenceDays) * 25 + Math.min(30, daysOverdue * 3);
      urgencyLabel = `${daysOverdue}d overdue`;
    } else if (daysSince === cadenceDays) {
      status = 'due-today';
      daysOverdue = 0;
      daysUntilDue = 0;
      urgencyScore = 60;
      urgencyLabel = 'Due today';
    } else {
      daysUntilDue = cadenceDays - daysSince;
      const ratio = daysSince / cadenceDays;
      if (daysUntilDue <= 2 || ratio >= 0.75) {
        status = 'upcoming';
        urgencyScore = 30 + ratio * 25;
        urgencyLabel = `Due in ${daysUntilDue}d`;
      } else {
        status = 'connected';
        urgencyScore = ratio * 25;
        urgencyLabel = `Due in ${daysUntilDue}d`;
      }
    }
  }

  const upcomingMilestones = computeUpcomingMilestones([contact], now, 7);
  if (upcomingMilestones.length > 0) {
    const soonest = upcomingMilestones[0];
    urgencyScore += soonest.isToday ? 35 : Math.max(8, 22 - soonest.daysAway * 2);
  }

  return {
    ...contact,
    cadenceDays,
    priority: {
      status,
      isDueOrOverdue: status === 'overdue' || status === 'due-today',
      neverCalled: !hasValidLast,
      daysSince,
      daysUntilDue,
      daysOverdue,
      urgencyScore: Math.round(urgencyScore * 10) / 10,
      urgencyLabel,
      nearbyMilestone: upcomingMilestones[0] || null,
    },
  };
}

function computeStreakMetrics(calls, now = new Date(), calendarDays = 35) {
  const byDay = new Map();

  for (const call of calls) {
    if (!call || !call.timestamp) continue;
    const ms = Date.parse(call.timestamp);
    if (!Number.isFinite(ms)) continue;
    const key = toUtcDateKey(ms);
    if (!byDay.has(key)) {
      byDay.set(key, []);
    }
    byDay.get(key).push(call);
  }

  const todayKey = toUtcDateKey(now);
  const yesterdayKey = toUtcDateKey(addDaysUtc(now, -1));

  // Current streak counts consecutive days ending today (or yesterday if not called yet today).
  let currentStreakDays = 0;
  let cursor = byDay.has(todayKey)
    ? new Date(`${todayKey}T00:00:00.000Z`)
    : byDay.has(yesterdayKey)
      ? new Date(`${yesterdayKey}T00:00:00.000Z`)
      : null;

  if (cursor) {
    while (byDay.has(toUtcDateKey(cursor))) {
      currentStreakDays += 1;
      cursor = addDaysUtc(cursor, -1);
    }
  }

  // Longest streak across all recorded call dates.
  const sortedDays = Array.from(byDay.keys()).sort();
  let longestStreakDays = 0;
  let run = 0;
  let prevDate = null;

  for (const dayKey of sortedDays) {
    const currentDate = new Date(`${dayKey}T00:00:00.000Z`);
    if (prevDate && Math.round((currentDate - prevDate) / MS_PER_DAY) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreakDays) longestStreakDays = run;
    prevDate = currentDate;
  }

  const nowMs = now.getTime();
  const weekCutoff = nowMs - 7 * MS_PER_DAY;
  const monthCutoff = nowMs - 30 * MS_PER_DAY;
  let callsThisWeek = 0;
  let callsThisMonth = 0;

  for (const call of calls) {
    const ms = Date.parse(call.timestamp);
    if (!Number.isFinite(ms)) continue;
    if (ms >= weekCutoff && ms <= nowMs + MS_PER_DAY) callsThisWeek += 1;
    if (ms >= monthCutoff && ms <= nowMs + MS_PER_DAY) callsThisMonth += 1;
  }

  const calendar = [];
  const startDate = addDaysUtc(new Date(`${todayKey}T00:00:00.000Z`), -(calendarDays - 1));
  for (let i = 0; i < calendarDays; i += 1) {
    const day = addDaysUtc(startDate, i);
    const key = toUtcDateKey(day);
    const dayCalls = byDay.get(key) || [];
    calendar.push({
      date: key,
      count: dayCalls.length,
      contacts: Array.from(new Set(dayCalls.map((c) => c.contactName).filter(Boolean))),
      isToday: key === todayKey,
    });
  }

  return {
    currentStreakDays,
    longestStreakDays,
    callsThisWeek,
    callsThisMonth,
    totalCalls: calls.length,
    calledToday: byDay.has(todayKey),
    calendar,
  };
}

function createSeedData(now = new Date()) {
  const daysAgoIso = (days, hour = 18) => {
    const d = addDaysUtc(now, -days);
    d.setUTCHours(hour, 15, 0, 0);
    return d.toISOString();
  };

  const upcomingMonthDay = (daysAhead) => {
    const d = addDaysUtc(now, daysAhead);
    return toUtcDateKey(d).slice(5); // MM-DD
  };

  const contacts = [
    {
      id: 'c-amma',
      name: 'Amma (Kavita)',
      relationship: 'Mother',
      circle: 'family',
      phone: '+91 98201 44120',
      preferredLanguage: 'Hindi',
      cadenceDays: 3,
      lastCalledAt: daysAgoIso(5),
      lastNote: 'She planted jasmine cuttings on the balcony and was trying a new millet khichdi recipe.',
      nextTopic: 'Ask if the jasmine buds opened and how her knee physio went.',
      birthday: `1963-${upcomingMonthDay(6)}`,
      bestTimeToCall: '7:30 PM IST',
      milestones: [
        {
          id: 'm-amma-1',
          title: 'Physiotherapy check-up',
          date: upcomingMonthDay(3),
          type: 'milestone',
        },
      ],
      createdAt: daysAgoIso(60),
      updatedAt: daysAgoIso(5),
    },
    {
      id: 'c-baba',
      name: 'Baba (Rajesh)',
      relationship: 'Father',
      circle: 'family',
      phone: '+91 98201 44121',
      preferredLanguage: 'Marathi',
      cadenceDays: 4,
      lastCalledAt: daysAgoIso(4),
      lastNote: 'Finished reading a biography on Pune theatre and was fixing the old radio.',
      nextTopic: 'Check if he got the spare dial knob for the radio.',
      birthday: '1960-08-19',
      bestTimeToCall: '8:30 AM or 8:00 PM',
      milestones: [],
      createdAt: daysAgoIso(60),
      updatedAt: daysAgoIso(4),
    },
    {
      id: 'c-priya',
      name: 'Priya',
      relationship: 'Sister',
      circle: 'family',
      phone: '+91 99104 77213',
      preferredLanguage: 'English',
      cadenceDays: 7,
      lastCalledAt: daysAgoIso(2),
      lastNote: 'Just submitted her studio architecture critique and was planning a weekend trek.',
      nextTopic: 'Hear how the trek went and share photos from Sunday dinner.',
      birthday: `1997-${upcomingMonthDay(14)}`,
      bestTimeToCall: '9:00 PM',
      milestones: [],
      createdAt: daysAgoIso(50),
      updatedAt: daysAgoIso(2),
    },
    {
      id: 'c-rohan',
      name: 'Rohan Mehta',
      relationship: 'College Best Friend',
      circle: 'close-friends',
      phone: '+91 97412 50988',
      preferredLanguage: 'Gujarati',
      cadenceDays: 10,
      lastCalledAt: daysAgoIso(13),
      lastNote: 'Moved into a new apartment in Bengaluru and was hunting for good filter coffee nearby.',
      nextTopic: 'Catch up on his new team and plan our December reunion.',
      birthday: '1995-11-04',
      bestTimeToCall: 'Weekend afternoons',
      milestones: [
        {
          id: 'm-rohan-1',
          title: 'Housewarming dinner',
          date: upcomingMonthDay(9),
          type: 'milestone',
        },
      ],
      createdAt: daysAgoIso(45),
      updatedAt: daysAgoIso(13),
    },
    {
      id: 'c-paati',
      name: 'Paati (Meenakshi)',
      relationship: 'Grandmother',
      circle: 'family',
      phone: '+91 94440 12890',
      preferredLanguage: 'Tamil',
      cadenceDays: 5,
      lastCalledAt: daysAgoIso(1),
      lastNote: 'Told stories about the temple festival in Madurai and asked when we are visiting next.',
      nextTopic: 'Video call so she can see the new kitchen shelf.',
      birthday: '1943-04-12',
      bestTimeToCall: '5:30 PM',
      milestones: [],
      createdAt: daysAgoIso(60),
      updatedAt: daysAgoIso(1),
    },
    {
      id: 'c-ananya',
      name: 'Ananya Sen',
      relationship: 'Close Friend',
      circle: 'close-friends',
      phone: '+91 98301 66543',
      preferredLanguage: 'Bengali',
      cadenceDays: 14,
      lastCalledAt: daysAgoIso(0),
      lastNote: 'Celebrated her first short film screening and sent over book recommendations.',
      nextTopic: 'Share thoughts on the novel she recommended.',
      birthday: '1996-02-22',
      bestTimeToCall: 'Evenings after 7 PM',
      milestones: [],
      createdAt: daysAgoIso(40),
      updatedAt: daysAgoIso(0),
    },
  ];

  const calls = [
    {
      id: 'call-1',
      contactId: 'c-ananya',
      contactName: 'Ananya Sen',
      timestamp: daysAgoIso(0, 17),
      durationMinutes: 22,
      channel: 'video',
      mood: 'Energized',
      note: 'Celebrated her first short film screening and swapped book recommendations.',
      followUpTopic: 'Share thoughts on the novel she recommended.',
    },
    {
      id: 'call-2',
      contactId: 'c-paati',
      contactName: 'Paati (Meenakshi)',
      timestamp: daysAgoIso(1, 16),
      durationMinutes: 18,
      channel: 'call',
      mood: 'Warm',
      note: 'Told stories about the temple festival in Madurai and asked when we are visiting next.',
      followUpTopic: 'Video call so she can see the new kitchen shelf.',
    },
    {
      id: 'call-3',
      contactId: 'c-priya',
      contactName: 'Priya',
      timestamp: daysAgoIso(2, 20),
      durationMinutes: 25,
      channel: 'call',
      mood: 'Happy',
      note: 'Talked after her studio architecture critique; she is planning a weekend trek.',
      followUpTopic: 'Hear how the trek went and share photos from Sunday dinner.',
    },
    {
      id: 'call-4',
      contactId: 'c-baba',
      contactName: 'Baba (Rajesh)',
      timestamp: daysAgoIso(4, 19),
      durationMinutes: 14,
      channel: 'call',
      mood: 'Calm',
      note: 'Discussed the Pune theatre biography and his radio repair project.',
      followUpTopic: 'Check if he got the spare dial knob for the radio.',
    },
    {
      id: 'call-5',
      contactId: 'c-amma',
      contactName: 'Amma (Kavita)',
      timestamp: daysAgoIso(5, 18),
      durationMinutes: 20,
      channel: 'video',
      mood: 'Loving',
      note: 'Showed off the balcony jasmine cuttings and shared her millet khichdi recipe.',
      followUpTopic: 'Ask if the jasmine buds opened and how her knee physio went.',
    },
    {
      id: 'call-6',
      contactId: 'c-rohan',
      contactName: 'Rohan Mehta',
      timestamp: daysAgoIso(13, 21),
      durationMinutes: 30,
      channel: 'call',
      mood: 'Cheerful',
      note: 'Caught up on his apartment move in Bengaluru and filter coffee spots.',
      followUpTopic: 'Catch up on his new team and plan our December reunion.',
    },
  ];

  return {
    version: 1,
    contacts,
    calls,
  };
}

function readStore(dataPath, now = new Date()) {
  const dir = path.dirname(dataPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(dataPath)) {
    const seed = createSeedData(now);
    fs.writeFileSync(dataPath, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  const raw = fs.readFileSync(dataPath, 'utf8');
  const parsed = JSON.parse(raw);
  return {
    version: parsed.version || 1,
    contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
    calls: Array.isArray(parsed.calls) ? parsed.calls : [],
  };
}

function writeStore(dataPath, store) {
  const dir = path.dirname(dataPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${dataPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, dataPath);
}

const LANGUAGE_TEMPLATES = {
  English: {
    warm: (name) => `Hey ${name}, I was just thinking of you! Got 10 minutes for a quick catch-up call today?`,
    playful: (name) => `Knock knock ${name}! Officially checking in before we let another week slip by. Free for a quick call?`,
    gentle: (name) => `Hi ${name}, sending a warm hug from afar. No rush at all — call me whenever you feel like chatting.`,
    transliteration: '',
    starters: [
      'What has been the small highlight of your week so far?',
      'Any fun food or music discoveries lately?',
    ],
  },
  Hindi: {
    warm: (name) => `नमस्ते ${name}, अभी आपकी बहुत याद आ रही थी! आज थोड़ी देर बात करने का समय है क्या?`,
    playful: (name) => `अरे ${name}, बहुत दिन हो गए आवाज़ सुने! चाय के साथ एक छोटा सा फोन कॉल करें क्या?`,
    gentle: (name) => `${name}, बस दिल से हालचाल पूछने का मन किया। जब भी आराम से समय मिले, एक कॉल कर लेना।`,
    transliteration: 'Namaste, abhi aapki bahut yaad aa rahi thi! Aaj thodi der baat karne ka samay hai kya?',
    starters: [
      'इस हफ्ते घर पर सबसे अच्छा क्या बना या क्या खास हुआ?',
      'आजकल सेहत और आराम कैसा चल रहा है?',
    ],
  },
  Marathi: {
    warm: (name) => `नमस्कार ${name}, आत्ताच तुमची आठवण आली! आज थोडा वेळ गप्पा मारायला फोन करू का?`,
    playful: (name) => `अरे ${name}, किती दिवस झाले आवाज ऐकून! चहा घेता घेता मस्त गप्पा मारूया का?`,
    gentle: (name) => `${name}, सहज विचारपूस करावीशी वाटली. तुम्हाला सवड असेल तेव्हा निवांत फोन करा.`,
    transliteration: 'Namaskar, aattach tumchi aathvan aali! Aaj thoda vel gappa marayla phone karu ka?',
    starters: [
      'या आठवड्यात घरी काय विशेष घडलं?',
      'आजकाल तब्येत आणि दिनचर्या कशी सुरू आहे?',
    ],
  },
  Tamil: {
    warm: (name) => `வணக்கம் ${name}, இப்போதான் உங்களை நினைச்சேன்! இன்னைக்கு கொஞ்ச நேரம் பேசலாமா?`,
    playful: (name) => `ஹலோ ${name}, குரல் கேட்டு ரொம்ப நாளாச்சு! ஒரு சின்ன கால் பண்ணி கதை பேசலாமா?`,
    gentle: (name) => `${name}, சும்மா நலம் விசாரிக்கணும்னு தோணுச்சு. நேரம் கிடைக்கும்போது மெதுவா கூப்பிடுங்க.`,
    transliteration: 'Vanakkam, ippothaan ungalai ninaithen! Innaikku konjam neram pesalama?',
    starters: [
      'இந்த வாரம் வீட்டில் என்ன விசேஷம் நடந்தது?',
      'உடம்பு மற்றும் மனசு இப்போ எப்படி இருக்கு?',
    ],
  },
  Telugu: {
    warm: (name) => `నమస్కారం ${name}, ఇప్పుడే మీ గుర్తు వచ్చింది! ఈరోజు కాసేపు మాట్లాడటానికి ఖాళీగా ఉన్నారా?`,
    playful: (name) => `హలో ${name}, మాటలు విని చాలా రోజులైంది! టీ తాగుతూ సరదాగా ఒక కాల్ మాట్లాడుకుందామా?`,
    gentle: (name) => `${name}, ఊరికే యోగక్షేమాలు అడగాలనిపించింది. మీకు వీలైనప్పుడు నింపాదిగా కాల్ చేయండి.`,
    transliteration: 'Namaskaram, ippude mee gurthu vachindi! Eeroju kasepu matladataniki khaliga unnara?',
    starters: [
      'ఈ వారం ఇంట్లో ఏం విశేషాలు జరిగాయి?',
      'ఈ మధ్య ఆరోగ్యం, పనులు ఎలా సాగుతున్నాయి?',
    ],
  },
  Bengali: {
    warm: (name) => `নমস্কার ${name}, এইমাত্র তোমার কথা মনে পড়ল! আজ একটু গল্প করার সময় হবে কি?`,
    playful: (name) => `এই যে ${name}, কত দিন গলা শুনিনি! চায়ের কাপ হাতে নিয়ে একটা ছোট্ট কল করি?`,
    gentle: (name) => `${name}, এমনিই মন চাইল খবর নিতে। যখন সুবিধে হবে, তখন নিশ্চিন্তে ফোন কোরো।`,
    transliteration: 'Nomoshkar, eimatro tomar kotha mone porlo! Aaj ektu golpo korar somoy hobe ki?',
    starters: [
      'এই সপ্তাহে নতুন কী ভালো লাগার ঘটনা ঘটল?',
      'আজকাল শরীর-মন কেমন আছে?',
    ],
  },
  Gujarati: {
    warm: (name) => `નમસ્તે ${name}, હમણાં જ તમારી યાદ આવી! આજે થોડી વાર વાત કરવાનો સમય છે?`,
    playful: (name) => `અરે ${name}, અવાજ સાંભળ્યાને ઘણા દિવસો થઈ ગયા! ચા પીતાં પીતાં મસ્ત ગપ્પાં મારીએ?`,
    gentle: (name) => `${name}, બસ દિલથી ખબરઅંતર પૂછવાનું મન થયું. જ્યારે ફુરસદ મળે ત્યારે આરામથી ફોન કરજો.`,
    transliteration: 'Namaste, hamna j tamari yaad aavi! Aaje thodi vaar vaat karvano samay chhe?',
    starters: [
      'આ અઠવાડિયે ઘરમાં સૌથી સરસ શું બન્યું?',
      'તબિયત અને દિવસચર્યા કેવી ચાલે છે?',
    ],
  },
  Kannada: {
    warm: (name) => `ನಮಸ್ಕಾರ ${name}, ಈಗಷ್ಟೇ ನಿಮ್ಮ ನೆನಪಾಯಿತು! ಇಂದು ಸ್ವಲ್ಪ ಹೊತ್ತು ಮಾತನಾಡಲು ಸಮಯವಿದೆಯೇ?`,
    playful: (name) => `ಹೇ ${name}, ಧ್ವನಿ ಕೇಳಿ ತುಂಬಾ ದಿನ ಆಯ್ತು! ಕಾಫಿ ಕುಡಿಯುತ್ತಾ ಒಂದು ಪುಟ್ಟ ಕಾಲ್ ಮಾಡೋಣವಾ?`,
    gentle: (name) => `${name}, ಸುಮ್ಮನೆ ಕ್ಷೇಮ ವಿಚಾರಿಸಬೇಕು ಅನ್ನಿಸಿತು. ನಿಮಗೆ ಬಿಡುವು ಸಿಕ್ಕಾಗ ಆರಾಮಾಗಿ ಕರೆ ಮಾಡಿ.`,
    transliteration: 'Namaskara, eegashte nimma nenapaayitu! Indu swalpa hottu maatanaadalu samayavideye?',
    starters: [
      'ಈ ವಾರ ಮನೆಯಲ್ಲಿ ಏನು ವಿಶೇಷ ನಡೆಯಿತು?',
      'ಈಗ ಆರೋಗ್ಯ ಮತ್ತು ದಿನಚರಿ ಹೇಗಿದೆ?',
    ],
  },
  Malayalam: {
    warm: (name) => `നമസ്കാരം ${name}, ഇപ്പോഴാണ് നിങ്ങളെ ഓർത്തത്! ഇന്ന് കുറച്ചു നേരം സംസാരിക്കാൻ സമയമുണ്ടോ?`,
    playful: (name) => `ഹലോ ${name}, ശബ്ദം കേട്ടിട്ട് കുറെ ദിവസമായി! ഒരു ചായ കുടിച്ച് ചെറിയൊരു കോൾ ചെയ്യാമോ?`,
    gentle: (name) => `${name}, വെറുതെ വിശേഷം ചോദിക്കണമെന്ന് തോന്നി. സൗകര്യപ്പെടുമ്പോൾ സാവധാനം വിളിച്ചാൽ മതി.`,
    transliteration: 'Namaskaram, ippozhaanu ningale oorthath! Innu kurachu neram samsarikkaan samayamundo?',
    starters: [
      'ഈ ആഴ്ച വീട്ടിൽ എന്തൊക്കെ വിശേഷങ്ങൾ ഉണ്ടായിരുന്നു?',
      'ഇപ്പോൾ ആരോഗ്യവും ദിവസവുമൊക്കെ എങ്ങനെ പോകുന്നു?',
    ],
  },
  Punjabi: {
    warm: (name) => `ਸਤ ਸ੍ਰੀ ਅਕਾਲ ${name}, ਹੁਣੇ ਤੁਹਾਡੀ ਯਾਦ ਆਈ ਸੀ! ਅੱਜ ਥੋੜ੍ਹੀ ਦੇਰ ਗੱਲ ਕਰਨ ਦਾ ਸਮਾਂ ਹੈ?`,
    playful: (name) => `ਓਏ ${name}, ਆਵਾਜ਼ ਸੁਣੇ ਨੂੰ ਬੜੇ ਦਿਨ ਹੋ ਗਏ! ਚਾਹ ਦੇ ਕੱਪ ਨਾਲ ਇੱਕ ਨਿੱਕਾ ਜਿਹਾ ਫ਼ੋਨ ਕਰੀਏ?`,
    gentle: (name) => `${name}, ਬਸ ਦਿਲੋਂ ਹਾਲ-ਚਾਲ ਪੁੱਛਣ ਦਾ ਮਨ ਕੀਤਾ। ਜਦੋਂ ਵੀ ਵਿਹਲ ਮਿਲੇ, ਆਰਾਮ ਨਾਲ ਕਾਲ ਕਰ ਲੈਣਾ।`,
    transliteration: 'Sat Sri Akal, hune tuhadi yaad aayi si! Aaj thodi der gall karan da samaan hai?',
    starters: [
      'ਇਸ ਹਫ਼ਤੇ ਘਰ ਵਿੱਚ ਸਭ ਤੋਂ ਵਧੀਆ ਕੀ ਰਿਹਾ?',
      'ਅੱਜ-ਕੱਲ੍ਹ ਸਿਹਤ ਅਤੇ ਦਿਨਚਰਿਆ ਕਿਵੇਂ ਚੱਲ ਰਹੀ ਹੈ?',
    ],
  },
};

function generateStarterFallback({ contact, language, tone = 'warm', context = '' }) {
  const chosenLanguage = LANGUAGE_TEMPLATES[language] ? language : 'English';
  const chosenTone = ['warm', 'playful', 'gentle'].includes(tone) ? tone : 'warm';
  const template = LANGUAGE_TEMPLATES[chosenLanguage];
  const shortName = (contact?.name || 'there').split('(')[0].trim();

  const message = template[chosenTone](shortName);
  const memoryCue = contact?.nextTopic || contact?.lastNote || '';
  const starters = [];

  if (memoryCue) {
    starters.push(`Follow up on last time: "${memoryCue}"`);
  }
  if (context && context.trim()) {
    starters.push(`Mention: ${context.trim()}`);
  }
  starters.push(...template.starters);

  return {
    source: 'builtin',
    language: chosenLanguage,
    languageCode: LANGUAGE_CODE_MAP[chosenLanguage] || 'en-IN',
    tone: chosenTone,
    message,
    transliteration: template.transliteration,
    starters: starters.slice(0, 3),
    memoryCue,
  };
}

async function summarizeCallNotesWithOptionalSarvam({
  rawNotes,
  contactName,
  sarvamApiKey = '',
  fetchImpl = globalThis.fetch,
}) {
  const clean = String(rawNotes || '').trim();
  const fallback = {
    source: 'builtin',
    note: clean,
    followUpTopic: `Follow up with ${contactName || 'them'} on what they shared next call.`,
    mood: 'Warm',
  };
  if (!clean || !sarvamApiKey || typeof fetchImpl !== 'function') {
    return fallback;
  }
  try {
    const response = await fetchImpl('https://api.sarvam.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': sarvamApiKey,
        Authorization: `Bearer ${sarvamApiKey}`,
      },
      body: JSON.stringify({
        model: 'sarvam-105b-conversations',
        temperature: 0.3,
        max_tokens: 260,
        messages: [
          {
            role: 'system',
            content:
              'Turn raw post-call notes into compact JSON: {"note":"1-2 warm summary sentences","followUpTopic":"1 specific next-call question","mood":"Warm|Happy|Heartfelt|Energized|Calm"}. Return JSON only.',
          },
          { role: 'user', content: `Contact: ${contactName || 'Loved one'}\nRaw notes: ${clean.slice(0, 800)}` },
        ],
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return fallback;
    const payload = await response.json();
    const parsed = sarvamSuite.parseJsonFromLLM(payload?.choices?.[0]?.message?.content || '');
    if (!parsed || !parsed.note) return fallback;
    return {
      source: 'sarvam',
      note: String(parsed.note).trim(),
      followUpTopic: String(parsed.followUpTopic || fallback.followUpTopic).trim(),
      mood: ['Warm', 'Happy', 'Heartfelt', 'Energized', 'Calm'].includes(parsed.mood) ? parsed.mood : 'Warm',
    };
  } catch {
    return fallback;
  }
}

async function generateStarterWithOptionalSarvam({
  contact,
  language,
  tone = 'warm',
  context = '',
  sarvamApiKey = '',
  fetchImpl = globalThis.fetch,
}) {
  const fallback = generateStarterFallback({ contact, language, tone, context });

  if (!sarvamApiKey || typeof fetchImpl !== 'function') {
    return fallback;
  }

  try {
    const prompt = [
      `Write a brief, ${tone}, heartfelt check-in message in ${fallback.language} for ${contact.name} (${contact.relationship || 'loved one'}).`,
      contact.lastNote ? `Last conversation memory: ${contact.lastNote}` : '',
      contact.nextTopic ? `Follow-up topic: ${contact.nextTopic}` : '',
      context ? `Extra context: ${context}` : '',
      'Respond strictly as compact JSON with keys: message (string in target language), transliteration (string, empty if English), starters (array of 2-3 short conversation starter strings).',
    ]
      .filter(Boolean)
      .join('\n');

    const response = await fetchImpl('https://api.sarvam.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': sarvamApiKey,
        Authorization: `Bearer ${sarvamApiKey}`,
      },
      body: JSON.stringify({
        model: 'sarvam-105b-conversations',
        temperature: 0.7,
        messages: [
          {
            role: 'system',
            content:
              'You help people stay close to family and friends with warm, culturally natural multilingual check-in messages. Return valid JSON only.',
          },
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!response.ok) {
      return fallback;
    }

    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content;
    if (!content) return fallback;

    const parsed = sarvamSuite.parseJsonFromLLM(content);

    if (!parsed || typeof parsed.message !== 'string' || !parsed.message.trim()) {
      return fallback;
    }

    let transliteration = typeof parsed.transliteration === 'string' ? parsed.transliteration.trim() : '';
    const langCode = LANGUAGE_CODE_MAP[fallback.language] || 'en-IN';
    if (!transliteration && langCode !== 'en-IN') {
      try {
        const tl = await sarvamSuite.transliterateText({
          apiKey: sarvamApiKey,
          fetchImpl,
          input: parsed.message.trim(),
          sourceLanguageCode: langCode,
          targetLanguageCode: 'en-IN',
        });
        transliteration = tl.transliteratedText || '';
      } catch {
        // optional enrichment
      }
    }

    return {
      source: 'sarvam',
      language: fallback.language,
      languageCode: langCode,
      tone: fallback.tone,
      message: parsed.message.trim(),
      transliteration,
      starters: Array.isArray(parsed.starters) && parsed.starters.length > 0
        ? parsed.starters.map((s) => String(s)).slice(0, 3)
        : fallback.starters,
      memoryCue: fallback.memoryCue,
    };
  } catch {
    return fallback;
  }
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 1_048_576) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });

    req.on('error', reject);
  });
}

function serveStaticFile(reqPath, res) {
  const cleanPath = reqPath === '/' ? '/index.html' : reqPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${cleanPath}`);

  if (!resolved.startsWith(path.resolve(PUBLIC_DIR))) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.stat(resolved, (err, stats) => {
    if (err || !stats.isFile()) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const mimeType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = fs.readFileSync(resolved);

    res.writeHead(200, {
      'Content-Type': mimeType,
      'Content-Length': content.length,
    });
    res.end(content);
  });
}

function buildDashboardPayload(store, now) {
  const enrichedContacts = store.contacts
    .map((c) => computeContactPriority(c, now))
    .sort((a, b) => b.priority.urgencyScore - a.priority.urgencyScore || a.name.localeCompare(b.name));

  const radar = enrichedContacts.filter((c) => c.priority.isDueOrOverdue || c.priority.status === 'upcoming');
  const overdueCount = enrichedContacts.filter((c) => c.priority.status === 'overdue').length;
  const dueTodayCount = enrichedContacts.filter((c) => c.priority.status === 'due-today').length;
  const upcomingMilestones = computeUpcomingMilestones(store.contacts, now, 30);
  const streak = computeStreakMetrics(store.calls, now, 35);
  const recentCalls = [...store.calls]
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, 20);

  return {
    now: now.toISOString(),
    supportedLanguages: SUPPORTED_LANGUAGES,
    summary: {
      totalContacts: enrichedContacts.length,
      dueOrOverdueCount: overdueCount + dueTodayCount,
      overdueCount,
      dueTodayCount,
      upcomingMilestonesCount: upcomingMilestones.length,
      currentStreakDays: streak.currentStreakDays,
      callsThisWeek: streak.callsThisWeek,
    },
    radar,
    contacts: enrichedContacts,
    upcomingMilestones,
    recentCalls,
    streak,
  };
}

function createServer(options = {}) {
  const dataPath = options.dataPath || DEFAULT_DATA_PATH;
  const getNow = typeof options.now === 'function' ? options.now : () => new Date();
  const sarvamApiKey =
    options.sarvamApiKey !== undefined ? options.sarvamApiKey : process.env.SARVAM_API_KEY || '';
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    const method = (req.method || 'GET').toUpperCase();
    const now = getNow();

    try {
      if (
        await sarvamSuite.handleSarvamRoutes(req, res, pathname, method, {
          apiKey: sarvamApiKey,
          fetchImpl,
          appName: 'KinRing',
          appRole: 'warm multilingual family & friend connection coach',
        })
      ) {
        return;
      }

      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          app: 'KinRing',
          track: 'Track 6 — Call Family More',
          hasSarvamKey: Boolean(sarvamApiKey),
          supportedLanguages: SUPPORTED_LANGUAGES,
        });
        return;
      }

      if (pathname === '/api/dashboard' && method === 'GET') {
        const store = readStore(dataPath, now);
        sendJson(res, 200, buildDashboardPayload(store, now));
        return;
      }

      if (pathname === '/api/contacts' && method === 'GET') {
        const store = readStore(dataPath, now);
        const circleFilter = url.searchParams.get('circle');
        const statusFilter = url.searchParams.get('status');

        let contacts = store.contacts
          .map((c) => computeContactPriority(c, now))
          .sort((a, b) => b.priority.urgencyScore - a.priority.urgencyScore || a.name.localeCompare(b.name));

        if (circleFilter && circleFilter !== 'all') {
          contacts = contacts.filter((c) => c.circle === circleFilter);
        }
        if (statusFilter === 'due') {
          contacts = contacts.filter((c) => c.priority.isDueOrOverdue);
        } else if (statusFilter) {
          contacts = contacts.filter((c) => c.priority.status === statusFilter);
        }

        sendJson(res, 200, { contacts });
        return;
      }

      if (pathname === '/api/contacts' && method === 'POST') {
        const body = await readRequestBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name) {
          sendJson(res, 400, { error: 'Contact name is required.' });
          return;
        }

        const cadenceDays = Number(body.cadenceDays);
        if (!Number.isFinite(cadenceDays) || cadenceDays < 1 || cadenceDays > 365) {
          sendJson(res, 400, { error: 'cadenceDays must be a number between 1 and 365.' });
          return;
        }

        const store = readStore(dataPath, now);
        const id = `c-${crypto.randomUUID().slice(0, 8)}`;
        const timestamp = now.toISOString();
        const milestones = Array.isArray(body.milestones)
          ? body.milestones
              .filter((m) => m && m.title && m.date)
              .map((m) => ({
                id: m.id || `m-${crypto.randomUUID().slice(0, 6)}`,
                title: String(m.title).trim(),
                date: String(m.date).trim(),
                type: m.type ? String(m.type).trim() : 'milestone',
              }))
          : [];

        const newContact = {
          id,
          name,
          relationship: typeof body.relationship === 'string' && body.relationship.trim()
            ? body.relationship.trim()
            : 'Loved one',
          circle: body.circle === 'close-friends' ? 'close-friends' : 'family',
          phone: typeof body.phone === 'string' ? body.phone.trim() : '',
          preferredLanguage: SUPPORTED_LANGUAGES.includes(body.preferredLanguage)
            ? body.preferredLanguage
            : 'English',
          cadenceDays: Math.round(cadenceDays),
          lastCalledAt: body.lastCalledAt ? new Date(body.lastCalledAt).toISOString() : null,
          lastNote: typeof body.lastNote === 'string' ? body.lastNote.trim() : '',
          nextTopic: typeof body.nextTopic === 'string' ? body.nextTopic.trim() : '',
          birthday: typeof body.birthday === 'string' ? body.birthday.trim() : '',
          bestTimeToCall: typeof body.bestTimeToCall === 'string' ? body.bestTimeToCall.trim() : '',
          milestones,
          createdAt: timestamp,
          updatedAt: timestamp,
        };

        store.contacts.push(newContact);
        writeStore(dataPath, store);
        sendJson(res, 201, { contact: computeContactPriority(newContact, now) });
        return;
      }

      const contactIdMatch = /^\/api\/contacts\/([^/]+)$/.exec(pathname);
      if (contactIdMatch && method === 'PATCH') {
        const contactId = contactIdMatch[1];
        const body = await readRequestBody(req);
        const store = readStore(dataPath, now);
        const idx = store.contacts.findIndex((c) => c.id === contactId);

        if (idx === -1) {
          sendJson(res, 404, { error: 'Contact not found.' });
          return;
        }

        const existing = store.contacts[idx];
        if (body.cadenceDays !== undefined) {
          const cd = Number(body.cadenceDays);
          if (!Number.isFinite(cd) || cd < 1 || cd > 365) {
            sendJson(res, 400, { error: 'cadenceDays must be between 1 and 365.' });
            return;
          }
          existing.cadenceDays = Math.round(cd);
        }

        if (typeof body.name === 'string' && body.name.trim()) existing.name = body.name.trim();
        if (typeof body.relationship === 'string') existing.relationship = body.relationship.trim();
        if (body.circle === 'family' || body.circle === 'close-friends') existing.circle = body.circle;
        if (typeof body.phone === 'string') existing.phone = body.phone.trim();
        if (SUPPORTED_LANGUAGES.includes(body.preferredLanguage)) {
          existing.preferredLanguage = body.preferredLanguage;
        }
        if (typeof body.lastNote === 'string') existing.lastNote = body.lastNote.trim();
        if (typeof body.nextTopic === 'string') existing.nextTopic = body.nextTopic.trim();
        if (typeof body.birthday === 'string') existing.birthday = body.birthday.trim();
        if (typeof body.bestTimeToCall === 'string') existing.bestTimeToCall = body.bestTimeToCall.trim();
        if (body.lastCalledAt !== undefined) {
          existing.lastCalledAt = body.lastCalledAt ? new Date(body.lastCalledAt).toISOString() : null;
        }
        if (Array.isArray(body.milestones)) {
          existing.milestones = body.milestones
            .filter((m) => m && m.title && m.date)
            .map((m) => ({
              id: m.id || `m-${crypto.randomUUID().slice(0, 6)}`,
              title: String(m.title).trim(),
              date: String(m.date).trim(),
              type: m.type ? String(m.type).trim() : 'milestone',
            }));
        }

        existing.updatedAt = now.toISOString();
        store.contacts[idx] = existing;
        writeStore(dataPath, store);
        sendJson(res, 200, { contact: computeContactPriority(existing, now) });
        return;
      }

      if (contactIdMatch && method === 'DELETE') {
        const contactId = contactIdMatch[1];
        const store = readStore(dataPath, now);
        const before = store.contacts.length;
        store.contacts = store.contacts.filter((c) => c.id !== contactId);

        if (store.contacts.length === before) {
          sendJson(res, 404, { error: 'Contact not found.' });
          return;
        }

        writeStore(dataPath, store);
        sendJson(res, 200, { deleted: true, id: contactId });
        return;
      }

      if (pathname === '/api/calls' && method === 'GET') {
        const store = readStore(dataPath, now);
        const calls = [...store.calls].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
        sendJson(res, 200, { calls });
        return;
      }

      if (pathname === '/api/calls' && method === 'POST') {
        const body = await readRequestBody(req);
        const contactId = typeof body.contactId === 'string' ? body.contactId.trim() : '';
        if (!contactId) {
          sendJson(res, 400, { error: 'contactId is required.' });
          return;
        }

        const store = readStore(dataPath, now);
        const contact = store.contacts.find((c) => c.id === contactId);
        if (!contact) {
          sendJson(res, 404, { error: 'Contact not found.' });
          return;
        }

        const callTimestamp = body.timestamp ? new Date(body.timestamp) : now;
        if (!Number.isFinite(callTimestamp.getTime())) {
          sendJson(res, 400, { error: 'Invalid timestamp.' });
          return;
        }

        const durationMinutes = Math.max(1, Math.min(360, Number(body.durationMinutes) || 15));
        const allowedChannels = ['call', 'video', 'voice-note', 'visit'];
        const channel = allowedChannels.includes(body.channel) ? body.channel : 'call';
        const note = typeof body.note === 'string' ? body.note.trim() : '';
        const followUpTopic = typeof body.followUpTopic === 'string' ? body.followUpTopic.trim() : '';
        const mood = typeof body.mood === 'string' && body.mood.trim() ? body.mood.trim() : 'Warm';

        const callEntry = {
          id: `call-${crypto.randomUUID().slice(0, 8)}`,
          contactId: contact.id,
          contactName: contact.name,
          timestamp: callTimestamp.toISOString(),
          durationMinutes,
          channel,
          mood,
          note,
          followUpTopic,
        };

        store.calls.push(callEntry);

        const prevMs = contact.lastCalledAt ? Date.parse(contact.lastCalledAt) : 0;
        if (!Number.isFinite(prevMs) || callTimestamp.getTime() >= prevMs) {
          contact.lastCalledAt = callEntry.timestamp;
        }
        if (note) {
          contact.lastNote = note;
        }
        if (followUpTopic) {
          contact.nextTopic = followUpTopic;
        }
        contact.updatedAt = now.toISOString();

        writeStore(dataPath, store);
        sendJson(res, 201, {
          call: callEntry,
          contact: computeContactPriority(contact, now),
          streak: computeStreakMetrics(store.calls, now, 35),
        });
        return;
      }

      if (pathname === '/api/calls/summarize' && method === 'POST') {
        const body = await readRequestBody(req);
        const rawNotes = String(body.rawNotes || '').trim();
        if (!rawNotes) {
          sendJson(res, 400, { error: 'rawNotes is required.' });
          return;
        }
        const summary = await summarizeCallNotesWithOptionalSarvam({
          rawNotes,
          contactName: body.contactName,
          sarvamApiKey,
          fetchImpl,
        });
        sendJson(res, 200, summary);
        return;
      }

      if (pathname === '/api/starter' && method === 'POST') {
        const body = await readRequestBody(req);
        const store = readStore(dataPath, now);
        let contact = null;

        if (body.contactId) {
          contact = store.contacts.find((c) => c.id === body.contactId) || null;
          if (!contact) {
            sendJson(res, 404, { error: 'Contact not found.' });
            return;
          }
        } else {
          contact = {
            name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'friend',
            relationship: typeof body.relationship === 'string' ? body.relationship.trim() : 'Loved one',
            lastNote: typeof body.lastNote === 'string' ? body.lastNote.trim() : '',
            nextTopic: typeof body.nextTopic === 'string' ? body.nextTopic.trim() : '',
            preferredLanguage: typeof body.language === 'string' ? body.language : 'English',
          };
        }

        const language = body.language || contact.preferredLanguage || 'English';
        const tone = body.tone || 'warm';
        const context = typeof body.context === 'string' ? body.context : '';

        const result = await generateStarterWithOptionalSarvam({
          contact,
          language,
          tone,
          context,
          sarvamApiKey,
          fetchImpl,
        });

        sendJson(res, 200, result);
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API endpoint not found.' });
        return;
      }

      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: 'Method not allowed.' });
        return;
      }

      serveStaticFile(pathname, res);
    } catch (error) {
      const status = error.statusCode || 500;
      sendJson(res, status, { error: error.message || 'Internal server error' });
    }
  });

  return server;
}

if (require.main === module) {
  sarvamSuite.loadDotEnv(path.join(__dirname, '.env'));
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const host = process.env.HOST || DEFAULT_HOST;
  const server = createServer();
  server.listen(port, host, () => {
    console.log(`KinRing running at http://${host}:${port}`);
  });
}

module.exports = {
  createServer,
  computeContactPriority,
  computeStreakMetrics,
  computeUpcomingMilestones,
  computeNextOccurrence,
  generateStarterFallback,
  generateStarterWithOptionalSarvam,
  createSeedData,
  readStore,
  writeStore,
  SUPPORTED_LANGUAGES,
};
