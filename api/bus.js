export default async function handler(req, res) {
  if (req.query?.test === '1') {
    return res.status(200).json({ ok: true, source: 'vercel-api-bus' });
  }

  const tpcs = String(req.query?.tpcs || '').trim();
  if (!/^[0-9,]+$/.test(tpcs)) {
    return res.status(400).json({
      error: 'Geef tpcs op, bijv. /api/bus?tpcs=CODE1,CODE2'
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const upstream = await fetch(`https://v0.ovapi.nl/tpc/${tpcs}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'mijn-dashboard/1.0',
        'Accept': 'application/json'
      }
    });

    if (!upstream.ok) {
      return res.status(502).json({
        error: `OVapi HTTP ${upstream.status}`
      });
    }

    const raw = await upstream.json();
    const departures = [];

    for (const stopObj of Object.values(raw || {})) {
      const passes = (stopObj && stopObj.Passes) || {};
      for (const p of Object.values(passes)) {
        if (String(p.LinePlanningNumber) !== '166') continue;
        if (p.TripStopStatus === 'PASSED') continue;

        const planned = String(p.TargetDepartureTime || '').slice(11, 16);
        const expected = String(p.ExpectedDepartureTime || '').slice(11, 16);

        departures.push({
          line: String(p.LinePlanningNumber),
          dest: p.DestinationName50 || '',
          planned,
          expected: expected && expected !== planned ? expected : ''
        });
      }
    }

    departures.sort((a, b) =>
      (a.expected || a.planned).localeCompare(b.expected || b.planned)
    );

    res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
    return res.status(200).json({
      stop: "'s-Gravendeel, Maasdamseweg (lijn 166)",
      count: departures.length,
      method: 'ovapi-tpc',
      departures
    });
  } catch (err) {
    const reason = err?.name === 'AbortError'
      ? 'OVapi reageerde te laat (time-out)'
      : (err?.cause?.code || err?.message || 'fetch failed');

    return res.status(502).json({
      error: `OVapi bereikbaarheidsfout: ${reason}`
    });
  } finally {
    clearTimeout(timer);
  }
}
