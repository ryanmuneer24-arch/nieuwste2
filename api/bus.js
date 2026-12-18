export default async function handler(req, res) {
  if (req.query?.test === '1') {
    return res.status(200).json({ ok: true, source: 'vercel-api-bus' });
  }

  const tpcs = String(req.query?.tpcs || '').trim();
  if (!/^[0-9,]+$/.test(tpcs)) {
    return res.status(400).json({
      error: 'Geef tpcs op, bijv. /api/bus?tpcs=52580100'
    });
  }

  const candidates = [
    `https://v0.ovapi.nl/tpc/${tpcs}`,
    `https://ovapi.nl/tpc/${tpcs}`
  ];

  let lastReason = 'onbekend';

  for (const url of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const upstream = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'mijn-dashboard/1.0',
          'Accept': 'application/json'
        }
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        lastReason = `HTTP ${upstream.status} (${url})`;
        continue;
      }

      const raw = await upstream.json();
      const departures = [];
      let stopName = "'s-Gravendeel, Maasdamseweg (lijn 166)";

      for (const stopObj of Object.values(raw || {})) {
        if (stopObj?.Stop?.TimingPointName) {
          stopName = stopObj.Stop.TimingPointName;
        }
        const passes = (stopObj && stopObj.Passes) || {};
        for (const p of Object.values(passes)) {
          const linePublic = String(p.LinePublicNumber || '');
          const linePlan = String(p.LinePlanningNumber || '');
          if (linePublic !== '166' && !linePlan.endsWith('166')) continue;
          if (p.TripStopStatus === 'PASSED') continue;

          const planned = String(p.TargetDepartureTime || '').slice(11, 16);
          const expected = String(p.ExpectedDepartureTime || '').slice(11, 16);

          departures.push({
            line: linePublic || '166',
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
        stop: stopName,
        count: departures.length,
        method: 'ovapi-tpc',
        source: url,
        departures
      });
    } catch (err) {
      clearTimeout(timer);
      lastReason = err?.name === 'AbortError'
        ? 'time-out'
        : (err?.cause?.code || err?.message || 'fetch failed');
    }
  }

  return res.status(502).json({
    error: `OVapi bereikbaarheidsfout: ${lastReason}`
  });
}
