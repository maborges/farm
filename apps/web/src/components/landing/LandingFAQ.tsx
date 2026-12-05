"use client";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

interface FaqItem {
  question: string;
  answer: string;
}

interface LandingFAQProps {
  items: FaqItem[];
}

/**
 * Seção de perguntas frequentes usando Accordion do shadcn/ui.
 */
export function LandingFAQ({ items }: LandingFAQProps) {
  return (
    <Accordion type="single" collapsible className="w-full border-t border-border/80">
      {items.map((item, i) => (
        <AccordionItem
          key={item.question}
          value={`faq-${i}`}
          className="border-b border-border/80"
        >
          <AccordionTrigger className="py-5 text-left text-base font-semibold text-foreground transition-colors duration-200 hover:text-primary hover:no-underline">
            {item.question}
          </AccordionTrigger>
          <AccordionContent className="pb-5 text-base leading-7 text-muted-foreground">
            {item.answer}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
