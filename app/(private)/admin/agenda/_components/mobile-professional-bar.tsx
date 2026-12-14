"use client";

import { useEffect, useRef } from "react";
import { Users } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

export interface AgendaProfessional {
  id: string;
  name: string;
  firstName: string;
  imageUrl?: string | null;
  isCurrentUser?: boolean;
}

interface MobileProfessionalBarProps {
  professionals: AgendaProfessional[];
  selectedProfessionalIds: string[];
  onSelectProfessionalIds: (ids: string[]) => void;
  appointmentCounts: Record<string, number>;
  totalCount: number;
}

const GLASS_BORDER_BG =
  "conic-gradient(from 210deg, #60a5fa, #a78bfa, #f472b6, #fb923c, #38bdf8, #60a5fa)";
const GLASS_SPECULAR_BG =
  "linear-gradient(135deg, rgba(255,255,255,0.68) 0%, rgba(255,255,255,0.16) 40%, rgba(255,255,255,0.04) 65%, rgba(255,255,255,0.42) 100%)";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function MobileProfessionalBar({
  professionals,
  selectedProfessionalIds,
  onSelectProfessionalIds,
  appointmentCounts,
  totalCount,
}: MobileProfessionalBarProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const supportsScrollTimeline =
      typeof CSS !== "undefined" &&
      CSS.supports("animation-timeline", "scroll()");
    if (supportsScrollTimeline) return;

    const first = scroller.firstElementChild;
    const last = scroller.lastElementChild;
    if (!first || !last || first === last) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, intersectionRatio } of entries) {
          if (target === first) {
            scroller.classList.toggle("more-start", intersectionRatio < 1);
          }
          if (target === last) {
            scroller.classList.toggle("more-end", intersectionRatio < 1);
          }
        }
      },
      { root: scroller, threshold: 1, rootMargin: "1px" },
    );

    observer.observe(first);
    observer.observe(last);

    return () => {
      observer.disconnect();
      scroller.classList.remove("more-start", "more-end");
    };
  }, [professionals.length]);

  const isAllSelected = selectedProfessionalIds.length === 0;

  return (
    <div className="md:hidden px-4 pt-1.5">
      <div
        ref={scrollerRef}
        role="group"
        aria-label="Filtrar agenda por profissional"
        className="professional-bar-scroller flex items-center gap-2.5 pt-2 pb-1 px-1.5"
      >
        <button
          type="button"
          aria-label="Todos os profissionais"
          title="Todos"
          aria-pressed={isAllSelected}
          onClick={() => onSelectProfessionalIds([])}
          className="relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span
            className={cn(
              "relative flex size-9 items-center justify-center rounded-full p-[2px] transition-opacity",
              isAllSelected ? "opacity-100" : "opacity-65 hover:opacity-90",
            )}
            style={{ background: GLASS_BORDER_BG }}
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/55 dark:ring-white/25"
              style={{ background: GLASS_SPECULAR_BG }}
            />
            <span
              className={cn(
                "relative flex h-full w-full items-center justify-center rounded-full transition-colors",
                isAllSelected
                  ? "bg-primary text-primary-foreground"
                  : "bg-background text-muted-foreground",
              )}
            >
              <Users className="size-4" />
            </span>
          </span>
          {totalCount > 0 && (
            <span
              className={cn(
                "z-10 absolute -top-1 -right-1 min-w-4 h-4 px-1 text-[9px] font-bold rounded-full flex items-center justify-center shadow-xs ring-2 ring-background",
                isAllSelected
                  ? "bg-foreground text-background"
                  : "bg-muted-foreground text-background",
              )}
            >
              {totalCount}
            </span>
          )}
        </button>

        {professionals.map((prof) => {
          const isSelected = selectedProfessionalIds.includes(prof.id);
          const count = appointmentCounts[prof.id] || 0;

          const handleToggle = () => {
            if (
              selectedProfessionalIds.length === 1 &&
              selectedProfessionalIds[0] === prof.id
            ) {
              onSelectProfessionalIds([]);
            } else {
              onSelectProfessionalIds([prof.id]);
            }
          };

          return (
            <button
              key={prof.id}
              type="button"
              aria-pressed={isSelected}
              onClick={handleToggle}
              className="relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span
                className={cn(
                  "relative inline-flex h-9 items-center rounded-full p-[2px] transition-opacity",
                  isSelected ? "opacity-100" : "opacity-65 hover:opacity-90",
                )}
                style={{ background: GLASS_BORDER_BG }}
              >
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/55 dark:ring-white/25"
                  style={{ background: GLASS_SPECULAR_BG }}
                />
                <span
                  className={cn(
                    "relative inline-flex h-full items-center gap-2 rounded-full pl-1 pr-3 transition-colors",
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : "bg-background text-foreground/90",
                  )}
                >
                  <Avatar
                    className={cn(
                      "size-7 shrink-0",
                      isSelected
                        ? "ring-1 ring-primary-foreground/30"
                        : "ring-1 ring-border/60",
                    )}
                  >
                    <AvatarImage
                      src={prof.imageUrl || undefined}
                      alt={prof.name}
                      className="object-cover"
                    />
                    <AvatarFallback
                      className={cn(
                        "text-[10px] font-bold",
                        isSelected
                          ? "bg-primary-foreground/15 text-primary-foreground"
                          : "bg-primary text-primary-foreground",
                      )}
                    >
                      {getInitials(prof.name)}
                    </AvatarFallback>
                  </Avatar>
                  <span
                    className={cn(
                      "text-xs whitespace-nowrap leading-none",
                      isSelected ? "font-bold" : "font-semibold",
                    )}
                  >
                    {prof.firstName}
                  </span>
                </span>
              </span>
              {count > 0 && (
                <span
                  className={cn(
                    "z-10 absolute -top-1 -right-1 min-w-4 h-4 px-1 text-[9px] font-bold rounded-full flex items-center justify-center shadow-xs ring-2 ring-background",
                    isSelected
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted-foreground text-background",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
