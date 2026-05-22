const express = require('express');
const cors = require('cors');
const path = require('path');
const ytdlp = require('yt-dlp-exec');
const { spawn } = require('child_process');

const app = express();
// const PORT = 3000;

const PORT = process.env.PORT || 3000;
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── GET /api/info?url=... ─────────────────────────────
app.get('/api/info', async (req, res) => {
  let { url } = req.query;

  if (!url) {
    return res.status(400).json({ error: 'No URL provided' });
  }

  // Strip playlist/radio params, keep only the video ID
  try {
    const parsed = new URL(url);
    const videoId = parsed.searchParams.get('v');
    if (videoId) url = `https://www.youtube.com/watch?v=${videoId}`;
  } catch (_) {}

  try {
    const info = await ytdlp(url, {
      dumpSingleJson: true,
      noCheckCertificates: true,
      noWarnings: true,
      preferFreeFormats: true,
      addHeader: ['referer:youtube.com', 'user-agent:Mozilla/5.0'],
    });

    const videoFormats = info.formats
      .filter(f => f.vcodec !== 'none' && f.ext === 'mp4' && f.height)
      .map(f => ({
        id: `bestvideo[height=${f.height}][ext=mp4]+bestaudio/bestvideo[height=${f.height}]+bestaudio/best[height=${f.height}][acodec!=none]`,
        label: `${f.height}p`,
        filesize: f.filesize ? formatBytes(f.filesize) : 'Unknown',
        ext: 'mp4',
      }))
      .filter((f, i, arr) => arr.findIndex(x => x.label === f.label) === i)
      .sort((a, b) => parseInt(b.label) - parseInt(a.label));

    const audioFormats = [
      { id: '320', label: '320 kbps', filesize: '~8 MB' },
      { id: '192', label: '192 kbps', filesize: '~5 MB' },
      { id: '128', label: '128 kbps', filesize: '~3 MB' },
    ];

    res.json({
      id: info.id,
      title: info.title,
      thumbnail: info.thumbnail,
      duration: info.duration,
      channel: info.uploader,
      views: info.view_count ? info.view_count.toLocaleString() : 'N/A',
      videoFormats: videoFormats.length > 0 ? videoFormats : defaultVideoFormats(),
      audioFormats,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not fetch video info. Make sure the URL is valid.' });
  }
});

// ── GET /api/download?url=...&type=video|audio&quality=... ──
app.get('/api/download', (req, res) => {
  let { url, type, quality, title } = req.query;

  if (!url || !type) {
    return res.status(400).json({ error: 'Missing url or type' });
  }

  // Strip playlist/radio params, keep only the video ID
  try {
    const parsed = new URL(url);
    const videoId = parsed.searchParams.get('v');
    if (videoId) url = `https://www.youtube.com/watch?v=${videoId}`;
  } catch (_) {}

  const safeTitle = (title || 'video').replace(/[^\w\s-]/g, '').trim();

  try {
    if (type === 'audio') {
      const bitrate = quality || '192';
      res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.mp3"`);
      res.setHeader('Content-Type', 'audio/mpeg');

      const proc = ytdlp.exec(url, {
        extractAudio: true,
        audioFormat: 'mp3',
        audioQuality: bitrate === '320' ? 0 : bitrate === '192' ? 3 : 5,
        output: '-',
        noCheckCertificates: true,
        noWarnings: true,
        // ffmpegLocation: 'C:\\ffmpeg\\bin\\ffmpeg.exe',
      });

      proc.stdout.pipe(res);
      proc.stderr.on('data', d => console.error('[yt-dlp audio]', d.toString()));
      proc.on('error', err => {
        console.error('Audio process error:', err);
        if (!res.headersSent) res.status(500).json({ error: 'Download failed' });
      });
      proc.on('close', code => {
        if (code !== 0) console.error('yt-dlp audio exited with code', code);
      });

    } else {
      const formatId = quality || 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]';
      res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.mp4"`);
      res.setHeader('Content-Type', 'video/mp4');

      const proc = ytdlp.exec(url, {
        format: formatId,
        output: '-',
        noCheckCertificates: true,
        noWarnings: true,
        mergeOutputFormat: 'mp4',
        ffmpegLocation: 'C:\\ffmpeg\\bin\\ffmpeg.exe',
      });

      proc.stdout.pipe(res);
      proc.stderr.on('data', d => console.error('[yt-dlp video]', d.toString()));
      proc.on('error', err => {
        console.error('Video process error:', err);
        if (!res.headersSent) res.status(500).json({ error: 'Download failed' });
      });
      proc.on('close', code => {
        if (code !== 0) console.error('yt-dlp video exited with code', code);
      });
    }

  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.status(500).json({ error: 'Download failed' });
  }
});

// ── POST /api/spotify/info  { url } ──────────────────
// Returns track list metadata before downloading
app.post('/api/spotify/info', async (req, res) => {
  const { url } = req.body;
  if (!url || !url.includes('spotify.com')) {
    return res.status(400).json({ error: 'Invalid Spotify URL' });
  }

  try {
    // spotdl --print-errors --save-file saves a JSON of the playlist metadata
    // We use --no-download with save to just fetch track info
    const args = [url, '--save-file', 'spotdl_temp.spotdl', '--log-level', 'ERROR'];
    const proc = spawn('spotdl', ['save', url, '--save-file', 'spotdl_temp.spotdl', '--log-level', 'ERROR']);

    let stderr = '';
    proc.stderr.on('data', d => { stderr += d.toString(); });

    proc.on('close', async () => {
      try {
        const fs = require('fs');
        if (!fs.existsSync('spotdl_temp.spotdl')) {
          return res.status(500).json({ error: 'Could not read Spotify playlist info.' });
        }
        const raw = JSON.parse(fs.readFileSync('spotdl_temp.spotdl', 'utf8'));
        fs.unlinkSync('spotdl_temp.spotdl');

        const tracks = raw.map(t => ({
          name: t.name,
          artist: t.artist,
          album: t.album_name,
          duration: t.duration,
          cover: t.cover_url,
        }));

        res.json({
          type: url.includes('/playlist/') ? 'playlist'
              : url.includes('/album/')    ? 'album'
              : 'track',
          total: tracks.length,
          tracks,
        });
      } catch (e) {
        console.error('Parse error:', e);
        res.status(500).json({ error: 'Failed to parse Spotify info.' });
      }
    });

    proc.on('error', () => res.status(500).json({ error: 'spotdl not found. Run: pip install spotdl' }));

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Spotify info fetch failed.' });
  }
});

// ── GET /api/spotify/download?url=...&bitrate=192 ────
// Streams progress via Server-Sent Events, saves files to ./downloads/
app.get('/api/spotify/download', (req, res) => {
  const { url, bitrate = '192' } = req.query;

  if (!url || !url.includes('spotify.com')) {
    return res.status(400).json({ error: 'Invalid Spotify URL' });
  }

  // SSE headers — client listens for progress events
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);

  sendEvent({ status: 'start', message: 'Starting Spotify download...' });

  const fs = require('fs');
  const dlDir = path.join(__dirname, 'downloads');
  if (!fs.existsSync(dlDir)) fs.mkdirSync(dlDir);

  const proc = spawn('spotdl', [
    url,
    '--output',  path.join(dlDir, '{artist} - {title}.{output-ext}'),
    '--format',  'mp3',
    '--bitrate', `${bitrate}k`,
    '--log-level', 'INFO',
  ]);

  let currentTrack = '';
  let done = 0;
  let total = 0;

  proc.stdout.on('data', (chunk) => {
    const lines = chunk.toString().split('\n').filter(Boolean);
    lines.forEach(line => {
      // spotdl INFO lines look like:
      // Downloaded "Artist - Title"
      // Downloading  1/12 | Artist - Title
      const matchTotal  = line.match(/(\d+)\s*\/\s*(\d+)/);
      const matchDone   = line.match(/Downloaded\s+"?(.+?)"?\s*$/i);
      const matchStart  = line.match(/Downloading\s+.+?\|\s+(.+)/i);

      if (matchTotal) {
        done  = parseInt(matchTotal[1]);
        total = parseInt(matchTotal[2]);
      }
      if (matchDone) {
        currentTrack = matchDone[1].trim();
        sendEvent({ status: 'track_done', track: currentTrack, done, total });
      }
      if (matchStart) {
        currentTrack = matchStart[1].trim();
        sendEvent({ status: 'track_start', track: currentTrack, done, total });
      }
    });
  });

  proc.stderr.on('data', (chunk) => {
    const line = chunk.toString().trim();
    if (line) sendEvent({ status: 'log', message: line });
  });

  proc.on('close', (code) => {
    if (code === 0) {
      sendEvent({ status: 'complete', message: `All tracks saved to /downloads/` });
    } else {
      sendEvent({ status: 'error', message: `spotdl exited with code ${code}` });
    }
    res.end();
  });

  proc.on('error', () => {
    sendEvent({ status: 'error', message: 'spotdl not found. Run: pip install spotdl' });
    res.end();
  });

  // Clean up if client disconnects
  req.on('close', () => proc.kill());
});

// ── Helpers ───────────────────────────────────────────
function formatBytes(bytes) {
  if (!bytes) return 'Unknown';
  const mb = bytes / (1024 * 1024);
  if (mb > 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${Math.round(mb)} MB`;
}

function defaultVideoFormats() {
  return [
    { id: 'bestvideo[height=1080]+bestaudio', label: '1080p', filesize: '~450 MB', ext: 'mp4' },
    { id: 'bestvideo[height=720]+bestaudio',  label: '720p',  filesize: '~220 MB', ext: 'mp4' },
    { id: 'bestvideo[height=480]+bestaudio',  label: '480p',  filesize: '~110 MB', ext: 'mp4' },
    { id: 'bestvideo[height=360]+bestaudio',  label: '360p',  filesize: '~55 MB',  ext: 'mp4' },
  ];
}

// ── Start ─────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅  YTDownloader running at http://localhost:${PORT}`);
});