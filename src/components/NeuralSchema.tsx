import React, { useRef, useEffect, useCallback, useMemo } from "react";

interface NeuralSchemaProps {
  status: "idle" | "listening" | "thinking" | "speaking";
  audioVolume: number;
  onClick: () => void;
  minimized?: boolean;
}

interface Node {
  x: number; y: number; vx: number; vy: number;
  radius: number; pulse: number; hue: number;
  connections: number[];
  type: "core" | "relay" | "sensor" | "edge";
}

interface EdgeLink {
  from: number; to: number; strength: number; phase: number;
}

const NODE_COUNT = 28;
const LINK_COUNT = 42;

function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

export const NeuralSchemaInner: React.FC<{ status: string; audioVolume: number }> = ({ status, audioVolume }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef({ x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5 });
  const nodesRef = useRef<Node[]>([]);
  const linksRef = useRef<EdgeLink[]>([]);
  const timeRef = useRef(0);
  const rafRef = useRef(0);

  const getStatusHue = useCallback(() => {
    switch (status) {
      case "listening": return 45;
      case "thinking": return 271;
      case "speaking": return 32;
      default: return 45;
    }
  }, [status]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width = canvas.clientWidth * window.devicePixelRatio;
    const H = canvas.height = canvas.clientHeight * window.devicePixelRatio;

    // Initialize neural network nodes
    const nodes: Node[] = [];
    for (let i = 0; i < NODE_COUNT; i++) {
      const typeIdx = i % 4;
      const types: Node["type"][] = ["core", "relay", "sensor", "edge"];
      const tier = Math.floor(i / 10);
      // Concentric ring-like distribution
      const ring = tier === 0 ? 0.15 : tier === 1 ? 0.28 : 0.42;
      const angle = (i * Math.PI * 2) / NODE_COUNT + (tier * 0.5) + Math.random() * 0.3;
      const jitter = 0.02 + Math.random() * 0.05;
      nodes.push({
        x: 0.5 + Math.cos(angle) * (ring + jitter),
        y: 0.5 + Math.sin(angle) * (ring + jitter),
        vx: (Math.random() - 0.5) * 0.001,
        vy: (Math.random() - 0.5) * 0.001,
        radius: types[typeIdx] === "core" ? 3.5 : types[typeIdx] === "relay" ? 2.2 : 1.6,
        pulse: Math.random() * Math.PI * 2,
        hue: 45 + Math.random() * 10 - 5,
        connections: [],
        type: types[typeIdx],
      });
    }

    // Build links between nearby nodes
    const links: EdgeLink[] = [];
    const usedPairs = new Set<string>();
    for (let i = 0; i < NODE_COUNT; i++) {
      const distances: { idx: number; dist: number }[] = [];
      for (let j = 0; j < NODE_COUNT; j++) {
        if (i === j) continue;
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        distances.push({ idx: j, dist: Math.sqrt(dx * dx + dy * dy) });
      }
      distances.sort((a, b) => a.dist - b.dist);
      const maxConn = nodes[i].type === "core" ? 4 : nodes[i].type === "relay" ? 3 : 2;
      for (let k = 0; k < Math.min(maxConn, distances.length); k++) {
        const j = distances[k].idx;
        const key = Math.min(i, j) + "_" + Math.max(i, j);
        if (usedPairs.has(key) || links.length >= LINK_COUNT) continue;
        if (distances[k].dist > 0.25) continue;
        usedPairs.add(key);
        nodes[i].connections.push(j);
        nodes[j].connections.push(i);
        links.push({
          from: i, to: j,
          strength: 1 - distances[k].dist / 0.25,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }
    nodesRef.current = nodes;
    linksRef.current = links;

    let running = true;

    const tick = () => {
      if (!running) return;
      timeRef.current += 0.016;
      const t = timeRef.current;
      const hue = getStatusHue();
      const isActive = status !== "idle";
      const volFactor = audioVolume / 100;

      ctx.clearRect(0, 0, W, H);

      // Smooth mouse interpolation
      mouseRef.current.x = lerp(mouseRef.current.x, mouseRef.current.targetX, 0.12);
      mouseRef.current.y = lerp(mouseRef.current.y, mouseRef.current.targetY, 0.12);
      const mx = mouseRef.current.x;
      const my = mouseRef.current.y;

      // Update node positions (organic drift)
      for (const node of nodesRef.current) {
        const px = node.x, py = node.y;
        node.x += node.vx + Math.sin(t * 1.3 + node.pulse) * (isActive ? 0.0015 : 0.0005);
        node.y += node.vy + Math.cos(t * 1.7 + node.pulse) * (isActive ? 0.0015 : 0.0005);
        // Gravity toward center (stronger)
        node.x += (0.5 - node.x) * 0.0015;
        node.y += (0.5 - node.y) * 0.0015;
        // Mouse influence
        const dxm = mx - node.x;
        const dym = my - node.y;
        const mDist = Math.sqrt(dxm * dxm + dym * dym);
        if (mDist < 0.25) {
          const force = (0.25 - mDist) * 0.01;
          node.vx += dxm * force;
          node.vy += dym * force;
        }
        node.vx *= 0.92;
        node.vy *= 0.92;
        node.x = Math.max(0.01, Math.min(0.99, node.x));
        node.y = Math.max(0.01, Math.min(0.99, node.y));
        node.pulse += isActive ? 0.12 + volFactor * 0.15 : 0.04;
      }

      // Draw connections (neural pathways)
      for (const link of linksRef.current) {
        const a = nodesRef.current[link.from];
        const b = nodesRef.current[link.to];
        if (!a || !b) continue;
        const ax = a.x * W, ay = a.y * H;
        const bx = b.x * W, by = b.y * H;
        const alpha = isActive
          ? 0.25 + Math.sin(t * 2 + link.phase) * 0.15 + volFactor * 0.3
          : 0.08 + Math.sin(t * 0.5 + link.phase) * 0.03;

        // Gradient along the connection
        const grad = ctx.createLinearGradient(ax, ay, bx, by);
        const hueA = lerp(45, hue, link.strength);
        const hueB = lerp(45, hue + 20, link.strength);
        grad.addColorStop(0, `hsla(${hueA}, 80%, ${60 + volFactor * 30}%, ${alpha})`);
        grad.addColorStop(0.5, `hsla(${(hueA + hueB) / 2}, 100%, ${70 + volFactor * 30}%, ${alpha * 1.3})`);
        grad.addColorStop(1, `hsla(${hueB}, 80%, ${60 + volFactor * 30}%, ${alpha})`);

        ctx.beginPath();
        ctx.moveTo(ax, ay);
        // Bezier curve with slight offset for organic feel
        const midX = (ax + bx) / 2 + (Math.sin(t * 1.1 + link.phase) * 15);
        const midY = (ay + by) / 2 + (Math.cos(t * 1.3 + link.phase) * 15);
        ctx.quadraticCurveTo(midX, midY, bx, by);
        ctx.strokeStyle = grad;
        ctx.lineWidth = link.strength * (isActive ? 1.8 : 0.8);
        ctx.stroke();

        // Signal particle traveling along the connection (active states)
        if (isActive && (status === "thinking" || status === "speaking")) {
          const travel = ((t * 2 + link.phase) % 2) / 2; // 0-1 oscillating
          const sx = ax + (bx - ax) * travel;
          const sy = ay + (by - ay) * travel;
          ctx.beginPath();
          ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = `hsla(${hue}, 100%, 85%, 0.9)`;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(sx, sy, 5, 0, Math.PI * 2);
          ctx.fillStyle = `hsla(${hue}, 100%, 70%, 0.25)`;
          ctx.fill();
        }
      }

      // Draw nodes
      for (const node of nodesRef.current) {
        const nx = node.x * W, ny = node.y * H;
        const pulseAlpha = 0.5 + Math.sin(node.pulse) * 0.3;
        const nodeHue = lerp(45, hue, node.type === "core" ? 1 : 0.6);

        // Glow aura
        const glowGrad = ctx.createRadialGradient(nx, ny, node.radius * 0.3, nx, ny, node.radius * 3);
        glowGrad.addColorStop(0, `hsla(${nodeHue}, 100%, ${70 + volFactor * 25}%, ${(0.6 + volFactor * 0.3) * pulseAlpha})`);
        glowGrad.addColorStop(1, "transparent");
        ctx.beginPath();
        ctx.arc(nx, ny, node.radius * 3, 0, Math.PI * 2);
        ctx.fillStyle = glowGrad;
        ctx.fill();

        // Node body
        ctx.beginPath();
        ctx.arc(nx, ny, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = `hsla(${nodeHue}, 100%, 80%, ${0.9 * pulseAlpha})`;
        ctx.fill();

        // Bright center for core nodes
        if (node.type === "core") {
          ctx.beginPath();
          ctx.arc(nx, ny, node.radius * 0.45, 0, Math.PI * 2);
          ctx.fillStyle = `hsla(${nodeHue}, 100%, 95%, ${pulseAlpha})`;
          ctx.fill();
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      running = false;
      cancelAnimationFrame(rafRef.current);
    };
  }, [status, getStatusHue, audioVolume]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    mouseRef.current.targetX = (e.clientX - rect.left) / rect.width;
    mouseRef.current.targetY = (e.clientY - rect.top) / rect.height;
  }, []);

  const handleMouseLeave = useCallback(() => {
    mouseRef.current.targetX = 0.5;
    mouseRef.current.targetY = 0.5;
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full"
      style={{ display: "block" }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    />
  );
};

export const NeuralSchema: React.FC<NeuralSchemaProps> = ({
  status, audioVolume, onClick, minimized = false,
}) => {
  const hue = status === "listening" ? 45 : status === "thinking" ? 271 : status === "speaking" ? 32 : 45;
  const isActive = status !== "idle";

  return (
    <div className="flex flex-col items-center justify-center select-none">
      <div
        onClick={onClick}
        className={
          `relative w-[400px] h-[400px] sm:w-[480px] sm:h-[480px] rounded-full cursor-pointer transition-all duration-700 `
          + (isActive
            ? `border border-amber-500/80 shadow-[0_0_120px_rgba(var(--tw-ring-color),0.8),inset_0_0_80px_rgba(var(--tw-ring-color),0.4)] scale-105`
            : `border border-amber-900/50 shadow-[0_0_50px_rgba(245,158,11,0.2),inset_0_0_30px_rgba(245,158,11,0.1)] scale-100`)
        }
        style={{
          background: "radial-gradient(circle, rgba(245,158,11,0.1) 0%, rgba(0,0,0,0.95) 50%, rgba(0,0,0,1) 100%)",
          ["--tw-ring-color" as any]: `hsla(${hue}, 100%, 50%, 0.9)`,
        }}
      >
        {/* Outer ring pulse */}
        <div
          className="absolute inset-[-10px] rounded-full border-[2px] border-dashed pointer-events-none"
          style={{
            borderColor: `hsla(${hue}, 100%, 65%, ${isActive ? 0.8 : 0.3})`,
            animation: isActive ? "schema-outer-ring 4s linear infinite" : "schema-outer-ring 12s linear infinite",
            boxShadow: isActive ? `0 0 20px hsla(${hue}, 100%, 50%, 0.5)` : "none",
          }}
        />

        {/* Counter-rotating double ring */}
        <div
          className="absolute inset-[15px] rounded-full border-t-[3px] border-l-[3px] border-transparent pointer-events-none"
          style={{
            borderTopColor: `hsla(${hue}, 100%, 55%, ${isActive ? 0.9 : 0.4})`,
            borderLeftColor: `hsla(${hue}, 100%, 55%, ${isActive ? 0.9 : 0.4})`,
            animation: isActive ? "schema-outer-ring 3s linear infinite reverse" : "schema-outer-ring 10s linear infinite reverse",
          }}
        />

        <div
          className="absolute inset-[30px] rounded-full border-b-[4px] border-r-[4px] border-transparent pointer-events-none"
          style={{
            borderBottomColor: `hsla(${hue}, 90%, 65%, ${isActive ? 0.7 : 0.2})`,
            borderRightColor: `hsla(${hue}, 90%, 65%, ${isActive ? 0.7 : 0.2})`,
            animation: isActive ? "schema-outer-ring 5s linear infinite" : "schema-outer-ring 15s linear infinite",
          }}
        />

        {/* Data measurement ticks ring (High Density) */}
        <div className="absolute inset-10 rounded-full pointer-events-none">
          {Array.from({ length: 48 }).map((_, i) => {
            const angle = (i / 48) * 360;
            const tickLen = i % 4 === 0 ? 12 : i % 2 === 0 ? 6 : 3;
            return (
              <div
                key={i}
                className="absolute rounded-full"
                style={{
                  width: i % 4 === 0 ? "2px" : "1px",
                  height: `${tickLen}px`,
                  background: `hsla(${hue}, 100%, ${i % 4 === 0 ? 80 : 50}%, ${isActive ? 0.8 : 0.3})`,
                  left: "50%",
                  top: "0px",
                  transform: `translateX(-50%) rotate(${angle}deg)`,
                  transformOrigin: `center 190px`, // 480/2 - 10px inset - 40px inset = 190 (approx for sm view)
                }}
              />
            );
          })}
        </div>

        {/* Neural network canvas */}
        <div className="absolute inset-8 rounded-full overflow-hidden pointer-events-none">
          <NeuralSchemaInner status={status} audioVolume={audioVolume} />
        </div>

        {/* Center core node */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
          <div
            className="rounded-full transition-all duration-500"
            style={{
              width: isActive ? 40 : 20,
              height: isActive ? 40 : 20,
              background: `hsla(${hue}, 100%, ${isActive ? 85 : 55}%, ${isActive ? 0.95 : 0.8})`,
              boxShadow: `0 0 ${isActive ? 60 : 30}px hsla(${hue}, 100%, 65%, ${isActive ? 1 : 0.5})`,
              animation: isActive ? "core-pulse 1.5s ease-in-out infinite" : undefined,
            }}
          />
          {/* Inner geometric core */}
          <div
            className="absolute border border-amber-400/80 rounded-sm"
            style={{
              width: isActive ? 24 : 12,
              height: isActive ? 24 : 12,
              animation: isActive ? "schema-outer-ring 2s linear infinite reverse" : "schema-outer-ring 10s linear infinite reverse",
            }}
          />
        </div>

        {/* Corner node markers */}
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
          <div
            key={angle}
            className="absolute rounded-full pointer-events-none transition-all duration-500"
            style={{
              width: isActive ? 8 : 4,
              height: isActive ? 8 : 4,
              background: `hsla(${hue}, 100%, ${isActive ? 75 : 40}%, ${isActive ? 1 : 0.5})`,
              boxShadow: isActive ? `0 0 20px hsla(${hue}, 100%, 55%, 0.9)` : "none",
              transform: `rotate(${angle}deg) translateY(-240px)`, // Match half of 480px
              left: "50%",
              top: "50%",
              marginLeft: isActive ? -4 : -2,
              marginTop: isActive ? -4 : -2,
            }}
          />
        ))}
      </div>

      {!minimized && (
        <div className="mt-4 text-center">
          <div
            className="text-[10px] font-mono tracking-[0.3em] uppercase font-bold transition-all duration-300"
            style={{ color: `hsla(${hue}, 80%, 70%, 0.9)` }}
          >
            {status === "idle" && "NEURAL MATRIX SECURED"}
            {status === "listening" && "SYNAPTIC RECEPTION ACTIVE"}
            {status === "thinking" && "PATHWAY INTEGRATION"}
            {status === "speaking" && "CORTICAL RELAY ACTIVE"}
          </div>
          <div className="text-[8px] text-slate-600 font-mono mt-1 tracking-[0.2em] uppercase">
            {status === "idle" ? "AWAITING INPUT VECTOR" : `NEURAL BANDWIDTH ${status === "speaking" ? "PEAK" : status === "listening" ? "RECEIVE" : "PROCESS"}`}
          </div>
        </div>
      )}
    </div>
  );
};
