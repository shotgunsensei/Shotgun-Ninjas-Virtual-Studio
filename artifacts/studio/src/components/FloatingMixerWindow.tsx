import {
  cloneElement, createContext, useContext, useEffect, useId, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type ReactElement, type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { Move, X } from "lucide-react";
import { BUTTON_CLASS } from "./MixerBusControls";
import { useViewport } from "../hooks/use-mobile";

const MixerWindowContext = createContext<{
  layer: HTMLDivElement;
  raise: (surface: HTMLElement) => void;
} | null>(null);

export function MixerWindowLayer({ children }: { children: ReactNode }) {
  const desktop = useViewport() === "desktop";
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const top = useRef(0);
  const stack = useMemo(() => desktop && layer ? {
    layer,
    raise(surface: HTMLElement) { surface.style.zIndex = String(++top.current); },
  } : null, [desktop, layer]);
  return (
    <MixerWindowContext.Provider value={stack}>
      {children}
      {desktop && createPortal(<div ref={setLayer} className="pointer-events-none fixed inset-0 z-40" />, document.body)}
    </MixerWindowContext.Provider>
  );
}

export function FloatingMixerWindow({ title, description, trigger, children }: {
  title: string;
  description: string;
  trigger: ReactElement<ButtonHTMLAttributes<HTMLButtonElement>>;
  children: ReactNode;
}) {
  const windowRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);
  const stack = useContext(MixerWindowContext);
  const opener = useRef<HTMLButtonElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return;
    if (stack && windowRef.current) {
      const index = Array.from(stack.layer.children).indexOf(windowRef.current);
      const offset = (index % 5) * 24;
      moveTo(window.innerWidth / 2 + offset, window.innerHeight / 2 + offset);
      handle.current?.focus({ preventScroll: true });
    }
    const recenter = () => {
      drag.current = null;
      if (windowRef.current) {
        windowRef.current.style.left = "50%";
        windowRef.current.style.top = "50%";
      }
    };
    window.addEventListener("resize", recenter);
    return () => window.removeEventListener("resize", recenter);
  }, [open, stack]);

  function moveTo(x: number, y: number) {
    const surface = windowRef.current;
    if (!surface) return;
    const { width, height } = surface.getBoundingClientRect();
    const centerX = width / 2 + 8;
    const centerY = height / 2 + 8;
    surface.style.left = `${Math.max(centerX, Math.min(window.innerWidth - centerX, x))}px`;
    surface.style.top = `${Math.max(centerY, Math.min(window.innerHeight - centerY, y))}px`;
  }

  const close = () => {
    setOpen(false);
    const button = opener.current;
    if (!button?.isConnected) return;
    if (button.getClientRects().length) {
      button.focus({ preventScroll: true });
    } else {
      const settingsId = button.closest<HTMLElement>("[hidden][id]")?.id;
      if (settingsId) {
        document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(settingsId)}"]`)?.focus({ preventScroll: true });
      }
    }
  };
  const position = {
    left: "50%", top: "50%", transform: "translate(-50%, -50%)",
    width: "min(412px, calc(100vw - 16px))", maxHeight: "calc(100dvh - 16px)",
  };
  const panelClass = "fixed flex min-w-0 flex-col rounded border border-border bg-graphite shadow-xl";
  const panel = (
    <>
          <div className="flex items-center gap-2 border-b border-border px-2 py-1.5">
            <button ref={handle} type="button" className={`${BUTTON_CLASS} touch-none cursor-move`}
              aria-label="Move plugin window" title="Drag or use arrow keys to move. Home centers the window."
              onPointerDown={(event) => {
                const surface = windowRef.current;
                if (event.button !== 0 || !event.isPrimary || !surface) return;
                const { left, top, width, height } = surface.getBoundingClientRect();
                drag.current = { id: event.pointerId, x: left + width / 2 - event.clientX, y: top + height / 2 - event.clientY };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                if (drag.current?.id === event.pointerId) moveTo(event.clientX + drag.current.x, event.clientY + drag.current.y);
              }}
              onLostPointerCapture={() => { drag.current = null; }}
              onKeyDown={(event) => {
                const surface = windowRef.current;
                if (!surface) return;
                if (event.key === "Home") {
                  moveTo(window.innerWidth / 2, window.innerHeight / 2);
                } else if (event.key.startsWith("Arrow")) {
                  const { left, top, width, height } = surface.getBoundingClientRect();
                  const dx = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
                  const dy = event.key === "ArrowUp" ? -16 : event.key === "ArrowDown" ? 16 : 0;
                  moveTo(left + width / 2 + dx, top + height / 2 + dy);
                } else return;
                event.preventDefault();
              }}>
              <Move aria-hidden className="h-4 w-4" />
            </button>
            {stack ? <h2 id={titleId} className="min-w-0 flex-1 line-clamp-2 break-words font-mono text-xs" title={title}>{title}</h2>
              : <Dialog.Title className="min-w-0 flex-1 line-clamp-2 break-words font-mono text-xs" title={title}>{title}</Dialog.Title>}
            {stack ? (
              <button type="button" className={BUTTON_CLASS} aria-label="Close plugin window" onClick={close}>
                <X aria-hidden className="h-4 w-4" />
              </button>
            ) : (
              <Dialog.Close className={BUTTON_CLASS} aria-label="Close plugin window">
                <X aria-hidden className="h-4 w-4" />
              </Dialog.Close>
            )}
          </div>
          <div className="min-h-0 overflow-y-auto p-3">
            {stack ? <p id={descriptionId} className="mb-2 text-xs text-muted-foreground">{description}</p>
              : <Dialog.Description className="mb-2 text-xs text-muted-foreground">{description}</Dialog.Description>}
            {children}
          </div>
    </>
  );

  if (stack) {
    const activate = () => {
      if (windowRef.current) stack.raise(windowRef.current);
    };
    return (
      <>
        {cloneElement(trigger, {
          "aria-haspopup": "dialog",
          "aria-expanded": open,
          onClick(event) {
            trigger.props.onClick?.(event);
            if (event.defaultPrevented) return;
            opener.current = event.currentTarget;
            if (open) {
              activate();
              handle.current?.focus({ preventScroll: true });
            } else setOpen(true);
          },
        })}
        {open && createPortal(
          <div ref={windowRef} role="dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
            className={`${panelClass} pointer-events-auto`} style={position}
            onFocus={activate} onPointerDown={activate} onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !event.defaultPrevented) {
                event.preventDefault();
                event.stopPropagation();
                close();
              }
            }}>
            {panel}
          </div>, stack.layer,
        )}
      </>
    );
  }
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content ref={windowRef} className={`${panelClass} z-50`} style={position}
          onClick={(event) => event.stopPropagation()}>
          {panel}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
