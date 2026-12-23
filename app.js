(() => {
  'use strict';

  // Optional: Paste your deployed Google Apps Script Web App URL (/exec) below
  // so the portal connects automatically for all visitors without manual setup.
  const DEFAULT_APPS_SCRIPT_URL = '';

  const STORAGE_KEYS = {
    SCRIPT_URL: 'ropar_portal_apps_script_url',
    DEFAULT_URL: 'ropar_portal_default_url'
  };

  if (localStorage.getItem(STORAGE_KEYS.DEFAULT_URL) !== DEFAULT_APPS_SCRIPT_URL) {
    localStorage.setItem(STORAGE_KEYS.DEFAULT_URL, DEFAULT_APPS_SCRIPT_URL);
    if (DEFAULT_APPS_SCRIPT_URL) {
      localStorage.setItem(STORAGE_KEYS.SCRIPT_URL, DEFAULT_APPS_SCRIPT_URL);
    }
  }

  const state = {
    scriptUrl: localStorage.getItem(STORAGE_KEYS.SCRIPT_URL) || DEFAULT_APPS_SCRIPT_URL,
    adminPin: '',
    isAdmin: false,
    teachers: [],
    viewMode: 'cards',
    map: null,
    mapLayer: null,
    charts: {}
  };

  // Known coordinates across Rupnagar (Ropar) District & Punjab for geographical mapping
  const LOCATION_COORDS = [
    { keys: ['nielit', 'birla', 'bada phull', 'ropar campus'], name: 'NIELIT Ropar', lat: 30.9718, lng: 76.5378 },
    { keys: ['diet ropar', 'diet rupnagar'], name: 'DIET Ropar', lat: 30.9661, lng: 76.5231 },
    { keys: ['chamkaur'], name: 'Chamkaur Sahib', lat: 30.8926, lng: 76.4105 },
    { keys: ['anandpur'], name: 'Anandpur Sahib', lat: 31.2356, lng: 76.4988 },
    { keys: ['nangal'], name: 'Nangal', lat: 31.3831, lng: 76.3748 },
    { keys: ['morinda'], name: 'Morinda', lat: 30.7908, lng: 76.4982 },
    { keys: ['nurpur bedi', 'nurpurbedi'], name: 'Nurpur Bedi', lat: 31.1584, lng: 76.3821 },
    { keys: ['kiratpur'], name: 'Kiratpur Sahib', lat: 31.1846, lng: 76.5716 },
    { keys: ['bela'], name: 'Bela (Ropar)', lat: 31.0285, lng: 76.4252 },
    { keys: ['ghanauli'], name: 'Ghanauli', lat: 31.0372, lng: 76.5825 },
    { keys: ['kurali'], name: 'Kurali', lat: 30.8279, lng: 76.5754 },
    { keys: ['kharar'], name: 'Kharar', lat: 30.7463, lng: 76.6468 },
    { keys: ['mohali', 'sas nagar'], name: 'SAS Nagar (Mohali)', lat: 30.7046, lng: 76.7179 },
    { keys: ['chandigarh'], name: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
    { keys: ['patiala'], name: 'Patiala', lat: 30.3398, lng: 76.3869 },
    { keys: ['ludhiana'], name: 'Ludhiana', lat: 30.9010, lng: 75.8573 },
    { keys: ['ropar', 'rupnagar'], name: 'Rupnagar (Ropar)', lat: 30.9664, lng: 76.5331 }
  ];

  // --- Helpers ---
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 3500);
  }

  function initials(name) {
    return String(name || 'T')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(p => p[0].toUpperCase())
      .join('');
  }

  function normalizePhotoUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    const m = raw.match(/(?:drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)|docs\.google\.com\/uc\?id=)([a-zA-Z0-9_-]+)/);
    return m ? `https://lh3.googleusercontent.com/d/${m[1]}` : raw;
  }

  function splitSchools(val) {
    return String(val || '')
      .split(/\s*[;|•]\s*|\s+\/\s+/)
      .map(s => s.trim())
      .filter(Boolean);
  }

  /**
   * Merges duplicate rows for the same teacher (e.g. posted at two schools)
   * into a single teacher record while keeping all their schools in `organisations`.
   */
  function consolidateTeachers(rawList) {
    const byKey = new Map();
    const order = [];

    rawList.forEach((row, idx) => {
      const rawAad = String(row.aadhar || '').trim();
      const rawMob = String(row.contact || '').trim();
      const aadharDigits = /e\+/i.test(rawAad) ? '' : rawAad.replace(/\D/g, '');
      const contactDigits = /e\+/i.test(rawMob) ? '' : rawMob.replace(/\D/g, '').slice(-10);
      const validAadhar = aadharDigits.length >= 8 && !/0{5,}$/.test(aadharDigits);
      const validContact = contactDigits.length === 10 && !/0{5,}$/.test(contactDigits);
      const emailNorm = String(row.email || '').trim().toLowerCase();
      const nameNorm = String(row.name || '').trim().toLowerCase().replace(/\s+/g, ' ');

      const personKey = validAadhar
        ? 'aadhar:' + aadharDigits
        : validContact
          ? 'mob:' + contactDigits
          : emailNorm
            ? 'email:' + emailNorm
            : nameNorm
              ? 'name:' + nameNorm
              : 'row:' + (row.id || row.token || idx);

      const schools = splitSchools(row.organisation);

      if (!byKey.has(personKey)) {
        const merged = Object.assign({}, row, {
          organisations: schools,
          organisation: schools.join(' • '),
          _mergedRows: [{ id: row.id || '', token: row.token || '' }]
        });
        byKey.set(personKey, merged);
        order.push(merged);
      } else {
        const existing = byKey.get(personKey);
        schools.forEach(s => {
          if (!existing.organisations.some(x => x.toLowerCase() === s.toLowerCase())) {
            existing.organisations.push(s);
          }
        });
        existing.organisation = existing.organisations.join(' • ');
        existing._mergedRows.push({ id: row.id || '', token: row.token || '' });

        // Fill any missing fields from the secondary row
        Object.keys(row).forEach(k => {
          if (!existing[k] && row[k]) existing[k] = row[k];
        });
      }
    });

    const consolidated = order;
    const perBatch = Math.max(1, Math.ceil(consolidated.length / 3));
    consolidated.forEach((t, idx) => {
      const raw = String(t.batch_index || '').trim();
      if (/^[123]$/.test(raw)) {
        t.batch_index = `Batch ${raw}`;
      } else if (/\b([123])\b/.test(raw)) {
        const m = raw.match(/\b([123])\b/);
        t.batch_index = `Batch ${m[1]}`;
      } else {
        const bNum = Math.min(3, Math.floor(idx / perBatch) + 1);
        t.batch_index = `Batch ${bNum}`;
      }
    });

    return consolidated;
  }

  // --- Live Data Loading (Google Apps Script) ---
  async function loadData() {
    const pill = $('#connectionPill');
    const banner = $('#syncErrorBanner');
    banner.classList.add('hidden');
    banner.textContent = '';

    if (!state.scriptUrl) {
      state.teachers = [];
      if (pill) { pill.textContent = 'Not Connected'; pill.className = 'status-pill demo'; }
      renderAll();
      return;
    }

    if (!state.scriptUrl.includes('/exec')) {
      const msg = 'Invalid URL: Use the deployed Web App URL ending in /exec (not /dev or /edit).';
      showToast(msg);
      banner.textContent = msg;
      banner.classList.remove('hidden');
      if (pill) { pill.textContent = 'Invalid URL'; pill.className = 'status-pill demo'; }
      renderAll();
      return;
    }

    try {
      if (pill) pill.textContent = 'Syncing...';
      const action = state.isAdmin ? `admin&pin=${encodeURIComponent(state.adminPin)}` : 'public';
      const res = await fetch(`${state.scriptUrl}?action=${action}`, { redirect: 'follow' });
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error('Apps Script returned HTML instead of JSON. In Apps Script, set Deploy -> Who has access to "Anyone".');
      }
      if (!json.ok) throw new Error(json.error || 'Failed to load from Google Sheet');

      state.teachers = consolidateTeachers(json.teachers || []);
      if (pill) { pill.textContent = 'Live Google Sheet'; pill.className = 'status-pill live'; }
      renderAll();
    } catch (err) {
      const msg = err.message === 'Failed to fetch'
        ? 'Failed to fetch: In Google Apps Script, deploy as Web App with "Execute as: Me" and "Who has access: Anyone", and use the /exec URL.'
        : 'Sheet sync error: ' + err.message;
      showToast(msg);
      banner.textContent = msg;
      banner.classList.remove('hidden');
      if (pill) { pill.textContent = 'Sync Error'; pill.className = 'status-pill demo'; }
      renderAll();
    }
  }

  // --- Rendering ---
  function renderAll() {
    renderKPIs();
    populateDirectoryFilters();
    renderDirectory();
    renderInsights();
    if (state.isAdmin) renderAdminTable();
  }

  function renderKPIs() {
    const total = state.teachers.length;
    const verified = state.teachers.filter(t => /verified|approved|active|completed|in-service/i.test(t.status || '')).length;
    const orgSet = new Set();
    state.teachers.forEach(t => {
      const list = Array.isArray(t.organisations) && t.organisations.length ? t.organisations : splitSchools(t.organisation);
      list.forEach(s => orgSet.add(s.toLowerCase()));
    });
    const orgs = orgSet.size;
    const batches = new Set(state.teachers.map(t => String(t.batch_index || '').trim()).filter(Boolean)).size;
    $('#kpiTotal').textContent = total;
    $('#kpiVerified').textContent = verified;
    $('#kpiOrgs').textContent = orgs;
    $('#kpiBatches').textContent = batches;
  }

  function populateDirectoryFilters() {
    const fillSelect = (id, key, label) => {
      const sel = $(id);
      const prev = sel.value;
      const vals = Array.from(new Set(state.teachers.map(t => String(t[key] || '').trim()).filter(Boolean))).sort();
      sel.innerHTML = `<option value="">${label}</option>` +
        vals.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
      if (vals.includes(prev)) sel.value = prev;
    };

    fillSelect('#filterTrack', 'track', 'All Tracks');
    fillSelect('#filterLevel', 'level', 'All Levels');
    fillSelect('#filterBatch', 'batch_index', 'All Batches');
    fillSelect('#filterStatus', 'status', 'All Statuses');
    fillSelect('#dashFilterBatch', 'batch_index', 'All Batches');
    fillSelect('#dashFilterTrack', 'track', 'All Tracks');
  }

  function getFilteredTeachers() {
    const q = $('#searchInput').value.trim().toLowerCase();
    const track = $('#filterTrack').value;
    const level = $('#filterLevel').value;
    const batch = $('#filterBatch').value;
    const status = $('#filterStatus').value;

    return state.teachers.filter(t => {
      if (track && String(t.track || '') !== track) return false;
      if (level && String(t.level || '') !== level) return false;
      if (batch && String(t.batch_index || '') !== batch) return false;
      if (status && String(t.status || '') !== status) return false;
      if (!q) return true;
      const hay = [
        t.id, t.token, t.title, t.name, t.organisation, t.department,
        t.designation, t.email, t.resource_centre, t.highest_qual
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  function renderDirectory() {
    const list = getFilteredTeachers();
    $('#directoryCount').textContent = `Showing ${list.length} of ${state.teachers.length} teachers`;

    const cardsEl = $('#teachersCards');
    const tableWrap = $('#teachersTableWrap');

    if (!list.length) {
      cardsEl.classList.remove('hidden');
      tableWrap.classList.add('hidden');
      cardsEl.innerHTML = `<div class="card"><p class="muted">${
        state.scriptUrl
          ? 'No teachers match the current filters.'
          : 'Click "Connect Sheet" in the top bar to load your 103 Ropar teachers from Google Sheets.'
      }</p></div>`;
      window._currentFilteredTeachers = [];
      return;
    }

    if (state.viewMode === 'cards') {
      cardsEl.classList.remove('hidden');
      tableWrap.classList.add('hidden');
      cardsEl.innerHTML = list.map((t, idx) => {
        const isPending = /pending|draft/i.test(t.status || '');
        const photoSrc = normalizePhotoUrl(t.photo_url);
        const avatarHtml = photoSrc
          ? `<img src="${escapeHtml(photoSrc)}" alt="${escapeHtml(t.name)}" onerror="this.remove()" />`
          : escapeHtml(initials(t.name));
        return `
          <div class="teacher-card" data-teacher-idx="${idx}">
            <div class="teacher-top">
              <div class="avatar">${avatarHtml}</div>
              <div>
                <div class="teacher-name">${escapeHtml((t.title ? t.title + ' ' : '') + (t.name || 'Unnamed'))}</div>
                <div class="teacher-role">${escapeHtml([t.designation, t.department].filter(Boolean).join(' • ') || 'Educator')}</div>
              </div>
            </div>
            <div class="muted">${escapeHtml(t.organisation || 'Ropar District School')}</div>
            <div class="teacher-tags">
              ${(t.organisations && t.organisations.length > 1) ? `<span class="tag" style="background:#dbeafe;color:#1e40af;">${t.organisations.length} Schools</span>` : ''}
              ${t.track ? `<span class="tag">${escapeHtml(t.track)}</span>` : ''}
              ${t.level ? `<span class="tag">${escapeHtml(t.level)}</span>` : ''}
              ${t.batch_index ? `<span class="tag">${escapeHtml(t.batch_index)}</span>` : ''}
              <span class="badge-status ${isPending ? 'pending' : ''}">${escapeHtml(t.status || 'Active')}</span>
            </div>
          </div>
        `;
      }).join('');
    } else {
      cardsEl.classList.add('hidden');
      tableWrap.classList.remove('hidden');
      $('#teachersTableBody').innerHTML = list.map((t, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td><strong>${escapeHtml(t.id || t.token || '-')}</strong></td>
          <td>${escapeHtml((t.title ? t.title + ' ' : '') + (t.name || ''))}</td>
          <td>${escapeHtml([t.designation, t.department].filter(Boolean).join(' • '))}</td>
          <td>${escapeHtml(t.organisation || '')}</td>
          <td>${escapeHtml([t.track, t.level, t.batch_index].filter(Boolean).join(' / '))}</td>
          <td>${escapeHtml(t.resource_centre || '-')}</td>
          <td><span class="badge-status ${/pending/i.test(t.status || '') ? 'pending' : ''}">${escapeHtml(t.status || 'Active')}</span></td>
          <td><button class="btn btn-outline btn-sm" data-teacher-idx="${idx}">View</button></td>
        </tr>
      `).join('');
    }

    window._currentFilteredTeachers = list;
  }

  function openTeacherModal(teacher) {
    if (!teacher) return;
    const eduList = [1, 2, 3]
      .map(n => [teacher[`edu${n}_year`], teacher[`edu${n}_degree`], teacher[`edu${n}_university`]].filter(Boolean).join(' — '))
      .filter(Boolean);
    const expList = [1, 2, 3]
      .map(n => [teacher[`exp${n}_year`], teacher[`exp${n}_area`], teacher[`exp${n}_centre`]].filter(Boolean).join(' — '))
      .filter(Boolean);

    const modalPhoto = normalizePhotoUrl(teacher.photo_url);
    $('#teacherModalBody').innerHTML = `
      <div class="teacher-top">
        <div class="avatar">${modalPhoto ? `<img src="${escapeHtml(modalPhoto)}" alt="">` : escapeHtml(initials(teacher.name))}</div>
        <div>
          <h3 style="margin:0">${escapeHtml((teacher.title ? teacher.title + ' ' : '') + (teacher.name || ''))}</h3>
          <div class="muted">${escapeHtml([teacher.designation, teacher.department, teacher.organisation].filter(Boolean).join(' • '))}</div>
        </div>
      </div>

      <div class="profile-section">
        <h4>Cohort &amp; Assignment</h4>
        <div class="kv-grid">
          <div><strong>ID / Token:</strong> ${escapeHtml(teacher.id || '-')} / ${escapeHtml(teacher.token || '-')}</div>
          <div><strong>Status:</strong> ${escapeHtml(teacher.status || '-')}</div>
          <div><strong>School(s):</strong> ${escapeHtml((teacher.organisations && teacher.organisations.length ? teacher.organisations.join(', ') : teacher.organisation) || '-')}</div>
          <div><strong>Track / Level:</strong> ${escapeHtml(teacher.track || '-')} (${escapeHtml(teacher.level || '-')})</div>
          <div><strong>Batch:</strong> ${escapeHtml(teacher.batch_index || '-')}</div>
          <div><strong>Resource Centre:</strong> ${escapeHtml(teacher.resource_centre || '-')}</div>
          <div><strong>Course Dates:</strong> ${escapeHtml(teacher.course_start_date || '-')} to ${escapeHtml(teacher.course_end_date || '-')}</div>
        </div>
      </div>

      <div class="profile-section">
        <h4>Institution &amp; Qualifications</h4>
        <div class="kv-grid">
          <div><strong>Highest Qual:</strong> ${escapeHtml(teacher.highest_qual || '-')}</div>
          <div><strong>District / State:</strong> ${escapeHtml(teacher.district || 'Rupnagar')}, ${escapeHtml(teacher.native_state || 'Punjab')}</div>
          <div><strong>Institute Email:</strong> ${escapeHtml(teacher.institute_email || teacher.email || '-')}</div>
          <div><strong>Institute Address:</strong> ${escapeHtml(teacher.institute_address || '-')}</div>
        </div>
      </div>

      ${eduList.length ? `
        <div class="profile-section">
          <h4>Education</h4>
          <ul>${eduList.map(e => `<li>${escapeHtml(e)}</li>`).join('')}</ul>
        </div>` : ''}

      ${expList.length ? `
        <div class="profile-section">
          <h4>Experience</h4>
          <ul>${expList.map(e => `<li>${escapeHtml(e)}</li>`).join('')}</ul>
        </div>` : ''}

      ${(teacher.prev_fsp || teacher.prev_fsp_details) ? `
        <div class="profile-section">
          <h4>Previous FSP</h4>
          <p class="muted">${escapeHtml(teacher.prev_fsp || '')} ${escapeHtml(teacher.prev_fsp_details || '')}</p>
        </div>` : ''}

      <div class="profile-section" style="display:flex;gap:10px;flex-wrap:wrap;">
        ${teacher.pdf_url ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(teacher.pdf_url)}" target="_blank" rel="noopener">View PDF / Certificate</a>` : ''}
        ${teacher.whatsapp_link ? `<a class="btn btn-outline btn-sm" href="${escapeHtml(teacher.whatsapp_link)}" target="_blank" rel="noopener">WhatsApp Group</a>` : ''}
        ${teacher.google_form_link ? `<a class="btn btn-outline btn-sm" href="${escapeHtml(teacher.google_form_link)}" target="_blank" rel="noopener">Submission Form</a>` : ''}
      </div>
    `;
    $('#teacherModal').classList.remove('hidden');
  }

  function resolveTeacherLocation(t) {
    const text = [t.resource_centre, t.institute_address, t.organisation, t.district]
      .filter(Boolean).join(' ').toLowerCase();
    for (const loc of LOCATION_COORDS) {
      if (loc.keys.some(k => text.includes(k))) {
        return { label: t.resource_centre || loc.name, lat: loc.lat, lng: loc.lng };
      }
    }
    return { label: t.resource_centre || t.district || 'Rupnagar (Ropar)', lat: 30.9664, lng: 76.5331 };
  }

  function destroyChart(id) {
    if (state.charts[id]) {
      state.charts[id].destroy();
      delete state.charts[id];
    }
  }

  function renderInsights() {
    const batchFilter = $('#dashFilterBatch')?.value || '';
    const trackFilter = $('#dashFilterTrack')?.value || '';

    const data = state.teachers.filter(t => {
      if (batchFilter && String(t.batch_index || '') !== batchFilter) return false;
      if (trackFilter && String(t.track || '') !== trackFilter) return false;
      return true;
    });

    if ($('#kpiShowing')) $('#kpiShowing').textContent = data.length;
    if ($('#mapAttendedVal')) $('#mapAttendedVal').textContent = data.length;
    if ($('#summarySyncText')) {
      const multiSchoolCount = data.filter(t => t.organisations && t.organisations.length > 1).length;
      $('#summarySyncText').textContent = state.teachers.length
        ? `${data.length} unique teachers shown${multiSchoolCount ? ` (${multiSchoolCount} serving multiple schools merged)` : ''}. Live from Google Sheet.`
        : 'Connect your Google Sheet in Admin Portal to view live analytics.';
    }
    if ($('#summaryBatchPills')) {
      const b1 = data.filter(t => t.batch_index === 'Batch 1').length;
      const b2 = data.filter(t => t.batch_index === 'Batch 2').length;
      const b3 = data.filter(t => t.batch_index === 'Batch 3').length;
      $('#summaryBatchPills').innerHTML = data.length
        ? `<span class="batch-pill">Batch 1: ${b1}</span><span class="batch-pill">Batch 2: ${b2}</span><span class="batch-pill">Batch 3: ${b3}</span>`
        : '';
    }

    // 1. Geographical Map (Leaflet)
    if (typeof L !== 'undefined' && $('#roparMap')) {
      if (!state.map) {
        state.map = L.map('roparMap').setView([31.02, 76.50], 10);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 18
        }).addTo(state.map);
        state.mapLayer = L.layerGroup().addTo(state.map);
      }
      state.mapLayer.clearLayers();

      const groups = new Map();
      data.forEach(t => {
        const loc = resolveTeacherLocation(t);
        const key = `${loc.label}|${loc.lat.toFixed(3)}|${loc.lng.toFixed(3)}`;
        if (!groups.has(key)) groups.set(key, { ...loc, total: 0, verified: 0, tracks: new Set() });
        const g = groups.get(key);
        g.total++;
        if (/verified|approved|active|completed/i.test(t.status || '')) g.verified++;
        if (t.track) g.tracks.add(t.track);
      });

      const bounds = [];
      let idx = 0;
      groups.forEach(g => {
        // Slight offset if multiple centres share exact coordinates
        const jitterLat = g.lat + ((idx % 3) - 1) * 0.004;
        const jitterLng = g.lng + (Math.floor(idx / 3) % 3 - 1) * 0.004;
        idx++;
        const radius = Math.min(26, Math.max(8, 6 + Math.sqrt(g.total) * 3));
        const marker = L.circleMarker([jitterLat, jitterLng], {
          radius,
          color: '#1e40af',
          weight: 2,
          fillColor: '#1d4ed8',
          fillOpacity: 0.65
        });
        marker.bindPopup(`
          <strong>${escapeHtml(g.label)}</strong><br/>
          Teachers: <b>${g.total}</b> (Verified: ${g.verified})<br/>
          Tracks: ${escapeHtml(Array.from(g.tracks).slice(0, 3).join(', ') || 'General')}
        `);
        marker.addTo(state.mapLayer);
        bounds.push([jitterLat, jitterLng]);
      });

      $('#mapCountLabel').textContent = `${groups.size} location${groups.size === 1 ? '' : 's'} mapped`;
      if (bounds.length > 1) {
        state.map.fitBounds(bounds, { padding: [30, 30], maxZoom: 12 });
      }
      setTimeout(() => state.map && state.map.invalidateSize(), 60);
    }

    if (typeof Chart === 'undefined') return;

    // 2. Headcount by Batch / Resource Centre (Clean Blue Rounded Bar Chart)
    const batchCounts = {};
    data.forEach(t => {
      const b = String(t.batch_index || t.resource_centre || 'Unassigned').trim();
      batchCounts[b] = (batchCounts[b] || 0) + 1;
    });
    const batchLabels = Object.keys(batchCounts).sort();
    destroyChart('batch');
    state.charts.batch = new Chart($('#chartBatch'), {
      type: 'bar',
      data: {
        labels: batchLabels,
        datasets: [
          { label: 'Teachers', data: batchLabels.map(l => batchCounts[l]), backgroundColor: '#2563eb', borderRadius: 6, maxBarThickness: 36 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, grid: { color: '#eef2f7' } }
        }
      }
    });

    // 3. Teachers by Track (Doughnut)
    const trackCounts = {};
    data.forEach(t => {
      const k = String(t.track || 'Unspecified').trim();
      trackCounts[k] = (trackCounts[k] || 0) + 1;
    });
    destroyChart('track');
    state.charts.track = new Chart($('#chartTrack'), {
      type: 'doughnut',
      data: {
        labels: Object.keys(trackCounts),
        datasets: [{
          data: Object.values(trackCounts),
          backgroundColor: ['#1d4ed8', '#0f766e', '#d97706', '#7c3aed', '#db2777', '#059669', '#0284c7']
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
    });

    // 4. Top Resource Centres (Horizontal Bar)
    const centreCounts = {};
    data.forEach(t => {
      const k = String(t.resource_centre || t.organisation || 'Unspecified').trim();
      centreCounts[k] = (centreCounts[k] || 0) + 1;
    });
    const topCentres = Object.entries(centreCounts).sort((a, b) => b[1] - a[1]).slice(0, 7);
    destroyChart('centre');
    state.charts.centre = new Chart($('#chartCentre'), {
      type: 'bar',
      data: {
        labels: topCentres.map(c => c[0].length > 26 ? c[0].slice(0, 24) + '…' : c[0]),
        datasets: [{ label: 'Teachers', data: topCentres.map(c => c[1]), backgroundColor: '#1d4ed8', borderRadius: 4 }]
      },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });

    // 5. Timeline (Submissions / Course Start Date)
    const dateCounts = {};
    data.forEach(t => {
      const raw = String(t.submitted_at || t.course_start_date || '').slice(0, 10);
      if (raw) dateCounts[raw] = (dateCounts[raw] || 0) + 1;
    });
    const sortedDates = Object.keys(dateCounts).sort();
    destroyChart('timeline');
    state.charts.timeline = new Chart($('#chartTimeline'), {
      type: 'line',
      data: {
        labels: sortedDates.length ? sortedDates : ['No Dates'],
        datasets: [{
          label: 'Registrations',
          data: sortedDates.length ? sortedDates.map(d => dateCounts[d]) : [0],
          borderColor: '#0f766e',
          backgroundColor: 'rgba(15, 118, 110, 0.14)',
          fill: true,
          tension: 0.3
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true } } }
    });
  }

  // --- Admin ---
  function renderAdminTable() {
    const q = $('#adminSearchInput').value.trim().toLowerCase();
    const list = state.teachers.filter(t => {
      if (!q) return true;
      return [t.id, t.token, t.name, t.contact, t.status, t.track].join(' ').toLowerCase().includes(q);
    });

    $('#adminTableBody').innerHTML = list.map((t, idx) => {
      const rowKey = t.id || t.token || '';
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(rowKey)}</td>
          <td><strong>${escapeHtml(t.name || '')}</strong><br><span class="muted">${escapeHtml(t.organisation || '')}</span></td>
          <td>${escapeHtml(t.contact || '-')}</td>
          <td>${escapeHtml(t.aadhar || '-')}</td>
          <td>${escapeHtml([t.track, t.batch_index].filter(Boolean).join(' / '))}</td>
          <td>
            <select class="select admin-status-select" data-row-id="${escapeHtml(t.id || '')}" data-row-token="${escapeHtml(t.token || '')}">
              ${Array.from(new Set([t.status || '', 'In-service', 'Verified', 'Approved', 'Pending', 'Completed', 'Inactive'].filter(Boolean))).map(st =>
                `<option value="${escapeHtml(st)}" ${(t.status || '') === st ? 'selected' : ''}>${escapeHtml(st)}</option>`
              ).join('')}
            </select>
          </td>
          <td>
            <button class="btn btn-primary btn-sm admin-save-row" data-row-id="${escapeHtml(t.id || '')}" data-row-token="${escapeHtml(t.token || '')}">Save</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  async function postToScript(payload) {
    if (!state.scriptUrl) {
      throw new Error('No Google Apps Script URL connected. Click "Connect Sheet" first.');
    }
    try {
      const res = await fetch(state.scriptUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        return { ok: false, error: 'Apps Script returned HTML instead of JSON. Set "Who has access" to "Anyone".' };
      }
    } catch (err) {
      if (err.message === 'Failed to fetch') {
        throw new Error('Failed to fetch: Check that Apps Script is deployed as Web App with "Who has access: Anyone" and URL ends in /exec.');
      }
      throw err;
    }
  }

  function parseDelimited(text) {
    const firstLine = text.split(/\r?\n/)[0] || '';
    const delimiter = firstLine.includes('\t') ? '\t' : ',';
    const rows = [];
    let cur = '';
    let inQuotes = false;
    let row = [];

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') {
        if (inQuotes && text[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        row.push(cur.trim());
        cur = '';
      } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur.trim());
        if (row.some(Boolean)) rows.push(row);
        row = [];
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.length || row.length) {
      row.push(cur.trim());
      if (row.some(Boolean)) rows.push(row);
    }

    if (rows.length < 2) return [];
    const headers = rows[0].map(h => h.trim());
    return rows.slice(1).map(r => {
      const obj = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = r[idx] || '';
      });
      return obj;
    });
  }

  // --- Event Listeners ---
  function bindEvents() {
    $$('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        $$('.nav-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.dataset.tab;
        $$('.tab-panel').forEach(p => p.classList.remove('active'));
        $(`#tab-${tab}`).classList.add('active');
        if (tab === 'analytics') {
          setTimeout(() => state.map && state.map.invalidateSize(), 60);
        }
      });
    });

    ['#dashFilterBatch', '#dashFilterTrack'].forEach(sel => {
      $(sel).addEventListener('change', renderInsights);
    });
    $('#dashResetBtn').addEventListener('click', () => {
      $('#dashFilterBatch').value = '';
      $('#dashFilterTrack').value = '';
      renderInsights();
    });

    $$('[data-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.jump;
        const nav = $(`.nav-btn[data-tab="${target}"]`);
        if (nav) nav.click();
      });
    });

    ['#searchInput', '#filterTrack', '#filterLevel', '#filterBatch', '#filterStatus'].forEach(sel => {
      $(sel).addEventListener('input', renderDirectory);
      $(sel).addEventListener('change', renderDirectory);
    });

    $('#resetFiltersBtn').addEventListener('click', () => {
      $('#searchInput').value = '';
      $('#filterTrack').value = '';
      $('#filterLevel').value = '';
      $('#filterBatch').value = '';
      $('#filterStatus').value = '';
      renderDirectory();
    });

    $('#viewCardsBtn').addEventListener('click', () => {
      state.viewMode = 'cards';
      $('#viewCardsBtn').className = 'btn btn-sm btn-primary';
      $('#viewTableBtn').className = 'btn btn-sm btn-outline';
      renderDirectory();
    });

    $('#viewTableBtn').addEventListener('click', () => {
      state.viewMode = 'table';
      $('#viewTableBtn').className = 'btn btn-sm btn-primary';
      $('#viewCardsBtn').className = 'btn btn-sm btn-outline';
      renderDirectory();
    });

    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-teacher-idx]');
      if (el) {
        const idx = Number(el.dataset.teacherIdx);
        openTeacherModal((window._currentFilteredTeachers || [])[idx]);
      }
      const closeTarget = e.target.dataset.close;
      if (closeTarget) $(`#${closeTarget}`).classList.add('hidden');
    });

    $('#openConnectBtn').addEventListener('click', () => {
      $('#appsScriptUrlInput').value = state.scriptUrl;
      $('#connectModal').classList.remove('hidden');
    });

    $('#connectForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.scriptUrl = $('#appsScriptUrlInput').value.trim();
      if (state.scriptUrl) {
        localStorage.setItem(STORAGE_KEYS.SCRIPT_URL, state.scriptUrl);
      } else {
        localStorage.removeItem(STORAGE_KEYS.SCRIPT_URL);
      }
      $('#connectModal').classList.add('hidden');
      loadData();
    });

    if ($('#adminScriptUrlInput')) {
      $('#adminScriptUrlInput').value = state.scriptUrl;
    }

    $('#adminLoginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const urlInput = $('#adminScriptUrlInput')?.value.trim();
      if (urlInput) {
        state.scriptUrl = urlInput;
        localStorage.setItem(STORAGE_KEYS.SCRIPT_URL, urlInput);
      }
      const pin = $('#adminPinInput').value.trim();
      const errEl = $('#adminLoginError');
      errEl.classList.add('hidden');

      try {
        const res = await postToScript({ pin, action: 'verifyPin' });
        if (!res.ok) throw new Error(res.error || 'Invalid PIN');
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
        return;
      }

      state.adminPin = pin;
      state.isAdmin = true;
      $('#adminLoginBox').classList.add('hidden');
      $('#adminWorkspace').classList.remove('hidden');
      await loadData();
      showToast('Admin unlocked');
    });

    $('#adminLogoutBtn').addEventListener('click', () => {
      state.isAdmin = false;
      state.adminPin = '';
      $('#adminWorkspace').classList.add('hidden');
      $('#adminLoginBox').classList.remove('hidden');
      loadData();
    });

    $('#adminSearchInput').addEventListener('input', renderAdminTable);

    $('#adminTableBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('.admin-save-row');
      if (!btn) return;
      const id = btn.dataset.rowId;
      const token = btn.dataset.rowToken;
      const row = btn.closest('tr');
      const newStatus = row.querySelector('.admin-status-select').value;

      btn.disabled = true;
      btn.textContent = '...';
      try {
        const res = await postToScript({
          pin: state.adminPin,
          action: 'updateTeacher',
          id,
          token,
          updates: { status: newStatus }
        });
        if (!res.ok) throw new Error(res.error || 'Update failed');
        const target = state.teachers.find(t => (id && String(t.id) === id) || (token && String(t.token) === token));
        if (target) target.status = newStatus;
        renderAll();
        showToast('Teacher status updated in Google Sheet');
      } catch (err) {
        showToast('Error: ' + err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save';
      }
    });

    $('#importFileInput').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        const records = file.name.endsWith('.json') ? JSON.parse(text) : parseDelimited(text);
        if (!records.length) return showToast('No valid rows found in file');
        state.teachers = consolidateTeachers(records);
        renderAll();
        showToast(`Loaded ${records.length} teacher records!`);
      };
      reader.readAsText(file);
    });

    $('#exportCsvBtn').addEventListener('click', () => {
      if (!state.teachers.length) return;
      const headers = Object.keys(state.teachers[0]).filter(k => !k.startsWith('_'));
      const csv = [
        headers.join(','),
        ...state.teachers.map(row =>
          headers.map(h => `"${String(row[h] ?? '').replace(/"/g, '""')}"`).join(',')
        )
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ropar_103_teachers_export.csv';
      a.click();
    });
  }

  bindEvents();
  loadData();
})();
