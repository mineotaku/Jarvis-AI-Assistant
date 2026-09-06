import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";

interface ArcReactorProps {
  status: "idle" | "listening" | "thinking" | "speaking";
  voiceActive: boolean;
  audioVolume?: number;
  onClick: () => void;
  minimized?: boolean;
}

// ── Color / styling config per status ──────────────────────────────────
function useColors(status: string, audioVolume: number) {
  return useMemo(() => {
    const base = audioVolume * 0.005;
    switch (status) {
      case "listening":
        return {
          glow: "border-white shadow-[0_0_60px_rgba(255,255,255,0.5)]",
          core: "bg-white",
          liquidColor: "rgba(255,255,255,0.9)",
          pulse: "animate-ping bg-white/40",
          ring1: "border-white animate-[spin_1.5s_linear_infinite]",
          ring2: "border-slate-300 animate-[spin_3s_linear_infinite_reverse]",
          text: "text-white",
          ringColor: "rgba(255,255,255,0.5)",
          arcColor: "rgba(255,255,255,0.4)",
          rippleColor: "rgba(255,255,255,0.6)",
          particleColor: `hsla(0, 0%, ${50 + base * 100}%, ${0.3 + base})`,
        };
      case "thinking":
        return {
          glow: "border-slate-300 shadow-[0_0_70px_rgba(200,200,200,0.6)]",
          core: "bg-slate-300",
          liquidColor: "rgba(200,200,200,0.9)",
          pulse: "animate-pulse bg-slate-300/40",
          ring1: "border-slate-400 animate-[spin_0.8s_linear_infinite]",
          ring2: "border-slate-300 animate-[spin_1.5s_linear_infinite_reverse]",
          text: "text-slate-300",
          ringColor: "rgba(200,200,200,0.5)",
          arcColor: "rgba(200,200,200,0.4)",
          rippleColor: "rgba(200,200,200,0.6)",
          particleColor: `hsla(0, 0%, ${50 + base * 100}%, ${0.3 + base})`,
        };
      case "speaking":
        return {
          glow: "border-white shadow-[0_0_65px_rgba(255,255,255,0.55)]",
          core: "bg-white",
          liquidColor: "rgba(255,255,255,0.9)",
          pulse: "animate-[ping_0.5s_ease-in-out_infinite] bg-white/40",
          ring1: "border-white animate-[spin_2s_linear_infinite]",
          ring2: "border-slate-300 animate-[spin_4s_linear_infinite_reverse]",
          text: "text-white",
          ringColor: "rgba(255,255,255,0.5)",
          arcColor: "rgba(255,255,255,0.4)",
          rippleColor: "rgba(255,255,255,0.6)",
          particleColor: `hsla(0, 0%, ${50 + base * 100}%, ${0.3 + base})`,
        };
      default:
        return {
          glow: "border-slate-400 shadow-[0_0_40px_rgba(150,150,150,0.45)]",
          core: "bg-slate-300",
          liquidColor: "rgba(150,150,150,0.75)",
          pulse: "animate-pulse bg-slate-400/25",
          ring1: "border-slate-500 animate-[spin_8s_linear_infinite]",
          ring2: "border-slate-600 animate-[spin_12s_linear_infinite_reverse]",
          text: "text-slate-400/90",
          ringColor: "rgba(150,150,150,0.4)",
          arcColor: "rgba(150,150,150,0.3)",
          rippleColor: "rgba(150,150,150,0.4)",
          particleColor: `hsla(0, 0%, 50%, 0.3)`,
        };
    }
  }, [status, audioVolume]);
}

// ── Shockwave ripple ring ──────────────────────────────────────────────
const RippleEffect: React.FC<{ color: string }> = ({ color }) => (
  <span
    className="absolute inset-0 rounded-full animate-[ripple_0.8s_ease-out_forwards] pointer-events-none"
    style={{
      border: `2px solid ${color}`,
      boxShadow: `0 0 20px ${color}`,
      animation: "ripple 0.8s ease-out forwards",
    }}
  />
);

// ── Holographic projection ring ────────────────────────────────────────
const HoloprojectionRing: React.FC<{ color: string; type: "inner" | "outer" }> = ({ color, type }) => {
  const size = type === "inner" ? "w-32 h-32" : "w-40 h-40";
  const spinDir = type === "inner" ? "spin_12s" : "spin_15s";
  return (
    <div
      className={`absolute ${size} rounded-full pointer-events-none`}
      style={{
        border: `1px solid ${color}`,
        borderStyle: "dashed",
        animation: `${spinDir}_linear_infinite`,
        opacity: 0.4,
      }}
    >
      {/* Tick marks around the ring */}
      {Array.from({ length: 12 }).map((_, i) => (
        <div
          key={i}
          className="absolute w-0.5 h-1.5 rounded-full"
          style={{
            background: color,
            left: "50%",
            top: "2px",
            transform: `translateX(-50%) rotate(${i * 30}deg)`,
            transformOrigin: "center 64px",
            opacity: 0.6,
          }}
        />
      ))}
    </div>
  );
};

// ── Plasma containment arcs ────────────────────────────────────────────
const PlasmaArcs: React.FC<{ status: string; color: string }> = ({ status, color }) => {
  const points = [0, 45, 90, 135, 180, 225, 270, 315];
  const arcPairs = useMemo(() => {
    const pairs: [number, number][] = [];
    for (let i = 0; i < points.length; i += 2) {
      pairs.push([points[i], points[(i + 2) % points.length]]);
    }
    return pairs;
  }, []);

  const cx = 96, cy = 96, r = 80;

  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 192 192">
      <defs>
        {status !== "idle" && arcPairs.map((_, i) => (
          <linearGradient key={i} id={`arc-grad-${i}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="transparent" />
            <stop offset="50%" stopColor={color} />
            <stop offset="100%" stopColor="transparent" />
          </linearGradient>
        ))}
      </defs>
      {status !== "idle" && arcPairs.map((pair, i) => {
        const a1 = (pair[0] - 90) * Math.PI / 180;
        const a2 = (pair[1] - 90) * Math.PI / 180;
        const x1 = cx + r * Math.cos(a1);
        const y1 = cy + r * Math.sin(a1);
        const x2 = cx + r * Math.cos(a2);
        const y2 = cy + r * Math.sin(a2);
        return (
          <path
            key={i}
            d={`M${x1},${y1} Q${cx},${cy * 0.3} ${x2},${y2}`}
            fill="none"
            stroke={`url(#arc-grad-${i})`}
            strokeWidth={2}
            opacity={0.6}
            className="animate-[pulse_2s_ease-in-out_infinite]"
            style={{ animationDelay: `${i * 0.3}s` }}
          />
        );
      })}
    </svg>
  );
};

// ── Floating energy particles ──────────────────────────────────────────
const PARTICLE_COUNT = 16;

const ParticleField: React.FC<{ status: string; color: string }> = ({ status, color }) => {
  const particles = useMemo(() =>
    Array.from({ length: PARTICLE_COUNT }).map((_, i) => {
      const angle = (i / PARTICLE_COUNT) * Math.PI * 2;
      const radius = 40 + Math.random() * 45;
      const delay = Math.random() * 4;
      const duration = 3 + Math.random() * 4;
      return {
        x: 96 + Math.cos(angle) * radius,
        y: 96 + Math.sin(angle) * radius,
        delay,
        duration,
        size: 1.5 + Math.random() * 2.5,
      };
    }),
  []);

  return (
    <div className="absolute inset-0 pointer-events-none">
      {particles.map((p, i) => (
        <div
          key={i}
          className="absolute rounded-full"
          style={{
            width: p.size,
            height: p.size,
            left: p.x,
            top: p.y,
            background: color,
            boxShadow: `0 0 ${p.size * 2}px ${color}`,
            animation: status !== "idle"
              ? `particle-drift-${i % 4} ${p.duration}s ease-in-out ${p.delay}s infinite`
              : `particle-drift-${i % 4} ${p.duration * 2}s ease-in-out ${p.delay}s infinite`,
            opacity: status !== "idle" ? 0.8 : 0.2,
          }}
        />
      ))}
    </div>
  );
};

// ── Liquid-like core ───────────────────────────────────────────────────
const LiquidCore: React.FC<{ status: string; color: string }> = ({ status, color }) => {
  const isActive = status !== "idle";
  return (
    <div
      className="rounded-full transition-all duration-500"
      style={{
        width: isActive ? 22 : 16,
        height: isActive ? 22 : 16,
        background: color,
        boxShadow: `0 0 ${isActive ? 25 : 12}px ${color}`,
        animation: isActive ? "liquid-pulse 1.5s ease-in-out infinite" : undefined,
      }}
    />
  );
};

// ── Audio bar ──────────────────────────────────────────────────────────
const AudioBar: React.FC<{ index: number; audioVolume: number; status: string }> = React.memo(({ index, audioVolume, status }) => {
  const multiplier = index <= 4 ? index / 4 : (9 - index) / 4;
  const h = Math.max(6, Math.floor((audioVolume * multiplier * 0.8) + Math.random() * 8 + 4));
  return (
    <div
      className="w-1 rounded-full transition-all duration-75"
      style={{
        height: `${h}px`,
        background: "linear-gradient(to top, #ffffff, #d1d5db)",
        boxShadow: "0 0 8px rgba(255,255,255,0.6)",
      }}
    />
  );
});

// ── Rim node ───────────────────────────────────────────────────────────
const RimNode: React.FC<{ angle: number; status: string }> = ({ angle, status }) => {
  const isActive = status !== "idle";
  return (
    <div
      className="absolute rounded-full transition-all duration-500"
      style={{
        width: isActive ? 4 : 3,
        height: isActive ? 4 : 3,
        background: isActive ? "#ffffff" : "#94a3b8",
        boxShadow: isActive
          ? `0 0 10px rgba(255,255,255,0.8)`
          : "0 0 4px rgba(150,150,150,0.4)",
        transform: `rotate(${angle}deg) translateY(${isActive ? -90 : -88}px)`,
        opacity: isActive ? 1 : 0.4,
      }}
    />
  );
};

// ── Status text ────────────────────────────────────────────────────────
const StatusText: React.FC<{ status: string; voiceActive: boolean; colors: any }> = ({ status, voiceActive, colors }) => (
  <div className="mt-4 text-center">
    <div className={`text-xs font-mono tracking-widest uppercase font-bold transition-all duration-300 ${colors.text}`}>
      {status === "idle" && (voiceActive ? "ACTIVE AUDIO STANDBY" : "CORE SECURED")}
      {status === "listening" && "ATTENTIVE & RECEIVING"}
      {status === "thinking" && "NEURAL PATHWAY INTEGRATION"}
      {status === "speaking" && "VOCAL RELAY ACTIVE"}
    </div>
    <div className="text-[10px] text-slate-500 font-mono mt-1 tracking-wider">
      {voiceActive ? "SPEECH MATRIX ONLINE" : "KEYBOARD CONTROL ACTIVE"}
    </div>
  </div>
);

// ── Main component ─────────────────────────────────────────────────────
export const ArcReactor: React.FC<ArcReactorProps> = ({
  status, voiceActive, audioVolume = 0, onClick, minimized = false,
}) => {
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [prevStatus, setPrevStatus] = useState(status);
  const [rippleKey, setRippleKey] = useState(0);
  const coreRef = useRef<HTMLDivElement>(null);
  const colors = useColors(status, audioVolume);

  // Track status changes for ripple
  useEffect(() => {
    if (prevStatus !== status) {
      setRippleKey((k) => k + 1);
      setPrevStatus(status);
    }
  }, [status, prevStatus]);

  // 3D mouse parallax
  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (coreRef.current) {
      const rect = coreRef.current.getBoundingClientRect();
      setMousePos({
        x: (e.clientX - rect.left - rect.width / 2) / (rect.width / 2),
        y: (e.clientY - rect.top - rect.height / 2) / (rect.height / 2),
      });
    }
  }, []);

  const handleMouseLeave = useCallback(() => setMousePos({ x: 0, y: 0 }), []);

  return (
    <div className="flex flex-col items-center justify-center py-6 select-none">
      <div
        ref={coreRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={onClick}
        style={{
          transform: `rotateX(${mousePos.y * -8}deg) rotateY(${mousePos.x * 8}deg) scale(${Math.min(1 + audioVolume / 450, 1.3)})`,
          perspective: "600px",
        }}
        className={`relative w-48 h-48 rounded-full border-2 bg-slate-950/85 cursor-pointer flex items-center justify-center transition-transform duration-200 ease-out ${colors.glow}`}
      >
        {/* Shockwave ripple on state change */}
        <RippleEffect key={rippleKey} color={colors.rippleColor} />

        {/* Expanding pulse background */}
        <div className={`absolute inset-0 rounded-full ${colors.pulse}`} />

        {/* Concentric containment rings */}
        <div className={`absolute w-44 h-44 rounded-full border-4 border-dashed opacity-75 ${colors.ring1}`} />
        <div className={`absolute w-36 h-36 rounded-full border-2 border-dotted opacity-60 ${colors.ring2}`} />

        {/* Hexagonal structural ring */}
        <div className="absolute w-28 h-28 rounded-full border border-slate-800 flex items-center justify-center">
          <div className="w-full h-full rounded-full border border-slate-700/50 animate-[spin_20s_linear_infinite]" />
        </div>

        {/* Holographic projection rings with tick marks */}
        <HoloprojectionRing color={colors.ringColor} type="inner" />
        <HoloprojectionRing color={colors.ringColor} type="outer" />

        {/* Plasma containment arcs between rim points */}
        <PlasmaArcs status={status} color={colors.arcColor} />

        {/* Floating energy particle field */}
        <ParticleField status={status} color={colors.particleColor} />

        {/* Audio-reactive wave bars */}
        {(status === "speaking" || status === "listening") && (
          <div className="absolute flex justify-center items-center gap-1 w-24 h-14 z-10">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
              <AudioBar key={i} index={i} audioVolume={audioVolume} status={status} />
            ))}
          </div>
        )}

        {/* Central triangular reactor core with liquid core */}
        <div className="absolute flex items-center justify-center z-10">
          <div className={`relative w-12 h-12 flex items-center justify-center rounded-full ${colors.core} transition-colors duration-500`}>
            <svg viewBox="0 0 100 100" className="absolute w-8 h-8 text-slate-950 fill-none stroke-current stroke-[8]">
              <polygon points="50,15 15,80 85,80" />
            </svg>
            <LiquidCore status={status} color={colors.liquidColor} />
          </div>
        </div>

        {/* Glowing rim nodes */}
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
          <RimNode key={angle} angle={angle} status={status} />
        ))}
      </div>

      {/* Core status sub-header */}
      {!minimized && <StatusText status={status} voiceActive={voiceActive} colors={colors} />}
    </div>
  );
};
