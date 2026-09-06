import React, { useState, useRef, useEffect, useCallback } from "react";
import { ArcReactor } from "./ArcReactor";

declare global {
  interface Window {
    jarvisDesktop?: any;
  }
}

interface FloatingReactorProps {
  status: "idle" | "listening" | "thinking" | "speaking";
  voiceActive: boolean;
  audioVolume: number;
  onClick: () => void;
  onRestore: () => void;
}

export const FloatingReactor: React.FC<FloatingReactorProps> = ({
  status, voiceActive, audioVolume, onClick, onRestore,
}) => {
  const isElectron = !!window.jarvisDesktop;
  const [pos, setPos] = useState({ x: isElectron ? 0 : window.innerWidth - 204, y: isElectron ? 0 : 24 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef({ startX: 0, startY: 0, origX: 0, origY: 0, lastX: 0, lastY: 0 });
  const hasMoved = useRef(false);

  useEffect(() => {
    if (isElectron) {
      const rx = window.innerWidth - 204;
      const ry = 24;
      window.jarvisDesktop.enterFloatingMode(rx, ry);
    }
    return () => {
      if (isElectron) {
        window.jarvisDesktop.exitFloatingMode();
      }
    };
  }, [isElectron]);

  const handleDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setDragging(true);
    hasMoved.current = false;
    dragRef.current = { 
      startX: e.screenX, startY: e.screenY, 
      origX: pos.x, origY: pos.y,
      lastX: e.screenX, lastY: e.screenY
    };
    e.preventDefault();
    e.stopPropagation();
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const dx = e.screenX - dragRef.current.lastX;
      const dy = e.screenY - dragRef.current.lastY;
      
      const totalDx = e.screenX - dragRef.current.startX;
      const totalDy = e.screenY - dragRef.current.startY;
      if (Math.abs(totalDx) > 3 || Math.abs(totalDy) > 3) hasMoved.current = true;
      
      if (isElectron) {
        window.jarvisDesktop.dragWindow(dx, dy);
      } else {
        setPos({
          x: Math.max(0, Math.min(window.innerWidth - 192, dragRef.current.origX + totalDx)),
          y: Math.max(0, Math.min(window.innerHeight - 192, dragRef.current.origY + totalDy)),
        });
      }
      
      dragRef.current.lastX = e.screenX;
      dragRef.current.lastY = e.screenY;
    };
    const onUp = () => setDragging(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging, isElectron]);

  const handleClick = useCallback(() => {
    if (!hasMoved.current) {
      onRestore();
    }
  }, [onRestore]);

  return (
    <div
      style={{
        position: "fixed",
        left: pos.x,
        top: pos.y,
        cursor: dragging ? "grabbing" : "grab",
        zIndex: 2147483647,
        opacity: 0.92,
        transition: "opacity 0.2s ease",
      }}
      onMouseDown={handleDown}
      onClick={handleClick}
      className="scale-75 origin-top-left group"
    >
      {/* Subtle backdrop panel */}
      <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-md rounded-full scale-110 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />

      <ArcReactor
        status={status}
        voiceActive={voiceActive}
        audioVolume={audioVolume}
        onClick={handleClick}
        minimized
      />

      {/* Minimized mode tooltip */}
      <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[8px] text-amber-500/50 tracking-[0.3em] uppercase opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none whitespace-nowrap">
        click to restore &middot; drag to move
      </div>
    </div>
  );
};
