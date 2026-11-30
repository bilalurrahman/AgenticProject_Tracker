import { createContext, useCallback, useContext, useState, type ReactNode, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

interface TipState {
  x: number;
  y: number;
  content: ReactNode;
}
const TipCtx = createContext<{ show: (e: MouseEvent, c: ReactNode) => void; hide: () => void } | null>(null);

export function TipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const show = useCallback((e: MouseEvent, content: ReactNode) => setTip({ x: e.clientX, y: e.clientY, content }), []);
  const hide = useCallback(() => setTip(null), []);
  return (
    <TipCtx.Provider value={{ show, hide }}>
      {children}
      {tip &&
        createPortal(
          <div
            className="tip"
            role="tooltip"
            style={{
              left: Math.min(tip.x + 14, window.innerWidth - 330),
              top: tip.y + 16 > window.innerHeight - 80 ? tip.y - 60 : tip.y + 16,
            }}
          >
            {tip.content}
          </div>,
          document.body,
        )}
    </TipCtx.Provider>
  );
}

/** Spread onto an element to give it a hover tooltip. */
export function useTip() {
  const ctx = useContext(TipCtx);
  return (content: ReactNode) =>
    ctx
      ? {
          onMouseMove: (e: MouseEvent) => ctx.show(e, content),
          onMouseLeave: () => ctx.hide(),
        }
      : {};
}
