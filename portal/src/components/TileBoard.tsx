"use client";

// Overview tiles the viewer can drag into their own order. The order is a per-viewer convenience
// kept in this browser only; the server's worst-first order is the default and can be restored.
// Keyboard: focus a tile's link and press Alt+←/→ to move it.

import Link from "next/link";
import { useEffect, useState } from "react";
import { applySavedOrder, moveTile } from "@/lib/ui/board-order";
import { TRIAGE_LABELS, type Triage } from "@/lib/ui/triage";

const STORAGE_KEY = "overview-tile-order";

export interface BoardTile {
  href: string;
  name: string;
  triage: Triage;
}

function readSaved(): unknown {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeSaved(order: string[] | null) {
  try {
    if (order) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(order));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage may be blocked; the order then lasts until the page reloads.
  }
}

export function TileBoard({ tiles }: { tiles: BoardTile[] }) {
  const defaults = tiles.map((t) => t.name);
  const [order, setOrder] = useState<string[]>(defaults);
  const [custom, setCustom] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const defaultsKey = defaults.join("\n");

  useEffect(() => {
    const saved = readSaved();
    setOrder(applySavedOrder(defaultsKey.split("\n"), saved));
    setCustom(Array.isArray(saved));
  }, [defaultsKey]);

  const commit = (next: string[]) => {
    setOrder(next);
    setCustom(true);
    writeSaved(next);
  };
  const reset = () => {
    setOrder(defaults);
    setCustom(false);
    writeSaved(null);
  };
  const byName = new Map(tiles.map((t) => [t.name, t]));

  return (
    <>
      <ul className="board" aria-label="สถานะแต่ละด้าน (ลากเพื่อจัดลำดับ)">
        {order.map((name, index) => {
          const tile = byName.get(name);
          if (!tile) return null;
          return (
            <li
              key={name}
              className={`tile ${tile.triage.level}${dragging === name ? " dragging" : ""}${over === name && dragging !== name ? " drop-target" : ""}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", name);
                setDragging(name);
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOver(name);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragging) commit(moveTile(order, dragging, name));
                setDragging(null);
                setOver(null);
              }}
            >
              <span className="tile-ring" aria-hidden="true">
                <span />
              </span>
              <Link
                href={tile.href}
                draggable={false}
                onKeyDown={(e) => {
                  if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
                  e.preventDefault();
                  const target = order[index + (e.key === "ArrowLeft" ? -1 : 1)];
                  if (target) commit(moveTile(order, name, target));
                }}
              >
                {tile.name}
              </Link>
              <span className="level">{TRIAGE_LABELS[tile.triage.level]}</span>
              <span className="why">{tile.triage.text}</span>
            </li>
          );
        })}
      </ul>
      {custom && (
        <p className="board-note muted">
          ใช้ลำดับที่จัดเองในเบราว์เซอร์นี้{" "}
          <button type="button" className="link-button" onClick={reset}>
            กลับไปเรียงตามความเร่งด่วน
          </button>
        </p>
      )}
    </>
  );
}
