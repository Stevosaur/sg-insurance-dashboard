import React from 'react';

const LEVEL_COLORS = {
  covered: { fill: '#10b981', stroke: '#047857' },
  partial: { fill: '#f59e0b', stroke: '#b45309' },
  gap: { fill: '#f43f5e', stroke: '#be123c' }
};

export default function BodySilhouetteSVG({ regionStatuses, selectedRegionId, onSelectRegion, darkMode }) {
  const c = (id) => LEVEL_COLORS[regionStatuses[id]?.level || 'gap'];
  const levelName = (id) => {
    const l = regionStatuses[id]?.level || 'gap';
    return l === 'covered' ? 'Covered' : l === 'partial' ? 'Partial / Shortfall' : 'Coverage Gap';
  };
  const isSel = (id) => selectedRegionId === id;
  const strokeW = (id) => (isSel(id) ? 3.5 : 1.8);
  const labelColor = darkMode ? '#e2e8f0' : '#1e293b';
  const bodyBase = darkMode ? '#1e293b' : '#f1f5f9';
  const bodyOutline = darkMode ? '#475569' : '#94a3b8';

  const makeA11yProps = (id, name) => ({
    role: 'button',
    tabIndex: 0,
    'aria-label': `${name}: ${levelName(id)}. Click or press Enter to inspect policies and gaps.`,
    'aria-pressed': isSel(id),
    onClick: () => onSelectRegion(id),
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectRegion(id);
      }
    }
  });

  return (
    <div className="relative w-full max-w-[400px] mx-auto select-none">
      <svg viewBox="-26 0 384 536" className="w-full h-auto" role="img" aria-label="Interactive anatomical insurance coverage map with 9 selectable body regions">
        {/* Whole Body Aura Ring */}
        <g className="region-hotspot" {...makeA11yProps('whole_body', 'Whole Body (Hospitalisation, LTC, Death)')}>
          <rect
            x="22" y="10" width="286" height="512" rx="34"
            fill={c('whole_body').fill} fillOpacity={isSel('whole_body') ? 0.17 : 0.08}
            stroke={c('whole_body').stroke} strokeWidth={isSel('whole_body') ? 3 : 1.8} strokeDasharray="6 4"
          />
          <text x="165" y="34" textAnchor="middle" fill={c('whole_body').stroke} fontSize="12" fontWeight="700">
            WHOLE BODY · HOSP / LTC / DEATH
          </text>
        </g>

        {/* Base Human Silhouette */}
        <g fill={bodyBase} stroke={bodyOutline} strokeWidth="1.6">
          <ellipse cx="165" cy="84" rx="28" ry="34" />
          <rect x="155" y="114" width="20" height="18" rx="6" />
          <path d="M118 134 Q165 124 212 134 L204 218 L216 286 Q165 298 114 286 L126 218 Z" />
          <path d="M118 138 L88 212 L80 288 Q88 296 98 288 L108 220 L124 166 Z" />
          <path d="M212 138 L242 212 L250 288 Q242 296 232 288 L222 220 L206 166 Z" />
          <path d="M122 284 L126 488 Q140 496 152 488 L158 310 Z" />
          <path d="M208 284 L204 488 Q190 496 178 488 L172 310 Z" />
        </g>

        {/* 1. Brain */}
        <g className="region-hotspot" {...makeA11yProps('brain', 'Brain (Stroke, Tumour, CI)')}>
          <ellipse cx="165" cy="68" rx="21" ry="16" fill={c('brain').fill} fillOpacity="0.88" stroke={c('brain').stroke} strokeWidth={strokeW('brain')} />
          <line x1="186" y1="68" x2="256" y2="68" stroke={c('brain').stroke} strokeWidth="1.3" strokeDasharray="3 2" />
          <text x="260" y="72" fill={labelColor} fontSize="12" fontWeight="700">Brain</text>
        </g>

        {/* 2. Eyes & Ears */}
        <g className="region-hotspot" {...makeA11yProps('eyes_ears', 'Eyes & Ears (Sensory Loss, Trauma)')}>
          <circle cx="154" cy="89" r="5" fill={c('eyes_ears').fill} stroke={c('eyes_ears').stroke} strokeWidth={strokeW('eyes_ears')} />
          <circle cx="176" cy="89" r="5" fill={c('eyes_ears').fill} stroke={c('eyes_ears').stroke} strokeWidth={strokeW('eyes_ears')} />
          <ellipse cx="135" cy="89" rx="4.5" ry="8" fill={c('eyes_ears').fill} stroke={c('eyes_ears').stroke} strokeWidth={strokeW('eyes_ears')} />
          <ellipse cx="195" cy="89" rx="4.5" ry="8" fill={c('eyes_ears').fill} stroke={c('eyes_ears').stroke} strokeWidth={strokeW('eyes_ears')} />
          <line x1="130" y1="89" x2="66" y2="89" stroke={c('eyes_ears').stroke} strokeWidth="1.3" strokeDasharray="3 2" />
          <text x="62" y="93" textAnchor="end" fill={labelColor} fontSize="12" fontWeight="700">Eyes/Ears</text>
        </g>

        {/* 4. Lungs */}
        <g className="region-hotspot" {...makeA11yProps('lungs', 'Lungs (Respiratory & Cancer)')}>
          <ellipse cx="145" cy="166" rx="14" ry="22" fill={c('lungs').fill} fillOpacity="0.72" stroke={c('lungs').stroke} strokeWidth={strokeW('lungs')} />
          <ellipse cx="185" cy="166" rx="14" ry="22" fill={c('lungs').fill} fillOpacity="0.72" stroke={c('lungs').stroke} strokeWidth={strokeW('lungs')} />
          <line x1="131" y1="158" x2="66" y2="152" stroke={c('lungs').stroke} strokeWidth="1.3" strokeDasharray="3 2" />
          <text x="62" y="156" textAnchor="end" fill={labelColor} fontSize="12" fontWeight="700">Lungs</text>
        </g>

        {/* 3. Heart */}
        <g className="region-hotspot" {...makeA11yProps('heart', 'Heart (Heart Attack, Bypass Surgery)')}>
          <path
            d="M165 182 C165 182 151 171 151 162 C151 156 157 153 162 157 C164 159 165 161 165 161 C165 161 166 159 168 157 C173 153 179 156 179 162 C179 171 165 182 165 182 Z"
            fill={c('heart').fill} stroke={c('heart').stroke} strokeWidth={strokeW('heart')}
          />
          <line x1="179" y1="164" x2="256" y2="152" stroke={c('heart').stroke} strokeWidth="1.3" strokeDasharray="3 2" />
          <text x="260" y="156" fill={labelColor} fontSize="12" fontWeight="700">Heart</text>
        </g>

        {/* 5. Breast & Reproductive Organs */}
        <g className="region-hotspot" {...makeA11yProps('breast_repro', 'Breast & Reproductive Organs (Female Cancers, Maternity)')}>
          <circle cx="148" cy="195" r="10.5" fill={c('breast_repro').fill} fillOpacity="0.88" stroke={c('breast_repro').stroke} strokeWidth={strokeW('breast_repro')} />
          <circle cx="182" cy="195" r="10.5" fill={c('breast_repro').fill} fillOpacity="0.88" stroke={c('breast_repro').stroke} strokeWidth={strokeW('breast_repro')} />
          <ellipse cx="165" cy="264" rx="22" ry="14" fill={c('breast_repro').fill} fillOpacity="0.88" stroke={c('breast_repro').stroke} strokeWidth={strokeW('breast_repro')} />
          <line x1="193" y1="195" x2="254" y2="195" stroke={c('breast_repro').stroke} strokeWidth="1.3" strokeDasharray="3 2" />
          <line x1="187" y1="264" x2="254" y2="210" stroke={c('breast_repro').stroke} strokeWidth="1.1" strokeDasharray="3 2" />
          <text x="258" y="199" fill={labelColor} fontSize="12" fontWeight="700">Breast/Repro</text>
        </g>

        {/* 6. Kidneys & Liver */}
        <g className="region-hotspot" {...makeA11yProps('kidneys_liver', 'Kidneys & Liver (Organ Failure, Dialysis)')}>
          <path d="M142 216 Q165 212 180 220 L176 234 Q158 238 142 230 Z" fill={c('kidneys_liver').fill} fillOpacity="0.85" stroke={c('kidneys_liver').stroke} strokeWidth={strokeW('kidneys_liver')} />
          <ellipse cx="147" cy="242" rx="7.5" ry="10.5" fill={c('kidneys_liver').fill} fillOpacity="0.85" stroke={c('kidneys_liver').stroke} strokeWidth={strokeW('kidneys_liver')} />
          <ellipse cx="183" cy="242" rx="7.5" ry="10.5" fill={c('kidneys_liver').fill} fillOpacity="0.85" stroke={c('kidneys_liver').stroke} strokeWidth={strokeW('kidneys_liver')} />
          <line x1="139" y1="234" x2="66" y2="234" stroke={c('kidneys_liver').stroke} strokeWidth="1.3" strokeDasharray="3 2" />
          <text x="62" y="238" textAnchor="end" fill={labelColor} fontSize="12" fontWeight="700">Kidney/Liver</text>
        </g>

        {/* 8. Skin & Burns */}
        <g className="region-hotspot" {...makeA11yProps('skin', 'Skin & Burns (Major Burns, Scalds)')}>
          <rect x="86" y="198" width="18" height="44" rx="8" fill={c('skin').fill} fillOpacity="0.82" stroke={c('skin').stroke} strokeWidth={strokeW('skin')} />
          <line x1="86" y1="220" x2="66" y2="288" stroke={c('skin').stroke} strokeWidth="1.3" strokeDasharray="3 2" />
          <text x="62" y="292" textAnchor="end" fill={labelColor} fontSize="12" fontWeight="700">Skin/Burns</text>
        </g>

        {/* 7. Bones & Limbs */}
        <g className="region-hotspot" {...makeA11yProps('bones_limbs', 'Bones & Limbs (Fractures, Accident, TPD)')}>
          <rect x="131" y="316" width="17" height="142" rx="8" fill={c('bones_limbs').fill} fillOpacity="0.82" stroke={c('bones_limbs').stroke} strokeWidth={strokeW('bones_limbs')} />
          <rect x="182" y="316" width="17" height="142" rx="8" fill={c('bones_limbs').fill} fillOpacity="0.82" stroke={c('bones_limbs').stroke} strokeWidth={strokeW('bones_limbs')} />
          <rect x="228" y="200" width="15" height="62" rx="7" fill={c('bones_limbs').fill} fillOpacity="0.82" stroke={c('bones_limbs').stroke} strokeWidth={strokeW('bones_limbs')} />
          <line x1="199" y1="382" x2="256" y2="382" stroke={c('bones_limbs').stroke} strokeWidth="1.3" strokeDasharray="3 2" />
          <text x="260" y="386" fill={labelColor} fontSize="12" fontWeight="700">Bones/Limbs</text>
        </g>
      </svg>

      {/* Legend */}
      <div className="flex items-center justify-center gap-4 mt-2 text-xs font-medium">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-emerald-500"></span>Covered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-amber-500"></span>Partial / Shortfall
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-rose-500"></span>Gap
        </span>
      </div>
    </div>
  );
}
