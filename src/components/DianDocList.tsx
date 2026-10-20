import type { ReactNode } from "react";
import type { DianDocLine } from "@/mappers/dianStatusPanel";
import { PanelItem, PanelItemHead, PanelList, PanelMeta, PanelSub, RawMessage, WhatToDo } from "@/components/ui/AdminPanel";

/** Task 11.13 — one section of documents of the «Estado DIAN» panel (rejected or waiting), with the rejection detail. T14 14.18 (AD-01): mensaje de la DIAN textual y a la vista, «Qué hacer», ícono y conteo. */

interface DianDocListProps {
  title: string;
  icon: ReactNode;
  rows: DianDocLine[];
  tone: "err" | "warn" | "neutral";
  /** «Qué hacer» de cada documento del grupo; sin él no se muestra. */
  action?: string;
}

export function DianDocList({ title, icon, rows, tone, action }: DianDocListProps) {
  if (rows.length === 0) return null;
  return (
    <>
      <PanelSub tone={tone} icon={icon}>
        {title} ({rows.length})
      </PanelSub>
      <PanelList label={title}>
        {rows.map((r) => (
          <PanelItem key={r.id} tone={tone}>
            <PanelItemHead who={r.label} end={<PanelMeta>{[r.age, r.checked].filter(Boolean).join(" · ")}</PanelMeta>} />
            {r.errors && <RawMessage label="Mensaje de la DIAN (textual)">{r.errors}</RawMessage>}
            {action && <WhatToDo>{action}</WhatToDo>}
          </PanelItem>
        ))}
      </PanelList>
    </>
  );
}
