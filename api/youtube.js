export default async function handler(req, res, deps = {}) {
  // Allow only POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { verifyAuthenticatedRequest, enforceUserRateAndQuota } = await import('./_authGuard.js');
  const auth = await verifyAuthenticatedRequest(req, deps);
  if (!auth.ok) {
    return res.status(auth.status || 401).json({ error: auth.error, code: 'AUTH_REQUIRED' });
  }

  const env = deps.env || process.env;
  const quota = enforceUserRateAndQuota({
    userId: auth.user.id,
    bucket: 'youtube',
    rpmLimit: Number(env.YOUTUBE_USER_RPM_LIMIT) || 20,
    dailyLimit: Number(env.YOUTUBE_USER_DAILY_LIMIT) || 100,
    ...(deps.rateStore ? { store: deps.rateStore } : {}),
  });
  if (!quota.allowed) {
    if (quota.retryAfterSec) res.setHeader?.('Retry-After', String(quota.retryAfterSec));
    return res.status(429).json({ error: quota.error });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON request payload' });
      }
    }

    const { subject, topic } = body || {};
    const safeSubject = typeof subject === 'string' ? subject.trim().slice(0, 120) : '';
    const safeTopic = typeof topic === 'string' ? topic.trim().slice(0, 160) : '';

    if (!safeSubject && !safeTopic) {
      return res.status(400).json({ error: 'Missing subject or topic parameter' });
    }

    const apiKey = process.env.YOUTUBE_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'YOUTUBE_API_KEY is not configured in server environment' });
    }

    const searchQuery = `${safeSubject} ${safeTopic} engineering lecture`.trim();
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=3&q=${encodeURIComponent(
      searchQuery
    )}&key=${apiKey}`;

    const ytResponse = await fetch(url);
    const data = await ytResponse.json().catch(() => null);

    if (!ytResponse.ok) {
      const apiErrMsg =
        data?.error?.message || `YouTube API request failed with status ${ytResponse.status}`;
      return res.status(ytResponse.status).json({ error: apiErrMsg });
    }

    const items = Array.isArray(data?.items) ? data.items : [];
    const videos = items
      .slice(0, 3)
      .filter((item) => item?.id?.videoId)
      .map((item) => ({
        videoId: item.id.videoId,
        title: item.snippet?.title || 'Untitled Lecture',
        channelTitle: item.snippet?.channelTitle || 'Unknown Channel',
      }));

    return res.status(200).json(videos);
  } catch (error) {
    console.error('YouTube API route error:', error);
    return res.status(500).json({
      error: error?.message || 'Internal Server Error while querying YouTube API',
    });
  }
}
