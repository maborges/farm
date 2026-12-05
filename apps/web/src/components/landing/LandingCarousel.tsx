"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface CarouselSlide {
  quote: string;
  author: string;
  role: string;
  region: string;
}

interface LandingCarouselProps {
  slides: CarouselSlide[];
  intervalMs?: number;
}

/**
 * Carrossel editorial de depoimentos com navegação limpa,
 * pausado ao passar o mouse e respeitando prefers-reduced-motion.
 */
export function LandingCarousel({ slides, intervalMs = 6500 }: LandingCarouselProps) {
  const [current, setCurrent] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const goTo = useCallback(
    (index: number) => {
      setCurrent((index + slides.length) % slides.length);
    },
    [slides.length]
  );

  const next = useCallback(() => goTo(current + 1), [current, goTo]);
  const prev = useCallback(() => goTo(current - 1), [current, goTo]);

  useEffect(() => {
    if (isPaused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    timerRef.current = setInterval(next, intervalMs);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [next, isPaused, intervalMs]);

  const activeSlides = [
    { slide: slides[current], index: current, isSecond: false },
    { slide: slides[(current + 1) % slides.length], index: (current + 1) % slides.length, isSecond: true },
  ];

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <div className="grid gap-10 lg:grid-cols-2 lg:gap-12">
        {activeSlides.map(({ slide, index, isSecond }) => (
          <figure
            key={`${index}-${current}`}
            className={cn(
              "flex flex-col justify-between border-t border-border/80 pt-6",
              isSecond && "hidden lg:flex",
              "animate-[landing-fade-in_0.35s_ease-out]"
            )}
          >
            <blockquote className="max-w-[54ch] text-base leading-7 text-foreground">
              &ldquo;{slide.quote}&rdquo;
            </blockquote>

            <figcaption className="mt-6 flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-primary/10 text-sm font-semibold text-primary"
              >
                {slide.author
                  .split(" ")
                  .map((part) => part[0])
                  .join("")
                  .slice(0, 2)}
              </span>
              <div>
                <div className="text-sm font-semibold text-foreground">{slide.author}</div>
                <div className="text-sm text-muted-foreground">
                  {slide.role}, {slide.region}
                </div>
              </div>
            </figcaption>
          </figure>
        ))}
      </div>

      <div className="mt-8 flex items-center gap-3">
        <button
          type="button"
          onClick={prev}
          className="inline-flex size-9 items-center justify-center rounded-sm border border-border bg-background text-muted-foreground transition-[color,border-color] duration-200 hover:border-primary hover:text-primary"
          aria-label="Depoimento anterior"
        >
          <ChevronLeft className="size-4" />
        </button>

        <div className="flex items-center gap-1.5">
          {slides.map((_, index) => (
            <button
              key={index}
              type="button"
              onClick={() => goTo(index)}
              aria-label={`Ir para depoimento ${index + 1}`}
              className={cn(
                "h-1.5 rounded-full transition-[width,background-color] duration-200",
                index === current
                  ? "w-6 bg-primary"
                  : "w-1.5 bg-border hover:bg-primary/40"
              )}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={next}
          className="inline-flex size-9 items-center justify-center rounded-sm border border-border bg-background text-muted-foreground transition-[color,border-color] duration-200 hover:border-primary hover:text-primary"
          aria-label="Próximo depoimento"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
