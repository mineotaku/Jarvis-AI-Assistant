import React from "react";

interface MinimalReactorProps {
  status: "idle" | "listening" | "thinking" | "speaking";
  audioVolume: number;
  onClick: () => void;
}

export const MinimalReactor: React.FC<MinimalReactorProps> = ({
  status,
  audioVolume,
  onClick,
}) => {
  const isActive = status !== "idle";
  
  // Calculate pulse based on audio volume when speaking, or a steady pulse when thinking/listening
  let scale = 1;
  let opacity = 0.8;
  
  if (status === "speaking") {
    scale = 1 + (audioVolume / 100) * 0.15;
    opacity = 1;
  } else if (status === "listening") {
    scale = 1.05;
    opacity = 1;
  } else if (status === "thinking") {
    scale = 0.98;
    opacity = 0.6;
  }

  return (
    <div className="flex flex-col items-center justify-center select-none h-full w-full bg-black">
      <div 
        onClick={onClick}
        className="relative flex items-center justify-center cursor-pointer"
        style={{ width: "300px", height: "300px" }}
      >
        {/* The reacting circle */}
        <div 
          className={`absolute rounded-full border-2 transition-all duration-300 ease-out`}
          style={{ 
            width: "200px", 
            height: "200px", 
            borderColor: "white",
            transform: `scale(${scale})`,
            opacity: opacity,
            boxShadow: isActive ? `0 0 20px rgba(255,255,255,0.2), inset 0 0 20px rgba(255,255,255,0.2)` : "none"
          }}
        />

        {/* The J.A.R.V.I.S text */}
        <div 
          className="absolute z-10 text-white font-mono tracking-[0.4em] text-3xl transition-opacity duration-300 bg-black px-4"
          style={{ opacity: isActive ? 1 : 0.8 }}
        >
          J.A.R.V.I.S
        </div>
        
        {/* Additional rings for thinking/listening */}
        {status === "thinking" && (
          <div 
            className="absolute rounded-full border border-white/30 animate-spin"
            style={{ width: "220px", height: "220px", borderTopColor: "white", borderBottomColor: "white" }}
          />
        )}
        {status === "listening" && (
          <div 
            className="absolute rounded-full border border-white/50 animate-ping"
            style={{ width: "200px", height: "200px" }}
          />
        )}
      </div>
      
      {/* Subtitle / interim text area can go here if needed, keeping it very clean */}
      <div className="absolute bottom-20 text-white/50 text-xs font-mono tracking-[0.2em] uppercase">
        {status === "listening" && "Awaiting Input..."}
        {status === "thinking" && "Processing..."}
      </div>
    </div>
  );
};
