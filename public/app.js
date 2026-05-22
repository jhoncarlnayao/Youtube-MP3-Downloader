// ── DOM refs ──────────────────────────────────────────
const urlInput      = document.getElementById('url-input');
const fetchBtn      = document.getElementById('fetch-btn');
const resultCard    = document.getElementById('result-card');
const fetchLoading  = document.getElementById('fetch-loading');
const fetchError    = document.getElementById('fetch-error');
const errorMsg      = document.getElementById('error-msg');
const rTitle        = document.getElementById('r-title');
const rChannel      = document.getElementById('r-channel');
const rDur          = document.getElementById('r-dur');
const rThumb        = document.getElementById('r-thumb');
const vqContainer   = document.getElementById('video-qualities');
const aqContainer   = document.getElementById('audio-qualities');
const progressArea  = document.getElementById('progress-area');
const progressFill  = document.getElementById('progress-fill');
const progressLabel = document.getElementById('progress-label');
const progressPct   = document.getElementById('progress-pct');

let currentUrl   = '';
let currentTitle = '';

// ── UI helpers ────────────────────────────────────────
function showEl(el)  { el.classList.add('visible');    el.classList.remove('hidden'); }
function hideEl(el)  { el.classList.remove('visible'); el.classList.add('hidden');    }

// ── Format seconds → m:ss ────────────────────────────
function formatDuration(seconds) {
  if (!seconds) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

// ── Build download buttons ────────────────────────────
function buildButtons(qualities, container, type) {
  container.innerHTML = '';

  // ── VIDEO DISABLED ────────────────────────────────
  if (type === 'video') {
    container.innerHTML = `
      <p style="opacity:.45; font-size:13px; margin:4px 0;">
        <i class="ti ti-video-off" style="font-size:14px; vertical-align:middle;"></i>
        MP4 download is currently unavailable.
      </p>`;
    return;
  }

  qualities.forEach(q => {
    const btn = document.createElement('button');
    btn.className = type === 'audio' ? 'q-btn audio' : 'q-btn';

    const icon  = type === 'audio' ? 'ti-file-music' : 'ti-file-download';
    const label = type === 'audio' ? `${q.label}` : `${q.label}`;
    const size  = q.filesize || q.size || '';

    btn.innerHTML = `
      <i class="ti ${icon}"></i>
      <span class="q-label">${label}</span>
      ${size ? `<span class="size" style="opacity:.5;font-size:11px">${size}</span>` : ''}
    `;

    btn.addEventListener('click', () => triggerDownload(btn, q, type));
    container.appendChild(btn);
  });
}

// ── Fetch video info ──────────────────────────────────
fetchBtn.addEventListener('click', async () => {
  const url = urlInput.value.trim();
  if (!url) { urlInput.focus(); return; }

  // ── Detect Spotify ──────────────────────────────────
  const isSpotify = url.includes('spotify.com');

  // Reset UI
  resultCard.classList.remove('visible');
  hideEl(fetchError);
  showEl(fetchLoading);
  fetchBtn.disabled = true;
  fetchBtn.innerHTML = '<i class="ti ti-loader-2 spin"></i> Fetching…';

  try {
    if (isSpotify) {
      // ── Spotify branch ──────────────────────────────
      const res  = await fetch('/api/spotify/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to fetch Spotify info.');

      currentUrl   = url;
      currentTitle = `Spotify ${json.type} (${json.total} tracks)`;

      rTitle.textContent = `🎵 Spotify ${json.type} — ${json.total} track${json.total > 1 ? 's' : ''}`;
      rChannel.innerHTML = `<i class="ti ti-brand-spotify" style="color:#1db954"></i> ${json.tracks[0]?.artist || 'Various Artists'}`;
      rDur.textContent   = '';
      rThumb.src         = json.tracks[0]?.cover || '';

      // No video for Spotify
      vqContainer.innerHTML = `
        <p style="opacity:.45; font-size:13px; margin:4px 0;">
          <i class="ti ti-video-off" style="font-size:14px; vertical-align:middle;"></i>
          Not available for Spotify.
        </p>`;

      buildSpotifyButtons(aqContainer, url);

    } else {
      // ── YouTube branch ──────────────────────────────
      const res  = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to fetch video info.');

      currentUrl   = url;
      currentTitle = data.title;

      rTitle.textContent = data.title;
      rChannel.innerHTML = `<i class="ti ti-user-circle" style="font-size:12px"></i> ${data.channel}&nbsp;·&nbsp;${data.views ? data.views + ' views' : ''}`;
      rDur.textContent   = formatDuration(data.duration);
      rThumb.src         = data.thumbnail;

      buildButtons(data.videoFormats, vqContainer, 'video');  // shows disabled message
      buildButtons(data.audioFormats, aqContainer, 'audio');
    }

    hideEl(fetchLoading);
    resultCard.classList.add('visible');
    resultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  } catch (err) {
    hideEl(fetchLoading);
    errorMsg.textContent = err.message || 'Could not fetch video. Check the URL and try again.';
    showEl(fetchError);
    console.error(err);
  } finally {
    fetchBtn.disabled = false;
    fetchBtn.innerHTML = '<i class="ti ti-arrow-right" style="font-size:14px"></i> Fetch video';
  }
});

urlInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') fetchBtn.click();
});

// ── Trigger real download (audio only) ───────────────
let downloadTimer = null;

function triggerDownload(btn, quality, type) {
  if (!currentUrl) { alert('Please fetch a video first.'); return; }

  // Highlight active btn
  document.querySelectorAll('.q-btn').forEach(b => b.classList.remove('selected'));
  btn.classList.add('selected');
  btn.innerHTML = `<i class="ti ti-loader-2 spin"></i> <span class="q-label">Starting…</span>`;

  // Progress bar
  if (downloadTimer) clearInterval(downloadTimer);
  progressFill.style.width  = '0%';
  progressLabel.textContent = `Preparing MP3 download…`;
  progressPct.textContent   = '0%';
  showEl(progressArea);

  let pct = 0;
  downloadTimer = setInterval(() => {
    if (pct < 85) {
      pct += Math.floor(Math.random() * 6) + 2;
      pct  = Math.min(pct, 85);
      progressFill.style.width = pct + '%';
      progressPct.textContent  = pct + '%';
      progressLabel.textContent = `Downloading ${quality.label} MP3…`;
    }
  }, 400);

  // Trigger browser download
  const safeTitle = currentTitle.replace(/[^\w\s-]/g, '').trim();
  const dlUrl     = `/api/download?url=${encodeURIComponent(currentUrl)}&type=audio&quality=${encodeURIComponent(quality.id)}&title=${encodeURIComponent(safeTitle)}`;

  const a = document.createElement('a');
  a.href     = dlUrl;
  a.download = `${safeTitle}.mp3`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  // Complete progress
  setTimeout(() => {
    clearInterval(downloadTimer);
    progressFill.style.width  = '100%';
    progressPct.textContent   = '100%';
    progressLabel.textContent = '✅ Download started — check your downloads folder!';

    btn.className = 'q-btn audio';
    btn.innerHTML = `
      <i class="ti ti-file-music"></i>
      <span class="q-label">${quality.label}</span>
      ${quality.filesize || quality.size ? `<span style="opacity:.5;font-size:11px">${quality.filesize || quality.size}</span>` : ''}
    `;

    setTimeout(() => hideEl(progressArea), 4000);
  }, 2500);
}

// ── Spotify download buttons + SSE progress ───────────
function buildSpotifyButtons(container, spotifyUrl) {
  container.innerHTML = '';

  [
    { label: '320 kbps', bitrate: '320' },
    { label: '192 kbps', bitrate: '192' },
    { label: '128 kbps', bitrate: '128' },
  ].forEach(q => {
    const btn = document.createElement('button');
    btn.className = 'q-btn audio';
    btn.innerHTML = `<i class="ti ti-brand-spotify"></i> <span class="q-label">${q.label}</span>`;

    btn.addEventListener('click', () => {
      document.querySelectorAll('.q-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      btn.innerHTML = `<i class="ti ti-loader-2 spin"></i> <span class="q-label">Starting…</span>`;

      showEl(progressArea);
      progressFill.style.width  = '0%';
      progressPct.textContent   = '0%';
      progressLabel.textContent = '📡 Connecting to Spotify…';

      const evtSource = new EventSource(
        `/api/spotify/download?url=${encodeURIComponent(spotifyUrl)}&bitrate=${q.bitrate}`
      );

      evtSource.onmessage = ({ data }) => {
        const event = JSON.parse(data);

        if (event.status === 'track_start') {
          const pct = event.total ? Math.round((event.done / event.total) * 100) : 0;
          progressFill.style.width  = pct + '%';
          progressPct.textContent   = pct + '%';
          progressLabel.textContent = `⬇️ ${event.track} (${event.done}/${event.total})`;
        }

        if (event.status === 'track_done') {
          const pct = event.total ? Math.round((event.done / event.total) * 100) : 0;
          progressFill.style.width = pct + '%';
          progressPct.textContent  = pct + '%';
        }

        if (event.status === 'complete') {
          progressFill.style.width  = '100%';
          progressPct.textContent   = '100%';
          progressLabel.textContent = '✅ All tracks saved to /downloads/ folder!';
          btn.innerHTML = `<i class="ti ti-brand-spotify"></i> <span class="q-label">${q.label}</span>`;
          evtSource.close();
          setTimeout(() => hideEl(progressArea), 5000);
        }

        if (event.status === 'error') {
          progressLabel.textContent = `❌ ${event.message}`;
          btn.innerHTML = `<i class="ti ti-brand-spotify"></i> <span class="q-label">${q.label}</span>`;
          evtSource.close();
        }
      };

      evtSource.onerror = () => {
        progressLabel.textContent = '❌ Connection lost.';
        btn.innerHTML = `<i class="ti ti-brand-spotify"></i> <span class="q-label">${q.label}</span>`;
        evtSource.close();
      };
    });

    container.appendChild(btn);
  });
}

// ── FAQ accordion ─────────────────────────────────────
function toggleFaq(btn) {
  const answer = btn.nextElementSibling;
  const chevron = btn.querySelector('i');
  const isOpen = answer.classList.contains('open');
  document.querySelectorAll('.faq-a').forEach(a => a.classList.remove('open'));
  document.querySelectorAll('.faq-q i').forEach(i => i.style.transform = '');
  if (!isOpen) {
    answer.classList.add('open');
    if (chevron) chevron.style.transform = 'rotate(180deg)';
  }
}