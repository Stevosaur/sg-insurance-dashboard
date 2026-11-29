import React from 'react';
import { fmtSGD } from '../lib/calculations.js';

/**
 * Compute "nice" human-friendly rounded y-axis steps (E1): e.g. S$1k, S$2k, S$5k, S$10k, S$20k, S$50k.
 */
function getNiceAxisMaxAndTicks(rawMax, tickCount = 5) {
  // Guard against Infinity/NaN from extreme inflation inputs, which would otherwise loop forever below.
  const safeMax = Number.isFinite(rawMax) ? Math.max(1000, rawMax) : 1000;
  const roughStep = safeMax / tickCount;
  const pow10 = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / pow10;
  let niceMult = 1;
  if (norm <= 1) niceMult = 1;
  else if (norm <= 2) niceMult = 2;
  else if (norm <= 5) niceMult = 5;
  else niceMult = 10;
  const step = niceMult * pow10;
  const axisMax = Math.ceil(safeMax / step) * step;
  const ticks = [];
  for (let v = 0; v <= axisMax && ticks.length <= tickCount * 3; v += step) {
    ticks.push(v);
  }
  return { axisMax, ticks };
}

export default function ProjectionChartSVG({ seriesList, startAnb, endAge, metric, darkMode }) {
  const W = 760;
  const H = 340;
  const padL = 78;
  const padR = 24;
  const padT = 26;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const getVal = (yr) => {
    if (metric === 'cash') return yr.annualCash;
    if (metric === 'cumulative') return yr.cumulativeTotal;
    return yr.annualTotal;
  };

  const allVals = seriesList.flatMap((s) => s.lifetime.years.map(getVal)).filter(Number.isFinite);
  const rawMax = Math.max(1000, ...allVals);
  const { axisMax, ticks } = getNiceAxisMaxAndTicks(rawMax, 5);

  // E1: TRUE numeric x-axis spacing by age!
  const ageSpan = Math.max(1, endAge - startAnb);
  const xPos = (age) => padL + ((age - startAnb) / ageSpan) * plotW;
  const yPos = (val) => padT + plotH - (val / axisMax) * plotH;

  // Nice age ticks every 5 or 10 years
  const ageStep = ageSpan <= 40 ? 5 : 10;
  const xTicks = [startAnb];
  const firstRound = Math.ceil((startAnb + 2) / ageStep) * ageStep;
  for (let a = firstRound; a < endAge - 1; a += ageStep) {
    xTicks.push(a);
  }
  if (xTicks[xTicks.length - 1] !== endAge) xTicks.push(endAge);

  const gridStroke = darkMode ? '#334155' : '#e2e8f0';
  const textCol = darkMode ? '#cbd5e1' : '#334155';

  // E1: Draw comparison lines FIRST and the user's selected portfolio line LAST (on top!)
  const orderedSeries = [
    ...seriesList.filter((s) => !s.isUser),
    ...seriesList.filter((s) => s.isUser)
  ];

  // Key marker ages to plot dots cleanly without crowding
  const markerAges = new Set([startAnb, 40, 50, 60, 70, 80, 85, 90, endAge]);

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[540px] h-auto" role="img" aria-label={`Lifetime premium projection chart from age ${startAnb} to ${endAge}`}>
        {/* Horizontal Y-grid & nice rounded labels */}
        {ticks.map((val) => {
          const y = yPos(val);
          return (
            <g key={val}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke={gridStroke} strokeWidth="1" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fill={textCol} fontSize="12" fontWeight="600">
                {val >= 1000 ? `S$${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `S$${val}`}
              </text>
            </g>
          );
        })}

        {/* E1: MediSave AWL Step Markers at Age 41 and Age 71 */}
        {[
          { age: 41, label: 'AWL S$300→S$600 (41)' },
          { age: 71, label: 'AWL S$600→S$900 (71)' }
        ].map((m) => {
          if (m.age <= startAnb || m.age >= endAge) return null;
          const x = xPos(m.age);
          return (
            <g key={m.age}>
              <line x1={x} y1={padT} x2={x} y2={padT + plotH} stroke="#0ea5e9" strokeWidth="1.2" strokeDasharray="4 3" opacity="0.75" />
              <text x={x + 4} y={padT + 14} fill="#0284c7" fontSize="12" fontWeight="700">
                {m.label}
              </text>
            </g>
          );
        })}

        {/* Vertical X-axis age labels (real numeric spacing) */}
        {xTicks.map((a) => {
          const x = xPos(a);
          return (
            <g key={a}>
              <line x1={x} y1={padT} x2={x} y2={padT + plotH} stroke={gridStroke} strokeWidth="1" strokeDasharray="2 4" />
              <text x={x} y={H - 16} textAnchor="middle" fill={textCol} fontSize="12" fontWeight="600">
                {a}
              </text>
            </g>
          );
        })}
        <text x={padL + plotW / 2} y={H - 2} textAnchor="middle" fill={textCol} fontSize="12" fontWeight="600">
          Age Next Birthday (ANB)
        </text>

        {/* Series Polylines (user's series drawn ON TOP!) */}
        {orderedSeries.map((s) => {
          const pts = s.lifetime.years.map((yr) => `${xPos(yr.age).toFixed(1)},${yPos(getVal(yr)).toFixed(1)}`).join(' ');
          return (
            <g key={s.id}>
              {s.isUser && (
                <polyline
                  fill="none"
                  stroke={darkMode ? '#0f172a' : '#ffffff'}
                  strokeWidth="6.5"
                  points={pts}
                  opacity="0.85"
                />
              )}
              <polyline
                fill="none"
                stroke={s.color}
                strokeWidth={s.isUser ? 3.5 : 2}
                strokeDasharray={s.dashed ? '6 4' : undefined}
                points={pts}
              />
              {s.lifetime.years
                .filter((yr) => markerAges.has(yr.age))
                .map((yr) => {
                  const v = getVal(yr);
                  return (
                    <circle
                      key={yr.age}
                      cx={xPos(yr.age)}
                      cy={yPos(v)}
                      r={s.isUser ? 4.5 : 3}
                      fill={s.color}
                      stroke={darkMode ? '#0f172a' : '#ffffff'}
                      strokeWidth="1.5"
                    >
                      <title>{`${s.label} · ANB ${yr.age}: ${fmtSGD(v)}`}</title>
                    </circle>
                  );
                })}
            </g>
          );
        })}
      </svg>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 mt-3 text-xs">
        {seriesList.map((s) => (
          <div key={s.id} className="inline-flex items-center gap-2">
            <span
              className="w-4 inline-block rounded"
              style={{
                height: s.isUser ? 4 : 2.5,
                backgroundColor: s.color,
                borderTop: s.dashed ? `2px dashed ${s.color}` : 'none'
              }}
            ></span>
            <span className={s.isUser ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}>
              {s.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
