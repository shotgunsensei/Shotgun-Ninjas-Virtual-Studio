import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Move, X } from "lucide-react";
import { BUTTON_CLASS } from "./MixerBusControls";

export function FloatingMixerWindow({ title, description, trigger, children }: {
  title: string;
  description: string;
  trigger: ReactElement;
  children: ReactNode;
}) {
  const windowRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const recenter = () => {
      drag.current = null;
      if (windowRef.current) {
        windowRef.current.style.left = "50%";
        windowRef.current.style.top = "50%";
      }
    };
    window.addEventListener("resize", recenter);
    return () => window.removeEventListener("resize", recenter);
  }, [open]);

  function moveTo(x: number, y: number) {
    const surface = windowRef.current;
    if (!surface) return;
    const { width, height } = surface.getBoundingClientRect();
    const centerX = width / 2 + 8;
    const centerY = height / 2 + 8;
    surface.style.left = `${Math.max(centerX, Math.min(window.innerWidth - centerX, x))}px`;
    surface.style.top = `${Math.max(centerY, Math.min(window.innerHeight - centerY, y))}px`;
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content ref={windowRef}
          className="fixed z-50 flex min-w-0 flex-col rounded border border-border bg-graphite shadow-xl"
          style={{
            left: "50%", top: "50%", transform: "translate(-50%, -50%)",
            width: "min(380px, calc(100vw - 16px))", maxHeight: "calc(100dvh - 16px)",
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex items-center gap-2 border-b border-border px-2 py-1.5">
            <button type="button" className={`${BUTTON_CLASS} touch-none cursor-move`}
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
            <Dialog.Title className="min-w-0 flex-1 truncate font-mono text-xs" title={title}>{title}</Dialog.Title>
            <Dialog.Close className={BUTTON_CLASS} aria-label="Close plugin window">
              <X aria-hidden className="h-4 w-4" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto p-3">
            <Dialog.Description className="mb-2 text-xs text-muted-foreground">{description}</Dialog.Description>
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
