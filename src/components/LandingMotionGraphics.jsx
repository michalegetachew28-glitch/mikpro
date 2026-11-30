import React, { useState, useRef, useCallback } from 'react';

/**
 * Generates an SVG path for a precision mechanical gear with `teeth` teeth.
 */
function createGearPath(cx, cy, outerR, innerR, teeth) {
  const step = (Math.PI * 2) / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.32;
    const a3 = a0 + step * 0.68;
    const a4 = a0 + step * 0.78;

    const p0 = [cx + innerR * Math.cos(a0), cy + innerR * Math.sin(a0)];
    const p1 = [cx + innerR * Math.cos(a1), cy + innerR * Math.sin(a1)];
    const p2 = [cx + outerR * Math.cos(a2), cy + outerR * Math.sin(a2)];
    const p3 = [cx + outerR * Math.cos(a3), cy + outerR * Math.sin(a3)];
    const p4 = [cx + innerR * Math.cos(a4), cy + innerR * Math.sin(a4)];

    d += i === 0 ? `M ${p0[0].toFixed(2)} ${p0[1].toFixed(2)} ` : `L ${p0[0].toFixed(2)} ${p0[1].toFixed(2)} `;
    d += `L ${p1[0].toFixed(2)} ${p1[1].toFixed(2)} `;
    d += `L ${p2[0].toFixed(2)} ${p2[1].toFixed(2)} `;
    d += `L ${p3[0].toFixed(2)} ${p3[1].toFixed(2)} `;
    d += `L ${p4[0].toFixed(2)} ${p4[1].toFixed(2)} `;
  }
  return d + 'Z';
}

const GEAR_LARGE = createGearPath(0, 0, 56, 45, 14);
const GEAR_MEDIUM = createGearPath(0, 0, 38, 30, 10);
const GEAR_SMALL = createGearPath(0, 0, 24, 18, 8);

const DIAGNOSTIC_NODES = [
  { id: 'engine', cx: 185, cy: 205, angle: -25, rpm: 78, temp: 90 },
  { id: 'brake', cx: 192, cy: 256, angle: 35, rpm: 64, temp: 48 },
  { id: 'ecu', cx: 345, cy: 168, angle: 12, rpm: 92, temp: 62 },
  { id: 'axle', cx: 488, cy: 256, angle: -8, rpm: 84, temp: 54 },
];

export const HeroAutomotiveStage = () => {
  const stageRef = useRef(null);
  const [activeNode, setActiveNode] = useState('ecu');
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const handleMouseMove = useCallback((e) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-y * 8).toFixed(2)),
      ry: Number((x * 10).toFixed(2)),
    });
  }, []);

  const handleMouseLeave = useCallback(() => {
    setTilt({ rx: 0, ry: 0 });
  }, []);

  const currentNode = DIAGNOSTIC_NODES.find((n) => n.id === activeNode) || DIAGNOSTIC_NODES[2];

  return (
    <div
      ref={stageRef}
      className="hero-motion-stage"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        '--tilt-rx': `${tilt.rx}deg`,
        '--tilt-ry': `${tilt.ry}deg`,
      }}
      aria-hidden="true"
    >
      {/* Ambient frame & corner HUD brackets */}
      <div className="stage-hud-frame">
        <span className="hud-corner hud-tl" />
        <span className="hud-corner hud-tr" />
        <span className="hud-corner hud-bl" />
        <span className="hud-corner hud-br" />
      </div>

      {/* Main Interactive Vector Automotive Motion Scene */}
      <svg
        className="hero-automotive-svg"
        viewBox="0 0 680 420"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="heroCarBody" x1="110" y1="140" x2="580" y2="270" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4361ee" />
            <stop offset="50%" stopColor="#5e60ce" />
            <stop offset="100%" stopColor="#f72585" />
          </linearGradient>
          <linearGradient id="heroCarFill" x1="120" y1="150" x2="560" y2="270" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="rgba(67, 97, 238, 0.24)" />
            <stop offset="55%" stopColor="rgba(63, 55, 201, 0.16)" />
            <stop offset="100%" stopColor="rgba(247, 37, 133, 0.22)" />
          </linearGradient>
          <linearGradient id="scanBeamGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(76, 201, 240, 0)" />
            <stop offset="50%" stopColor="rgba(76, 201, 240, 0.45)" />
            <stop offset="100%" stopColor="rgba(76, 201, 240, 0)" />
          </linearGradient>
          <linearGradient id="headlightCone" x1="120" y1="220" x2="10" y2="245" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="rgba(76, 201, 240, 0.45)" />
            <stop offset="100%" stopColor="rgba(76, 201, 240, 0)" />
          </linearGradient>
          <radialGradient id="floorGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(67, 97, 238, 0.35)" />
            <stop offset="70%" stopColor="rgba(76, 201, 240, 0.08)" />
            <stop offset="100%" stopColor="rgba(67, 97, 238, 0)" />
          </radialGradient>
          <clipPath id="carClip">
            <rect x="85" y="120" width="510" height="190" rx="16" />
          </clipPath>
        </defs>

        {/* Perspective Blueprint Floor Grid */}
        <g className="blueprint-grid" opacity="0.45">
          <ellipse cx="340" cy="296" rx="260" ry="38" fill="url(#floorGlow)" />
          <line x1="60" y1="296" x2="620" y2="296" stroke="var(--primary)" strokeWidth="1" strokeOpacity="0.45" />
          <line x1="95" y1="316" x2="585" y2="316" stroke="var(--primary)" strokeWidth="0.8" strokeOpacity="0.25" />
          <line x1="130" y1="336" x2="550" y2="336" stroke="var(--primary)" strokeWidth="0.6" strokeOpacity="0.18" />
          <line x1="150" y1="280" x2="105" y2="345" stroke="var(--primary)" strokeWidth="0.8" strokeOpacity="0.2" />
          <line x1="245" y1="280" x2="225" y2="345" stroke="var(--primary)" strokeWidth="0.8" strokeOpacity="0.2" />
          <line x1="340" y1="280" x2="340" y2="345" stroke="var(--primary)" strokeWidth="0.8" strokeOpacity="0.25" />
          <line x1="435" y1="280" x2="455" y2="345" stroke="var(--primary)" strokeWidth="0.8" strokeOpacity="0.2" />
          <line x1="530" y1="280" x2="575" y2="345" stroke="var(--primary)" strokeWidth="0.8" strokeOpacity="0.2" />
        </g>

        {/* Interlocking Mechanical Gear Train (Top Left) */}
        <g transform="translate(104, 88)" className="gear-cluster">
          <g className="mech-gear-cw">
            <path d={GEAR_LARGE} fill="rgba(67, 97, 238, 0.1)" stroke="rgba(67, 97, 238, 0.45)" strokeWidth="1.5" />
            <circle cx="0" cy="0" r="22" fill="none" stroke="rgba(76, 201, 240, 0.45)" strokeWidth="1.5" strokeDasharray="6 4" />
            <circle cx="0" cy="0" r="8" fill="rgba(67, 97, 238, 0.35)" />
          </g>
          <g transform="translate(76, 36)">
            <g className="mech-gear-ccw">
              <path d={GEAR_MEDIUM} fill="rgba(247, 37, 133, 0.08)" stroke="rgba(247, 37, 133, 0.45)" strokeWidth="1.5" />
              <circle cx="0" cy="0" r="13" fill="none" stroke="rgba(247, 37, 133, 0.4)" strokeWidth="1.2" />
              <circle cx="0" cy="0" r="5" fill="rgba(247, 37, 133, 0.4)" />
            </g>
          </g>
          <g transform="translate(46, -48)">
            <g className="mech-gear-ccw-fast">
              <path d={GEAR_SMALL} fill="rgba(76, 201, 240, 0.1)" stroke="rgba(76, 201, 240, 0.55)" strokeWidth="1.3" />
              <circle cx="0" cy="0" r="5" fill="rgba(76, 201, 240, 0.5)" />
            </g>
          </g>
        </g>

        {/* Rotating Telemetry Radar Rings Behind Vehicle */}
        <g transform="translate(340, 212)" opacity="0.5">
          <circle r="145" stroke="rgba(67, 97, 238, 0.22)" strokeWidth="1" strokeDasharray="10 8" className="hud-ring-cw" />
          <circle r="122" stroke="rgba(76, 201, 240, 0.25)" strokeWidth="1.2" strokeDasharray="24 14 4 14" className="hud-ring-ccw" />
        </g>

        {/* Headlight Beam */}
        <polygon points="128,216 14,198 14,254 128,230" fill="url(#headlightCone)" className="headlight-pulse" />

        {/* Sports Coupe / Diagnostic Vehicle Vector Illustration */}
        <g className="hero-car-group">
          {/* Ground Shadow */}
          <ellipse cx="342" cy="288" rx="224" ry="12" fill="rgba(2, 4, 8, 0.45)" />

          {/* Main Aerodynamic Body Shell */}
          <path
            d="M 118 252
               L 114 232
               C 114 214, 128 202, 152 196
               L 216 184
               C 246 154, 286 138, 342 138
               C 402 138, 444 156, 476 184
               L 538 192
               C 556 196, 566 208, 566 226
               L 562 252
               L 534 256
               A 44 44 0 0 0 442 256
               L 238 256
               A 44 44 0 0 0 146 256
               Z"
            fill="url(#heroCarFill)"
            stroke="url(#heroCarBody)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Animated Energy Flow Contour Line */}
          <path
            className="car-energy-trace"
            d="M 122 232 C 122 214, 134 203, 156 197 L 218 185 C 248 156, 288 140, 342 140 C 400 140, 442 158, 474 185 L 538 193 C 553 197, 562 208, 562 224"
            fill="none"
            stroke="#4cc9f0"
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Cabin Windows */}
          <path
            d="M 232 184 C 258 158, 294 147, 340 147 C 390 147, 424 160, 454 184 Z"
            fill="rgba(15, 23, 42, 0.55)"
            stroke="rgba(76, 201, 240, 0.5)"
            strokeWidth="1.5"
          />
          <line x1="342" y1="147" x2="348" y2="184" stroke="rgba(76, 201, 240, 0.45)" strokeWidth="1.5" />

          {/* Internal Engine & Chassis Wireframe */}
          <g opacity="0.7">
            <rect x="155" y="205" width="54" height="24" rx="5" fill="rgba(67, 97, 238, 0.16)" stroke="rgba(76, 201, 240, 0.55)" strokeWidth="1.2" />
            <line x1="165" y1="212" x2="199" y2="212" stroke="#4cc9f0" strokeWidth="1.2" />
            <line x1="165" y1="219" x2="199" y2="219" stroke="#4cc9f0" strokeWidth="1.2" />
            <line x1="238" y1="234" x2="442" y2="234" stroke="rgba(67, 97, 238, 0.45)" strokeWidth="2" strokeDasharray="6 4" />
          </g>

          {/* Side Intake & Door Seam */}
          <path d="M 248 214 L 418 214" stroke="rgba(255,255,255,0.22)" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M 382 226 L 424 226 L 416 238 L 386 238 Z" fill="rgba(247, 37, 133, 0.25)" stroke="rgba(247, 37, 133, 0.65)" strokeWidth="1.2" />

          {/* LED Headlight & Taillight */}
          <path d="M 122 214 L 148 210 L 142 222 L 120 222 Z" fill="#4cc9f0" className="led-glow" />
          <path d="M 558 206 L 538 208 L 542 218 L 560 216 Z" fill="#f72585" className="led-glow" />

          {/* Sweeping Diagnostic Scan Beam */}
          <g clipPath="url(#carClip)">
            <rect className="diagnostic-scan-beam" x="80" y="120" width="76" height="190" fill="url(#scanBeamGrad)" />
          </g>

          {/* Front Wheel-Well Interior (Visible when Tyre Takes Off) */}
          <g transform="translate(192, 256)">
            {/* Deep Wheel Arch Cavity */}
            <circle r="41" fill="#060913" stroke="rgba(76, 201, 240, 0.28)" strokeWidth="1.5" />

            {/* Suspension Strut & Coilover Spring */}
            <line x1="0" y1="-40" x2="0" y2="-10" stroke="#64748b" strokeWidth="4" strokeLinecap="round" />
            <path
              d="M -6 -36 L 6 -32 L -6 -28 L 6 -24 L -6 -20 L 6 -16"
              fill="none"
              stroke="#4cc9f0"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Lower Control Arm / Tie Rod */}
            <line x1="-2" y1="6" x2="32" y2="18" stroke="#64748b" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="32" cy="18" r="3.5" fill="#4cc9f0" />

            {/* Drilled & Ventilated Brake Rotor */}
            <circle r="24" fill="rgba(148, 163, 184, 0.22)" stroke="#94a3b8" strokeWidth="2" />
            <circle r="17" fill="none" stroke="rgba(226, 232, 240, 0.3)" strokeWidth="1" strokeDasharray="3 3" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
              <circle
                key={`hole-${deg}`}
                cx={19.5 * Math.cos((deg * Math.PI) / 180)}
                cy={19.5 * Math.sin((deg * Math.PI) / 180)}
                r="1.1"
                fill="#e2e8f0"
                opacity="0.7"
              />
            ))}

            {/* Hydraulic Brake Caliper */}
            <path
              d="M 12 -22 A 24 24 0 0 1 25 2 L 15 4 A 15 15 0 0 0 8 -14 Z"
              fill="#f72585"
              stroke="#ffffff"
              strokeWidth="0.9"
            />

            {/* Center Wheel Hub & 5 Lug Studs */}
            <circle r="9.5" fill="#1e293b" stroke="#4cc9f0" strokeWidth="1.5" />
            {[0, 72, 144, 216, 288].map((deg) => (
              <circle
                key={`lug-${deg}`}
                cx={5.5 * Math.cos((deg * Math.PI) / 180)}
                cy={5.5 * Math.sin((deg * Math.PI) / 180)}
                r="1.3"
                fill="#e2e8f0"
              />
            ))}
            <circle r="2.5" fill="#4361ee" />

            {/* Internal Terms Callouts (Fade in while Tyre is Taken Off) */}
            <g className="tyre-internal-terms">
              {/* COILOVER STRUT */}
              <polyline points="-4,-30 -44,-54 -56,-54" fill="none" stroke="#4cc9f0" strokeWidth="1.1" />
              <rect x="-136" y="-63" width="80" height="17" rx="4" fill="rgba(6, 10, 22, 0.9)" stroke="#4cc9f0" strokeWidth="0.9" />
              <text x="-96" y="-51.5" textAnchor="middle" fill="#e2e8f0" fontSize="7.5" fontWeight="700" fontFamily="monospace">
                COILOVER STRUT
              </text>

              {/* BRAKE CALIPER */}
              <polyline points="21,-11 52,-32 64,-32" fill="none" stroke="#f72585" strokeWidth="1.1" />
              <rect x="64" y="-41" width="76" height="17" rx="4" fill="rgba(6, 10, 22, 0.9)" stroke="#f72585" strokeWidth="0.9" />
              <text x="102" y="-29.5" textAnchor="middle" fill="#fbcfe8" fontSize="7.5" fontWeight="700" fontFamily="monospace">
                BRAKE CALIPER
              </text>

              {/* VENTED ROTOR */}
              <polyline points="-18,-6 -52,-14 -64,-14" fill="none" stroke="#94a3b8" strokeWidth="1.1" />
              <rect x="-138" y="-23" width="74" height="17" rx="4" fill="rgba(6, 10, 22, 0.9)" stroke="#94a3b8" strokeWidth="0.9" />
              <text x="-101" y="-11.5" textAnchor="middle" fill="#e2e8f0" fontSize="7.5" fontWeight="700" fontFamily="monospace">
                VENTED ROTOR
              </text>

              {/* HUB & STUDS */}
              <polyline points="7,4 46,2 58,2" fill="none" stroke="#4cc9f0" strokeWidth="1.1" />
              <rect x="58" y="-7" width="68" height="17" rx="4" fill="rgba(6, 10, 22, 0.9)" stroke="#4cc9f0" strokeWidth="0.9" />
              <text x="92" y="4.5" textAnchor="middle" fill="#bae6fd" fontSize="7.5" fontWeight="700" fontFamily="monospace">
                HUB &amp; STUDS
              </text>

              {/* CONTROL ARM */}
              <polyline points="24,16 50,32 62,32" fill="none" stroke="#8fb0ff" strokeWidth="1.1" />
              <rect x="62" y="23" width="70" height="17" rx="4" fill="rgba(6, 10, 22, 0.9)" stroke="#8fb0ff" strokeWidth="0.9" />
              <text x="97" y="34.5" textAnchor="middle" fill="#e2e8f0" fontSize="7.5" fontWeight="700" fontFamily="monospace">
                CONTROL ARM
              </text>
            </g>

            {/* Animated Take-Off Tyre & Alloy Rim */}
            <g className="tyre-takeoff-group">
              <circle r="38" fill="#0b0f19" stroke="#334155" strokeWidth="3.5" />
              {/* Inner Tyre Tread & Bead Ring */}
              <circle r="33" fill="none" stroke="rgba(76, 201, 240, 0.22)" strokeWidth="1.5" strokeDasharray="5 3" />
              <circle r="27" fill="none" stroke="rgba(76, 201, 240, 0.5)" strokeWidth="1.5" />
              <g className={activeNode === 'brake' ? 'wheel-spin-fast' : 'wheel-spin'}>
                <circle r="19" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1" strokeDasharray="4 3" />
                {[0, 60, 120, 180, 240, 300].map((deg) => (
                  <line
                    key={deg}
                    x1="0"
                    y1="0"
                    x2={25 * Math.cos((deg * Math.PI) / 180)}
                    y2={25 * Math.sin((deg * Math.PI) / 180)}
                    stroke="#94a3b8"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                ))}
                <circle r="6" fill="#4361ee" stroke="#fff" strokeWidth="1.5" />
              </g>
              {/* Detached Tyre Term Badge */}
              <g className="tyre-internal-terms" transform="translate(0, 48)">
                <rect x="-42" y="-8" width="84" height="15" rx="4" fill="rgba(6, 10, 22, 0.9)" stroke="#4361ee" strokeWidth="0.9" />
                <text x="0" y="2.5" textAnchor="middle" fill="#c7d2fe" fontSize="7.2" fontWeight="700" fontFamily="monospace">
                  TYRE &amp; RIM
                </text>
              </g>
            </g>
          </g>

          {/* Rear Wheel + Brake Rotor + Spinning Spokes */}
          <g transform="translate(488, 256)">
            <circle r="38" fill="#0b0f19" stroke="#334155" strokeWidth="3" />
            <circle r="28" fill="none" stroke="rgba(76, 201, 240, 0.45)" strokeWidth="1.5" />
            {/* Brake Caliper */}
            <path d="M -14 -20 A 24 24 0 0 0 -24 2 L -16 4 A 16 16 0 0 1 -10 -13 Z" fill="#f72585" />
            <g className={activeNode === 'axle' ? 'wheel-spin-fast' : 'wheel-spin'}>
              <circle r="19" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="1" strokeDasharray="4 3" />
              {[0, 60, 120, 180, 240, 300].map((deg) => (
                <line
                  key={deg}
                  x1="0"
                  y1="0"
                  x2={25 * Math.cos((deg * Math.PI) / 180)}
                  y2={25 * Math.sin((deg * Math.PI) / 180)}
                  stroke="#94a3b8"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              ))}
              <circle r="6" fill="#4361ee" stroke="#fff" strokeWidth="1.5" />
            </g>
          </g>
        </g>

        {/* Interactive Diagnostic Hotspots */}
        {DIAGNOSTIC_NODES.map((node) => {
          const isActive = node.id === activeNode;
          return (
            <g
              key={node.id}
              transform={`translate(${node.cx}, ${node.cy})`}
              className={`diag-hotspot ${isActive ? 'is-active' : ''}`}
              onMouseEnter={() => setActiveNode(node.id)}
              onClick={() => setActiveNode(node.id)}
              style={{ cursor: 'pointer' }}
            >
              <circle r="20" fill="transparent" />
              <circle r="13" className="hotspot-ring" fill="none" stroke={isActive ? '#f72585' : '#4cc9f0'} strokeWidth="1.5" />
              <circle r="5.5" fill={isActive ? '#f72585' : '#4cc9f0'} stroke="#ffffff" strokeWidth="1.5" />
            </g>
          );
        })}

        {/* Animated Callout Line from Active Node to Telemetry Gauge */}
        <polyline
          className="callout-connector"
          points={`${currentNode.cx},${currentNode.cy} 465,105 512,105`}
          fill="none"
          stroke="#4cc9f0"
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />

        {/* Top-Right Live RPM / Diagnostic Arc Gauge */}
        <g transform="translate(572, 92)">
          <circle r="54" fill="rgba(15, 23, 42, 0.68)" stroke="rgba(76, 201, 240, 0.35)" strokeWidth="1.5" />
          <path
            d="M -38 18 A 42 42 0 1 1 38 18"
            fill="none"
            stroke="rgba(148, 163, 184, 0.25)"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M -38 18 A 42 42 0 1 1 38 18"
            fill="none"
            stroke="url(#heroCarBody)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray="195"
            strokeDashoffset={195 - (currentNode.rpm / 100) * 165}
            style={{ transition: 'stroke-dashoffset 0.5s cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
          {/* Animated Gauge Needle */}
          <g
            style={{
              transform: `rotate(${-120 + (currentNode.rpm / 100) * 240}deg)`,
              transition: 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <line x1="0" y1="4" x2="0" y2="-32" stroke="#4cc9f0" strokeWidth="2.5" strokeLinecap="round" />
            <circle r="5" fill="#f72585" />
          </g>
          <text x="0" y="26" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontWeight="700" fontFamily="monospace">
            {currentNode.rpm}%
          </text>
        </g>

        {/* Bottom-Left Live Diagnostic Waveform */}
        <g transform="translate(52, 344)">
          <rect x="0" y="0" width="184" height="44" rx="10" fill="rgba(15, 23, 42, 0.65)" stroke="rgba(67, 97, 238, 0.35)" strokeWidth="1.2" />
          <circle cx="18" cy="22" r="4" fill="#10b981" className="led-glow" />
          <path
            className="waveform-trace"
            d="M 32 22 L 50 22 L 58 10 L 66 34 L 74 14 L 82 28 L 90 22 L 114 22 L 122 12 L 130 32 L 138 18 L 146 22 L 170 22"
            fill="none"
            stroke="#4cc9f0"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );
};

export const AboutGarageBayGraphic = () => {
  return (
    <div className="about-motion-stage" aria-hidden="true">
      <svg
        className="about-bay-svg"
        viewBox="0 0 560 400"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="liftBeam" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4361ee" />
            <stop offset="100%" stopColor="#4cc9f0" />
          </linearGradient>
          <linearGradient id="bayLight" x1="280" y1="36" x2="280" y2="290" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="rgba(76, 201, 240, 0.25)" />
            <stop offset="100%" stopColor="rgba(76, 201, 240, 0)" />
          </linearGradient>
        </defs>

        {/* Subtle Workshop Grid */}
        <rect x="24" y="24" width="512" height="352" rx="22" fill="rgba(67, 97, 238, 0.04)" stroke="rgba(67, 97, 238, 0.18)" strokeWidth="1.5" />

        {/* Overhead Bay Light Cone */}
        <polygon points="210,44 350,44 430,300 130,300" fill="url(#bayLight)" />
        <rect x="200" y="36" width="160" height="10" rx="5" fill="#4cc9f0" opacity="0.85" />

        {/* Rotating Background Gear */}
        <g transform="translate(462, 92)" opacity="0.45">
          <g className="mech-gear-cw">
            <path d={GEAR_MEDIUM} fill="rgba(67, 97, 238, 0.12)" stroke="#4361ee" strokeWidth="1.5" />
            <circle r="10" fill="none" stroke="#4cc9f0" strokeWidth="1.5" />
          </g>
        </g>

        {/* 2-Post Hydraulic Lift Columns */}
        <rect x="92" y="72" width="18" height="236" rx="4" fill="rgba(67, 97, 238, 0.22)" stroke="#4361ee" strokeWidth="2" />
        <rect x="450" y="72" width="18" height="236" rx="4" fill="rgba(67, 97, 238, 0.22)" stroke="#4361ee" strokeWidth="2" />
        <line x1="72" y1="308" x2="488" y2="308" stroke="rgba(148, 163, 184, 0.45)" strokeWidth="2.5" strokeLinecap="round" />

        {/* Animated Hydraulic Lift Platform + Vehicle */}
        <g className="hydraulic-lift-cycle">
          {/* Lift Arms */}
          <rect x="110" y="232" width="340" height="8" rx="4" fill="url(#liftBeam)" />
          <rect x="148" y="224" width="26" height="8" rx="2" fill="#f72585" />
          <rect x="386" y="224" width="26" height="8" rx="2" fill="#f72585" />

          {/* Stylized Vehicle on Lift (with Animated Openable Front Hood) */}
          <path
            d="M 136 220
               L 136 202
               C 138 192, 144 185, 152 182
               L 152 198
               L 214 198
               L 216 166
               C 238 144, 266 134, 306 134
               C 346 134, 376 146, 398 168
               L 424 174
               C 436 178, 444 188, 444 202
               L 444 220 Z"
            fill="rgba(67, 97, 238, 0.2)"
            stroke="url(#liftBeam)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Under-Hood Engine Bay Items (Revealed when Front Hood Opens) */}
          <g className="hood-engine-bay">
            {/* Engine Bay Cavity */}
            <rect x="148" y="174" width="66" height="26" rx="4" fill="#060913" stroke="rgba(76, 201, 240, 0.28)" strokeWidth="1" />

            {/* Radiator (Front) */}
            <rect x="151" y="178" width="7" height="19" rx="1.5" fill="rgba(76, 201, 240, 0.25)" stroke="#4cc9f0" strokeWidth="1" />
            <line x1="154.5" y1="180" x2="154.5" y2="195" stroke="#4cc9f0" strokeWidth="0.9" strokeDasharray="2 1.5" />

            {/* Engine Block & Valve Cover */}
            <rect x="164" y="177" width="26" height="18" rx="3" fill="rgba(67, 97, 238, 0.35)" stroke="#8fb0ff" strokeWidth="1.2" />
            <line x1="168" y1="181" x2="186" y2="181" stroke="#4cc9f0" strokeWidth="1.4" />
            <line x1="168" y1="185" x2="186" y2="185" stroke="#4cc9f0" strokeWidth="1.4" />

            {/* Alternator Pulley (Spinning) */}
            <g transform="translate(168, 193)">
              <circle r="4.2" fill="#0f172a" stroke="#f72585" strokeWidth="1.2" className="wheel-spin" />
              <circle r="1.4" fill="#f72585" />
            </g>

            {/* Air Intake Pipe & Cone Filter */}
            <path d="M 188 180 Q 196 174 202 182" fill="none" stroke="#4cc9f0" strokeWidth="2" strokeLinecap="round" />
            <polygon points="199,182 206,182 204,190 201,190" fill="rgba(76, 201, 240, 0.45)" stroke="#4cc9f0" strokeWidth="0.9" />

            {/* 12V Battery */}
            <rect x="195" y="190" width="15" height="9" rx="1.5" fill="rgba(247, 37, 133, 0.28)" stroke="#f72585" strokeWidth="1" />
            <circle cx="198" cy="190" r="1.2" fill="#f72585" />
            <circle cx="207" cy="190" r="1.2" fill="#4cc9f0" />
          </g>

          {/* Animated Front Hood Panel (Hinged at Windshield Base 216, 166) */}
          <g className="car-hood-hinge">
            <path
              d="M 140 183 Q 178 172 216 166"
              fill="none"
              stroke="url(#liftBeam)"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M 144 182 L 214 167 L 214 173 L 148 186 Z"
              fill="rgba(67, 97, 238, 0.35)"
            />
          </g>

          {/* Hood Prop Rod + Under-Hood Item Callouts */}
          <g className="hood-internal-terms">
            {/* Prop Rod */}
            <line x1="168" y1="176" x2="174" y2="140" stroke="#94a3b8" strokeWidth="1.4" strokeLinecap="round" />

            {/* ENGINE BLOCK */}
            <polyline points="177,177 177,108 158,108" fill="none" stroke="#8fb0ff" strokeWidth="1.1" />
            <rect x="76" y="99" width="82" height="17" rx="4" fill="rgba(6, 10, 22, 0.92)" stroke="#8fb0ff" strokeWidth="0.9" />
            <text x="117" y="110.5" textAnchor="middle" fill="#e2e8f0" fontSize="7.4" fontWeight="700" fontFamily="monospace">
              ENGINE BLOCK
            </text>

            {/* AIR INTAKE */}
            <polyline points="203,182 222,124 236,124" fill="none" stroke="#4cc9f0" strokeWidth="1.1" />
            <rect x="236" y="115" width="72" height="17" rx="4" fill="rgba(6, 10, 22, 0.92)" stroke="#4cc9f0" strokeWidth="0.9" />
            <text x="272" y="126.5" textAnchor="middle" fill="#bae6fd" fontSize="7.4" fontWeight="700" fontFamily="monospace">
              AIR INTAKE
            </text>

            {/* RADIATOR */}
            <polyline points="151,184 114,160 100,160" fill="none" stroke="#4cc9f0" strokeWidth="1.1" />
            <rect x="34" y="151" width="66" height="17" rx="4" fill="rgba(6, 10, 22, 0.92)" stroke="#4cc9f0" strokeWidth="0.9" />
            <text x="67" y="162.5" textAnchor="middle" fill="#e2e8f0" fontSize="7.4" fontWeight="700" fontFamily="monospace">
              RADIATOR
            </text>

            {/* ALTERNATOR */}
            <polyline points="165,195 120,196 106,196" fill="none" stroke="#f72585" strokeWidth="1.1" />
            <rect x="34" y="187" width="72" height="17" rx="4" fill="rgba(6, 10, 22, 0.92)" stroke="#f72585" strokeWidth="0.9" />
            <text x="70" y="198.5" textAnchor="middle" fill="#fbcfe8" fontSize="7.4" fontWeight="700" fontFamily="monospace">
              ALTERNATOR
            </text>

            {/* 12V BATTERY */}
            <polyline points="204,199 224,214 238,214" fill="none" stroke="#f72585" strokeWidth="1.1" />
            <rect x="238" y="205" width="72" height="17" rx="4" fill="rgba(6, 10, 22, 0.92)" stroke="#f72585" strokeWidth="0.9" />
            <text x="274" y="216.5" textAnchor="middle" fill="#fbcfe8" fontSize="7.4" fontWeight="700" fontFamily="monospace">
              12V BATTERY
            </text>
          </g>

          <path
            d="M 224 166 C 244 148, 270 140, 304 140 C 338 140, 364 150, 384 166 Z"
            fill="rgba(15, 23, 42, 0.5)"
            stroke="rgba(76, 201, 240, 0.5)"
            strokeWidth="1.5"
          />
          {/* Wheels */}
          <g transform="translate(184, 218)">
            <circle r="22" fill="#0f172a" stroke="#4cc9f0" strokeWidth="2" />
            <circle r="9" fill="#4361ee" />
          </g>
          <g transform="translate(394, 218)">
            <circle r="22" fill="#0f172a" stroke="#4cc9f0" strokeWidth="2" />
            <circle r="9" fill="#4361ee" />
          </g>
        </g>

        {/* Bottom Animated Workflow Circuit (3 Synchronized Bay Nodes) */}
        <g transform="translate(0, 338)">
          <line x1="140" y1="0" x2="420" y2="0" stroke="rgba(67, 97, 238, 0.3)" strokeWidth="2" />
          <line x1="140" y1="0" x2="420" y2="0" stroke="#4cc9f0" strokeWidth="2" strokeDasharray="8 8" className="circuit-flow" />

          {[140, 280, 420].map((cx, idx) => (
            <g key={cx} transform={`translate(${cx}, 0)`}>
              <circle r="14" fill="rgba(15, 23, 42, 0.85)" stroke={idx === 1 ? '#f72585' : '#4cc9f0'} strokeWidth="2" />
              <circle r="5" fill={idx === 1 ? '#f72585' : '#4cc9f0'} className="led-glow" />
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
};

export const ServiceCardMotionAccent = ({ type }) => {
  switch (type) {
    case 'diagnostics':
      return (
        <svg className="service-bg-svg" viewBox="0 0 120 60" fill="none" aria-hidden="true">
          <path
            className="srv-wave-path"
            d="M 4 36 L 26 36 L 34 14 L 44 48 L 54 20 L 64 38 L 74 36 L 116 36"
            stroke="var(--primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'fluids':
      return (
        <svg className="service-bg-svg" viewBox="0 0 100 80" fill="none" aria-hidden="true">
          <circle className="srv-bubble srv-b1" cx="35" cy="58" r="6" fill="var(--success)" />
          <circle className="srv-bubble srv-b2" cx="62" cy="64" r="4.5" fill="var(--success)" />
          <circle className="srv-bubble srv-b3" cx="76" cy="48" r="3.5" fill="var(--primary)" />
        </svg>
      );
    case 'safety':
      return (
        <svg className="service-bg-svg" viewBox="0 0 90 90" fill="none" aria-hidden="true">
          <circle className="srv-ring-spin" cx="45" cy="45" r="32" stroke="var(--danger)" strokeWidth="1.5" strokeDasharray="10 6" />
          <circle cx="45" cy="45" r="20" stroke="var(--danger)" strokeWidth="1" opacity="0.4" />
        </svg>
      );
    case 'wheels':
      return (
        <svg className="service-bg-svg srv-rotor-spin" viewBox="0 0 90 90" fill="none" aria-hidden="true">
          <circle cx="45" cy="45" r="30" stroke="var(--warning)" strokeWidth="2" strokeDasharray="8 5" />
          <circle cx="45" cy="45" r="16" stroke="var(--warning)" strokeWidth="1.5" />
          <line x1="45" y1="15" x2="45" y2="75" stroke="var(--warning)" strokeWidth="1.2" />
          <line x1="15" y1="45" x2="75" y2="45" stroke="var(--warning)" strokeWidth="1.2" />
        </svg>
      );
    case 'airflow':
      return (
        <svg className="service-bg-svg" viewBox="0 0 120 70" fill="none" aria-hidden="true">
          <path className="srv-wind srv-w1" d="M 10 22 Q 45 12, 85 24 T 115 20" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" />
          <path className="srv-wind srv-w2" d="M 16 40 Q 52 30, 90 42 T 114 38" stroke="var(--success)" strokeWidth="1.8" strokeLinecap="round" />
          <path className="srv-wind srv-w3" d="M 24 56 Q 58 48, 94 58" stroke="var(--primary)" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'maintenance':
    default:
      return (
        <svg className="service-bg-svg" viewBox="0 0 100 100" fill="none" aria-hidden="true">
          <g transform="translate(52, 52)">
            <g className="mech-gear-cw">
              <path d={GEAR_SMALL} stroke="var(--primary)" strokeWidth="1.6" fill="none" />
            </g>
          </g>
        </svg>
      );
  }
};
