const express = require('express');
const cors = require('cors');
const path = require('path');
const ytdlp = require('yt-dlp-exec');

const app = express();
const PORT = 3000;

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
        ffmpegLocation: 'C:\\ffmpeg\\bin\\ffmpeg.exe',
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
