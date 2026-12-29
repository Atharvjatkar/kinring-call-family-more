(function () {
  const state = {
    dashboard: null,
    activeFilter: 'all',
    searchQuery: '',
    lastGeneratedMessage: '',
    lastGeneratedLangCode: 'en-IN',
  };

  const els = {
    sarvamBadge: document.getElementById('sarvam-badge'),
    statDue: document.getElementById('stat-due'),
    statDueSub: document.getElementById('stat-due-sub'),
    statStreak: document.getElementById('stat-streak'),
    statStreakSub: document.getElementById('stat-streak-sub'),
    statWeek: document.getElementById('stat-week'),
    statMonthSub: document.getElementById('stat-month-sub'),
    statMilestones: document.getElementById('stat-milestones'),
    radarCountPill: document.getElementById('radar-count-pill'),
    radarList: document.getElementById('radar-list'),
    circleList: document.getElementById('circle-list'),
    circleSearch: document.getElementById('circle-search'),
    starterContact: document.getElementById('starter-contact'),
    starterLanguage: document.getElementById('starter-language'),
    starterTone: document.getElementById('starter-tone'),
    starterContext: document.getElementById('starter-context'),
    starterForm: document.getElementById('starter-form'),
    starterOutput: document.getElementById('starter-output'),
    starterSourcePill: document.getElementById('starter-source-pill'),
    starterMessage: document.getElementById('starter-message'),
    starterTranslit: document.getElementById('starter-translit'),
    starterList: document.getElementById('starter-list'),
    speakStarterBtn: document.getElementById('speak-starter-btn'),
    copyStarterBtn: document.getElementById('copy-starter-btn'),
    polishCallNoteBtn: document.getElementById('polish-call-note-btn'),
    bestStreakPill: document.getElementById('best-streak-pill'),
    streakCalendar: document.getElementById('streak-calendar'),
    milestonesList: document.getElementById('milestones-list'),
    recentCallsList: document.getElementById('recent-calls-list'),
    logCallDialog: document.getElementById('log-call-dialog'),
    logCallForm: document.getElementById('log-call-form'),
    logCallTitle: document.getElementById('log-call-title'),
    logContactId: document.getElementById('log-contact-id'),
    logPreviousCue: document.getElementById('log-previous-cue'),
    logChannel: document.getElementById('log-channel'),
    logDuration: document.getElementById('log-duration'),
    logMood: document.getElementById('log-mood'),
    logNote: document.getElementById('log-note'),
    logFollowup: document.getElementById('log-followup'),
    contactDialog: document.getElementById('contact-dialog'),
    contactForm: document.getElementById('contact-form'),
    contactModalTitle: document.getElementById('contact-modal-title'),
    contactId: document.getElementById('contact-id'),
    contactName: document.getElementById('contact-name'),
    contactRelationship: document.getElementById('contact-relationship'),
    contactCircle: document.getElementById('contact-circle'),
    contactCadence: document.getElementById('contact-cadence'),
    contactLanguage: document.getElementById('contact-language'),
    contactBirthday: document.getElementById('contact-birthday'),
    contactPhone: document.getElementById('contact-phone'),
    contactBestTime: document.getElementById('contact-best-time'),
    contactLastNote: document.getElementById('contact-last-note'),
    contactNextTopic: document.getElementById('contact-next-topic'),
    openAddContact: document.getElementById('open-add-contact'),
    toast: document.getElementById('toast'),
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, 2800);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  function formatRelativeDate(isoStr) {
    if (!isoStr) return 'Never called yet';
    const date = new Date(isoStr);
    const diffDays = Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    return `${diffDays} days ago`;
  }

  function priorityBadgeClass(status) {
    if (status === 'overdue') return 'pill-warm';
    if (status === 'due-today') return 'pill-amber';
    if (status === 'upcoming') return 'pill-sage';
    return 'pill-muted';
  }

  function circleLabel(circle) {
    return circle === 'close-friends' ? 'Close Friends' : 'Family';
  }

  function renderStats(data) {
    const { summary, streak } = data;
    els.statDue.textContent = String(summary.dueOrOverdueCount);
    els.statDueSub.textContent =
      summary.overdueCount > 0
        ? `${summary.overdueCount} overdue · ${summary.dueTodayCount} due today`
        : 'All caught up on cadences!';

    els.statStreak.textContent = String(streak.currentStreakDays);
    els.statStreakSub.textContent = streak.calledToday
      ? 'Checked in today — streak active!'
      : 'Make one call today to keep going';

    els.statWeek.textContent = String(streak.callsThisWeek);
    els.statMonthSub.textContent = `${streak.callsThisMonth} in the last 30 days`;
    els.statMilestones.textContent = String(summary.upcomingMilestonesCount);
    els.bestStreakPill.textContent = `Best: ${streak.longestStreakDays}d`;
  }

  function renderRadar(data) {
    const radar = data.radar || [];
    els.radarCountPill.textContent = `${radar.length} on radar`;

    if (radar.length === 0) {
      els.radarList.innerHTML =
        '<div class="empty-state">Everyone in your circle is feeling connected! Pick anyone below for a spontaneous hello.</div>';
      return;
    }

    els.radarList.innerHTML = radar
      .map((contact) => {
        const p = contact.priority;
        const milestone = p.nearbyMilestone
          ? `<span class="pill pill-amber">${escapeHtml(p.nearbyMilestone.title)} (${
              p.nearbyMilestone.isToday ? 'Today!' : `in ${p.nearbyMilestone.daysAway}d`
            })</span>`
          : '';

        return `
          <article class="radar-card is-${escapeHtml(p.status)}">
            <div class="card-top">
              <div>
                <div class="person-name">${escapeHtml(contact.name)}</div>
                <div class="person-meta">
                  ${escapeHtml(contact.relationship)} · ${circleLabel(contact.circle)} · Every ${contact.cadenceDays}d ·
                  Last: ${formatRelativeDate(contact.lastCalledAt)}
                </div>
              </div>
              <div class="badges-row">
                <span class="pill ${priorityBadgeClass(p.status)}">${escapeHtml(p.urgencyLabel)}</span>
                <span class="pill pill-muted">${escapeHtml(contact.preferredLanguage)}</span>
                ${milestone}
              </div>
            </div>
            <div class="memory-box">
              <div><strong>Last memory:</strong> ${escapeHtml(contact.lastNote || 'No memory note saved yet.')}</div>
              ${
                contact.nextTopic
                  ? `<div><strong>Next topic:</strong> ${escapeHtml(contact.nextTopic)}</div>`
                  : ''
              }
            </div>
            <div class="card-actions">
              <div class="person-meta">
                ${contact.bestTimeToCall ? `Best time: ${escapeHtml(contact.bestTimeToCall)}` : ''}
                ${contact.phone ? ` · ${escapeHtml(contact.phone)}` : ''}
              </div>
              <div class="action-group">
                <button class="btn btn-ghost btn-sm" type="button" data-action="starter" data-id="${escapeHtml(contact.id)}">
                  Craft Greeting
                </button>
                <button class="btn btn-primary btn-sm" type="button" data-action="log-call" data-id="${escapeHtml(contact.id)}">
                  Log Call &amp; Note
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderCircle(data) {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = (data.contacts || []).filter((c) => {
      if (state.activeFilter === 'family' && c.circle !== 'family') return false;
      if (state.activeFilter === 'close-friends' && c.circle !== 'close-friends') return false;
      if (state.activeFilter === 'due' && !c.priority.isDueOrOverdue) return false;
      if (q) {
        const haystack = `${c.name} ${c.relationship} ${c.lastNote} ${c.nextTopic}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      els.circleList.innerHTML = '<div class="empty-state">No people match this filter yet.</div>';
      return;
    }

    els.circleList.innerHTML = filtered
      .map((c) => {
        const p = c.priority;
        return `
          <article class="circle-card">
            <div>
              <div class="card-top">
                <div>
                  <div class="person-name">${escapeHtml(c.name)}</div>
                  <div class="person-meta">${escapeHtml(c.relationship)} · Every ${c.cadenceDays}d</div>
                </div>
                <span class="pill ${priorityBadgeClass(p.status)}">${escapeHtml(p.urgencyLabel)}</span>
              </div>
              <p class="circle-card-note" style="margin-top:8px;">
                ${escapeHtml(c.nextTopic || c.lastNote || 'Add a conversation note after your next call.')}
              </p>
            </div>
            <div class="card-actions">
              <div class="action-group">
                <button class="btn btn-primary btn-sm" type="button" data-action="log-call" data-id="${escapeHtml(c.id)}">
                  Log Call
                </button>
                <button class="btn btn-ghost btn-sm" type="button" data-action="edit-contact" data-id="${escapeHtml(c.id)}">
                  Edit
                </button>
                <button class="btn btn-ghost btn-sm" type="button" data-action="delete-contact" data-id="${escapeHtml(c.id)}">
                  Remove
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderStreakCalendar(data) {
    const calendar = data.streak?.calendar || [];
    els.streakCalendar.innerHTML = calendar
      .map((day) => {
        const level = day.count === 0 ? 'level-0' : day.count === 1 ? 'level-1' : 'level-2';
        const todayClass = day.isToday ? 'is-today' : '';
        const dayNum = day.date.slice(8, 10);
        const title = day.count
          ? `${day.date}: ${day.count} call(s) (${day.contacts.join(', ')})`
          : `${day.date}: No calls logged`;
        return `<div class="streak-cell ${level} ${todayClass}" title="${escapeHtml(title)}">${escapeHtml(dayNum)}</div>`;
      })
      .join('');
  }

  function renderMilestones(data) {
    const items = data.upcomingMilestones || [];
    if (items.length === 0) {
      els.milestonesList.innerHTML = '<div class="empty-state">No birthdays or milestones in the next 30 days.</div>';
      return;
    }

    els.milestonesList.innerHTML = items
      .map((m) => {
        const when = m.isToday ? 'Today!' : m.daysAway === 1 ? 'Tomorrow' : `In ${m.daysAway} days`;
        return `
          <div class="milestone-item">
            <div>
              <strong>${escapeHtml(m.title)}</strong>
              <div class="person-meta">${escapeHtml(m.date)} · ${escapeHtml(m.relationship)}</div>
            </div>
            <span class="pill ${m.isToday ? 'pill-warm' : 'pill-amber'}">${escapeHtml(when)}</span>
          </div>
        `;
      })
      .join('');
  }

  function renderJournal(data) {
    const calls = data.recentCalls || [];
    if (calls.length === 0) {
      els.recentCallsList.innerHTML = '<div class="empty-state">No calls logged yet.</div>';
      return;
    }

    els.recentCallsList.innerHTML = calls
      .slice(0, 6)
      .map(
        (call) => `
          <div class="journal-item">
            <div class="journal-top">
              <strong>${escapeHtml(call.contactName)}</strong>
              <span class="pill pill-muted">${escapeHtml(call.channel)} · ${call.durationMinutes}m · ${formatRelativeDate(call.timestamp)}</span>
            </div>
            <p class="journal-note">${escapeHtml(call.note || 'Checked in and said hello.')}</p>
          </div>
        `
      )
      .join('');
  }

  function populateSelects(data) {
    const prevContact = els.starterContact.value;
    const contacts = data.contacts || [];
    els.starterContact.innerHTML = contacts
      .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.preferredLanguage)})</option>`)
      .join('');
    if (prevContact && contacts.some((c) => c.id === prevContact)) {
      els.starterContact.value = prevContact;
    }

    const languages = data.supportedLanguages || ['English', 'Hindi'];
    if (!els.starterLanguage.options.length) {
      const optionsHtml = languages.map((lang) => `<option value="${escapeHtml(lang)}">${escapeHtml(lang)}</option>`).join('');
      els.starterLanguage.innerHTML = optionsHtml;
      els.contactLanguage.innerHTML = optionsHtml;
    }
    syncStarterLanguage();
  }

  function syncStarterLanguage() {
    const contactId = els.starterContact.value;
    const contact = (state.dashboard?.contacts || []).find((c) => c.id === contactId);
    if (contact && contact.preferredLanguage) {
      els.starterLanguage.value = contact.preferredLanguage;
    }
  }

  async function refreshAll() {
    const [health, dashboard] = await Promise.all([api('/api/health'), api('/api/dashboard')]);
    state.dashboard = dashboard;
    els.sarvamBadge.textContent = health.hasSarvamKey
      ? 'Sarvam AI Multilingual Connected'
      : 'Built-in Multilingual Helper';
    els.sarvamBadge.className = health.hasSarvamKey ? 'pill pill-sage' : 'pill pill-muted';

    populateSelects(dashboard);
    renderStats(dashboard);
    renderRadar(dashboard);
    renderCircle(dashboard);
    renderStreakCalendar(dashboard);
    renderMilestones(dashboard);
    renderJournal(dashboard);
  }

  function openLogCallModal(contactId) {
    const contact = (state.dashboard?.contacts || []).find((c) => c.id === contactId);
    if (!contact) return;

    els.logContactId.value = contact.id;
    els.logCallTitle.textContent = `Log Call with ${contact.name}`;
    els.logPreviousCue.innerHTML = contact.lastNote || contact.nextTopic
      ? `<strong>Memory cue:</strong> ${escapeHtml(contact.nextTopic || contact.lastNote)}`
      : '<strong>Memory cue:</strong> Capture a small detail today so next time feels effortless.';
    els.logNote.value = '';
    els.logFollowup.value = '';
    els.logDuration.value = '15';
    els.logCallDialog.showModal();
  }

  function openContactModal(contact = null) {
    if (contact) {
      els.contactModalTitle.textContent = `Edit ${contact.name}`;
      els.contactId.value = contact.id;
      els.contactName.value = contact.name;
      els.contactRelationship.value = contact.relationship || '';
      els.contactCircle.value = contact.circle || 'family';
      els.contactCadence.value = String(contact.cadenceDays || 7);
      els.contactLanguage.value = contact.preferredLanguage || 'English';
      els.contactBirthday.value = contact.birthday || '';
      els.contactPhone.value = contact.phone || '';
      els.contactBestTime.value = contact.bestTimeToCall || '';
      els.contactLastNote.value = contact.lastNote || '';
      els.contactNextTopic.value = contact.nextTopic || '';
    } else {
      els.contactModalTitle.textContent = 'Add Loved One';
      els.contactForm.reset();
      els.contactId.value = '';
      els.contactCadence.value = '7';
      els.contactLanguage.value = 'English';
    }
    els.contactDialog.showModal();
  }

  async function generateStarterFor(contactId) {
    if (contactId) {
      els.starterContact.value = contactId;
      syncStarterLanguage();
    }
    const payload = {
      contactId: els.starterContact.value,
      language: els.starterLanguage.value,
      tone: els.starterTone.value,
      context: els.starterContext.value,
    };

    const result = await api('/api/starter', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    state.lastGeneratedMessage = result.message;
    state.lastGeneratedLangCode = result.languageCode || 'en-IN';
    els.starterSourcePill.textContent =
      result.source === 'sarvam' ? `Sarvam AI · ${result.language}` : `Built-in · ${result.language}`;
    els.starterMessage.textContent = result.message;
    els.starterTranslit.textContent = result.transliteration ? `Pronunciation: ${result.transliteration}` : '';
    els.starterTranslit.classList.toggle('hidden', !result.transliteration);
    els.starterList.innerHTML = (result.starters || []).map((s) => `<li>${escapeHtml(s)}</li>`).join('');
    els.starterOutput.classList.remove('hidden');
  }

  document.addEventListener('click', async (event) => {
    const closeTarget = event.target.closest('[data-close-modal]');
    if (closeTarget) {
      const dialog = document.getElementById(closeTarget.dataset.closeModal);
      if (dialog) dialog.close();
      return;
    }

    const tabBtn = event.target.closest('.tab[data-filter]');
    if (tabBtn) {
      document.querySelectorAll('.tab[data-filter]').forEach((b) => b.classList.remove('active'));
      tabBtn.classList.add('active');
      state.activeFilter = tabBtn.dataset.filter;
      if (state.dashboard) renderCircle(state.dashboard);
      return;
    }

    const actionBtn = event.target.closest('[data-action]');
    if (!actionBtn) return;

    const action = actionBtn.dataset.action;
    const id = actionBtn.dataset.id;

    if (action === 'log-call') {
      openLogCallModal(id);
    } else if (action === 'starter') {
      await generateStarterFor(id);
      els.starterOutput.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (action === 'edit-contact') {
      const contact = (state.dashboard?.contacts || []).find((c) => c.id === id);
      if (contact) openContactModal(contact);
    } else if (action === 'delete-contact') {
      await api(`/api/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      showToast('Removed from circle.');
      await refreshAll();
    }
  });

  els.circleSearch.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    if (state.dashboard) renderCircle(state.dashboard);
  });

  els.starterContact.addEventListener('change', syncStarterLanguage);

  els.starterForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await generateStarterFor(els.starterContact.value);
    } catch (err) {
      showToast(err.message);
    }
  });

  if (els.speakStarterBtn) {
    els.speakStarterBtn.addEventListener('click', async () => {
      if (!state.lastGeneratedMessage) return;
      els.speakStarterBtn.disabled = true;
      els.speakStarterBtn.textContent = 'Speaking...';
      try {
        const res = await api('/api/sarvam/tts', {
          method: 'POST',
          body: JSON.stringify({
            text: state.lastGeneratedMessage,
            languageCode: state.lastGeneratedLangCode || 'en-IN',
            speaker: 'simran_en_customer',
          }),
        });
        if (res.audioBase64) {
          const audio = new Audio(`data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`);
          await audio.play();
          showToast('Playing Bulbul v4 voice greeting');
        } else if ('speechSynthesis' in window) {
          window.speechSynthesis.speak(new SpeechSynthesisUtterance(state.lastGeneratedMessage));
          showToast('Playing browser speech preview');
        }
      } catch (err) {
        showToast(err.message);
      } finally {
        els.speakStarterBtn.disabled = false;
        els.speakStarterBtn.textContent = 'Listen (Bulbul v4)';
      }
    });
  }

  if (els.polishCallNoteBtn) {
    els.polishCallNoteBtn.addEventListener('click', async () => {
      const rawNotes = (els.logNote.value || '').trim();
      if (!rawNotes) {
        showToast('Write a quick call note first.');
        return;
      }
      els.polishCallNoteBtn.disabled = true;
      els.polishCallNoteBtn.textContent = 'Polishing...';
      try {
        const res = await api('/api/calls/summarize', {
          method: 'POST',
          body: JSON.stringify({
            rawNotes,
            contactName: els.logCallTitle.textContent.replace('Log Call with ', ''),
          }),
        });
        els.logNote.value = res.note;
        if (!els.logFollowup.value.trim() && res.followUpTopic) {
          els.logFollowup.value = res.followUpTopic;
        }
        if (res.mood) els.logMood.value = res.mood;
        showToast(`Polished via ${res.source === 'sarvam' ? 'Sarvam AI (105B)' : 'built-in helper'}`);
      } catch (err) {
        showToast(err.message);
      } finally {
        els.polishCallNoteBtn.disabled = false;
        els.polishCallNoteBtn.textContent = 'AI Extract Follow-Up';
      }
    });
  }

  els.copyStarterBtn.addEventListener('click', async () => {
    if (!state.lastGeneratedMessage) return;
    try {
      await navigator.clipboard.writeText(state.lastGeneratedMessage);
      showToast('Greeting copied to clipboard!');
    } catch {
      showToast('Select and copy the greeting above.');
    }
  });

  els.openAddContact.addEventListener('click', () => openContactModal(null));

  els.logCallForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/calls', {
        method: 'POST',
        body: JSON.stringify({
          contactId: els.logContactId.value,
          channel: els.logChannel.value,
          durationMinutes: Number(els.logDuration.value),
          mood: els.logMood.value,
          note: els.logNote.value,
          followUpTopic: els.logFollowup.value,
        }),
      });
      els.logCallDialog.close();
      showToast('Call logged & memory saved!');
      await refreshAll();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.contactForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = els.contactId.value;
    const payload = {
      name: els.contactName.value,
      relationship: els.contactRelationship.value,
      circle: els.contactCircle.value,
      cadenceDays: Number(els.contactCadence.value),
      preferredLanguage: els.contactLanguage.value,
      birthday: els.contactBirthday.value,
      phone: els.contactPhone.value,
      bestTimeToCall: els.contactBestTime.value,
      lastNote: els.contactLastNote.value,
      nextTopic: els.contactNextTopic.value,
    };

    try {
      if (id) {
        await api(`/api/contacts/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('Updated person details.');
      } else {
        await api('/api/contacts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Added to your circle!');
      }
      els.contactDialog.close();
      await refreshAll();
    } catch (err) {
      showToast(err.message);
    }
  });

  refreshAll().catch((err) => {
    showToast(`Could not load KinRing: ${err.message}`);
  });
})();
