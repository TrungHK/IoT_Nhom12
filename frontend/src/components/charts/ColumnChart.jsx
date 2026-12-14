import React, { useEffect, useRef, useState } from 'react';

const PLOT_HEIGHT = 180;
const M = { top: 22, right: 8, bottom: 30, left: 40 };
const BAR_GAP = 2;
const MAX_BAR = 22;

// Trục giá trị "đẹp" (bước 1/2/5 × 10^k), dữ liệu là số lượt nên bước tối thiểu là 1
function niceScale(maxValue, target = 4) {
  if (!(maxValue > 0)) return { max: 4, ticks: [0, 1, 2, 3, 4] };
  const raw = maxValue / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * pow).find((candidate) => candidate >= raw));
  const max = Math.ceil(maxValue / step) * step;
  const ticks = [];
  for (let value = 0; value <= max; value += step) ticks.push(value);
  return { max, ticks };
}

// Cột bo góc 4px ở đầu, vuông ở đường gốc
function columnPath(x, top, width, height) {
  if (!(height > 0) || !(width > 0)) return '';
  const r = Math.min(4, width / 2, height);
  const base = top + height;
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${base}Z`;
}

// Biểu đồ cột nhóm bằng SVG thuần (không cần thư viện).
// data: [{ label, title, values: { key: số } }], series: [{ key, label, color }]
// Rê chuột vào một nhóm để xem tooltip; giá trị cao nhất của chuỗi đầu tiên được ghi số.
export default function ColumnChart({ data, series, ariaLabel, labelEvery = 1 }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(null);

  useEffect(() => {
    const element = ref.current;
    const update = () => setWidth(Math.floor(element.getBoundingClientRect().width));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const plotWidth = Math.max(0, width - M.left - M.right);
  const band = data.length ? plotWidth / data.length : 0;
  const { max, ticks } = niceScale(Math.max(0, ...data.flatMap((d) => series.map((s) => d.values[s.key] || 0))));
  const y = (value) => M.top + PLOT_HEIGHT - ((value || 0) / max) * PLOT_HEIGHT;
  const groupWidth = Math.min(band * 0.76, series.length * MAX_BAR + (series.length - 1) * BAR_GAP);
  const barWidth = Math.max(1, (groupWidth - (series.length - 1) * BAR_GAP) / series.length);

  const firstKey = series[0].key;
  const peakIndex = data.reduce((best, d, i) => ((d.values[firstKey] || 0) > (data[best]?.values[firstKey] || 0) ? i : best), 0);
  const peakValue = data[peakIndex]?.values[firstKey] || 0;
  const tooltipX = active === null ? 0 : M.left + active * band + band / 2;
  const flip = tooltipX > width - 180;

  return (
    <div>
      <div className="viz-legend">
        {series.map((s) => (
          <span key={s.key} className="viz-legend-item">
            <span className="viz-key" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <div ref={ref} className="viz-plot">
        {width > 0 && (
          <svg width={width} height={PLOT_HEIGHT + M.top + M.bottom} role="img" aria-label={ariaLabel}>
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={M.left} x2={M.left + plotWidth} y1={y(tick)} y2={y(tick)} className={tick === 0 ? 'viz-baseline' : 'viz-grid'} />
                <text x={M.left - 8} y={y(tick) + 4} textAnchor="end" className="viz-tick">{tick}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const groupX = M.left + i * band + (band - groupWidth) / 2;
              return (
                <g key={d.label}>
                  {active === i && <rect x={M.left + i * band} y={M.top} width={band} height={PLOT_HEIGHT} className="viz-band-active" />}
                  {series.map((s, j) => {
                    const top = y(d.values[s.key]);
                    const path = columnPath(groupX + j * (barWidth + BAR_GAP), top, barWidth, M.top + PLOT_HEIGHT - top);
                    return path ? <path key={s.key} d={path} fill={s.color} opacity={active !== null && active !== i ? 0.45 : 1} /> : null;
                  })}
                  {i % labelEvery === 0 && (
                    <text x={M.left + i * band + band / 2} y={M.top + PLOT_HEIGHT + 20} textAnchor="middle" className="viz-tick">{d.label}</text>
                  )}
                  <rect x={M.left + i * band} y={M.top} width={band} height={PLOT_HEIGHT + 6} fill="transparent"
                    onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)} />
                </g>
              );
            })}
            {peakValue > 0 && (
              <text x={M.left + peakIndex * band + (band - groupWidth) / 2 + barWidth / 2} y={y(peakValue) - 6} textAnchor="middle" className="viz-value">
                {peakValue}
              </text>
            )}
          </svg>
        )}
        {active !== null && data[active] && (
          <div className="viz-tooltip" style={{ left: flip ? tooltipX - 12 : tooltipX + 12, top: M.top, transform: flip ? 'translateX(-100%)' : 'none' }}>
            <div className="viz-tooltip-title">{data[active].title || data[active].label}</div>
            {series.map((s) => (
              <div key={s.key} className="viz-tooltip-row">
                <span className="viz-key" style={{ background: s.color }} />
                <b>{data[active].values[s.key] || 0}</b>
                <span>{s.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
