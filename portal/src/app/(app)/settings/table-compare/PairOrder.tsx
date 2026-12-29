"use client";

// Comparison pairs the administrator can drag up and down by the handle. The order is saved on the
// server, so everyone sees it on the MariaDB Replica page. Works with mouse, touch and keyboard
// (focus the handle, then ↑/↓).

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { moveTile } from "@/lib/ui/board-order";
import { reorderTableCompareAction, type TableCompareFormState } from "./actions";

export interface PairItem {
  id: string;
  name: string;
  status: ReactNode;
  body: ReactNode;
}

const EDGE = 90;

export function PairOrder({ csrf, items }: { csrf: string; items: PairItem[] }) {
  const server = items.map((i) => i.id).join("\n");
  const [order, setOrder] = useState(() => server.split("\n"));
  // While dragging, only CSS order changes: moving the DOM node would end the pointer capture.
  const [drag, setDrag] = useState<{ id: string; live: string[] } | null>(null);
  const [result, setResult] = useState<TableCompareFormState>({});
  const [saving, startSaving] = useTransition();
  const pointerY = useRef(0);
  const cards = useRef(new Map<string, HTMLElement>());

  useEffect(() => setOrder(server.split("\n")), [server]);

  const save = (next: string[]) => {
    if (next.join("\n") === order.join("\n")) return;
    const before = order;
    setOrder(next);
    setResult({});
    startSaving(async () => {
      const form = new FormData();
      form.set("csrf", csrf);
      form.set("order", next.join(","));
      const saved = await reorderTableCompareAction(form).catch((): TableCompareFormState => ({ ok: false, message: "บันทึกลำดับไม่สำเร็จ ลองใหม่อีกครั้ง" }));
      if (!saved.ok) setOrder(before);
      setResult(saved);
    });
  };

  /** Puts the dragged card where the pointer is, among the other cards' middles. */
  const place = () =>
    setDrag((current) => {
      if (!current) return current;
      const others = current.live.filter((id) => id !== current.id);
      const above = others.filter((id) => {
        const box = cards.current.get(id)?.getBoundingClientRect();
        return box ? box.top + box.height / 2 < pointerY.current : false;
      }).length;
      const live = [...others.slice(0, above), current.id, ...others.slice(above)];
      return live.join("\n") === current.live.join("\n") ? current : { id: current.id, live };
    });

  // Cards are tall, so keep scrolling for as long as the pointer is held near the top or bottom edge.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    let frame = requestAnimationFrame(function tick() {
      const step = pointerY.current < EDGE ? -12 : pointerY.current > window.innerHeight - EDGE ? 12 : 0;
      if (step) {
        window.scrollBy(0, step);
        place();
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [dragging]);

  const byId = new Map(items.map((i) => [i.id, i]));
  const live = drag?.live ?? order;
  if (items.length === 0) return null;

  return (
    <>
      {items.length > 1 && (
        <p className="muted small" aria-live="polite">
          ลากที่ปุ่ม ⠿ ขึ้นหรือลงเพื่อจัดลำดับคอลัมน์ในหน้า MariaDB Replica ทุกคนเห็นลำดับเดียวกัน{" "}
          {saving ? "กำลังบันทึก..." : result.message && <span className={result.ok ? "state-ok" : "error"}>{result.message}</span>}
        </p>
      )}
      <div className="pair-order">
        {order.map((id, index) => {
          const item = byId.get(id);
          if (!item) return null;
          return (
            <div
              key={id}
              ref={(el) => {
                if (el) cards.current.set(id, el);
                else cards.current.delete(id);
              }}
              className={`card pair-card${drag?.id === id ? " dragging" : ""}`}
              style={{ order: live.indexOf(id) }}
            >
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="pair-title">
                  {items.length > 1 && (
                    <button
                      type="button"
                      className="drag-handle"
                      aria-label={`จัดลำดับ ${item.name} ลากหรือกดลูกศรขึ้นลง`}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        pointerY.current = e.clientY;
                        setDrag({ id, live: order });
                      }}
                      onPointerMove={(e) => {
                        pointerY.current = e.clientY;
                        if (dragging) place();
                      }}
                      onPointerUp={() => {
                        if (drag) save(drag.live);
                        setDrag(null);
                      }}
                      onPointerCancel={() => setDrag(null)}
                      onKeyDown={(e) => {
                        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                        e.preventDefault();
                        const target = order[index + (e.key === "ArrowUp" ? -1 : 1)];
                        if (target) save(moveTile(order, id, target));
                      }}
                    >
                      <svg width="16" height="22" viewBox="0 0 16 22" fill="currentColor" aria-hidden="true">
                        {[4, 11, 18].flatMap((y) => [4, 12].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.9" />))}
                      </svg>
                    </button>
                  )}
                  <h2 style={{ margin: 0 }}>{item.name}</h2>
                </div>
                {item.status}
              </div>
              {item.body}
            </div>
          );
        })}
      </div>
    </>
  );
}
